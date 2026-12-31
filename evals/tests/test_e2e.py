"""End-to-end known-answer checks on the reference builds. No model is involved:
the scripted runner plants differences and the harness must find them."""

import shutil

import pytest

from harness import analysis
from harness.briefs import load_brief
from harness.experiment import Experiment
from harness.inputplan import compile_plan
from harness.metrics import compute
from harness.util import EVALS_ROOT

needs_chrome = pytest.mark.skipif(
    not any(shutil.which(c) for c in ("google-chrome", "google-chrome-stable", "chromium")), reason="needs Chrome"
)
needs_godot = pytest.mark.skipif(not (shutil.which("godot") and shutil.which("xvfb-run")), reason="needs Godot and Xvfb")


@pytest.mark.e2e
@needs_chrome
def test_browser_selftest_finds_planted_effects(tmp_path):
    exp = Experiment(EVALS_ROOT / "experiments/selftest.yaml", tmp_path)
    exp.plan()
    exp.build_scripted()
    exp.play(workers=2)
    res = analysis.analyze(exp)
    by = {c["comparison"]: c for c in res["comparisons"]}
    lat = by["delayed_vs_base"]["metrics"]["input_latency_ms"]
    assert lat["lo"] > 300, lat
    fb = by["juiced_vs_base"]["metrics"]["feedback_motion"]
    assert fb["diff"] > 0, fb
    twin = by["twin"]["metrics"]["input_latency_ms"]
    assert abs(twin["diff"]) < 30, twin
    for c in res["comparisons"]:
        for jid in (exp.out / "plays").iterdir():
            assert (jid / "sheet.jpg").exists()


@pytest.mark.e2e
@needs_godot
def test_godot_adapter_measures_reference_platformer(tmp_path):
    from harness.adapters.godot import GodotAdapter

    brief = load_brief("briefs/flag-hop")
    plan = compile_plan(brief.input_plan, seed="ci")
    plan["duration_ms"] = 9000.0
    build = tmp_path / "build"
    shutil.copytree(EVALS_ROOT / "fixtures/flag-hop-godot", build)
    summary = GodotAdapter().play(build, brief, plan, tmp_path / "play", seed=7)
    assert summary["load_ok"] and summary["frames_captured"] > 200
    m = compute(tmp_path / "play", brief, plan)
    assert m["launch_ok"] == 1.0 and m["hooks_ok"] == 1.0
    assert m["jump_latency_ms"] is not None and m["jump_latency_ms"] <= 70
    assert m["restart_ok"] is None or m["restart_ok"] >= 0
