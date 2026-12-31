"""Frame strips around one event, for blind labelling and for label-based checks.

A strip shows the frames on screen from 0.2 s before to 0.7 s after the first
qualifying event (a death or hit with no scripted restart in the next second),
in two rows of four, with only the time offsets written on it. Strips carry
fresh random ids; the key that maps them back to builds stays with the
orchestrator and never goes to labellers.
"""

import json
import random
import secrets
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from . import media
from .util import read_json, read_jsonl, write_json

OFFSETS_MS = (-200, -100, 0, 100, 200, 300, 500, 700)
FRAME_W, FRAME_H, LABEL_H, COLS = 480, 270, 26, 4


def pick_event(play_dir, events, quiet_after_ms=1000):
    play_dir = Path(play_dir)
    compiled = read_json(play_dir / "compiled_plan.json")
    restarts = [e["t"] for e in compiled["events"] if e.get("src") == "restart" and e["down"]]
    meta = media.frames_meta(play_dir)
    if not meta:
        return None
    last = meta[-1]["t"]
    for e in read_jsonl(play_dir / "events.jsonl"):
        if e["k"] != "tel":
            continue
        try:
            d = json.loads(e["raw"])
        except (json.JSONDecodeError, TypeError):
            continue
        name = d.get("e", d.get("event", d.get("type"))) if isinstance(d, dict) else None
        if name not in events:
            continue
        t0 = e["t"]
        if t0 + OFFSETS_MS[-1] > last or any(t0 - 200 <= r <= t0 + quiet_after_ms for r in restarts):
            continue
        return {"event": name, "t": t0}
    return None


def make_strip(play_dir, t0, out_path):
    play_dir = Path(play_dir)
    meta = media.frames_meta(play_dir)
    rows = (len(OFFSETS_MS) + COLS - 1) // COLS
    sheet = Image.new("RGB", (COLS * FRAME_W, rows * (FRAME_H + LABEL_H)), (20, 20, 20))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("DejaVuSans-Bold.ttf", 18)
    except OSError:
        font = ImageFont.load_default()
    for k, off in enumerate(OFFSETS_MS):
        f = media.frame_at(meta, t0 + off)
        x, y = (k % COLS) * FRAME_W, (k // COLS) * (FRAME_H + LABEL_H)
        label = "0 s (the event)" if off == 0 else f"{off / 1000:+.1f} s"
        draw.text((x + 8, y + 3), label, fill=(240, 240, 240), font=font)
        with Image.open(play_dir / "frames" / f["file"]) as im:
            sheet.paste(im.convert("RGB").resize((FRAME_W, FRAME_H), Image.BILINEAR), (x, y + LABEL_H))
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, quality=82)


def make_label_set(items, out_dir, key_path, seed):
    """items: [{"job", "play_dir", "events"}]. Writes strips/<id>.jpg under
    out_dir and the id-to-job key at key_path (keep it out of out_dir)."""
    out_dir = Path(out_dir)
    rng = random.Random(seed)
    items = list(items)
    rng.shuffle(items)
    key, unmeasured = {}, []
    for it in items:
        ev = pick_event(it["play_dir"], it["events"])
        if ev is None:
            unmeasured.append(it["job"])
            continue
        sid = secrets.token_hex(4)
        make_strip(it["play_dir"], ev["t"], out_dir / "strips" / f"{sid}.jpg")
        key[sid] = {"job": it["job"], **ev}
    write_json(key_path, {"strips": key, "unmeasured": unmeasured, "order": list(key)})
    return key, unmeasured
