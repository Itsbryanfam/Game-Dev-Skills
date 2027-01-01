"""Ship rule v4 on synthetic batches: what ships, what stops, what is refused."""

import json
import random
from pathlib import Path

import pytest

from harness import labelcheck, registry, verdict
from harness.skills import Skill

CHECK = {"metric": "failure_seen", "fails_when": [">=", 1], "method": "state"}
VALIDATED = {"description": "the target failure", "check": CHECK,
             "validation": {"agreement": 0.92, "author": "author-agent", "approved_by": "reviewer-agent", "labels": None}}


HOOK_SEES = {}


def blind_labels(path):
    """24 no-skill builds on which the check and three blind labellers agree;
    each strip names its build's stored capture, where the hooks see the same."""
    strips = {}
    for i in range(24):
        d = path.parent / "plays" / f"u{i}"
        d.mkdir(parents=True, exist_ok=True)
        for f in labelcheck.HOOK_CAPTURE:
            (d / f).write_text(f"{f} of u{i}\n")
        HOOK_SEES[str(d)] = {"failure_seen": float(i % 2)}
        build = {"job": f"u{i}", "brief": "briefs/rock-dodge", "capture": str(d),
                 "sha256": {f: labelcheck._sha256(d / f) for f in labelcheck.HOOK_CAPTURE}}
        strips[f"u{i}"] = {"arm": "none", "build": build,
                           **dict.fromkeys(("check", "ref-a", "ref-b", "ref-c"), "fails" if i % 2 else "passes")}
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

    def cell(self, job):
        return self.cells[job["cell"]]


def arm_labels(exp, n=10):
    """The seeded pick of 12 measured builds of every arm, n of them labelled
    blind by the validation's labellers, each standing under the exclusion
    rule, the rest unmeasured; each strip's capture is its build's play, where
    the hooks agree with the labels."""
    strips, unmeasured = {}, []
    for arm, picked in labelcheck.pick_arm_builds(exp, "failure_seen", 12, labelcheck.ARM_LABEL_SEED).items():
        unmeasured += picked[n:]
        for i, job in enumerate(picked[:n]):
            d = exp.out / "plays" / job
            HOOK_SEES[str(d)] = {"failure_seen": float(i % 2)}
            build = {"job": job, "brief": "briefs/rock-dodge", "capture": str(d),
                     "sha256": {f: labelcheck._sha256(d / f) for f in labelcheck.HOOK_CAPTURE}}
            strips[f"{arm}-{i}"] = {"arm": arm, "build": build,
                                    **dict.fromkeys(("check", "ref-a", "ref-b", "ref-c"), "fails" if i % 2 else "passes")}
    p = exp.out / "arm-labels" / "failure_seen.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps({"answers": ["fails", "passes"], "strips": strips, "unmeasured": unmeasured,
                             "seed": labelcheck.ARM_LABEL_SEED, "per_arm": 12,
                             "labellers": {"check": {}, "ref-a": {"model": "claude-sonnet-5-6"},
                                           "ref-b": {"model": "grok-4.7"}, "ref-c": {"model": "gemini-4-neon"}},
                             "labelled_by": {r: {"violations": []} for r in ("ref-a", "ref-b", "ref-c")}}))
    return p


def make_batch(tmp_path, rates, n=48, negative=0, launch_fail=None, missing=None, prediction=VALIDATED, seed=1,
               arm_labelled=True, neg_pause=None):
    """rates: arm -> failure probability on signal cells; neg_pause: arm -> how
    often a negative-cell build adds a pause. Writes metrics.json per job."""
    rng = random.Random(seed)
    skill = Skill(name="skill-x", description="d", body="b", prediction={"target_failure": prediction})
    arms = {"none": Arm("none"), "placebo": Arm("placebo"), "skill": Arm("skill", [skill])}
    cells = [{"brief": "briefs/rd", "brief_id": "rd", "engine": "browser", "role": "signal"},
             {"brief": "briefs/neg", "brief_id": "neg", "engine": "browser", "role": "negative"}]
    jobs = []
    for cell, count in ((0, n), (1, negative)):
        for r in range(count):
            for arm in arms:
                jid = f"{arm}-{cell}-{r}"
                jobs.append({"id": jid, "cell": cell, "replicate": r, "arm": arm, "status": "played",
                             "attempts": [{"excluded": False}]})
                p = rates[arm] if cell == 0 else rates.get(f"neg_{arm}", rates["none"])
                m = {"failure_seen": 1.0 if rng.random() < p else 0.0, "launch_ok": 1.0, "runtime_errors": 0.0,
                     "frame_time_p99_ms": 17 + rng.random(), "time_beyond_50ms_ms": 0.0}
                if cell == 1 and neg_pause is not None:
                    m["added_pause"] = 1.0 if rng.random() < neg_pause.get(arm, 0) else 0.0
                if launch_fail and rng.random() < launch_fail.get(arm, 0):
                    m["launch_ok"] = 0.0
                if missing and rng.random() < missing.get(arm, 0):
                    m["failure_seen"] = None
                d = Path(tmp_path) / "plays" / jid
                d.mkdir(parents=True, exist_ok=True)
                (d / "metrics.json").write_text(json.dumps(m))
                for f in labelcheck.HOOK_CAPTURE:
                    (d / f).write_text(f"{f} of {jid}\n")
    exp = FakeExp(tmp_path, {"id": "t"}, cells, arms, jobs)
    if arm_labelled:
        arm_labels(exp)
    return exp


@pytest.fixture(autouse=True)
def registered(monkeypatch, tmp_path_factory):
    monkeypatch.setattr(registry, "verdict_allowed", lambda spec: (True, []))
    monkeypatch.setattr(labelcheck, "_hook_metrics", lambda play, brief, root: dict(HOOK_SEES[str(play)]))
    monkeypatch.setitem(VALIDATED["validation"], "labels", blind_labels(tmp_path_factory.mktemp("labels") / "check.json"))


def test_a_hook_check_needs_blind_labels_on_every_arm_of_the_batch(tmp_path):
    rates = {"none": 0.8, "placebo": 0.75, "skill": 0.05}
    v = verdict.skill_verdict(make_batch(tmp_path / "a", rates, negative=6, arm_labelled=False), "skill")
    assert v["status"] == "refused" and "no blind labels on builds from every arm of the batch" in json.dumps(v)
    exp = make_batch(tmp_path / "b", rates, negative=6)
    p = exp.out / "arm-labels" / "failure_seen.json"
    d = json.loads(p.read_text())
    for i in (1, 3, 5):
        d["strips"][f"skill-{i}"].update({"ref-a": "passes", "ref-b": "passes", "ref-c": "passes"})
    p.write_text(json.dumps(d))
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "refused" and v["reasons"] == ["arm skill: the hooks agree with the blind labels on 0.70 of its builds, below 0.85"]


NEUTRAL = {**VALIDATED, "check": {**CHECK, "negative_reads": {"added_pause": {"metric": "added_pause", "fails_when": [">=", 1]}}}}


def test_a_check_that_names_its_neutral_reads_is_judged_on_them_there(tmp_path):
    fixed_there_too = {"none": 0.8, "placebo": 0.75, "skill": 0.05, "neg_skill": 0.05}
    v = verdict.skill_verdict(make_batch(tmp_path / "a", fixed_there_too, negative=24), "skill")
    assert "negative-control brief: the target check moved where the skill should change nothing" in v["reasons"]
    v = verdict.skill_verdict(make_batch(tmp_path / "b", fixed_there_too, negative=24, prediction=NEUTRAL,
                                         neg_pause={}), "skill")
    assert v["status"] == "ships", v["reasons"]
    v = verdict.skill_verdict(make_batch(tmp_path / "c", fixed_there_too, negative=24, prediction=NEUTRAL,
                                         neg_pause={"skill": 0.6}), "skill")
    assert "negative-control brief: added_pause moved where the skill should change nothing" in v["reasons"]


def test_a_hook_check_whose_answers_changed_since_validation_is_refused(tmp_path):
    play = json.loads(Path(VALIDATED["validation"]["labels"]).read_text())["strips"]["u3"]["build"]["capture"]
    HOOK_SEES[play] = {"failure_seen": 0.0}
    try:
        v = verdict.skill_verdict(make_batch(tmp_path, {"none": 0.8, "placebo": 0.75, "skill": 0.05}, negative=6), "skill")
    finally:
        HOOK_SEES[play] = {"failure_seen": 1.0}
    assert v["status"] == "refused"
    assert "strip u3: the hooks now answer 'passes' on build u3, not the registered 'fails'" in json.dumps(v)


def test_a_skill_that_removes_its_failure_ships(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.75, "skill": 0.05}, negative=6)
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "ships", v["reasons"]
    assert "placebo_vs_none" in v["report"] and v["report"]["negative_control"]["pairs"] == 6


def test_a_useless_skill_stops_at_the_futility_look(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.5, "placebo": 0.5, "skill": 0.6}, seed=3)
    v = verdict.skill_verdict(exp, "skill", look="futility")
    assert v["status"] == "stopped for futility" and v["look"]["pairs"] == 12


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


def test_guardrail_noise_alone_does_not_block(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.8, "skill": 0.0}, launch_fail={"skill": 0.03, "none": 0.03})
    v = verdict.skill_verdict(exp, "skill")
    assert not v["report"]["guardrails"]["launch_ok"]["blocks"]


def test_each_verdict_shows_what_its_guardrails_can_catch(tmp_path):
    exp = make_batch(tmp_path, {"none": 0.8, "placebo": 0.8, "skill": 0.0})
    gp = verdict.skill_verdict(exp, "skill")["report"]["guardrail_power"]
    assert gp["pairs"] > 0 and "the guardrails catch a harm that breaks about half the builds" in gp["text"]
    p24 = verdict.guardrail_power(24)
    assert (p24["caught_half"], round(p24["caught_quarter"], 1)) == (0.88, 0.3)
    assert p24["text"].endswith("but not one that breaks a quarter (34%).")


def with_ordinary_play(exp, shift=None, seed=5):
    """Adds the six ordinary-play reads to every build; shift: read -> what the
    skill arm adds to it."""
    rng = random.Random(seed)
    for j in exp.jobs():
        p = exp.out / "plays" / j["id"] / "metrics.json"
        m = json.loads(p.read_text())
        m.update(input_response_rate=0.9 + rng.random() * 0.1, input_latency_ms=20 + rng.random() * 10,
                 survival_s=8 + rng.random() * 4, progress=float(rng.randint(3, 8)), restart_ok=1.0)
        if j["arm"] == "skill":
            for k, v in (shift or {}).items():
                m[k] += v
        p.write_text(json.dumps(m))
    exp.spec["verdicts"] = {"skill": {"agent_play": "left_out"}}
    return exp


def test_a_skill_whose_agent_play_is_left_out_needs_ordinary_play_unchanged(tmp_path):
    rates = {"none": 0.8, "placebo": 0.8, "skill": 0.0}
    v = verdict.skill_verdict(with_ordinary_play(make_batch(tmp_path / "a", rates)), "skill")
    assert v["status"] == "ships" and v["report"]["ordinary_play"]["unchanged"]
    v = verdict.skill_verdict(with_ordinary_play(make_batch(tmp_path / "b", rates), shift={"survival_s": 5.0}), "skill")
    assert v["status"] == "no verdict" and v["report"]["ordinary_play"]["moved"] == ["survival_s"], \
        "a batch that registered no agent-play set-up gives the skill no verdict"
    exp = with_ordinary_play(make_batch(tmp_path / "b2", rates), shift={"survival_s": 5.0})
    exp.spec["agent_play_setup"] = "two builds a session, rating test passed"
    assert verdict.skill_verdict(exp, "skill")["status"] == "waits for agent play"
    exp = make_batch(tmp_path / "c", rates)
    exp.spec["verdicts"] = {"skill": {"agent_play": "left_out"}}
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "no verdict" and "progress on rd" in v["report"]["ordinary_play"]["not_shown"], \
        "a read the request can't measure counts against the exception"


def test_ordinary_play_reads_only_the_play_before_focus_first_leaves():
    from harness import metrics

    ctx = {"events": [{"k": "pos", "t": t} for t in (100, 900, 1500)], "tel": [{"e": "start", "t": 50}, {"e": "game_over", "t": 1400}],
           "duration": 3000, "motion": [], "compiled": {"events": [{"t": 200, "src": "x", "down": True}, {"t": 1200, "src": "x", "down": True}],
                                                       "actions": [{"t": 1000, "focus": "away"}, {"t": 2000, "focus": "back"}]}}
    c = metrics.before_away(ctx)
    assert c["duration"] == 1000 and [e["t"] for e in c["events"]] == [100, 900] and [e["t"] for e in c["tel"]] == [50]
    assert [e["t"] for e in c["compiled"]["events"]] == [200]
    assert metrics.fn_survival(c, {"start": "start", "end": "game_over"}) == 0.95, "the round is cut where focus left"


def test_a_check_left_to_the_harness_owner_comes_from_the_batch_plan(tmp_path):
    import yaml

    rates = {"none": 0.8, "placebo": 0.8, "skill": 0.0}
    exp = make_batch(tmp_path / "a", rates, prediction={"description": "the target failure", "check": None})
    v = verdict.skill_verdict(exp, "skill")
    assert v["status"] == "refused" and "named neither in its prediction nor in the batch plan" in json.dumps(v)
    folder = tmp_path / "check"
    folder.mkdir()
    (folder / "check.yaml").write_text(yaml.safe_dump(CHECK))
    exp = make_batch(tmp_path / "b", rates, prediction={"description": "the target failure", "check": None})
    exp.spec["verdicts"] = {"skill": {"check": str(folder), "validation": dict(VALIDATED["validation"])}}
    assert verdict.skill_verdict(exp, "skill")["status"] == "ships"


def test_a_rendered_verdict_shows_exclusions_by_arm_and_the_guardrails_power(tmp_path):
    v = verdict.skill_verdict(make_batch(tmp_path, {"none": 0.8, "placebo": 0.8, "skill": 0.0}), "skill")
    text = verdict.render_skill_verdict(v)
    assert text.startswith("skill-x: ships.") and "Against none:" in text and "Against placebo:" in text
    assert "the guardrails catch a harm that breaks about half the builds" in text
    v["report"]["exclusions"] = verdict.exclusion_check({"none": {"runs": 30, "excluded": 0, "decided": 30},
                                                         "skill": {"runs": 30, "excluded": 4, "decided": 30}})
    text = verdict.render_skill_verdict(v)
    assert "Runs excluded under the isolation rule: none 0/30; skill 4/30 (p above none" in text


def test_the_placebos_length_and_shape_are_shown_beside_the_verdict():
    from types import SimpleNamespace

    info = {"skill_render_tokens": 2271, "placebo_render_tokens": 2258, "sections": [8, 10], "bullets": [17, 20],
            "files": {"references/desktop.md": {"of": "references/native-window.md", "tokens": [269, 255]}}}
    exp = SimpleNamespace(arms={"placebo": SimpleNamespace(info=info)})
    shape = verdict.placebo_shape(exp, "placebo")
    assert shape["sections"] == [8, 10] and verdict.placebo_shape(SimpleNamespace(arms={}), "placebo") is None
    text = verdict.render_skill_verdict({"skill": "s", "status": "ships", "report": {"placebo_shape": shape}})
    assert ("- Placebo: 2258 tokens to the skill's 2271; 10 sections and 20 bullets to the skill's 8 and 17; "
            "references/desktop.md 255 tokens to references/native-window.md's 269.") in text


def test_a_skill_arm_that_lost_more_builds_to_exclusion_must_still_pass_with_them_counted_against_it():
    main = {"none": {"effect": {"n": 24, "failing_x_only": 2, "failing_y_only": 9}, "pass": True},
            "placebo": {"effect": {"n": 24, "failing_x_only": 0, "failing_y_only": 20}, "pass": True}}
    excl = {"skill": {"excluded": 5}, "none": {"excluded": 1}, "placebo": {"excluded": 5}}
    b = verdict.exclusion_bound(main, excl, "skill")
    assert set(b) == {"none"}, "no bound where the skill arm lost no more than the other"
    assert b["none"]["k"] == 4 and not b["none"]["pass"], "2 against 9 passes; 6 against 9 doesn't"


def test_exclusions_are_counted_per_arm_and_by_cause():
    from types import SimpleNamespace

    jobs = [{"arm": "skill", "cell": 0, "attempts": [{"excluded": True, "exclusion_reasons": [
                {"rule": "filesystem-wide search"}, {"rule": "store"}]}, {"excluded": False}]},
            {"arm": "none", "cell": 0, "attempts": [{"excluded": False}]},
            {"arm": "skill", "cell": 1, "attempts": [{"excluded": True, "exclusion_reasons": [{"rule": "store"}]}]}]
    exp = SimpleNamespace(jobs=lambda: jobs, cells=[{"role": "signal"}, {"role": "negative"}])
    d = verdict.exclusions_detail(exp)
    assert d["skill"] == {"runs": 3, "excluded": 2, "replaced": 0, "by_cause": {"filesystem-wide search": 1, "store": 2},
                          "reported": {}}
    assert verdict.exclusions_detail(exp, role="signal")["skill"]["excluded"] == 1
