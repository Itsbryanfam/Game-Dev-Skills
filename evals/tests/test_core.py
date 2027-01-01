import json
import tempfile
from pathlib import Path

import pytest

from harness import judge, stats
from harness.arms import build_arms
from harness.experiment import Experiment, blinding_violations
from harness.inputplan import compile_plan, held_keys_at
from harness.metrics import fn_event_motion, fn_restart_ok, fn_survival, load_capture, press_latencies
from harness.placebo import make_placebo
from harness.registry import verify
from harness.skills import load_skill
from harness.tokens import count_tokens
from harness.util import EVALS_ROOT, read_yaml

EXPERIMENTS = ["experiments/harness-validation.yaml", "experiments/pilot-baseline.yaml"]


# ---------- input plans ----------

def test_plan_is_deterministic_and_balanced():
    plan = read_yaml(EVALS_ROOT / "briefs/rock-dodge/brief.yaml")["input_plan"]
    a = compile_plan(plan, seed="r|1")
    b = compile_plan(plan, seed="r|1")
    c = compile_plan(plan, seed="r|2")
    assert a == b
    assert a["events"] != c["events"]
    for code in {e["code"] for e in a["events"]}:
        downs = [e for e in a["events"] if e["code"] == code]
        # Strictly alternating down/up per key, ending released.
        assert [e["down"] for e in downs] == [i % 2 == 0 for i in range(len(downs))]


def test_overlapping_holds_merge():
    plan = {"duration_ms": 1000, "steps": [{"from": 0, "to": 500, "hold_key": "ArrowRight"}, {"at": 100, "tap": "ArrowRight", "hold": 100}]}
    ev = compile_plan(plan, seed=0)["events"]
    assert [(e["t"], e["down"]) for e in ev] == [(0, True), (500, False)]
    assert held_keys_at(ev, 250) == {"ArrowRight"}


# ---------- placebo ----------

@pytest.mark.parametrize("skill_dir", ["controls/clear-feedback", "controls/weighty-controls"])
def test_placebo_matches_length_with_whole_sentences(skill_dir):
    skill = load_skill(EVALS_ROOT / skill_dir)
    placebo, info = make_placebo(skill, exclude_tags=skill.prediction["placebo"]["exclude_tags"])
    assert abs(info["ratio"] - 1) <= 0.03
    for line in placebo.body.splitlines():
        if line.startswith("- "):
            assert line.endswith("."), line
    assert not blinding_violations(placebo.render())


def test_placebo_respects_excluded_tags():
    skill = load_skill(EVALS_ROOT / "controls/clear-feedback")
    pool = read_yaml(EVALS_ROOT / "placebo/generic-advice.yaml")
    banned = {it["text"] for it in pool["items"] if {"feedback", "ui", "art"} & set(it["tags"])}
    placebo, _ = make_placebo(skill, exclude_tags=["feedback", "ui", "art"])
    assert not any(b in placebo.body for b in banned)


def test_harness_sets_placebo_exclusions_from_the_failure():
    from harness.placebo import OPENING, failure_words

    skill = load_skill(EVALS_ROOT / "controls/clear-feedback")
    failure = "the level timer keeps running after the player reaches the goal flag"
    words = failure_words(failure)
    assert {"timer", "reach", "goal", "flag"} <= words and not {"game", "player", "level"} & words
    placebo, info = make_placebo(skill, failure_text=failure, opening=OPENING)
    body_words = {w for line in placebo.body.splitlines()[3:] for w in failure_words(line)}
    assert not body_words & words
    assert OPENING in placebo.body and info["excluded_failure_words"] == sorted(words)
    assert abs(info["ratio"] - 1) < 0.1


# ---------- blinding ----------

@pytest.mark.parametrize("spec", EXPERIMENTS)
def test_builder_prompts_have_no_meta_words(spec):
    with tempfile.TemporaryDirectory() as d:
        exp = Experiment(spec, d)
        exp.plan()  # raises if any prompt contains a banned word
        for p in Path(d, "prompts").glob("*.md"):
            assert not blinding_violations(p.read_text())


def test_blinding_catches_meta_words():
    assert blinding_violations("Write a test for the judge") == ["judge", "test"]
    assert blinding_violations("Make a platformer with a flag") == []


def test_aa_twin_is_identical():
    arms = build_arms(read_yaml(EVALS_ROOT / "experiments/harness-validation.yaml"), EVALS_ROOT)
    assert [s.render() for s in arms["none"].skills] == [s.render() for s in arms["none_twin"].skills]


# ---------- stats ----------

def test_wilson_and_picks():
    lo, hi = stats.wilson(9, 10, 0.90)
    assert 0.65 < lo < 0.66 and 0.97 < hi < 0.98
    assert stats.picks_needed(0.75) == 28
    assert stats.critical_wins(28) == 19
    assert stats.binomial_power(28, 0.75) >= 0.80


def test_bootstrap_paired_effect_detects_shift_and_null():
    xs = [10.0 + i % 3 for i in range(30)]
    ys = [v - 5 for v in xs]
    e = stats.paired_effect(xs, ys)
    assert e["lo"] > 4.9 and e["hi"] < 5.1
    e0 = stats.paired_effect(xs, xs)
    assert e0["diff"] == 0


def test_holm_orders_and_caps():
    h = stats.holm({"a": 0.01, "b": 0.04, "c": 0.5}, alpha=0.10)
    assert h["a"]["p_holm"] == pytest.approx(0.03)
    assert h["b"]["p_holm"] == pytest.approx(0.08)
    assert h["c"]["p_holm"] == pytest.approx(0.5)
    assert h["a"]["reject"] and h["b"]["reject"] and not h["c"]["reject"]


def test_agreement_kappa():
    judge_v = {str(i): "x" if i % 2 else "y" for i in range(20)}
    same = stats.agreement(judge_v, dict(judge_v))
    assert same["agreement"] == 1.0 and same["kappa"] == pytest.approx(1.0)
    flipped = stats.agreement(judge_v, {k: "y" if v == "x" else "x" for k, v in judge_v.items()})
    assert flipped["agreement"] == 0.0


# ---------- judge ----------

def test_judge_orders_land_in_different_sessions(tmp_path):
    sheet = tmp_path / "s.jpg"
    from PIL import Image

    Image.new("RGB", (10, 10)).save(sheet)

    class B:
        text, controls = "a game", ["keys"]

    comps = [{"id": f"c{i}", "x": f"x{i}", "y": f"y{i}"} for i in range(9)]
    judge.prepare(comps, sheet_of=lambda j: sheet, brief_of=lambda j: B, out_dir=tmp_path, n_sessions=3)
    key = json.loads((tmp_path / "key.json").read_text())
    by = {}
    for v in key.values():
        by.setdefault(v["comparison"], set()).add(v["session"])
    assert all(len(s) == 2 for s in by.values())
    items = json.loads((tmp_path / "sessions/s1/items.json").read_text())
    names = {c["id"] for c in comps} | {c["x"] for c in comps} | {c["y"] for c in comps}
    values = {str(v) for it in items for v in it.values()}
    assert not names & values  # nothing shown to the judge names a build or a comparison
    import re

    for it in items:
        for k in ("game_a", "game_b"):
            assert re.fullmatch(r"[0-9a-f]{8}-[AB]\.jpg", Path(it[k]).name)


def test_judge_scores_cancel_position():
    js = [
        {"comparison": "c", "order": "xy", "overall": "A"},
        {"comparison": "c", "order": "yx", "overall": "A"},
        {"comparison": "d", "order": "xy", "overall": "A"},
        {"comparison": "d", "order": "yx", "overall": "B"},
    ]
    s = judge.x_scores(js, "overall")
    assert s == {"c": 0.5, "d": 1.0}


def test_judge_scores_need_both_orders():
    """One order alone carries the position preference the pairing cancels."""
    js = [
        {"comparison": "c", "order": "xy", "overall": "A"},
        {"comparison": "d", "order": "xy", "overall": "A"},
        {"comparison": "d", "order": "yx", "overall": None},
        {"comparison": "e", "order": "xy", "overall": "same"},
        {"comparison": "e", "order": "yx", "overall": "B"},
    ]
    assert judge.x_scores(js, "overall") == {"e": 0.75}


def test_invalid_judge_answers_are_not_ties(tmp_path, capsys):
    assert [judge.normalize(v) for v in ("A", " game b ", "Same", "", None, "tie", "C", 1)] == \
        ["A", "B", "same", None, None, None, None, None]
    (tmp_path / "sessions" / "s1").mkdir(parents=True)
    (tmp_path / "key.json").write_text(json.dumps({"i1": {"item": "i1", "comparison": "c", "order": "xy", "a": "x", "b": "y"}}))
    (tmp_path / "sessions" / "s1" / "verdicts.json").write_text(
        json.dumps([{"item": "i1", "overall": "A", "responsiveness": "tie", "clarity": "same"}]))
    js, _ = judge.collect(tmp_path)
    assert (js[0]["overall"], js[0]["responsiveness"], js[0]["clarity"], js[0]["polish"]) == ("A", None, "same", None)
    assert "2 answers were not A, B or same" in capsys.readouterr().err


def test_failed_builds_get_a_blank_recording(tmp_path):
    """judge-prepare copies both sheets of every planned pair, so one failed
    build used to stop judging for the whole experiment."""
    from PIL import Image

    exp = Experiment(EVALS_ROOT / "experiments/selftest.yaml", tmp_path)
    jobs = exp.plan()
    for j, status in zip(jobs, ["build_error", "dispatched", "built"]):
        j["status"] = status
    for j in jobs[3:]:
        j["status"] = "played"
    exp.save_jobs(jobs)
    assert exp.blank_unbuilt() == [jobs[0]["id"], jobs[1]["id"]]
    for j in jobs[:2]:
        assert Image.open(tmp_path / "plays" / j["id"] / "sheet.jpg").size == (1480, 400)
    assert not (tmp_path / "plays" / jobs[2]["id"]).exists()


def test_judge_instructions_identical_and_neutral():
    text = judge.instructions()
    for q in judge.DIMENSIONS.values():
        assert q in text
    assert "skill" not in text.lower() and "placebo" not in text.lower()


def test_model_families():
    assert judge.model_family("claude-sonnet-5-6") == "anthropic"
    assert judge.model_family("cursor-gemini-4-neon") == "google"
    assert judge.model_family("grok-4.7") == "xai"
    with pytest.raises(SystemExit):
        judge.check_families("claude-opus-5-5", "claude-sonnet-5-6")
    assert judge.check_families("claude-sonnet-5-6", "gemini-4-neon") == ("anthropic", "google")


# ---------- metrics on a synthetic capture ----------

def _capture(delay):
    events = [{"k": "tel", "t": 0.0}]
    tel = [{"t": 0.0, "e": "start"}]
    for f in range(0, 3000, 16):
        x = 100.0 + (max(0, f - 1000 - delay) * 0.3 if f > 1000 + delay else 0)
        events.append({"k": "pos", "t": float(f), "x": x, "y": 0.0})
    events.append({"k": "input", "t": 1000.0, "code": "ArrowRight", "down": True})
    events.append({"k": "input", "t": 1300.0, "code": "ArrowRight", "down": False})
    events.sort(key=lambda e: e["t"])
    return events, tel


@pytest.mark.parametrize("delay", [0, 400])
def test_latency_tracks_planted_delay(delay):
    events, tel = _capture(delay)
    ps = press_latencies(events, tel, {"ArrowRight": [1, 0]}, 3000)
    assert len(ps) == 1
    assert abs(ps[0]["latency_ms"] - delay) <= 32


def test_survival_and_restart():
    compiled = {"events": [{"t": 5000, "code": "KeyR", "down": True, "src": "restart"}], "duration_ms": 9000}
    tel = [{"t": 0, "e": "start"}, {"t": 2000, "e": "game_over"}, {"t": 5050, "e": "start"}]
    ctx = {"tel": tel, "duration": 9000, "compiled": compiled}
    assert fn_survival(ctx, {"start": "start", "end": "game_over", "cut_tag": "restart"}) == pytest.approx((2 + 3.95) / 2)
    assert fn_restart_ok(ctx, {"tag": "restart", "event": "start", "within_ms": 1500}) == 1.0


def test_payload_time_does_not_replace_capture_time(tmp_path):
    """A game that logs its own "t" (seconds since start, say) once overwrote
    the capture time: feedback became unobserved and restarts read as failed."""
    lines = [
        {"k": "tel", "t": 1000.0, "raw": json.dumps({"e": "start", "t": 0})},
        {"k": "tel", "t": 4000.0, "raw": json.dumps({"e": "hit", "t": 3.0, "x": 5})},
        {"k": "tel", "t": 5050.0, "raw": json.dumps({"event": "start", "t": 0.0})},
    ]
    (tmp_path / "events.jsonl").write_text("\n".join(json.dumps(x) for x in lines) + "\n")
    _, tel = load_capture(tmp_path)
    assert [e["t"] for e in tel] == [1000.0, 4000.0, 5050.0]
    assert [e.get("game_t") for e in tel] == [0, 3.0, 0.0]
    assert tel[1]["x"] == 5 and tel[1]["e"] == "hit"
    compiled = {"events": [{"t": 5000, "code": "KeyR", "down": True, "src": "restart"}], "duration_ms": 9000}
    ctx = {"tel": tel, "duration": 9000, "compiled": compiled,
           "motion": [(t, 1.0 if t <= 4000 else 4.0) for t in range(3000, 5000, 33)]}
    assert fn_restart_ok(ctx, {"tag": "restart", "event": "start", "within_ms": 1500}) == 1.0
    assert fn_event_motion(ctx, {"events": ["hit"], "window_ms": 600}) == pytest.approx(4.05 / 1.05, rel=0.02)


def test_unobserved_pairs_are_reported(capsys):
    from harness.analysis import failure_effect

    class Exp:
        spec = {"cells": [{"brief": "b", "engine": "browser"}]}

    check = {"metric": "feedback_motion", "fails_when": ["<", 3.0]}
    rows = {"x1": {"metrics": {"feedback_motion": 5.0}}, "y1": {"metrics": {"feedback_motion": 1.0}},
            "x2": {"metrics": {"feedback_motion": None, "launch_ok": 1.0}}, "y2": {"metrics": {"feedback_motion": 1.2}}}
    import harness.analysis as A
    orig = A.instances_for
    A.instances_for = lambda exp, comp: [{"id": "i1", "x": "x1", "y": "y1"}, {"id": "i2", "x": "x2", "y": "y2"}]
    try:
        counted = failure_effect(Exp(), {"id": "helpful_vs_none", "a": "x", "b": "y"}, rows, check)
        opted_out = failure_effect(Exp(), {"id": "helpful_vs_none", "a": "x", "b": "y"}, rows,
                                   {**check, "missing_counts_as_failure": False})
    finally:
        A.instances_for = orig
    assert counted["n"] == 2 and counted["unobserved"] == 0 and counted["missing_x"] == 1
    assert counted["failing_x_only"] == 0 and counted["both_fail"] == 1
    assert opted_out["n"] == 1 and opted_out["unobserved"] == 1 and opted_out["dropped"][0]["unobserved_in"] == ["x2"]
    err = capsys.readouterr().err
    assert "count as failures" in err and "1 of 2 pairs left out" in err


# ---------- registry ----------

@pytest.mark.parametrize("spec", ["experiments/harness-validation.yaml", "experiments/juice-dose.yaml"])
def test_registered_experiments_are_unchanged(spec):
    v = verify(EVALS_ROOT / spec)
    assert v["registered"]
    assert v["changed"] == [], f"frozen files changed after registration: {v['changed']}"


def test_the_registration_covers_a_skill_verdicts_check_with_its_question_labels_and_captures(tmp_path):
    import shutil

    import yaml

    from harness import registry

    labels = "checks/kept-running/labels/while-away.json"
    spec = {"id": "covers", "cells": [{"brief": "briefs/slide-tiles", "engine": "browser"}], "arms": [{"id": "none"}],
            "verdicts": {"skill": {"check": "checks/kept-running", "validation": {"labels": labels}}}}
    p = tmp_path / "spec.yaml"
    p.write_text(yaml.safe_dump(spec))
    files = registry.frozen_files(p)
    assert files["check:checks/kept-running"] == EVALS_ROOT / "checks" / "kept-running"
    assert files[f"labels:{labels}"] == EVALS_ROOT / labels
    strips = json.loads((EVALS_ROOT / labels).read_text())["strips"]
    assert all(s["build"]["sha256"] for s in strips.values()), "the labels pin each stored capture by hash"
    copy = tmp_path / "kept-running"
    shutil.copytree(EVALS_ROOT / "checks" / "kept-running", copy)
    before = registry._hash(copy)
    (copy / "QUESTION-while-away.md").write_text("Another question.")
    assert registry._hash(copy) != before


def test_token_counter_is_sane():
    assert 3 <= count_tokens("Make every game event obvious.") <= 10
