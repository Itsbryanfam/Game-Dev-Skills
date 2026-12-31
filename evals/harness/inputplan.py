"""Compile a brief's input plan into a flat, time-ordered list of key events.

Keys use DOM `KeyboardEvent.code` names (ArrowLeft, Space, Enter, KeyR, ...);
each adapter maps them to its engine. Times are milliseconds from the start of
the plan. The same (brief, replicate) seed gives every arm the same input, so
arms are compared under identical play.

Step kinds:
  {at, tap, hold}                          press `tap` at `at` for `hold` ms
  {from, to, hold_key}                     hold a key for a span
  {monkey: {from, to, keys, hold, gap}}    random holds of random keys
  {every: {from, to, key, period, hold}}   repeated taps with random period
  {label: name, at}                        marks a moment for metrics/sheets
  {away: {from, to}}                       the window loses focus at `from` and gets it back at `to`
  {at, click: {button: regex} | {x, y}, hold}
                                           a left click on the first visible button whose label
                                           matches (case-insensitive), or at a point given as
                                           fractions of the window

A plan-level `key_repeat: {delay_ms, rate_hz}` makes held keys repeat the way a
keyboard does: the most recently pressed key that is still held sends repeated
key-downs from delay_ms after its press, rate_hz times a second, until it is
released or another key goes down.

The result keeps key events in `events` (repeats marked `repeat`) and focus
changes and clicks in `actions`. Input that falls inside an away span is marked
`away`: it happened in the other window, so adapters record it and never
deliver it to the game.
"""

from .util import seeded_rng

DEFAULT_REPEAT = {"delay_ms": 500, "rate_hz": 30}
MAX_REPEAT_HZ = 100  # keyboards repeat at most about 50 times a second


def _rand(rng, spec):
    if isinstance(spec, (list, tuple)):
        lo, hi = spec
        return rng.uniform(lo, hi)
    return float(spec)


def _repeats(events, delay_ms, rate_hz, end_ms):
    period = 1000.0 / rate_hz
    out, current = [], None
    for i, e in enumerate(events):
        if e["down"]:
            current = (e["code"], e["t"])
        elif current and current[0] == e["code"]:
            current = None
        if current is None:
            continue
        nxt = events[i + 1]["t"] if i + 1 < len(events) else end_ms
        code, t_down = current
        k = max(0, -(-(e["t"] - t_down - delay_ms) // period))
        t = t_down + delay_ms + k * period
        if t <= e["t"]:
            t += period
        while t < nxt:
            out.append({"t": round(t, 1), "code": code, "down": True, "repeat": True, "src": "repeat"})
            t += period
    return out


def _away_spans(plan):
    spans = []
    for step in plan["steps"]:
        if "away" in step:
            a, b = float(step["away"]["from"]), float(step["away"]["to"])
            if not a < b <= float(plan["duration_ms"]):
                raise ValueError(f"away span must have from < to <= duration_ms: {step}")
            spans.append((a, b))
    spans.sort()
    for (a0, b0), (a1, _) in zip(spans, spans[1:]):
        if a1 < b0:
            raise ValueError(f"away spans overlap: {a0}-{b0} and {a1}")
    return spans


def compile_plan(plan: dict, seed) -> dict:
    rng = seeded_rng("input-plan", seed)
    presses = []  # (t_down, t_up, code, source)
    labels, actions = [], []
    for step in plan["steps"]:
        if "tap" in step:
            t = float(step["at"])
            presses.append((t, t + float(step.get("hold", 80)), step["tap"], step.get("tag", "tap")))
        elif "hold_key" in step:
            presses.append((float(step["from"]), float(step["to"]), step["hold_key"], step.get("tag", "hold")))
        elif "monkey" in step:
            m = step["monkey"]
            t = float(m["from"])
            while t < m["to"]:
                key = rng.choice(m["keys"])
                hold = _rand(rng, m.get("hold", [100, 500]))
                end = min(t + hold, float(m["to"]))
                presses.append((t, end, key, "monkey"))
                t = end + _rand(rng, m.get("gap", [0, 300]))
        elif "every" in step:
            e = step["every"]
            t = float(e["from"]) + _rand(rng, e.get("phase", 0))
            while t < e["to"]:
                hold = _rand(rng, e.get("hold", 80))
                presses.append((t, min(t + hold, float(e["to"])), e["key"], e.get("tag", "every")))
                t += _rand(rng, e["period"])
        elif "label" in step:
            labels.append({"t": float(step["at"]), "label": step["label"]})
        elif "away" in step:
            a = step["away"]
            actions.append({"t": float(a["from"]), "focus": "away", "src": step.get("tag", "away")})
            actions.append({"t": float(a["to"]), "focus": "back", "src": step.get("tag", "away")})
        elif "click" in step:
            c = step["click"]
            if not (("button" in c) ^ ("x" in c and "y" in c)):
                raise ValueError(f"a click names a button or a point (x, y as fractions of the window): {step}")
            target = {"button": str(c["button"])} if "button" in c else {"x": float(c["x"]), "y": float(c["y"])}
            actions.append({"t": float(step["at"]), "click": target, "hold": float(step.get("hold", 60)),
                            "src": step.get("tag", "click")})
        else:
            raise ValueError(f"unknown input step: {step}")

    # Merge overlapping holds of the same key so downs and ups stay balanced.
    raw = []
    for t0, t1, code, src in presses:
        raw.append((round(t0, 1), 1, code, src))
        raw.append((round(t1, 1), -1, code, src))
    raw.sort(key=lambda r: (r[0], -r[1]))
    depth = {}
    events = []
    for t, delta, code, src in raw:
        d = depth.get(code, 0)
        if delta > 0:
            if d == 0:
                events.append({"t": t, "code": code, "down": True, "src": src})
            depth[code] = d + 1
        else:
            depth[code] = max(0, d - 1)
            if depth[code] == 0:
                events.append({"t": t, "code": code, "down": False, "src": src})
    events.sort(key=lambda e: (e["t"], not e["down"]))
    out = {"duration_ms": float(plan["duration_ms"]), "events": events, "labels": labels, "seed": str(seed)}
    if plan.get("key_repeat"):
        rep = {**DEFAULT_REPEAT, **(plan["key_repeat"] if isinstance(plan["key_repeat"], dict) else {})}
        if not (0 < float(rep["rate_hz"]) <= MAX_REPEAT_HZ and 0 <= float(rep["delay_ms"]) < float("inf")):
            raise ValueError(f"key_repeat needs 0 < rate_hz <= {MAX_REPEAT_HZ} and a finite delay_ms >= 0: {plan['key_repeat']}")
        out["key_repeat"] = rep
        events = sorted(events + _repeats(events, float(rep["delay_ms"]), float(rep["rate_hz"]), out["duration_ms"]),
                        key=lambda e: (e["t"], not e["down"], bool(e.get("repeat"))))
        out["events"] = events
    spans = _away_spans(plan)
    if spans:
        for item in events + [a for a in actions if "click" in a]:
            if any(a <= item["t"] < b for a, b in spans):
                item["away"] = True
    if actions:
        out["actions"] = sorted(actions, key=lambda a: (a["t"], 0 if "focus" in a else 1))
    return out


def held_keys_at(events, t):
    """Set of key codes held at time t (ms)."""
    held = set()
    for e in events:
        if e["t"] > t:
            break
        if e["down"]:
            held.add(e["code"])
        else:
            held.discard(e["code"])
    return held


def timeline(compiled):
    """Key events and actions in the order an adapter performs them: by time,
    with focus changes first at a shared time, so input at the moment focus
    returns is delivered and input at the moment it leaves is not."""
    items = [(e["t"], 1, i, "key", e) for i, e in enumerate(compiled["events"])]
    items += [(a["t"], 0 if "focus" in a else 2, i, "action", a) for i, a in enumerate(compiled.get("actions", []))]
    return [(kind, item) for _, _, _, kind, item in sorted(items, key=lambda r: r[:3])]
