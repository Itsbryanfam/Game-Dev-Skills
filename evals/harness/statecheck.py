"""The state hook against the screen (ship rule target_check, hook_checks).

A check read from the game's state hook is only as good as the hook. For each
window a time-away probe reads (while away, and after coming back before a
key), the hook's answer (did the game's state or the player move?) must agree
with the screen's (did the frames change?). This runs on builds from every
arm of a batch, not only the no-skill ones, because a skill changes what
happens while the player is away; a skill verdict that reads these probes is
refused unless every arm agrees on at least agreement_min of its builds.
"""

from pathlib import Path

import numpy as np

from . import media
from .metrics import away_spans, fn_moved_after_return, fn_moved_while_away
from .util import read_json

CHANGED_LEVELS = 24
CHANGED_SHARE = 0.002
PROBES = {"moved_while_away": fn_moved_while_away, "moved_after_return": fn_moved_after_return}


def screen_changed(play_dir, a, b):
    """True if any frame in (a, b) differs from the first one there; None with fewer than two frames."""
    play_dir = Path(play_dir)
    meta = [f for f in media.frames_meta(play_dir) if a <= f["t"] <= b]
    if len(meta) < 2:
        return None
    gray = lambda f: media._small_gray(play_dir / "frames" / f["file"], size=(160, 90))
    base = gray(meta[0])
    return any((np.abs(gray(f) - base) > CHANGED_LEVELS).mean() >= CHANGED_SHARE for f in meta[1:])


def windows(compiled, cfg, probe):
    out = []
    for a, b in away_spans(compiled):
        if probe == "moved_while_away":
            out.append((a + float(cfg.get("after", 400)), b))
        else:
            out.append((b + float(cfg.get("settle", 150)), b + float(cfg.get("max_ms", 1500))))
    return out


def compare(play_dir, brief, compiled):
    """[{"probe", "hook", "screen"}] for each time-away probe the brief declares."""
    from .metrics import load_capture

    events, tel = load_capture(play_dir)
    ctx = {"events": events, "tel": tel, "compiled": compiled, "duration": compiled["duration_ms"]}
    rows = []
    for name, cfg in (brief.metrics or {}).items():
        if cfg.get("fn") not in PROBES:
            continue
        hook = PROBES[cfg["fn"]](ctx, cfg)
        shots = [screen_changed(play_dir, a, b) for a, b in windows(compiled, cfg, cfg["fn"])]
        screen = None if not shots or None in shots else any(shots)
        rows.append({"probe": name, "hook": hook, "screen": screen})
    return rows


def summarize(exp, arms=None):
    """Agreement of the state hook with the screen, per arm, over the builds
    where both gave an answer: {arm: {"n", "agree", "rate", "rows"}}."""
    out = {}
    for j in exp.jobs():
        if arms is not None and j["arm"] not in arms:
            continue
        play = exp.out / "plays" / j["id"]
        if not (play / "compiled_plan.json").exists():
            continue
        d = out.setdefault(j["arm"], {"n": 0, "agree": 0, "rows": []})
        for r in compare(play, exp.cell(j)["brief_obj"], read_json(play / "compiled_plan.json")):
            if r["hook"] is None or r["screen"] is None:
                continue
            d["n"] += 1
            d["agree"] += int(bool(r["hook"]) == r["screen"])
            d["rows"].append({"job": j["id"], **r})
    for d in out.values():
        d["rate"] = d["agree"] / d["n"] if d["n"] else None
    return out


def problems(summary, minimum):
    """Arms whose state hook disagrees with the screen too often, or never answered."""
    out = []
    for arm, d in sorted(summary.items()):
        if d["rate"] is None:
            out.append(f"the state hook and the screen never both answered on {arm}'s builds")
        elif d["rate"] < minimum:
            out.append(f"the state hook agrees with the screen on {d['agree']} of {d['n']} of {arm}'s time-away windows, below {minimum}")
    return out
