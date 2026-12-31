"""Blind pairwise model judging of recordings.

Every comparison gets the same instructions and the same four questions,
whatever skill is being tested, and both games get the same description:
telling a rater about a feature raises ratings even when the feature is absent
(Denisova and Cairns 2015; source canon C23). Each pair is judged twice with
the order swapped, in different sessions, so a position preference cancels.

The model judge filters and diagnoses. It decides nothing until its agreement
with human picks has been measured (see stats.agreement and the ship rule).
"""

import base64
import json
import os
import random
import shutil
import sys
import urllib.request
from pathlib import Path

from .util import opaque_id, read_json, write_json

DIMENSIONS = {
    "overall": "Which game would a player enjoy more?",
    "responsiveness": "Which game responds faster and more precisely to the player's key presses?",
    "clarity": "In which game is it easier to see what is happening: the player, the hazards, the points or progress, and what each event did?",
    "polish": "Which game looks more finished?",
}

INSTRUCTIONS = """# Judging pairs of game recordings

Each item is a pair of small games, Game A and Game B, built from the same request (the item's brief). You get one image per game. Both images have the same layout:

- Overview: 12 moments spread across about 40 seconds of play.
- Key presses: frames before and after single key presses, so you can see how each game responds.
- Around events: frames before and after an in-game event, such as the player being hit.

The bar under every frame shows which keys were held at that moment (highlighted) and the time. An automated player pressed the same keys at the same times in both games. It does not look at the screen, so do not judge how well it plays.

For each item, answer each question with A, B or same:

{questions}

Answer "same" only when you cannot see a difference. Judge only what the frames show; ignore text on screen that claims a feature. Judge every item on its own.
"""

OUTPUT_FORMAT = """Reply with JSON only:
{"overall": "A|B|same", "responsiveness": "A|B|same", "clarity": "A|B|same", "polish": "A|B|same", "reason": "one or two sentences"}"""


def questions_text():
    return "\n".join(f"{i + 1}. {k}: {q}" for i, (k, q) in enumerate(DIMENSIONS.items()))


def instructions():
    return INSTRUCTIONS.format(questions=questions_text())


# ---------- model families (pstack arena rule: judge never from the builder's vendor) ----------

VENDOR_PREFIXES = [
    ("claude", "anthropic"), ("gemini", "google"), ("gpt", "openai"), ("o1", "openai"), ("o3", "openai"),
    ("o4", "openai"), ("codex", "openai"), ("grok", "xai"), ("composer", "cursor"), ("llama", "meta"),
    ("mistral", "mistral"), ("qwen", "alibaba"), ("deepseek", "deepseek"),
]


def model_family(slug: str | None) -> str:
    if not slug:
        return "unknown"
    s = slug.lower()
    if s.startswith("cursor-"):
        s = s[len("cursor-"):]
    for prefix, vendor in sorted(VENDOR_PREFIXES, key=lambda p: -len(p[0])):
        if s.startswith(prefix):
            return vendor
    return s.split("-")[0]


def check_families(builder_model, judge_model):
    b, j = model_family(builder_model), model_family(judge_model)
    if b == j:
        raise SystemExit(f"judge model {judge_model} is from the builder's family ({b}); pick another vendor")
    return b, j


# ---------- packets and sessions ----------

def prepare(comparisons, sheet_of, brief_of, out_dir, n_sessions=4, seed=0, sessions_root=None):
    """comparisons: list of {"id", "x", "y"} where x and y are play ids.
    Writes blind sessions under sessions_root (default out_dir/sessions), for
    example a folder judge agents on other machines can read. The key that
    unblinds them always stays in out_dir/key.json."""
    out_dir = Path(out_dir)
    sroot = Path(sessions_root) if sessions_root else out_dir / "sessions"
    if sroot.exists():
        shutil.rmtree(sroot)
    rng = random.Random(seed)
    items = []
    for c in comparisons:
        for order in ("xy", "yx"):
            jid = opaque_id(8)
            a, b = (c["x"], c["y"]) if order == "xy" else (c["y"], c["x"])
            items.append({"item": jid, "comparison": c["id"], "order": order, "a": a, "b": b})
    # Orders of one comparison go to different sessions.
    rng.shuffle(items)
    sessions = [[] for _ in range(n_sessions)]
    placed = {}
    for it in items:
        taken = placed.get(it["comparison"], set())
        choices = [i for i in range(n_sessions) if i not in taken] or list(range(n_sessions))
        sid = min(choices, key=lambda i: (len(sessions[i]), rng.random()))
        sessions[sid].append(it)
        placed.setdefault(it["comparison"], set()).add(sid)
    key = {}
    for si, sitems in enumerate(sessions):
        sdir = sroot / f"s{si + 1}"
        (sdir / "images").mkdir(parents=True, exist_ok=True)
        public = []
        for it in sitems:
            shutil.copy(sheet_of(it["a"]), sdir / "images" / f"{it['item']}-A.jpg")
            shutil.copy(sheet_of(it["b"]), sdir / "images" / f"{it['item']}-B.jpg")
            brief = brief_of(it["a"])
            public.append({
                "item": it["item"],
                "brief": brief.text,
                "controls": brief.controls,
                "game_a": str(sdir / "images" / f"{it['item']}-A.jpg"),
                "game_b": str(sdir / "images" / f"{it['item']}-B.jpg"),
            })
            key[it["item"]] = {**it, "session": f"s{si + 1}"}
        write_json(sdir / "items.json", public)
        (sdir / "INSTRUCTIONS.md").write_text(
            instructions()
            + "\n## How to work\n\nFor each entry in items.json, read its brief, then open both images. "
            + f"Write all answers to `{sdir / 'verdicts.json'}` as a JSON list of objects with the item id and the five fields:\n\n"
            + '[{"item": "<id>", "overall": "A|B|same", "responsiveness": "A|B|same", "clarity": "A|B|same", "polish": "A|B|same", "reason": "..."}]\n'
        )
    out_dir.mkdir(parents=True, exist_ok=True)
    write_json(out_dir / "key.json", key)
    write_json(out_dir / "sessions_root.json", {"path": str(sroot)})
    return [str(sroot / f"s{i + 1}") for i in range(n_sessions)]


def normalize(v):
    """"A", "B" or "same". Anything else is None and is never scored, so a
    malformed or missing answer can't count as a tie."""
    if not isinstance(v, str):
        return None
    v = v.strip().lower()
    if v in ("a", "game a"):
        return "A"
    if v in ("b", "game b"):
        return "B"
    if v == "same":
        return "same"
    return None


def collect(out_dir):
    """Map blind verdicts back to comparisons. Returns a list of judgments."""
    out_dir = Path(out_dir)
    key = read_json(out_dir / "key.json")
    sroot = Path(read_json(out_dir / "sessions_root.json")["path"]) if (out_dir / "sessions_root.json").exists() else out_dir / "sessions"
    judgments = []
    missing = []
    for sdir in sorted(sroot.glob("s*")):
        vpath = sdir / "verdicts.json"
        if not vpath.exists():
            missing.append(sdir.name)
            continue
        for v in read_json(vpath):
            k = key.get(v.get("item"))
            if not k:
                continue
            judgments.append({**k, **{d: normalize(v.get(d)) for d in DIMENSIONS}, "reason": v.get("reason", "")})
    for d in (out_dir / "api").glob("*.json") if (out_dir / "api").exists() else []:
        v = read_json(d)
        k = key.get(v.get("item"))
        if k:
            judgments.append({**k, **{dd: normalize(v.get(dd)) for dd in DIMENSIONS}, "reason": v.get("reason", "")})
    invalid = [f"{j['item']} {d}" for j in judgments for d in DIMENSIONS if j[d] is None]
    if invalid:
        print(f"WARNING: {len(invalid)} answers were not A, B or same and are not scored: {', '.join(invalid)}",
              file=sys.stderr)
    write_json(out_dir / "judgments.json", judgments)
    return judgments, missing


def x_scores(judgments, dimension):
    """Per comparison: x's score in [0, 1], the mean of its two orders (an order
    flip is a tie). A comparison without a valid answer in both orders has no
    score: one order alone carries the position preference the pairing cancels."""
    by = {}
    for j in judgments:
        v = j.get(dimension)
        if v not in ("A", "B", "same"):
            continue
        s = 0.5 if v == "same" else float((v == "A") == (j["order"] == "xy"))
        by.setdefault(j["comparison"], {}).setdefault(j["order"], []).append(s)
    return {c: (sum(o["xy"]) / len(o["xy"]) + sum(o["yx"]) / len(o["yx"])) / 2
            for c, o in by.items() if o.get("xy") and o.get("yx")}


def position_bias(judgments):
    picks = [j["overall"] for j in judgments if j["overall"] in ("A", "B")]
    return (sum(p == "A" for p in picks) / len(picks), len(picks)) if picks else (None, 0)


# ---------- API backends (need keys; unverified until a key is added) ----------

def _img_b64(path):
    return base64.b64encode(Path(path).read_bytes()).decode()


def _post(url, headers, body, timeout=180):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"content-type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def _parse_json(text):
    text = text.strip()
    if "{" in text:
        text = text[text.index("{"): text.rindex("}") + 1]
    return json.loads(text)


def item_prompt(item):
    controls = "\n".join(f"- {c}" for c in item["controls"])
    return f"{instructions()}\n## Brief\n\n{item['brief']}\n\nControls:\n{controls}\n\nThe first image is Game A and the second is Game B.\n\n{OUTPUT_FORMAT}"


def call_api(backend, model, item):
    a, b = item["game_a"], item["game_b"]
    prompt = item_prompt(item)
    if backend == "anthropic":
        key = os.environ["ANTHROPIC_API_KEY"]
        body = {
            "model": model, "max_tokens": 600,
            "messages": [{"role": "user", "content": [
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _img_b64(a)}},
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _img_b64(b)}},
                {"type": "text", "text": prompt}]}],
        }
        r = _post("https://api.anthropic.com/v1/messages", {"x-api-key": key, "anthropic-version": "2023-06-01"}, body)
        text = "".join(c.get("text", "") for c in r["content"])
        usage = {"input_tokens": r["usage"]["input_tokens"], "output_tokens": r["usage"]["output_tokens"]}
    elif backend in ("openai", "xai"):
        key = os.environ["OPENAI_API_KEY" if backend == "openai" else "XAI_API_KEY"]
        url = "https://api.openai.com/v1/chat/completions" if backend == "openai" else "https://api.x.ai/v1/chat/completions"
        body = {
            "model": model,
            "messages": [{"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + _img_b64(a)}},
                {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + _img_b64(b)}},
                {"type": "text", "text": prompt}]}],
        }
        r = _post(url, {"authorization": f"Bearer {key}"}, body)
        text = r["choices"][0]["message"]["content"]
        u = r.get("usage", {})
        usage = {"input_tokens": u.get("prompt_tokens"), "output_tokens": u.get("completion_tokens")}
    elif backend == "gemini":
        key = os.environ["GEMINI_API_KEY"]
        body = {"contents": [{"role": "user", "parts": [
            {"inline_data": {"mime_type": "image/jpeg", "data": _img_b64(a)}},
            {"inline_data": {"mime_type": "image/jpeg", "data": _img_b64(b)}},
            {"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}}
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        r = _post(url, {"x-goog-api-key": key}, body)
        text = "".join(p.get("text", "") for p in r["candidates"][0]["content"]["parts"])
        u = r.get("usageMetadata", {})
        usage = {"input_tokens": u.get("promptTokenCount"), "output_tokens": u.get("candidatesTokenCount")}
    else:
        raise SystemExit(f"unknown judge backend {backend}")
    v = _parse_json(text)
    return {"item": item["item"], **v, "usage": usage, "model": model, "backend": backend}


def run_api(out_dir, backend, model):
    out_dir = Path(out_dir)
    (out_dir / "api").mkdir(exist_ok=True)
    sroot = Path(read_json(out_dir / "sessions_root.json")["path"]) if (out_dir / "sessions_root.json").exists() else out_dir / "sessions"
    for sdir in sorted(sroot.glob("s*")):
        for item in read_json(sdir / "items.json"):
            dest = out_dir / "api" / f"{item['item']}.json"
            if dest.exists():
                continue
            write_json(dest, call_api(backend, model, item))
