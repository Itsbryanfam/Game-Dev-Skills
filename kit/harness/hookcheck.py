"""The position hook checked against the video.

Input latency is read from window.getPlayer() (the position hook), not from
what is drawn. A build whose hook reports motion the screen shows later, or
not at all, would get a latency no player sees. For every key press the
latency metric uses, this finds the first captured frame in which the patch
of screen around the hook's position has visibly shifted in the pressed
direction, and compares that time with the hook's onset.

A build agrees when the video shows the motion on at least BUILD_SHARE of
its measured presses, never runs ahead of the hook on more than the rest, and
on its median press trails the moment the hook has moved VIDEO_PX (the least
shift the video can see; a ship that starts slowly takes a frame or two to
cover it) by no more than one frame interval plus TOLERANCE_MS of capture
jitter. Ship rule (target_check): latency can decide a skill only once the
hook agrees with the video on at least agreement_min of the builds checked.
Game coordinates are read as screen pixels: the brief asks for a game that
fits a 960x540 window, which every build so far draws 1:1.
"""

from pathlib import Path

import numpy as np
from PIL import Image

from . import media, metrics
from .util import read_json, write_json

TOLERANCE_MS = 20.0
VIDEO_PX = 2.0
BUILD_SHARE = 0.75
MIN_PRESSES = 2
HALF_W, HALF_H = 60, 36
MAX_SHIFT = 24
WINDOW_MS = 1500


def _gray(path):
    return np.asarray(Image.open(path).convert("L"), dtype=np.float32)


def _moved(f0, f1, cx, cy, dx, dy):
    """Shift (in pixels, along the pressed axis) that best maps the patch
    around (cx, cy) in f0 onto f1; 0 when nothing moved."""
    h, w = f0.shape
    x0, x1 = max(0, cx - HALF_W), min(w, cx + HALF_W)
    y0, y1 = max(0, cy - HALF_H), min(h, cy + HALF_H)
    patch = f0[y0:y1, x0:x1]
    if patch.size == 0 or patch.std() < 2.0:
        return 0
    best, best_err = 0, None
    for s in range(-MAX_SHIFT, MAX_SHIFT + 1):
        sx, sy = s * (dx != 0), s * (dy != 0)
        a0, a1, b0, b1 = x0 + sx, x1 + sx, y0 + sy, y1 + sy
        if a0 < 0 or b0 < 0 or a1 > w or b1 > h:
            continue
        err = float(np.abs(f1[b0:b1, a0:a1] - patch).mean())
        if best_err is None or err < best_err - 1e-6:
            best, best_err = s, err
    if best == 0:
        return 0
    still = float(np.abs(f1[y0:y1, x0:x1] - patch).mean())
    return best if best_err < 0.8 * still else 0


def press_onsets(play_dir, brief, compiled):
    play_dir = Path(play_dir)
    events, tel = metrics.load_capture(play_dir)
    meta = media.frames_meta(play_dir)
    cfg = next((c for c in (brief.metrics or {}).values() if c.get("fn") == "latency"), None)
    if not meta or cfg is None:
        return []
    pos = metrics._series(events, "pos")
    out = []
    for p in metrics.press_latencies(events, tel, cfg["keys"], compiled["duration_ms"]):
        if p["latency_ms"] is None:
            continue
        t = p["t"]
        dx, dy = cfg["keys"][p["code"]]
        p0 = metrics._pos_at(pos, t)
        before = [f for f in meta if f["t"] <= t]
        if p0 is None or not before:
            continue
        f0 = _gray(play_dir / "frames" / before[-1]["file"])
        video = None
        for f in meta:
            if f["t"] <= t or f["t"] > t + WINDOW_MS:
                continue
            s = _moved(f0, _gray(play_dir / "frames" / f["file"]), int(round(p0["x"])), int(round(p0["y"])), dx, dy)
            if s * (dx + dy) > 0:
                video = f["t"] - t
                break
        after = [q for q in pos if t < q["t"] <= t + WINDOW_MS]
        seen = next((q["t"] - t for q in after if (q["x"] - p0["x"]) * dx + (q["y"] - p0["y"]) * dy >= VIDEO_PX), None)
        out.append({"t": t, "code": p["code"], "hook_ms": p["latency_ms"], "hook_visible_ms": seen, "video_ms": video})
    return out


def build_result(onsets, frame_ms):
    measured = [o for o in onsets if o["video_ms"] is not None]
    if len(onsets) < MIN_PRESSES:
        return {"presses": len(onsets), "agrees": None, "why": "too few presses to compare"}
    lags = [o["video_ms"] - (o.get("hook_visible_ms") or o["hook_ms"]) for o in measured]
    ahead = sum(1 for o in measured if o["video_ms"] < o["hook_ms"] - TOLERANCE_MS)
    seen = len(measured) / len(onsets)
    median_lag = float(np.median(lags)) if lags else None
    agrees = (seen >= BUILD_SHARE and ahead <= (1 - BUILD_SHARE) * len(onsets)
              and median_lag is not None and median_lag <= frame_ms + TOLERANCE_MS)
    return {"presses": len(onsets), "seen_on_video": len(measured), "screen_ahead_of_hook": ahead,
            "median_lag_ms": median_lag, "agrees": agrees}


def check_plays(exp, jobs=None):
    """Compare hook and video for every played build; writes hook-validation.json."""
    res = {}
    for j in exp.jobs():
        if jobs is not None and j["id"] not in jobs:
            continue
        pd = exp.out / "plays" / j["id"]
        if not (pd / "compiled_plan.json").exists():
            continue
        meta = media.frames_meta(pd)
        frame_ms = float(np.median(np.diff([f["t"] for f in meta]))) if len(meta) > 2 else 33.3
        onsets = press_onsets(pd, exp.cell(j)["brief_obj"], read_json(pd / "compiled_plan.json"))
        res[j["id"]] = {"arm": j["arm"], "frame_ms": frame_ms, **build_result(onsets, frame_ms), "onsets": onsets}
    out = {"builds": res, **_summary(res)}
    write_json(exp.out / "analysis" / "hook-validation.json", out)
    return out


def _summary(res):
    judged = [r for r in res.values() if r.get("agrees") is not None]
    return {"judged": len(judged), "agreeing": sum(r["agrees"] for r in judged),
            "agreement": (sum(r["agrees"] for r in judged) / len(judged)) if judged else None}


def summarize(path):
    d = read_json(path)
    return {**_summary(d["builds"]), "builds": len(d["builds"])}
