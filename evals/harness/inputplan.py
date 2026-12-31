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
"""

from .util import seeded_rng


def _rand(rng, spec):
    if isinstance(spec, (list, tuple)):
        lo, hi = spec
        return rng.uniform(lo, hi)
    return float(spec)


def compile_plan(plan: dict, seed) -> dict:
    rng = seeded_rng("input-plan", seed)
    presses = []  # (t_down, t_up, code, source)
    labels = []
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
    return {
        "duration_ms": float(plan["duration_ms"]),
        "events": events,
        "labels": labels,
        "seed": str(seed),
    }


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
