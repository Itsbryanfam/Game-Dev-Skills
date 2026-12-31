"""The state hook against the screen, on builds from every arm."""

import json
from types import SimpleNamespace

import numpy as np
from PIL import Image

from harness import statecheck

PROBES = {"moved_while_away": {"fn": "moved_while_away", "fields": ["hostiles"], "after": 400},
          "moved_after_return": {"fn": "moved_after_return", "fields": ["hostiles"]}}
PLAN = {"duration_ms": 16000.0, "events": [], "actions": [{"t": 8000.0, "focus": "away"}, {"t": 13000.0, "focus": "back"}]}


def capture(d, screen_moves, hook_moves):
    """Frames every 200 ms; a square that moves on screen and in the hook from 9 s on, or not."""
    (d / "frames").mkdir(parents=True)
    meta, events = [], []
    for i in range(80):
        t = i * 200.0
        x = 40 + (int((t - 9000) / 20) if screen_moves and t > 9000 else 0)
        img = np.full((90, 160, 3), 30, dtype=np.uint8)
        img[40:60, x % 140:x % 140 + 20] = 230
        Image.fromarray(img).save(d / "frames" / f"{i + 1:06d}.jpg", quality=90)
        meta.append({"i": i + 1, "t": t, "file": f"{i + 1:06d}.jpg"})
        hx = 40 + (int((t - 9000) / 20) if hook_moves and t > 9000 else 0)
        events.append({"k": "state", "t": t, "v": {"hostiles": [{"x": hx, "y": 50}], "screen": "play"}})
    (d / "frames.jsonl").write_text("".join(json.dumps(m) + "\n" for m in meta))
    (d / "events.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events))
    (d / "compiled_plan.json").write_text(json.dumps(PLAN))
    return d


def test_the_hook_and_the_screen_agree_when_both_see_the_game_run_or_hold(tmp_path):
    brief = SimpleNamespace(metrics=PROBES)
    for moving in (True, False):
        rows = statecheck.compare(capture(tmp_path / str(moving), moving, moving), brief, PLAN)
        assert [(r["probe"], r["hook"], r["screen"]) for r in rows] == [
            ("moved_while_away", 1.0 if moving else 0.0, moving), ("moved_after_return", 1.0 if moving else 0.0, moving)]


def test_a_hook_that_says_still_while_the_screen_moves_disagrees(tmp_path):
    rows = statecheck.compare(capture(tmp_path / "p", True, False), SimpleNamespace(metrics=PROBES), PLAN)
    assert [(r["hook"], r["screen"]) for r in rows] == [(0.0, True), (0.0, True)]


def test_every_arm_must_agree(tmp_path):
    jobs, briefs = [], SimpleNamespace(metrics=PROBES)
    for k, (arm, screen, hook) in enumerate([("none", True, True), ("none", False, False),
                                             ("skill", True, True), ("skill", True, False)]):
        capture(tmp_path / "plays" / f"j{k}", screen, hook)
        jobs.append({"id": f"j{k}", "arm": arm, "cell": 0})
    exp = SimpleNamespace(out=tmp_path, jobs=lambda: jobs, cell=lambda j: {"brief_obj": briefs})
    summary = statecheck.summarize(exp)
    assert {a: (d["agree"], d["n"]) for a, d in summary.items()} == {"none": (4, 4), "skill": (2, 4)}
    assert statecheck.problems(summary, 0.85) == [
        "the state hook agrees with the screen on 2 of 4 of skill's time-away windows, below 0.85"]
    assert statecheck.problems({"skill": {"n": 0, "agree": 0, "rate": None}}, 0.85) == [
        "the state hook and the screen never both answered on skill's builds"]
