"""The six fixes held while controls-v3 ran, on synthetic data."""

import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image

from harness import arms as arms_mod
from harness import hookcheck, labelcheck, registry, verdict
from harness.util import read_yaml

RULE = read_yaml(Path(verdict.EVALS_ROOT) / "rules" / "ship-rule.yaml")


def rows_for(pairs):
    """pairs: list of (x_metrics, y_metrics) -> rows, inst."""
    rows, inst = {}, []
    for i, (x, y) in enumerate(pairs):
        rows[f"x{i}"], rows[f"y{i}"] = {"metrics": x}, {"metrics": y}
        inst.append({"x": f"x{i}", "y": f"y{i}"})
    return rows, inst


OK = {"launch_ok": 1.0, "runtime_errors": 0.0, "frame_time_p99_ms": 17.0, "time_beyond_50ms_ms": 0.0}


# 1. The four guardrails are one Holm family.
def test_one_guardrail_at_p_0_03_alone_no_longer_blocks():
    pairs = [({**OK, "launch_ok": 0.0}, OK)] * 5 + [(OK, OK)] * 19
    rows, inst = rows_for(pairs)
    g = verdict.guardrails(rows, inst, RULE)
    assert g["launch_ok"]["p_increase"] == pytest.approx(0.03125)
    assert g["launch_ok"]["p_holm"] == pytest.approx(0.125) and not g["launch_ok"]["blocks"]


def test_a_clear_guardrail_rise_still_blocks():
    pairs = [({**OK, "launch_ok": 0.0}, OK)] * 8 + [(OK, OK)] * 16
    rows, inst = rows_for(pairs)
    assert verdict.guardrails(rows, inst, RULE)["launch_ok"]["blocks"]


# 4. Unmeasurable builds are judged as exclusions are.
def batch_rows(missing):
    """missing: arm -> (builds, unmeasurable)."""
    rows = {}
    for arm, (n, k) in missing.items():
        for i in range(n):
            rows[f"{arm}{i}"] = {"job": {"arm": arm, "role": "signal"}, "metrics": {"m": None if i < k else 1.0}}
    return rows


def test_two_unmeasurable_of_eight_no_longer_hold_a_small_arm():
    mc = verdict.missing_check(batch_rows({"none": (24, 1), "harmful": (8, 2)}), {"metric": "m"}, rule=RULE)
    assert mc["by_arm"]["harmful"]["rate"] == 0.25 and mc["holds"] == []


def test_an_arm_unmeasurable_far_more_often_than_none_holds():
    mc = verdict.missing_check(batch_rows({"none": (24, 0), "skill": (24, 8)}), {"metric": "m"}, rule=RULE)
    assert any("skill" in h for h in mc["holds"])


def test_a_batch_the_check_cannot_read_holds():
    mc = verdict.missing_check(batch_rows({"none": (24, 5), "skill": (24, 5)}), {"metric": "m"}, rule=RULE)
    assert any("10 of 48" in h for h in mc["holds"])


# 2. Agreement is recomputed from the registered labels.
def write_validation(path, check_wrong_on):
    strips = {}
    for i in range(24):
        lab = "cut"
        strips[f"u{i}"] = {"arm": "none", "check": "shown" if i < check_wrong_on else lab,
                           "ref-a": lab, "ref-b": lab, "ref-c": lab}
    for i in range(12):
        strips[f"a{i}"] = {"arm": "helpful", "check": "shown", "ref-a": "shown", "ref-b": "shown", "ref-c": "cut"}
    path.write_text(json.dumps({"labellers": {"check": {}, "ref-a": {}, "ref-b": {}, "ref-c": {}}, "strips": strips,
                                "agreement": 1.0}))
    return path


def test_agreement_comes_from_the_labels_not_the_number_beside_them(tmp_path):
    good = labelcheck.recompute(write_validation(tmp_path / "good.json", 0))
    bad = labelcheck.recompute(write_validation(tmp_path / "bad.json", 6))
    assert good["agreement"] == 1.0 and good["n_unaided"] == 24
    assert good["labellers_vs_majority"]["ref-c"] == pytest.approx(24 / 36) and good["labellers_meeting_min"] == 2
    assert bad["agreement"] == 0.75
    tf = {"check": {"metric": "m", "method": "label"},
          "validation": {"agreement": 1.0, "labels": str(tmp_path / "bad.json")}}
    problems = verdict._validation_problems(tf, RULE["target_check"])
    assert problems and "0.75" in problems[0]


def test_a_latency_check_needs_the_hook_checked_against_video():
    tf = {"check": {"metric": "input_latency_ms", "fails_when": [">", 100]}, "validation": {}}
    assert "position hook" in verdict._validation_problems(tf, RULE["target_check"])[0]


# 3. Control verdicts need an untouched registration; a pilot says it is one.
class FakeExp:
    def __init__(self, out):
        self.out, self.spec_path = Path(out), Path(out) / "spec.yaml"
        self.spec = {"id": "t", "checks": [{"id": "helpful", "x": "skill", "y": "none", "failure": "x", "expect": "fewer"}],
                     "null_check": {"metrics": [], "family_alpha": 0.10}}
        self.cells = [{"brief_id": "rd", "engine": "browser", "role": "signal"}]
        self._jobs = [{"id": f"{a}{r}", "cell": 0, "replicate": r, "arm": a} for a in ("skill", "none") for r in range(12)]
        for j in self._jobs:
            d = self.out / "plays" / j["id"]
            d.mkdir(parents=True, exist_ok=True)
            (d / "metrics.json").write_text(json.dumps({"m": 0.0 if j["arm"] == "skill" else 1.0}))

    def jobs(self):
        return self._jobs


def test_control_verdicts_refuse_a_touched_registration_unless_a_pilot(tmp_path, monkeypatch):
    monkeypatch.setattr(verdict, "_check_of", lambda d: ({"description": "f"}, {"metric": "m", "fails_when": [">=", 1]}))
    monkeypatch.setattr(registry, "verdict_allowed", lambda spec: (False, ["registration void"]))
    exp = FakeExp(tmp_path)
    assert verdict.control_verdicts(exp)["status"] == "refused"
    pilot = verdict.control_verdicts(exp, pilot=True)
    assert pilot["status"] == "pilot" and pilot["registration"] == ["registration void"]
    assert "pilot, not a verdict" in verdict.render_controls(pilot)


# 5. The placebo's text is hashed, and a review by meaning can drop items.
def skill_dir(tmp_path):
    d = tmp_path / "smooth-x"
    d.mkdir()
    (d / "SKILL.md").write_text("---\nname: smooth-x\ndescription: Keep difficulty from jumping. Use when tuning a game.\n---\n\n"
                                "# Smooth it\n\nApply all of the following.\n\n- Raise difficulty in small steps.\n"
                                "- Warn before a hard section.\n- Test the hardest part twice.\n")
    (d / "prediction.yaml").write_text("target_failure:\n  description: The difficulty jumps without warning.\n"
                                       "  check: {metric: m, fails_when: ['>=', 1]}\n  validation: {author: me}\n")
    return d


def test_review_by_meaning_drops_items_and_approves_an_exact_text(tmp_path, monkeypatch):
    spec = {"arms": [{"id": "placebo", "placebo_of": str(skill_dir(tmp_path))}]}
    monkeypatch.setattr(arms_mod, "reviews", lambda: {})
    first = arms_mod.build_arms(spec, tmp_path)["placebo"]
    assert first.info["review"] is None and len(first.info["text_sha256"]) == 64
    dropped = next(b[2:] for b in first.skills[0].body.splitlines() if b.startswith("- "))
    monkeypatch.setattr(arms_mod, "reviews", lambda: {"smooth-x": {"exclude_items": [dropped]}})
    second = arms_mod.build_arms(spec, tmp_path)["placebo"]
    assert dropped not in second.skills[0].body and second.info["text_sha256"] != first.info["text_sha256"]
    approval = {"text_sha256": second.info["text_sha256"], "reviewed_by": "reviewer"}
    monkeypatch.setattr(arms_mod, "reviews", lambda: {"smooth-x": {"exclude_items": [dropped], "approved": [approval]}})
    assert arms_mod.build_arms(spec, tmp_path)["placebo"].info["review"] == approval


def test_the_placebo_command_prints_the_text_to_review_without_an_output_folder(capsys):
    from harness.__main__ import main

    main(["placebo", "experiments/harness-validation.yaml"])
    out = capsys.readouterr().out
    assert out.startswith("## placebo: placebo of clear-feedback\nsha256 ") and "# General practice" in out


# 6. The position hook checked against the video.
def synthetic_play(d, draw_lag_ms):
    d.mkdir(parents=True)
    (d / "frames").mkdir()
    events = [{"k": "tel", "t": 0.0, "raw": json.dumps({"e": "start"})}]
    presses = [(1000.0, "ArrowRight", 1), (2500.0, "ArrowLeft", -1), (4000.0, "ArrowRight", 1)]
    for t, code, _ in presses:
        events += [{"k": "input", "t": t, "code": code, "down": True}, {"k": "input", "t": t + 250, "code": code, "down": False}]

    def hook_x(t):
        x = 300.0
        for t0, _, sign in presses:
            if t > t0 + 10:
                x += sign * min(t - t0 - 10, 240) * 0.4
        return x

    t = -200.0
    while t < 5000:
        events.append({"k": "pos", "t": round(t, 2), "x": hook_x(t), "y": 500})
        t += 16.67
    meta, i, t = [], 0, -200.0
    while t < 5000:
        img = np.zeros((540, 960), dtype=np.uint8)
        x = int(round(hook_x(t - draw_lag_ms)))
        img[490:510, x - 15:x + 15] = 255
        img[200:220, 100:130] = 120
        i += 1
        Image.fromarray(img).save(d / "frames" / f"{i:06d}.jpg", quality=90)
        meta.append({"i": i, "t": round(t, 2), "file": f"{i:06d}.jpg"})
        t += 33.33
    events.sort(key=lambda e: e["t"])
    (d / "events.jsonl").write_text("\n".join(json.dumps(e) for e in events) + "\n")
    (d / "frames.jsonl").write_text("\n".join(json.dumps(m) for m in meta) + "\n")
    brief = SimpleNamespace(metrics={"input_latency_ms": {"fn": "latency", "keys": {"ArrowLeft": [-1, 0], "ArrowRight": [1, 0]}}})
    return hookcheck.press_onsets(d, brief, {"duration_ms": 5000.0})


def test_a_hook_that_matches_the_screen_agrees(tmp_path):
    assert hookcheck.build_result(synthetic_play(tmp_path / "a", 0), 33.33)["agrees"] is True


def test_a_screen_that_lags_the_hook_disagrees(tmp_path):
    r = hookcheck.build_result(synthetic_play(tmp_path / "b", 150), 33.33)
    assert r["agrees"] is False and r["median_lag_ms"] > 100


# Found by the pilot.
def test_quote_text_finds_the_answer_to_the_follow_up():
    from harness import sealed

    assert sealed.QUOTE_MARK in sealed.QUOTE_PROMPT
    t = {"messages": [{"role": "user", "text": "Make the game."}, {"role": "assistant", "text": "Done."},
                      {"role": "user", "text": sealed.QUOTE_PROMPT}, {"role": "assistant", "text": "- Grep: none"}]}
    assert sealed.quote_text(t) == "- Grep: none"
    assert sealed.quote_text({"messages": t["messages"][:2]}) is None


def test_build_minutes_count_the_build_turn_only(tmp_path):
    from harness import sealed, transcripts

    msgs = [{"role": "user", "text": "Make the game.", "timestamp_ms": "1000"},
            {"role": "assistant", "tool_calls": [{"tool_name": "run_terminal_cmd", "tool_args": {"command": "ls"},
                                                   "started_at_ms": "2000", "completed_at_ms": "3000"}],
             "timestamp_ms": "3000", "completed_at_ms": "3000"},
            {"role": "assistant", "text": "Done.", "timestamp_ms": "61000"},
            {"role": "user", "text": sealed.QUOTE_PROMPT, "timestamp_ms": "400000"},
            {"role": "assistant", "text": "- Grep: none", "timestamp_ms": "406000"}]
    p = tmp_path / "t.json"
    p.write_text(json.dumps({"messages": msgs}))
    s = transcripts.summarize(p)
    assert s["build_s"] == 60.0 and s["first_ms"] == 1000 and s["turns"] == 2

    notice = {"role": "user", "text": "Nobody can answer questions during this task.", "timestamp_ms": "20000"}
    late = [{"role": "assistant", "text": "Still building.", "timestamp_ms": "120000"}]
    p.write_text(json.dumps({"messages": msgs[:2] + [notice] + late + msgs[2:]}))
    s = transcripts.summarize(p)
    assert s["build_s"] == 119.0 and s["turns"] == 3, "a notice sent while it builds doesn't end the build"
    p.write_text(json.dumps({"messages": msgs[:3] + [{"role": "user", "text": "Thanks.", "timestamp_ms": "90000"}]}))
    assert transcripts.summarize(p)["build_s"] == 60.0, "with no follow-up, the second message still ends it"
