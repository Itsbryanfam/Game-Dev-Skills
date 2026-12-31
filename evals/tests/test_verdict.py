"""Ship rule v4 on synthetic batches: what ships, what stops, what is refused."""

import json
import random
from pathlib import Path

import pytest

from harness import registry, verdict
from harness.skills import Skill

CHECK = {"metric": "failure_seen", "fails_when": [">=", 1], "method": "state"}
VALIDATED = {"description": "the target failure", "check": CHECK,
             "validation": {"agreement": 0.92, "author": "author-agent", "approved_by": "reviewer-agent", "labels": None}}


def blind_labels(path):
    """24 no-skill builds on which the check and three blind labellers agree."""
    strips = {f"u{i}": {"arm": "none", **dict.fromkeys(("check", "ref-a", "ref-b", "ref-c"), "fails" if i % 2 else "passes")}
              for i in range(24)}
    path.write_text(json.dumps({"answers": ["fails", "passes"], "strips": strips,
                                "labellers": {"check": {}, "ref-a": {"model": "claude-sonnet-5-6"},
                                              "ref-b": {"model": "grok-4.7"}, "ref-c": {"model": "gemini-4-neon"}}}))
    return str(path)


class Arm:
    def __init__(self, kind, skills=(), info=None):
        self.kind, self.skills, self.info = kind, list(skills), info or {}


class FakeExp:
    def __init__(self, out, spec, cells, arms, jobs):
        self.out, self.spec, self.cells, self.arms, self._jobs = Path(out), spec, cells, arms, jobs
        self.spec_path = self.out / "spec.yaml"

    def jobs(self):
        return self._jobs


def make_batch(tmp_path, rates, n=48, negative=0, launch_fail=None, missing=None, prediction=VALIDATED, seed=1, kind="fix"):
    """rates: arm -> failure probability on signal cells. Writes metrics.json per job."""
    rng = random.Random(seed)
    skill = Skill(name="skill-x", description="d", body="b", prediction={"kind": kind, "target_failure": prediction})
    arms = {"none": Arm("none"), "placebo": Arm("placebo"), "skill": Arm("skill", [skill])}
    cells = [{"brief_id": "rd", "engine": "browser", "role": "signal"}, {"brief_id": "neg", "engine": "browser", "role": "negative"}]
    jobs = []
    for cell, count in ((0, n), (1, negative)):
        for r in range(count):
            for arm in arms:
                jid = f"{arm}-{cell}-{r}"
                jobs.append({"id": jid, "cell": cell, "replicate": r, "arm": arm})
                p = rates[arm] if cell == 0 else rates["none"]
                m = {"failure_seen": 1.0 if rng.random() < p else 0.0, "launch_ok": 1.0, "runtime_errors": 0.0,
                     "frame_time_p99_ms": 17 + rng.random(), "time_beyond_50ms_ms": 0.0}
                if launch_fail and rng.random() < launch_fail.get(arm, 0):
                    m["launch_ok"] = 0.0
                if missing and rng.random() < missing.get(arm, 0):
                    m["failure_seen"] = None
                d = Path(tmp_path) / "plays" / jid
                d.mkdir(parents=True, exist_ok=True)
                (d / "metrics.json").write_text(json.dumps(m))
    return FakeExp(tmp_path, {"id": "t"}, cells, arms, jobs)


@pytest.fixture(autouse=True)
def registered(monkeypatch, tmp_path_factory):
    monkeypatch.setattr(registry, "verdict_allowed", lambda spec: (True, []))
    monkeypatch.setitem(VALIDATED["validation"], "labels", blind_labels(tmp_path_factory.mktemp("labels") / "check.json"))


def test_a_skill_that_removes_its_failure_ships(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.75, "skill": 0.05}, negative=6)
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "ships", v["reasons"]
    assert "placebo_vs_none" in v["report"] and v["report"]["negative_control"]["pairs"] == 6


def test_a_useless_skill_stops_at_the_futility_look(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.5, "placebo": 0.5, "skill": 0.6}, seed=3)
    v = verdict.skill_verdict(exp, "skill", look="futility")
    assert v["status"] == "stopped for futility" and v["look"]["pairs"] == 24


def test_an_unvalidated_check_is_refused(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.8, "skill": 0.0},
                     prediction={**VALIDATED, "validation": {"agreement": 0.92, "author": "a", "approved_by": "a"}})
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "refused"


def test_unmeasurable_builds_count_as_failures_and_hold_when_common(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.8, "skill": 0.0}, missing={"skill": 0.3})
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "held"


def test_a_significant_rise_in_launch_failures_blocks(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.8, "skill": 0.0}, launch_fail={"skill": 0.35})
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "does not ship"
    assert any("launch_ok" in r for r in v["reasons"])


def test_fisher_one_sided():
    from harness.stats import fisher_one_sided

    assert fisher_one_sided(0, 24, 0, 24) == 1.0
    assert fisher_one_sided(6, 24, 0, 24) < 0.05
    assert fisher_one_sided(2, 24, 1, 24) > 0.3
    assert abs(fisher_one_sided(3, 10, 0, 10) - 0.105) < 0.01


def test_exclusions_that_track_an_arm_hold_the_batch():
    from harness.verdict import exclusion_check

    even = exclusion_check({"none": {"runs": 26, "excluded": 2}, "helpful": {"runs": 26, "excluded": 2}})
    assert even["holds"] == []
    skewed = exclusion_check({"none": {"runs": 24, "excluded": 0}, "helpful": {"runs": 30, "excluded": 6}})
    assert any("significantly" in h for h in skewed["holds"])
    small_arm = exclusion_check({"none": {"runs": 24, "excluded": 1}, "harmful": {"runs": 8, "excluded": 2},
                                 "helpful": {"runs": 24, "excluded": 1}})
    assert small_arm["holds"] == []  # two ordinary exclusions in an arm of 8 don't hold a healthy batch
    failing = exclusion_check({"none": {"runs": 24, "excluded": 4}, "placebo": {"runs": 24, "excluded": 4},
                               "helpful": {"runs": 24, "excluded": 4}})
    assert [h for h in failing["holds"] if "in the batch" in h]


def test_skill_verdict_is_held_by_exclusions(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.8, "skill": 0.0})
    exp.exclusions_by_arm = lambda: {"none": {"runs": 48, "excluded": 0}, "placebo": {"runs": 48, "excluded": 1},
                                     "skill": {"runs": 56, "excluded": 8}}
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "held"


def test_the_prediction_must_say_fix_or_taste(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.75, "skill": 0.05}, kind=None)
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "refused" and any("fix or taste" in r for r in v["reasons"])


def test_a_taste_skill_ships_only_when_calibrated_players_prefer_it(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.75, "skill": 0.05}, kind="taste")
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "does not ship" and any("taste skill" in r for r in v["reasons"])
    won = {"counted": True, "scored_pairs": 24, "sum_difference": 30, "p_prefers_skill": 0.002, "p_prefers_other": 0.999, "parts": 3}
    assert verdict.skill_verdict(exp, "skill", agent_play=won)["status"] == "ships"
    assert verdict.skill_verdict(exp, "skill", agent_play={**won, "counted": False})["status"] == "does not ship"
    one_part = verdict.skill_verdict(exp, "skill", agent_play={**won, "parts": 1})
    assert one_part["status"] == "does not ship" and any("session agent-play set-up" in r for r in one_part["reasons"])
    from harness import panel

    sessions = panel.session_preference([panel.pair_preference({f: 1 for f in panel.FAMILIES})] * 12, {"counted": True})
    assert verdict.skill_verdict(exp, "skill", agent_play=sessions)["status"] == "ships"


def test_calibrated_players_can_block_a_fix_skill(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.75, "skill": 0.05})
    lost = {"counted": True, "scored_pairs": 24, "sum_difference": -30, "p_prefers_skill": 0.999, "p_prefers_other": 0.002, "parts": 1}
    v = verdict.skill_verdict(exp, "skill", agent_play=lost)
    assert v["status"] == "does not ship" and v["report"]["agent_players"]["kind"] == "fix"
    assert verdict.skill_verdict(exp, "skill", agent_play={**lost, "counted": False})["status"] == "ships"


def test_guardrail_noise_alone_does_not_block(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.8, "skill": 0.0}, launch_fail={"skill": 0.03, "none": 0.03})
    v = verdict.skill_verdict(exp, "skill")
    assert not v["report"]["guardrails"]["launch_ok"]["blocks"]
