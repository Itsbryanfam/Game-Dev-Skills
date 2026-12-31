"""Agent players and panel members called through vendor APIs.

Needs the vendor's key (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY or
XAI_API_KEY). Not yet run end to end: no key was available on the machine that
wrote it. Without keys, the same work goes through dispatched task files that a
coordinating agent hands to cloud agents (panel_cmd --via dispatch).
"""

import base64
import json
import os
import urllib.request
from pathlib import Path

from .judge import model_family

VENDOR = {"anthropic": "ANTHROPIC_API_KEY", "openai": "OPENAI_API_KEY", "google": "GEMINI_API_KEY", "xai": "XAI_API_KEY"}

PLAYER_SYSTEM = """You are playing a small video game the way a person would. You see the screen and decide which keys to press during the next moment. The game is paused while you think. Reply with JSON only:
{"keys": [{"key": "ArrowLeft", "hold_ms": 300, "at_ms": 0}], "ms": 1000, "note": "what you are trying to do", "confused": null, "give_up": null}
Use "confused" to say what you do not understand, and "give_up" with a reason if you would stop playing."""


def have_key(model):
    return bool(os.environ.get(VENDOR.get(model_family(model), ""), ""))


def _post(url, headers, body, timeout=120):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"content-type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def _b64(path):
    return base64.b64encode(Path(path).read_bytes()).decode()


def chat(model, system, text, images=()):
    """One multimodal call. Returns (text, usage)."""
    fam = model_family(model)
    if fam == "anthropic":
        content = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _b64(i)}} for i in images]
        content.append({"type": "text", "text": text})
        r = _post("https://api.anthropic.com/v1/messages",
                  {"x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01"},
                  {"model": model, "max_tokens": 800, "system": system, "messages": [{"role": "user", "content": content}]})
        return "".join(c.get("text", "") for c in r["content"]), r.get("usage", {})
    if fam in ("openai", "xai"):
        url = "https://api.openai.com/v1/chat/completions" if fam == "openai" else "https://api.x.ai/v1/chat/completions"
        key = os.environ[VENDOR[fam]]
        content = [{"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + _b64(i)}} for i in images]
        content.append({"type": "text", "text": text})
        r = _post(url, {"authorization": f"Bearer {key}"},
                  {"model": model, "messages": [{"role": "system", "content": system}, {"role": "user", "content": content}]})
        return r["choices"][0]["message"]["content"], r.get("usage", {})
    if fam == "google":
        parts = [{"inline_data": {"mime_type": "image/jpeg", "data": _b64(i)}} for i in images] + [{"text": text}]
        r = _post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                  {"x-goog-api-key": os.environ["GEMINI_API_KEY"]},
                  {"systemInstruction": {"parts": [{"text": system}]}, "contents": [{"role": "user", "parts": parts}]})
        return "".join(p.get("text", "") for p in r["candidates"][0]["content"]["parts"]), r.get("usageMetadata", {})
    raise SystemExit(f"no API route for model family {fam}")


def _json(text):
    text = text.strip()
    if "{" in text:
        text = text[text.index("{"): text.rindex("}") + 1]
    return json.loads(text)


def play_session(session, model, brief, max_steps=25):
    """Drive a players.Session with an API model. Returns the record."""
    controls = "\n".join(f"- {c}" for c in brief.controls)
    obs = session.begin()
    history = []
    gave_up = None
    for _ in range(max_steps):
        prompt = (f"Game: {brief.title}\n{brief.text}\nControls:\n{controls}\n\n"
                  f"Game time {obs['t_s']} s. You are at {obs.get('you')}. Since your last move: {', '.join(obs.get('happened', [])) or 'nothing reported'}.\n"
                  f"Your last moves: {history[-3:]}")
        text, _usage = chat(model, PLAYER_SYSTEM, prompt, [obs["screen"]] if obs.get("screen") else [])
        try:
            d = _json(text)
        except Exception:
            d = {"keys": [], "note": "could not decide"}
        if d.get("give_up"):
            gave_up = d["give_up"]
            break
        obs = session.act(d.get("keys", []), d.get("ms", 1000), d.get("note", ""), d.get("confused"))
        history.append(d.get("note", ""))
        if obs.get("done"):
            break
    final, _ = chat(model, "Reply with JSON only.", 'You just played the game. Reply {"rating": 1-5, "notes": "what it was like to play"}.')
    try:
        f = _json(final)
    except Exception:
        f = {"rating": None, "notes": final[:500]}
    return session.finish(model, f.get("notes", ""), f.get("rating"), gave_up)


def panel_item(model, instructions, item):
    shots = item["game_a"]["screenshots"] + item["game_b"]["screenshots"]
    text = (f"{instructions}\n## Brief\n{item['brief']}\n\n## Game A\n{item['game_a']['records']}\n\n## Game B\n{item['game_b']['records']}\n\n"
            f"The first {len(item['game_a']['screenshots'])} images are from Game A, the rest from Game B.\n"
            'Reply with JSON only: {"prefer": "A|B|same", "failures": "A|B|same", "reason": "..."}')
    out, usage = chat(model, "You compare two games from records of how they were played.", text, shots)
    v = _json(out)
    return {"item": item["item"], **v, "usage": usage}
