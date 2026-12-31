import json
import shutil
import time

import pytest

from harness import panel, stats
from harness.briefs import load_brief
from harness.players import Session, summarize_record
from harness.util import EVALS_ROOT, write_json


def test_newcombe_paired_covers_the_true_difference():
    import random

    rng = random.Random(3)
    p_x, p_y, n, hits, trials = 0.2, 0.5, 24, 0, 2000
    for _ in range(trials):
        cells = [0, 0, 0, 0]  # both, x only, y only, neither
        for _ in range(n):
            fx, fy = rng.random() < p_x, rng.random() < p_y
            cells[0 if fx and fy else 1 if fx else 2 if fy else 3] += 1
        r = stats.newcombe_paired(*cells, conf=0.90)
        assert r["lo"] <= r["diff"] <= r["hi"]
        hits += r["lo"] <= p_x - p_y <= r["hi"]
    assert 0.86 <= hits / trials <= 0.96


def test_mcnemar_power_grows_with_pairs_and_effect():
    assert stats.mcnemar_power(12, 0.5, 0.0) > 0.75
    assert stats.mcnemar_power(12, 0.5, 0.25) < stats.mcnemar_power(40, 0.5, 0.25)
    assert stats.pairs_needed_failure(0.5, 0.0) == 12


class FakeStepper:
    """Moves the player only when a movement key is held; never dies."""

    def __init__(self):
        self.t = 0.0
        self.x = 100.0

    def start(self):
        return {"t": 0.0, "shot": None, "player": {"x": self.x, "y": 0.0}, "events": [], "errors": []}

    def step(self, inputs, advance_ms):
        held = sum(1 for _, code, down in inputs if down and code == "ArrowRight")
        self.x += 50 * held
        self.t += advance_ms
        ev = [{"e": "hit"}] if self.t > 3000 and not getattr(self, "hit", False) else []
        if ev:
            self.hit = True
        return {"t": self.t, "shot": None, "player": {"x": self.x, "y": 0.0}, "events": ev, "errors": []}

    def close(self):
        pass


def test_session_applies_reaction_delay_and_logs_stalls_and_deaths(tmp_path):
    brief = load_brief("briefs/rock-dodge")
    s = Session(FakeStepper(), brief, "novice", seed=1, record_dir=tmp_path, max_steps=10)
    s.begin()
    for _ in range(5):
        s.act([{"key": "ArrowLeft", "hold_ms": 500}], 1000)  # pressing, never moving: a stall
    rec = s.finish("fake", "ok", 3)
    assert rec["stalls"], rec
    assert rec["deaths"] and rec["deaths"][0]["event"] == "hit"
    steps = [json.loads(line) for line in (tmp_path / "steps.jsonl").read_text().splitlines()]
    assert all(st["reaction_ms"] >= 120 for st in steps[1:])
    applied = [a for st in steps[1:] for a in st["applied"]]
    assert all(a[0] >= 120 for a in applied if a[2])  # nothing lands before the reaction delay
    assert "Died or was hit" in summarize_record(rec)


def test_queued_stretch_plays_planned_presses_in_one_look(tmp_path):
    class Recorder(FakeStepper):
        def __init__(self):
            super().__init__()
            self.calls = []

        def step(self, inputs, advance_ms):
            self.calls.append((list(inputs), advance_ms))
            return super().step(inputs, advance_ms)

    st = Recorder()
    s = Session(st, load_brief("briefs/rock-dodge"), "expert", seed=2, record_dir=tmp_path, max_steps=10)
    s.begin()
    s.prof = {**s.prof, "miss": 0.0, "wrong": 0.0, "hold_jitter": 0.0}
    s.act([{"key": "ArrowRight", "hold_ms": 200}, {"key": "ArrowRight", "at_ms": 2000, "hold_ms": 1200}], 3000, frames=3)
    assert len(st.calls) == 3 and s.steps == 1
    assert abs(sum(ms for _, ms in st.calls) - (3000 + s.log[-1]["reaction_ms"])) < 0.1
    downs = [(k, i[0]) for k, (inputs, _) in enumerate(st.calls) for i in inputs if i[1] == "ArrowRight" and i[2]]
    ups = [k for k, (inputs, _) in enumerate(st.calls) for i in inputs if i[1] == "ArrowRight" and not i[2]]
    assert [k for k, _ in downs] == [0, 2] and ups == [0, 2]


def _fake_record(d, deaths, rating, notes):
    d.mkdir(parents=True)
    write_json(d / "record.json", {"player": "p", "skill": "average", "steps": 10, "virtual_s": 30, "deaths": deaths, "wins": [],
                                   "stalls": [], "confusion": [], "gave_up": None, "errors": [], "rating": rating, "notes": notes})
    (d / "steps.jsonl").write_text("")


def test_panel_items_are_blind_both_orders_and_calibration_gates(tmp_path):
    brief = load_brief("briefs/rock-dodge")
    _fake_record(tmp_path / "x0", [], 5, "fun")
    _fake_record(tmp_path / "y0", [{"t": 2.0, "event": "hit", "at": None, "shot": None}], 2, "laggy")
    items = [{"id": "inst1", "brief": brief, "x_records": [str(tmp_path / "x0")], "y_records": [str(tmp_path / "y0")]}]
    sessions = panel.prepare(items, tmp_path, tmp_path / "ps", ["composer-2.5", "claude-sonnet-5-6"])
    assert len(sessions) == 4
    key = json.loads((tmp_path / "panel-key.json").read_text())
    assert sorted(v["order"] for v in key.values()) == ["xy", "xy", "yx", "yx"]
    for s in sessions:
        blob = (tmp_path / "ps" / s.split("/")[-1] / "items.json").read_text()
        assert "inst1" not in blob and "x0" not in blob and "y0" not in blob
    # Every judgment prefers the build with no deaths.
    for s in sessions:
        sdir = tmp_path / "ps" / s.split("/")[-1]
        items_s = json.loads((sdir / "items.json").read_text())
        answers = []
        for it in items_s:
            a_is_x = "Never died" in it["game_a"]["records"]
            answers.append({"item": it["item"], "prefer": "A" if a_is_x else "B", "failures": "A" if a_is_x else "B"})
        (sdir / "verdicts.json").write_text(json.dumps(answers))
    rows, missing = panel.collect(tmp_path)
    assert not missing
    assert panel.x_scores(rows, "prefer") == {"inst1": 1.0}
    cfg = panel.panel_config(["composer-2.5", "claude-sonnet-5-6"], ["gemini-4-neon:average"])
    assert panel.calibration_status(cfg)["counted"] is False
    mismatch = panel.calibration_status(cfg, ran_models=["composer-2.5-fast", "claude-sonnet-5-6"])
    assert mismatch["counted"] is False and "composer-2.5-fast" in mismatch["why"]


def test_panel_family_check():
    with pytest.raises(SystemExit):
        panel.check_panel_families(["gemini-4-neon"], ["gemini-4-neon"])
    assert panel.check_panel_families(["composer-2.5"], ["grok-4.7"], "claude-sonnet-5-6") == []
    assert panel.check_panel_families(["claude-sonnet-5-6"], ["grok-4.7"], "claude-sonnet-5-6")


@pytest.mark.e2e
@pytest.mark.skipif(not shutil.which("google-chrome") and not shutil.which("google-chrome-stable"), reason="needs Chrome")
def test_browser_virtual_time_freezes_while_thinking(tmp_path):
    from harness.stepper import open_stepper

    s = open_stepper("browser", EVALS_ROOT / "fixtures/rock-dodge-browser", load_brief("briefs/rock-dodge"), 7, tmp_path)
    s.start()
    o = s.step([(0, "Enter", True), (80, "Enter", False)], 500)
    x0, t0 = o["player"]["x"], o["t"]
    time.sleep(1.0)
    o = s.step([], 0.0)
    assert o["t"] == t0 and o["player"]["x"] == x0
    o = s.step([(0, "ArrowRight", True), (400, "ArrowRight", False)], 500)
    assert o["player"]["x"] - x0 == pytest.approx(420 * 0.4, abs=8)
    s.close()


@pytest.mark.e2e
@pytest.mark.skipif(not (shutil.which("godot") and shutil.which("xvfb-run")), reason="needs Godot and Xvfb")
def test_godot_virtual_time_freezes_while_thinking(tmp_path):
    from harness.stepper import open_stepper

    s = open_stepper("godot", EVALS_ROOT / "fixtures/flag-hop-godot", load_brief("briefs/flag-hop"), 7, tmp_path)
    s.start()
    o = s.step([(0, "Enter", True), (80, "Enter", False)], 500)
    x0 = o["player"]["x"]
    time.sleep(1.0)
    o = s.step([(0, "ArrowRight", True), (400, "ArrowRight", False)], 500)
    assert o["player"]["x"] - x0 == pytest.approx(300 * 0.4, abs=12)
    s.close()
