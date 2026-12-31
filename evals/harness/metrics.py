"""Automated-play metrics, computed from the normalized capture.

Common metrics apply to every brief. Brief metrics are declared in brief.yaml
by function name (see FUNCS) so that new briefs need no code.
"""

import json
import math
from pathlib import Path

import numpy as np

from . import media
from .util import read_json, read_jsonl, write_json

REST_MS = 150
# The first displacement counts as the response: with a 2 px bar, ordinary run
# acceleration read as delay (a 0.5 s ramp to 300 px/s needs about 82 ms to
# cover 2 px). Ramp time is reported separately (input_ramp_ms).
RESPONSE_PX = 0.5
RESPONSE_WINDOW_MS = 1500


def load_capture(play_dir):
    play_dir = Path(play_dir)
    events = read_jsonl(play_dir / "events.jsonl")
    tel = []
    for e in events:
        if e["k"] != "tel":
            continue
        try:
            d = json.loads(e["raw"])
        except (json.JSONDecodeError, TypeError):
            continue
        if not isinstance(d, dict):
            continue
        name = d.get("e", d.get("event", d.get("type")))
        if name is None:
            continue
        # A game's own fields must not replace the capture's: a payload "t"
        # once overwrote the capture time and silently dropped pairs.
        payload = {k: v for k, v in d.items() if k not in ("e", "t")}
        if "t" in d:
            payload["game_t"] = d["t"]
        tel.append({**payload, "e": str(name), "t": e["t"]})
    return events, tel


def _series(events, kind):
    return [e for e in events if e["k"] == kind and e.get("t") is not None]


def _pos_at(pos, t):
    best = None
    for p in pos:
        if p["t"] <= t:
            best = p
        else:
            break
    return best


def playing_windows(tel, duration):
    """Spans between a start event and the next game_over/goal/start."""
    spans = []
    cur = None
    for ev in tel:
        if ev["e"] == "start":
            if cur is not None:
                spans.append((cur, ev["t"]))
            cur = ev["t"]
        elif ev["e"] in ("game_over", "goal", "win") and cur is not None:
            spans.append((cur, ev["t"]))
            cur = None
    if cur is not None:
        spans.append((cur, duration))
    return spans


def press_latencies(events, tel, keys, duration):
    pos = _series(events, "pos")
    ins = _series(events, "input")
    spans = playing_windows(tel, duration)
    held = set()
    out = []
    for ev in ins:
        code = ev["code"]
        if not ev["down"]:
            held.discard(code)
            continue
        was_held = code in held
        held.add(code)
        if code not in keys or was_held:
            continue
        t = ev["t"]
        if not any(a <= t < b for a, b in spans):
            continue
        dx, dy = keys[code]
        p0 = _pos_at(pos, t)
        if p0 is None:
            continue
        prior = [p for p in pos if t - REST_MS <= p["t"] <= t]
        if len(prior) < 2:
            continue
        axis_moves = [abs((p["x"] - p0["x"]) * (dx != 0)) + abs((p["y"] - p0["y"]) * (dy != 0)) for p in prior]
        if max(axis_moves) > RESPONSE_PX:
            continue
        lat, first = None, None
        after = [p for p in pos if t < p["t"] <= t + RESPONSE_WINDOW_MS]
        for p in after:
            if (p["x"] - p0["x"]) * dx + (p["y"] - p0["y"]) * dy >= RESPONSE_PX:
                lat, first = p["t"] - t, p
                break
        out.append({"t": t, "code": code, "latency_ms": lat, "ramp_ms": _ramp_ms(after, first, dx, dy, ins, code)})
    return out


def _ramp_ms(after, first, dx, dy, ins, code):
    """Time from the first movement until speed along the pressed direction
    first reaches 90% of its top speed while the key stays held. Ordinary run
    acceleration shows up here rather than as delay."""
    if first is None:
        return None
    release = next((e["t"] for e in ins if e["code"] == code and not e["down"] and e["t"] > first["t"]), math.inf)
    pts = [p for p in after if first["t"] <= p["t"] <= release]
    speeds = []
    for a, b in zip(pts, pts[1:]):
        dt = b["t"] - a["t"]
        if dt > 0:
            speeds.append((b["t"], ((b["x"] - a["x"]) * dx + (b["y"] - a["y"]) * dy) / dt))
    if len(speeds) < 3:
        return None
    top = max(v for _, v in speeds)
    if top <= 0:
        return None
    return next(t for t, v in speeds if v >= 0.9 * top) - first["t"]


def fn_latency(ctx, cfg):
    ls = [p["latency_ms"] for p in press_latencies(ctx["events"], ctx["tel"], cfg["keys"], ctx["duration"]) if p["latency_ms"] is not None]
    return float(np.median(ls)) if ls else None


def fn_ramp(ctx, cfg):
    rs = [p["ramp_ms"] for p in press_latencies(ctx["events"], ctx["tel"], cfg["keys"], ctx["duration"]) if p.get("ramp_ms") is not None]
    return float(np.median(rs)) if rs else None


def fn_response_rate(ctx, cfg):
    ps = press_latencies(ctx["events"], ctx["tel"], cfg["keys"], ctx["duration"])
    if not ps:
        return None
    return sum(p["latency_ms"] is not None for p in ps) / len(ps)


def fn_survival(ctx, cfg):
    tel, duration = ctx["tel"], ctx["duration"]
    cuts = sorted(e["t"] for e in ctx["compiled"]["events"] if e.get("src") == cfg.get("cut_tag") and e["down"])
    lives = []
    starts = [e["t"] for e in tel if e["e"] == cfg["start"]]
    ends = [e["t"] for e in tel if e["e"] == cfg["end"]]
    for s in starts:
        nxt_end = min([t for t in ends if t > s], default=math.inf)
        nxt_cut = min([t for t in cuts if t > s], default=math.inf)
        nxt_start = min([t for t in starts if t > s], default=math.inf)
        stop = min(nxt_end, nxt_cut, nxt_start, duration)
        lives.append((stop - s) / 1000.0)
    return float(np.mean(lives)) if lives else None


def fn_restart_ok(ctx, cfg):
    presses = [e["t"] for e in ctx["compiled"]["events"] if e.get("src") == cfg["tag"] and e["down"]]
    if not presses:
        return None
    hits = 0
    for t in presses:
        if any(t <= e["t"] <= t + cfg.get("within_ms", 1500) and e["e"] == cfg["event"] for e in ctx["tel"]):
            hits += 1
    return hits / len(presses)


def fn_max_field(ctx, cfg):
    vals = []
    for e in ctx["tel"]:
        if e["e"] == cfg["event"]:
            try:
                vals.append(float(e.get(cfg["field"])))
            except (TypeError, ValueError):
                pass
    return max(vals) if vals else None


def fn_count(ctx, cfg):
    return sum(1 for e in ctx["tel"] if e["e"] == cfg["event"])


def fn_seen(ctx, cfg):
    return 1.0 if any(e["e"] == cfg["event"] for e in ctx["tel"]) else 0.0


def fn_progress(ctx, cfg):
    pos = [p for p in _series(ctx["events"], "pos") if cfg["from"] <= p["t"] <= cfg["to"]]
    if len(pos) < 2:
        return None
    axis = cfg.get("axis", "x")
    start = pos[0][axis]
    return (max(p[axis] for p in pos) - start) / float(ctx["viewport"][0])


def fn_event_motion(ctx, cfg):
    series = ctx["motion"]
    if not series:
        return None
    ts = np.array([t for t, _ in series])
    vs = np.array([v for _, v in series])
    w = cfg.get("window_ms", 600)
    ratios = []
    for e in [e for e in ctx["tel"] if e["e"] in cfg["events"]][:20]:
        before = vs[(ts > e["t"] - w) & (ts <= e["t"])]
        after = vs[(ts > e["t"]) & (ts <= e["t"] + w)]
        if len(before) and len(after):
            ratios.append(min(20.0, (after.mean() + 0.05) / (before.mean() + 0.05)))
    return float(np.mean(ratios)) if ratios else None


FUNCS = {
    "latency": fn_latency,
    "response_rate": fn_response_rate,
    "survival": fn_survival,
    "restart_ok": fn_restart_ok,
    "max_field": fn_max_field,
    "count": fn_count,
    "seen": fn_seen,
    "progress": fn_progress,
    "event_motion": fn_event_motion,
}


def compute(play_dir, brief, compiled):
    play_dir = Path(play_dir)
    play = read_json(play_dir / "play.json") if (play_dir / "play.json").exists() else {}
    events, tel = load_capture(play_dir)
    duration = compiled["duration_ms"]
    meta = media.frames_meta(play_dir)
    motion = media.motion_series(play_dir, duration) if meta else []

    m = {}
    late = [f for f in meta if f["t"] >= 2000]
    sample = late[:: max(1, len(late) // 8)][:8]
    stds = [media.frame_std(play_dir / "frames" / f["file"]) for f in sample]
    nonblank = bool(stds) and float(np.median(stds)) > 3.0
    m["launch_ok"] = 1.0 if (play.get("load_ok") and len(meta) >= 10 and nonblank) else 0.0
    errs = {(e.get("text") or "")[:160] for e in events if e["k"] == "error"}
    m["runtime_errors"] = float(len(errs))
    pos = _series(events, "pos")
    m["hooks_ok"] = 1.0 if (pos and any(e["e"] == "start" for e in tel)) else 0.0
    # Frame-time tail (source canon C19.1): the 99th percentile for consistency,
    # plus the worst frame and time spent beyond 50 ms, because the 99th
    # percentile ignores the rarest hitches. Browser frames are real time; Godot
    # frames use the wall clock of movie-maker mode paced to real time.
    fr = [e for e in events if e["k"] == "frame" and 0 <= e["t"] <= duration]
    stamps = [e["wall"] for e in fr if e.get("wall") is not None] if play.get("adapter") == "godot" else [e["t"] for e in fr]
    if len(stamps) > 10:
        dts = np.diff(np.array(stamps, dtype=float))
        dts = dts[dts > 0]
        m["frame_time_p99_ms"] = float(np.percentile(dts, 99))
        m["frame_time_max_ms"] = float(dts.max())
        m["time_beyond_50ms_ms"] = float(np.clip(dts - 50.0, 0, None).sum())
        if play.get("adapter") == "browser":
            m["fps_mean"] = float(1000.0 / dts.mean())
    costs = np.array([e["ms"] for e in events if e["k"] == "cost" and 0 <= e["t"] <= duration], dtype=float)
    m["frame_cost_p99_ms"] = float(np.percentile(costs, 99)) if len(costs) else None
    m["frame_cost_max_ms"] = float(costs.max()) if len(costs) else None
    cf = [media.colorfulness(play_dir / "frames" / f["file"]) for f in sample]
    m["colorfulness"] = float(np.mean(cf)) if cf else None
    m["motion_mean"] = float(np.mean([v for _, v in motion])) if motion else None

    ctx = {"events": events, "tel": tel, "duration": duration, "compiled": compiled, "motion": motion, "viewport": brief.viewport}
    for name, cfg in (brief.metrics or {}).items():
        fn = FUNCS[cfg["fn"]]
        try:
            v = fn(ctx, cfg)
        except Exception as ex:  # a broken build must not stop the batch
            v = None
            m.setdefault("_metric_errors", {})[name] = str(ex)[:200]
        m[name] = None if v is None else float(v)
        if cfg["fn"] == "latency" and name == "input_latency_ms":
            r = fn_ramp(ctx, cfg)
            m["input_ramp_ms"] = None if r is None else float(r)
    write_json(play_dir / "metrics.json", m)
    return m


def sheet_moments(play_dir, brief, compiled):
    """Key presses and event moments shown to the judge."""
    events, tel = load_capture(play_dir)
    probes = [(e["t"], e["code"]) for e in compiled["events"] if e.get("src") == "probe" and e["down"]]
    wanted = []
    for cfg in (brief.metrics or {}).values():
        if cfg["fn"] == "event_motion":
            wanted += cfg["events"]
    moments = []
    for name in wanted:
        hit = next((e for e in tel if e["e"] == name), None)
        if hit:
            moments.append((name, hit["t"]))
    if not moments:
        restarts = [e["t"] for e in compiled["events"] if e.get("src") == "restart" and e["down"]]
        moments = [("restart key", t) for t in restarts[:1]]
    moments.sort(key=lambda m: m[1])
    deduped = []
    for name, t in moments:
        if not deduped or t - deduped[-1][1] > 500:
            deduped.append((name, t))
    if len(deduped) < 2:
        later = [e for e in tel if e["e"] in wanted and deduped and e["t"] - deduped[-1][1] > 2000]
        if later:
            deduped.append((later[0]["e"], later[0]["t"]))
    return probes, deduped
