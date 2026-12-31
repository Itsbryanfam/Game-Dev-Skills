"""Automated-play metrics, computed from the normalized capture.

Common metrics apply to every brief. Brief metrics are declared in brief.yaml
by function name (see FUNCS) so that new briefs need no code.
"""

import json
import math
import re
from pathlib import Path

import numpy as np

from . import media
from .util import read_json, read_jsonl, write_json

ERROR_TEXT = re.compile(
    r"\b(uncaught|unhandled)\b[^\n]{0,40}\b(error|exception)\b|\b\w*error:\s|\bfatal error\b"
    r"|\bfailed to (load|start|initiali[sz]e|create|compile|fetch|link)\b|\bnot supported\b"
    r"|\bunsupported (browser|device|platform|gpu)\b"
    r"|\b(can't|cannot|can not|could not|couldn't|unable to) (draw|render|load|start|initiali[sz]e|create|get|find|run|open)\b"
    r"|\b(webgl|webgpu)\b[^\n]{0,40}\b(not available|unavailable|disabled|not supported|required|failed)\b"
    r"|\brequires? (webgl|webgpu)\b",
    re.I,
)
LOADING_TEXT = re.compile(r"^\s*loading\b|\bloading\s*(\.\.\.|…|\d+\s*%)", re.I | re.M)
CHANGED_LEVELS = 24
CHANGED_SHARE = 0.001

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


def away_spans(compiled):
    """[(from, to)] of the plan's times away, in ms."""
    acts = compiled.get("actions", [])
    return list(zip([a["t"] for a in acts if a.get("focus") == "away"], [a["t"] for a in acts if a.get("focus") == "back"]))


def before_away(ctx):
    """The play up to the moment focus first leaves: ordinary play, for reads
    a skill that acts only while the window is unfocused must leave alone
    (ship rule v6, agent play's condition 3). The whole play if it never leaves."""
    spans = away_spans(ctx["compiled"])
    if not spans:
        return ctx
    cut = spans[0][0]
    compiled = {**ctx["compiled"], "events": [e for e in ctx["compiled"].get("events", []) if e["t"] < cut],
                "actions": [a for a in ctx["compiled"].get("actions", []) if a["t"] < cut]}
    return {**ctx, "events": [e for e in ctx["events"] if e["t"] < cut], "tel": [e for e in ctx["tel"] if e["t"] < cut],
            "motion": [(t, v) for t, v in ctx.get("motion", []) if t < cut], "compiled": compiled,
            "duration": min(ctx["duration"], cut)}


def _change_span(states, cfg):
    """[t, t + for_ms] from the first moment the state field `when.field`
    takes the value `when.to`, searched within [from, to] when given."""
    field, to = cfg["when"]["field"], cfg["when"]["to"]
    lo, hi = float(cfg.get("from", float("-inf"))), float(cfg.get("to", float("inf")))
    prev = None
    for s in states:
        v = s["v"].get(field)
        if lo <= s["t"] <= hi and v == to and prev != to:
            return [(s["t"], s["t"] + float(cfg["for_ms"]))]
        prev = v
    return []


def fn_state_changed(ctx, cfg):
    """1 if any of the named fields of the game's state hook changed inside
    the window, 0 if none did, and None if it can't tell: no state samples,
    no window, or a named field the hook never reports in a window. The
    window is every time away (`during: away`, the default), [from, to] in ms
    (`during: span`), or for_ms from when the game's state changes (`during:
    change`, `when: {field, to}`); `after` leaves out its first ms."""
    states = [e for e in ctx["events"] if e["k"] == "state" and isinstance(e.get("v"), dict)]
    during = cfg.get("during", "away")
    if during == "away":
        spans = away_spans(ctx["compiled"])
    elif during == "change":
        spans = _change_span(states, cfg)
    else:
        spans = [(float(cfg["from"]), float(cfg["to"]))]
    if not states or not spans:
        return None
    unseen = False
    for a, b in spans:
        a += float(cfg.get("after", 0))
        before = [s["v"] for s in states if s["t"] <= a]
        vals = before[-1:] + [s["v"] for s in states if a < s["t"] < b]
        for f in cfg["fields"]:
            seen = {json.dumps(v[f], sort_keys=True) for v in vals if f in v}
            if len(seen) > 1:
                return 1.0
            unseen = unseen or not seen
    return None if unseen else 0.0


def _states(ctx):
    return [e for e in ctx["events"] if e["k"] == "state" and isinstance(e.get("v"), dict)]


def _state_at(states, t):
    before = [s["v"] for s in states if s["t"] <= t]
    return before[-1] if before else None


def _presses(ctx, after, code=None):
    return [e["t"] for e in ctx["events"] if e["k"] == "input" and e.get("down") and e["t"] > after
            and (code is None or e["code"] == code)]


def _moved(ctx, cfg, a, b):
    """True if a named state field or the player moved in (a, b); None if a
    named field is never reported there, or nothing at all is."""
    states = _states(ctx)
    vals = ([_state_at(states, a)] if _state_at(states, a) is not None else []) + [s["v"] for s in states if a < s["t"] < b]
    for f in cfg.get("fields", []):
        seen = {json.dumps(v[f], sort_keys=True) for v in vals if f in v}
        if len(seen) > 1:
            return True
        if not seen:
            return None
    if cfg.get("player"):
        pos = [p for p in _series(ctx["events"], "pos") if a <= p["t"] < b]
        if not pos:
            return None
        if any(abs(p["x"] - pos[0]["x"]) > 1 or abs(p["y"] - pos[0]["y"]) > 1 for p in pos):
            return True
    return False if (cfg.get("fields") or cfg.get("player")) else None


def _in_play(ctx, cfg, t):
    s = _state_at(_states(ctx), t)
    return s is None or "screen" not in s or s["screen"] in cfg.get("screens", ["play"])


END_SCREENS = ("game_over", "won")


def _play_ended(before, at):
    """Between two of the state hook's reports: the screen turned to an end
    screen, or lives or HP went down. End screens are named, because a game
    that pauses rightly may report a "paused" screen; points that stop
    ticking don't count."""
    if before is None or at is None:
        return False
    if at.get("screen") in END_SCREENS and before.get("screen") not in END_SCREENS:
        return True
    return any(isinstance(before.get(f), (int, float)) and isinstance(at.get(f), (int, float)) and at[f] < before[f]
               for f in ("lives", "hp"))


def fn_moved_while_away(ctx, cfg):
    """pause-when-away, while away: 1 if the game's state (cfg fields) or the
    player moved during a time away, after `after` ms (Godot treats focus as
    lost only after 250 ms). None if play wasn't on when focus left, if the
    hook doesn't report what it needs, or if nothing moved from the read's
    start on but play ended between leaving and that start: a game that kept
    running into game over or a lost life in those ms then sits still, which
    a held-still read would hide."""
    spans = away_spans(ctx["compiled"])
    if not spans:
        return None
    out, states = 0.0, _states(ctx)
    for a, b in spans:
        if not _in_play(ctx, cfg, a):
            return None
        start = a + float(cfg.get("after", 400))
        moved = _moved(ctx, cfg, start, b)
        if moved is None:
            return None
        if not moved and _play_ended(_state_at(states, a), _state_at(states, start)):
            return None
        out = max(out, 1.0 if moved else 0.0)
    return out


def fn_resumed_on_its_own(ctx, cfg):
    """pause-when-away, on return, reported and not a failure: 1 if the game's
    state or the player moved after focus came back and before the player's
    next key, within max_ms."""
    spans = away_spans(ctx["compiled"])
    if not spans:
        return None
    out = 0.0
    for a, b in spans:
        if not _in_play(ctx, cfg, a):
            return None
        start = b + float(cfg.get("settle", 150))
        nxt = _presses(ctx, b)
        end = min(nxt[0] if nxt else float("inf"), b + float(cfg.get("max_ms", 1500)))
        if end <= start:
            return None
        moved = _moved(ctx, cfg, start, end)
        if moved is None:
            return None
        out = max(out, 1.0 if moved else 0.0)
    return out


DIRECTIONS = {"ArrowLeft": (-1, 0), "KeyA": (-1, 0), "ArrowRight": (1, 0), "KeyD": (1, 0),
              "ArrowUp": (0, -1), "KeyW": (0, -1), "ArrowDown": (0, 1), "KeyS": (0, 1)}


def _moving_run(pos, d, min_ms, min_px=4.0, max_gap_ms=250.0):
    """True if the player keeps moving along direction d for min_ms or more:
    each step goes that way or stands still, with no stop longer than
    max_gap_ms, and the run covers min_px."""
    start = last = None
    total = 0.0
    for p0, p1 in zip(pos, pos[1:]):
        adv = (p1["x"] - p0["x"]) * d[0] + (p1["y"] - p0["y"]) * d[1]
        if adv > 0.5:
            if start is None:
                start, total = p0["t"], 0.0
            last, total = p1["t"], total + adv
            if last - start >= min_ms and total >= min_px:
                return True
        elif adv < -0.5 or (start is not None and p1["t"] - last > max_gap_ms):
            start = None
    return False


def _along(p, d):
    return p["x"] * d[0] + p["y"] * d[1]


def _at_edge(p, d, pos, viewport, frac=0.10):
    """The player has no room to go on in direction d: within frac of the
    screen's side that way, or at the farthest it gets that way in the whole
    play when that lies near the side (a wide sprite's clamp)."""
    axis, key = (0, "x") if d[0] else (1, "y")
    size = float((viewport or [960, 540])[axis])
    margin, v, vals = frac * size, p[key], [q[key] for q in pos]
    if d[axis] < 0:
        return v <= margin or (v <= min(vals) + 2 and min(vals) <= 2 * margin)
    return v >= size - margin or (v >= max(vals) - 2 and max(vals) >= size - 2 * margin)


def fn_stuck_key_after_return(ctx, cfg):
    """pause-when-away, after the return: 1 if the key held down when focus
    left (the plan step tagged cfg tag, let go in the other window) still acts
    as if held once the player is back, for min_ms or more with the key up:
    the player keeps moving in its direction (cfg player), or the count field
    (cfg count) keeps going up with no key pressed in the 300 ms before. The
    plan tries to resume after a quiet 2 s, so a game that pauses rightly but
    keeps the key held shows it once it resumes. None if play wasn't on when
    focus left, the held key never moved the player (or took a turn) before
    focus left, a wall leaves the player no room that way at the return, or
    the hook doesn't report what it needs."""
    spans = away_spans(ctx["compiled"])
    held = [e for e in ctx["compiled"]["events"] if e.get("src") == cfg.get("tag", "away_hold")]
    if not spans or not held:
        return None
    a, b = spans[-1]
    if not _in_play(ctx, cfg, a):
        return None
    key, down = held[0]["code"], held[0]["t"]
    up = next((e["t"] for e in held if not e["down"]), b)
    start = max(b, up) + float(cfg.get("settle", 150))
    again = [e["t"] for e in ctx["compiled"]["events"] if e.get("code") == key and e["down"] and e["t"] > start]
    end = again[0] if again else ctx["duration"]
    min_ms = float(cfg.get("min_ms", 300))
    if cfg.get("player"):
        if key not in DIRECTIONS:
            return None
        d = DIRECTIONS[key]
        every = _series(ctx["events"], "pos")
        before = [p for p in every if down <= p["t"] <= a]
        if len(before) < 2 or _along(before[-1], d) - _along(before[0], d) < 4.0:
            return None
        back = _pos_at(every, start)
        if back is None or _at_edge(back, d, every, ctx.get("viewport"), float(cfg.get("edge_frac", 0.10))):
            return None
        pos = [p for p in every if start <= p["t"] <= end]
        if len(pos) < 2:
            return None
        return 1.0 if _moving_run(pos, d, min_ms) else 0.0
    field = cfg["count"]
    states = _states(ctx)
    s0, s1 = _state_at(states, down - 1), _state_at(states, a)
    if not s0 or not s1 or not isinstance(s0.get(field), (int, float)) or not isinstance(s1.get(field), (int, float)) \
            or s1[field] <= s0[field]:
        return None
    first = _state_at(states, start)
    vals = ([(start, first[field])] if first and field in first else []) + \
           [(s["t"], s["v"][field]) for s in states if start < s["t"] <= end and field in s["v"]]
    if not vals:
        return None
    presses = [e["t"] for e in ctx["compiled"]["events"] if e["down"]]
    ups = [t for (_, v0), (t, v1) in zip(vals, vals[1:])
           if isinstance(v0, (int, float)) and isinstance(v1, (int, float)) and v1 > v0
           and not any(t - 300 <= p <= t for p in presses)]
    gap = float(cfg.get("max_gap_ms", 600))
    run = ups[:1]
    for t in ups[1:]:
        run = run + [t] if t - run[-1] <= gap else [t]
        if run[-1] - run[0] >= min_ms:
            return 1.0
    return 0.0


def fn_added_pause(ctx, cfg):
    """pause-when-away on a turn-based request, where nothing should pause: a
    key pressed soon after the player is back (the plan step tagged cfg tag)
    must act at once. 1 if none of the state fields (cfg fields) changes
    within within_ms of the press; None if the plan has no such press, play
    wasn't on when focus left, or the hook doesn't report the fields."""
    press = next((e["t"] for e in ctx["compiled"]["events"] if e.get("src") == cfg["tag"] and e["down"]), None)
    spans = away_spans(ctx["compiled"])
    if press is None or not spans or not _in_play(ctx, cfg, spans[-1][0]):
        return None
    states = _states(ctx)
    s0 = _state_at(states, press - 1)
    if not s0 or any(f not in s0 for f in cfg["fields"]):
        return None
    later = [s["v"] for s in states if press < s["t"] <= press + float(cfg.get("within_ms", 300))]
    same = lambda v, f: json.dumps(v.get(f), sort_keys=True) == json.dumps(s0.get(f), sort_keys=True)
    return 0.0 if any(f in v and not same(v, f) for v in later for f in cfg["fields"]) else 1.0


def fn_held_move_stopped(ctx, cfg):
    """fresh-press's neutral request: held movement must work as before. For
    each held direction key (plan steps tagged cfg tags), from ramp_ms after it
    goes down until it comes up, 1 if the player stops moving that way for
    stall_ms or more while not at the edge: within edge_frac of the screen's
    side, or the farthest the player gets that way in the whole play when that
    lies near the side (a wide ship's clamp). None if play wasn't on when the
    key went down, or the position hook is silent."""
    pos = _series(ctx["events"], "pos")
    if not pos:
        return None
    xs = [p["x"] for p in pos]
    width = float((ctx.get("viewport") or [960])[0])
    margin = float(cfg.get("edge_frac", 0.10)) * width
    lo, hi = min(xs), max(xs)
    ramp, stall = float(cfg.get("ramp_ms", 150)), float(cfg.get("stall_ms", 150))
    out = None
    for tag in cfg["tags"]:
        ev = [e for e in ctx["compiled"]["events"] if e.get("src") == tag and not e.get("repeat")]
        down = next((e for e in ev if e["down"]), None)
        up = next((e for e in ev if not e["down"]), None)
        if down is None or up is None or down["code"] not in DIRECTIONS or not _in_play(ctx, cfg, down["t"]):
            return None
        d = DIRECTIONS[down["code"]][0]
        win = [p for p in pos if down["t"] + ramp <= p["t"] <= up["t"]]
        if len(win) < 2:
            return None
        if d < 0:
            edge = lambda x: x <= margin or (x <= lo + 2 and lo <= 2 * margin)
        else:
            edge = lambda x: x >= width - margin or (x >= hi - 2 and hi >= width - 2 * margin)
        stopped, last = False, win[0]
        for p in win[1:]:
            if (p["x"] - last["x"]) * d > 0.5:
                last = p
            elif p["t"] - last["t"] >= stall and not edge(p["x"]):
                stopped = True
                break
        out = max(out or 0.0, 1.0 if stopped else 0.0)
    return out


def fn_turns_after_danger(ctx, cfg):
    """fresh-press, held key in a turn-based game: turns that pass while a key
    is held (the plan step tagged cfg tag) after a hostile appears or attacks
    (a new hostile, or HP going down). 0 if the hold took at most one turn;
    None if turns repeated but no danger came, or the hook lacks turn and HP."""
    downs = [e["t"] for e in ctx["compiled"]["events"] if e.get("src") == cfg["tag"] and e["down"] and not e.get("repeat")]
    ups = [e["t"] for e in ctx["compiled"]["events"] if e.get("src") == cfg["tag"] and not e["down"]]
    if not downs or not ups:
        return None
    t0, t1 = downs[0], ups[0] + float(cfg.get("tail_ms", 200))
    states = _states(ctx)
    held = [s for s in states if t0 <= s["t"] <= t1]
    first = _state_at(states, t0)
    if first is None or "turn" not in first:
        return None
    turns = lambda v: v.get("turn") if isinstance(v.get("turn"), (int, float)) else None
    end_turn = turns(_state_at(states, t1) or first)
    if turns(first) is None or end_turn is None:
        return None
    prev, danger = first, None
    for s in held:
        v = s["v"]
        hurt = isinstance(v.get("hp"), (int, float)) and isinstance(prev.get("hp"), (int, float)) and v["hp"] < prev["hp"]
        came = isinstance(v.get("hostiles"), list) and isinstance(prev.get("hostiles"), list) and len(v["hostiles"]) > len(prev["hostiles"])
        if hurt or came:
            danger = v
            break
        prev = v
    if danger is None:
        return 0.0 if end_turn - turns(first) <= 1 else None
    return float(end_turn - turns(danger))


def fn_end_screen_left_early(ctx, cfg):
    """fresh-press, end screen: with the main action pressed again and again
    across the end of a round (cfg from/to), 1 if the end screen led straight
    into a new round (cfg round screens) within min_dwell_ms or right after a
    main-action press. Leaving it for a title or menu, on a timer or not,
    isn't the failure. None if the round didn't end in that window."""
    states = _states(ctx)
    win = [s for s in states if float(cfg["from"]) <= s["t"] <= float(cfg["to"])]
    end = cfg.get("end", "game_over")
    on = next((s for s in win if s["v"].get("screen") == end), None)
    if on is None:
        return None
    off = next((s for s in states if s["t"] > on["t"] and s["v"].get("screen") != end), None)
    if off is None or off["v"].get("screen") not in cfg.get("round", ["play"]):
        return 0.0
    by_key = any(off["t"] - 300 <= t <= off["t"] for t in _presses(ctx, on["t"] - 300, cfg["key"]))
    return 1.0 if off["t"] - on["t"] < float(cfg.get("min_dwell_ms", 300)) or by_key else 0.0


def fn_hotkey_after_click(ctx, cfg):
    """fresh-press, on-screen buttons: after each click on a button, the
    hotkey (cfg key) must still do its own job (its effect field goes up)
    and must not do the clicked button's: that button's field never changes
    from the first press to the window's end, since an even number of
    toggles would end where it started. Only the clicks the plan tagged cfg
    tag (default "button") count, each matched to the nearest planned click.
    A click whose window sees the round end or a life lost can't show it,
    since the hotkey stops for a reason of its own, and neither can a game
    whose effect field never moves in the whole play.
    1 if it fails after any click; None if no click could show it."""
    states = _states(ctx)
    if len({repr(s["v"].get(cfg["effect"])) for s in states}) < 2:
        return None
    planned = [a for a in ctx["compiled"].get("actions", []) if "click" in a]
    tag = cfg.get("tag", "button")

    def tagged(e):
        a = min(planned, key=lambda a: abs(a["t"] - e["t"]), default=None)
        return a is not None and a.get("src") == tag

    clicks = [e for e in ctx["events"] if e["k"] == "click" and e.get("label") and not e.get("missed")
              and not e.get("away") and tagged(e)]
    results = []
    for c in clicks:
        field = next((f for name, f in cfg.get("buttons", {}).items()
                      if re.search(r"\b" + re.escape(name), str(c["label"]), re.I)), None)
        end = c["t"] + float(cfg.get("window_ms", 1500))
        presses = [t for t in _presses(ctx, c["t"], cfg["key"]) if t <= end]
        if not presses:
            continue
        s0, s1 = _state_at(states, presses[0] - 1), _state_at(states, end)
        if not s0 or not s1 or cfg["effect"] not in s0 or cfg["effect"] not in s1:
            continue
        at_click = _state_at(states, c["t"])
        if any(_play_ended(at_click, s["v"]) for s in states if c["t"] < s["t"] <= end):
            continue
        took = field is not None and any(field in s["v"] and s["v"][field] != s0.get(field)
                                         for s in states if presses[0] <= s["t"] <= end)
        results.append(took or not s1[cfg["effect"]] > s0[cfg["effect"]])
    if not results:
        return None
    return 1.0 if any(results) else 0.0


FUNCS = {
    "moved_while_away": fn_moved_while_away,
    "resumed_on_its_own": fn_resumed_on_its_own,
    "stuck_key_after_return": fn_stuck_key_after_return,
    "added_pause": fn_added_pause,
    "held_move_stopped": fn_held_move_stopped,
    "turns_after_danger": fn_turns_after_danger,
    "end_screen_left_early": fn_end_screen_left_early,
    "hotkey_after_click": fn_hotkey_after_click,
    "latency": fn_latency,
    "response_rate": fn_response_rate,
    "survival": fn_survival,
    "restart_ok": fn_restart_ok,
    "max_field": fn_max_field,
    "count": fn_count,
    "seen": fn_seen,
    "progress": fn_progress,
    "event_motion": fn_event_motion,
    "state_changed": fn_state_changed,
}


def _late_sample(meta):
    late = [f for f in meta if f["t"] >= 2000] or meta
    return late[:: max(1, len(late) // 8)][:8]


def _responds(play_dir, meta, events):
    """Whether the screen changes after the first key press: some later frame
    differs from the one on screen at the press. With no press recorded, any
    change counts."""
    presses = sorted(e["t"] for e in events if e.get("k") == "input" and e.get("down"))
    ref, after = (media.frame_at(meta, presses[0]), [f for f in meta if f["t"] > presses[0]]) if presses else (meta[0], meta[1:])
    base = media._small_gray(play_dir / "frames" / ref["file"], size=(160, 90))
    for f in after[:: max(1, len(after) // 40)]:
        d = np.abs(media._small_gray(play_dir / "frames" / f["file"], size=(160, 90)) - base)
        if (d > CHANGED_LEVELS).mean() >= CHANGED_SHARE:
            return True
    return False


def launch_check(play_dir):
    """Did the game launch and run? Reads only the capture folder: play.json,
    frames.jsonl with frames/, and events.jsonl, so a capture with no brief or
    input plan can be checked. Returns (ok, why), where why names every reason
    it failed. Fails a build that didn't validate or load, that asked for WebGPU
    (play.json `webgpu`), whose page text (play.json `page_text`, the last of a
    list) shows an error or a loader that never finished, that left fewer than 10
    frames or a blank screen, or whose screen never changes after the first key
    press (or at all, in a capture with no press). Page errors (play.json
    `page_errors`, events of kind `error`) are named when the screen doesn't
    respond."""
    play_dir = Path(play_dir)
    if not (play_dir / "play.json").exists():
        return False, "no play record"
    play = read_json(play_dir / "play.json")
    if play.get("launch_error"):
        return False, f"the build did not validate: {play['launch_error']}"
    why = []
    if play.get("load_ok") is False:
        why.append("the page did not load")
    if play.get("webgpu"):
        why.append("the game asked for WebGPU, which the software renderer can't provide")
    text = play.get("page_text") or ""
    text = (text[-1] if text else "") if isinstance(text, list) else text
    if ERROR_TEXT.search(text):
        why.append(f"the page shows an error: {ERROR_TEXT.search(text).group(0)!r}")
    elif LOADING_TEXT.search(text):
        why.append(f"the page is still loading: {LOADING_TEXT.search(text).group(0).strip()!r}")
    meta = media.frames_meta(play_dir) if (play_dir / "frames.jsonl").exists() else []
    if len(meta) < 10:
        why.append(f"{len(meta)} frames captured, fewer than 10")
        return False, "; ".join(why)
    events = read_jsonl(play_dir / "events.jsonl") if (play_dir / "events.jsonl").exists() else []
    stds = [media.frame_std(play_dir / "frames" / f["file"]) for f in _late_sample(meta)]
    if float(np.median(stds)) <= 3.0:
        why.append("the screen is blank")
    elif not _responds(play_dir, meta, events):
        pressed = any(e.get("k") == "input" and e.get("down") for e in events)
        errors = [str(e) for e in play.get("page_errors") or []] + [e.get("text") or "" for e in events if e.get("k") == "error"]
        why.append("the screen never changes" + (" after the first key press" if pressed else "")
                   + (f" (first page error: {errors[0][:160]!r})" if errors else ""))
    return (not why), "; ".join(why)


def compute(play_dir, brief, compiled):
    play_dir = Path(play_dir)
    play = read_json(play_dir / "play.json") if (play_dir / "play.json").exists() else {}
    events, tel = load_capture(play_dir)
    duration = compiled["duration_ms"]
    meta = media.frames_meta(play_dir)
    motion = media.motion_series(play_dir, duration) if meta else []

    m = {}
    sample = _late_sample([f for f in meta if f["t"] >= 2000])
    ok, why = launch_check(play_dir)
    m["launch_ok"] = 1.0 if ok else 0.0
    m["_launch_why"] = why or None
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
        c = before_away(ctx) if cfg.get("before_away") else ctx
        try:
            v = fn(c, cfg)
        except Exception as ex:  # a broken build must not stop the batch
            v = None
            m.setdefault("_metric_errors", {})[name] = str(ex)[:200]
        m[name] = None if v is None else float(v)
        if cfg["fn"] == "latency" and name == "input_latency_ms":
            r = fn_ramp(c, cfg)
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
