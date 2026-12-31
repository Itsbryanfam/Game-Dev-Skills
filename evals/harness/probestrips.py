"""Strips for the probes' blind labels (checks/kept-running and
checks/input-after-moment), cut and marked from the input plan alone.

Each strip shows a probe's moment as the plan made it: which key was held and
when focus left and came back, when each key went down, which button a click
found. Nothing on it comes from the game's own hooks (state, position or
telemetry), so a hook that misreports a moment can't agree with itself
through the labels. Strips carry fresh random ids; the key that maps them back
to builds stays with the orchestrator.
"""

import random
import secrets
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from . import media
from .metrics import away_spans
from .util import read_json, read_jsonl, write_json

KEY_NAMES = {"ArrowLeft": "Left arrow", "ArrowRight": "Right arrow", "ArrowUp": "Up arrow", "ArrowDown": "Down arrow",
             "Space": "Space", "Enter": "Enter", "Escape": "Esc"}


def key_name(code):
    return KEY_NAMES.get(code) or (code[3:] if code.startswith("Key") else code)


def _hold(compiled, tag):
    ev = [e for e in compiled["events"] if e.get("src") == tag and not e.get("repeat")]
    down = next((e for e in ev if e["down"]), None)
    up = next((e for e in ev if not e["down"]), None)
    return (down, up) if down and up else (None, None)


def _taps(compiled, tag):
    return [e for e in compiled["events"] if e.get("src") == tag and e["down"] and not e.get("repeat")]


def _clicks(compiled, tag, events):
    """Clicks the plan made with this tag, named by the button the adapter found."""
    found = [e for e in events if e["k"] == "click"]
    out = []
    for a in compiled.get("actions", []):
        if "click" not in a or a.get("src") != tag:
            continue
        c = next((e for e in found if abs(e["t"] - a["t"]) < 1), None)
        out.append((a["t"], (c or {}).get("label") if c and not c.get("missed") else None))
    return out


def frames(probe, compiled, events=()):
    """(title, [(t, label)]) for one probe on one build, or None when the plan
    has no such moment. `events` is read for click events only."""
    if probe in ("while_away", "stuck_key"):
        spans, (down, up) = away_spans(compiled), _hold(compiled, "away_hold")
        if not spans or down is None:
            return None
        a, b = spans[-1]
        title = f"{key_name(down['code'])} went down {(a - down['t']) / 1000:.1f} s before the player left and was let go while away"
        if probe == "while_away":
            return title, [(down["t"] - 100, "before the key"), (a - 50, "leaving")] + \
                [(a + s, f"away {s / 1000:.1f} s") for s in (500, 1500, 2500, 3500, 4500)] + [(b + 100, "back 0.1 s")]
        marks = [(b + 200, "back 0.2 s"), (b + 1000, "back 1 s"), (b + 1900, "back 1.9 s")]
        for e in _taps(compiled, "turn_after_return") + _taps(compiled, "resume"):
            marks.append((e["t"] + 300, f"0.3 s after {key_name(e['code'])}"))
        for t, label in _clicks(compiled, "resume", events):
            marks.append((t + 300, f"0.3 s after a click on {label}" if label else "no resume or continue button found"))
        end = compiled["duration_ms"]
        marks += [(end - 900, f"back {(end - 900 - b) / 1000:.1f} s"), (end - 100, f"back {(end - 100 - b) / 1000:.1f} s")]
        return title, sorted(marks)
    if probe in ("repeats_wait", "repeats_walk"):
        down, up = _hold(compiled, "wait_hold" if probe == "repeats_wait" else "walk_hold")
        if down is None:
            return None
        t0 = down["t"]
        title = f"{key_name(down['code'])} held from 0 s to {(up['t'] - t0) / 1000:.1f} s"
        marks = [(t0 - 200, "before the key")] + \
            [(t, f"{(t - t0) / 1000:.1f} s") for t in range(int(t0) + 500, int(up["t"]) + 1, 500)]
        return title, marks + [(up["t"] + 400, "0.4 s after it was let go")]
    if probe == "end_screen":
        mash = _taps(compiled, "mash")
        if not mash:
            return None
        t0, t1 = mash[0]["t"], mash[-1]["t"]
        key = key_name(mash[0]["code"])
        bursts = max(b["t"] - a["t"] for a, b in zip(mash, mash[1:])) > 500
        title = (f"{key} pressed about every {(mash[1]['t'] - t0) / 1000:.2f} s"
                 + (" in bursts with pauses" if bursts else "") + f", from 0 s to {(t1 - t0) / 1000:.1f} s")
        nxt = min((e["t"] for e in compiled["events"] if e["t"] > t1 and e["down"] and e.get("src") != "mash"),
                  default=t1 + 1000)
        pressing = lambda t: any(t - 600 < m["t"] <= t for m in mash)
        return title, [(t, f"{(t - t0) / 1000:.1f} s · {key if pressing(t) else 'no key'}")
                       for t in range(int(t0), int(min(t1 + 900, nxt - 100)) + 1, 600)]
    if probe == "hotkey":
        presses = _taps(compiled, "after_click")
        clicks = _clicks(compiled, "button", events)
        marks = []
        for k, (t, label) in enumerate(clicks):
            if label is None:
                continue
            until = clicks[k + 1][0] if k + 1 < len(clicks) else float("inf")
            marks += [(t - 100, f"before the click on {label}"), (t + 300, f"0.3 s after the click on {label}")]
            nxt = [p for p in presses if t < p["t"] < until][:3]
            marks += [(p["t"] + 250, f"0.25 s after {key_name(p['code'])}") for p in nxt]
        return ("Each on-screen button clicked, then the fire key", sorted(marks)) if marks else None
    raise ValueError(f"no strip for probe {probe!r}")


FRAME_W, FRAME_H, LABEL_H, TITLE_H = 400, 225, 24, 34


def make_strip(play_dir, title, marks, out_path, cols=4):
    """False when the capture ended before the strip's last mark. A browser's
    screencast sends a frame only when the picture changes, so a still game's
    last frame can be long before the capture's end, which the last event
    (an animation frame, an input, a state report) shows instead."""
    play_dir = Path(play_dir)
    meta = media.frames_meta(play_dir)
    events = read_jsonl(play_dir / "events.jsonl") if (play_dir / "events.jsonl").exists() else []
    end = max(([meta[-1]["t"]] if meta else []) + [e["t"] for e in events if e.get("t") is not None], default=None)
    if not meta or end is None or marks[-1][0] > end + 100:
        return False
    w, h = (FRAME_W, FRAME_H) if len(marks) <= 16 else (FRAME_W * 3 // 4, FRAME_H * 3 // 4)
    cols = cols if len(marks) <= 16 else 6
    rows = (len(marks) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * w, TITLE_H + rows * (h + LABEL_H)), (20, 20, 20))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("DejaVuSans-Bold.ttf", 16)
    except OSError:
        font = ImageFont.load_default()
    draw.text((8, 8), title, fill=(255, 220, 120), font=font)
    for k, (t, label) in enumerate(marks):
        f = media.frame_at(meta, t)
        x, y = (k % cols) * w, TITLE_H + (k // cols) * (h + LABEL_H)
        draw.text((x + 6, y + 3), label, fill=(240, 240, 240), font=font)
        with Image.open(play_dir / "frames" / f["file"]) as im:
            sheet.paste(im.convert("RGB").resize((w, h), Image.BILINEAR), (x, y + LABEL_H))
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, quality=82)
    return True


def make_label_set(items, probe, out_dir, key_path, seed):
    """items: [{"job", "play_dir"}]. Writes strips/<id>.jpg under out_dir and the
    id-to-job key at key_path (keep it out of out_dir)."""
    out_dir = Path(out_dir)
    items = list(items)
    random.Random(seed).shuffle(items)
    key, unmeasured = {}, []
    for it in items:
        play = Path(it["play_dir"])
        spec = frames(probe, read_json(play / "compiled_plan.json"), read_jsonl(play / "events.jsonl"))
        sid = secrets.token_hex(4)
        if spec is None or not make_strip(play, spec[0], spec[1], out_dir / "strips" / f"{sid}.jpg"):
            unmeasured.append(it["job"])
            continue
        key[sid] = {"job": it["job"], "probe": probe}
    write_json(key_path, {"strips": key, "unmeasured": unmeasured, "order": list(key)})
    return key, unmeasured
