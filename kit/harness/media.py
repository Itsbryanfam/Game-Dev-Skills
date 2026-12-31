"""Frames to evidence: 30 fps resampling, motion energy, video with an input bar,
and the contact sheet a model judge sees. Engine-neutral: works on the
normalized capture every adapter writes.
"""

import subprocess
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .inputplan import held_keys_at
from .util import read_jsonl

KEY_ORDER = ["ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight", "KeyA", "KeyW", "KeyS", "KeyD", "Space", "Enter", "KeyR", "Escape"]
KEY_GLYPH = {
    "ArrowLeft": "←", "ArrowRight": "→", "ArrowUp": "↑", "ArrowDown": "↓",
    "Space": "SPACE", "Enter": "ENTER", "Escape": "ESC",
}
KEY_SHORT = {"Space": "SPC", "Enter": "ENT", "Escape": "ESC"}
FONT_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/TTF/DejaVuSans.ttf",
]


@lru_cache(maxsize=16)
def font(size):
    for p in FONT_PATHS:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default(size=size)


def frames_meta(play_dir):
    meta = read_jsonl(Path(play_dir) / "frames.jsonl")
    return sorted(meta, key=lambda m: m["t"])


def frame_at(meta, t):
    """Latest frame at or before t (the frame on screen at time t)."""
    if not meta:
        return None
    lo, hi = 0, len(meta) - 1
    if t < meta[0]["t"]:
        return meta[0]
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if meta[mid]["t"] <= t:
            lo = mid
        else:
            hi = mid - 1
    return meta[lo]


def resample(meta, fps, t0, t1):
    out = []
    t = t0
    step = 1000.0 / fps
    while t <= t1:
        m = frame_at(meta, t)
        if m:
            out.append((round(t, 2), m["file"]))
        t += step
    return out


def _small_gray(path, size=(96, 54)):
    with Image.open(path) as im:
        return np.asarray(im.convert("L").resize(size, Image.BILINEAR), dtype=np.float32)


def motion_series(play_dir, duration_ms, fps=30):
    """Mean absolute frame-to-frame change (0-255 scale) on a 30 fps timeline."""
    play_dir = Path(play_dir)
    meta = frames_meta(play_dir)
    if len(meta) < 2:
        return []
    seq = resample(meta, fps, 0, duration_ms)
    cache = {}
    series = []
    prev = None
    for t, f in seq:
        if f not in cache:
            cache.clear() if len(cache) > 4 else None
            cache[f] = _small_gray(play_dir / "frames" / f)
        cur = cache[f]
        if prev is not None:
            series.append((t, float(np.mean(np.abs(cur - prev)))))
        prev = cur
    return series


def colorfulness(path):
    """Hasler and Suesstrunk (2003) colorfulness of one frame."""
    with Image.open(path) as im:
        a = np.asarray(im.convert("RGB").resize((160, 90)), dtype=np.float32)
    rg = a[..., 0] - a[..., 1]
    yb = 0.5 * (a[..., 0] + a[..., 1]) - a[..., 2]
    return float(np.sqrt(rg.std() ** 2 + yb.std() ** 2) + 0.3 * np.sqrt(rg.mean() ** 2 + yb.mean() ** 2))


def frame_std(path):
    with Image.open(path) as im:
        return float(np.asarray(im.convert("L").resize((160, 90)), dtype=np.float32).std())


def plan_keys(compiled):
    keys = {e["code"] for e in compiled["events"]}
    return [k for k in KEY_ORDER if k in keys] + sorted(k for k in keys if k not in KEY_ORDER)


def input_bar(width, held, keys, t_ms, height=34):
    bar = Image.new("RGB", (width, height), (24, 24, 28))
    d = ImageDraw.Draw(bar)
    compact = width < 330
    f = font(11 if compact else 14)
    pad = 8 if compact else 16
    x = 4 if compact else 8
    for k in keys:
        glyph = (KEY_SHORT.get(k) if compact else None) or KEY_GLYPH.get(k, k.replace("Key", "").replace("Digit", ""))
        label = glyph
        tw = int(d.textlength(label, font=f)) + pad
        on = k in held
        d.rounded_rectangle([x, 5, x + tw, height - 6], radius=5, fill=(250, 204, 21) if on else (55, 55, 62),
                            outline=(250, 204, 21) if on else (90, 90, 98))
        d.text((x + pad // 2, 9 if compact else 8), label, font=f, fill=(20, 20, 20) if on else (170, 170, 178))
        x += tw + (3 if compact else 6)
    stamp = f"{t_ms / 1000:6.2f}s"
    d.text((width - 8 - d.textlength(stamp, font=f), 8), stamp, font=f, fill=(200, 200, 208))
    return bar


def composed(play_dir, meta, inputs, keys, t, width):
    m = frame_at(meta, t)
    if m is None:
        img = Image.new("RGB", (width, int(width * 9 / 16)), (0, 0, 0))
    else:
        with Image.open(Path(play_dir) / "frames" / m["file"]) as im:
            img = im.convert("RGB")
            h = int(round(img.height * width / img.width))
            img = img.resize((width, h), Image.BILINEAR)
    bar = input_bar(width, held_keys_at(inputs, t), keys, t)
    out = Image.new("RGB", (width, img.height + bar.height))
    out.paste(img, (0, 0))
    out.paste(bar, (0, img.height))
    return out


def actual_inputs(events, compiled):
    ins = [{"t": e["t"], "code": e["code"], "down": e["down"]} for e in events if e["k"] == "input"]
    return sorted(ins, key=lambda e: e["t"]) if ins else compiled["events"]


def make_video(play_dir, events, compiled, out_path, fps=30, width=768):
    play_dir = Path(play_dir)
    meta = frames_meta(play_dir)
    if not meta:
        return None
    inputs = actual_inputs(events, compiled)
    keys = plan_keys(compiled)
    first = composed(play_dir, meta, inputs, keys, 0, width)
    w, h = first.size
    h -= h % 2
    cmd = [
        "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}",
        "-r", str(fps), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out_path),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    t = 0.0
    step = 1000.0 / fps
    while t <= compiled["duration_ms"]:
        img = composed(play_dir, meta, inputs, keys, t, width)
        if img.size != (w, h):
            img = img.resize((w, h))
        proc.stdin.write(img.tobytes())
        t += step
    proc.stdin.close()
    proc.wait()
    return out_path if proc.returncode == 0 else None


def _label(d, xy, text, size=16, fill=(230, 230, 235)):
    d.text(xy, text, font=font(size), fill=fill)


def blank_sheet(out_path, message, size=(1480, 400)):
    img = Image.new("RGB", size, (12, 12, 16))
    _label(ImageDraw.Draw(img), (20, 20), message, size=22)
    img.save(out_path, quality=82)
    return out_path


def make_sheet(play_dir, events, compiled, probe_presses, event_moments, out_path):
    """One image per recording: an overview grid, responses to isolated key
    presses, and the moments around game events. Nothing on it names the arm."""
    play_dir = Path(play_dir)
    meta = frames_meta(play_dir)
    inputs = actual_inputs(events, compiled)
    keys = plan_keys(compiled)
    dur = compiled["duration_ms"]
    pad = 10
    ov_w, cols = 360, 4
    sheet_w = pad + cols * (ov_w + pad)
    blocks = []

    ov_times = [dur * (i + 0.5) / 12 for i in range(12)]
    ov = [composed(play_dir, meta, inputs, keys, t, ov_w) for t in ov_times]
    blocks.append(("Overview: 12 moments across the recording (time at right of each key bar)", ov, cols, ov_w))

    offs = [-100, 0, 100, 200, 400, 700]
    rw = (sheet_w - pad) // len(offs) - pad
    for i, (t, code) in enumerate(probe_presses[:3]):
        row = [composed(play_dir, meta, inputs, keys, t + o, rw) for o in offs]
        glyph = KEY_GLYPH.get(code, code)
        blocks.append((f"Key press {i + 1}: {glyph} pressed at {t / 1000:.2f}s; frames at -0.1, 0, +0.1, +0.2, +0.4, +0.7 s", row, len(offs), rw))

    eoffs = [-300, 0, 150, 300, 600, 1000]
    for name, t in event_moments[:2]:
        row = [composed(play_dir, meta, inputs, keys, t + o, rw) for o in eoffs]
        blocks.append((f"Around a '{name}' event at {t / 1000:.2f}s; frames at -0.3, 0, +0.15, +0.3, +0.6, +1.0 s", row, len(eoffs), rw))

    height = pad
    for title, imgs, c, w in blocks:
        rows = (len(imgs) + c - 1) // c
        height += 28 + rows * (imgs[0].height + pad)
    sheet = Image.new("RGB", (sheet_w, height), (12, 12, 16))
    d = ImageDraw.Draw(sheet)
    y = pad
    for title, imgs, c, w in blocks:
        _label(d, (pad, y + 4), title)
        y += 28
        for i, im in enumerate(imgs):
            r, k = divmod(i, c)
            sheet.paste(im, (pad + k * (w + pad), y + r * (im.height + pad)))
        rows = (len(imgs) + c - 1) // c
        y += rows * (imgs[0].height + pad)
    sheet.save(out_path, quality=82)
    return out_path
