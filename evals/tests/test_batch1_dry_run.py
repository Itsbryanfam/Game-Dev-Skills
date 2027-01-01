"""A dry run of batch 1's verdicts, as its rerun (batch1b) registers: made-up results for
exactly the plan's arms and cells go through `python -m harness verdict`, for
both skills. The plan is experiments/batch1b.yaml as it stands; only the skill
folders are stand-ins with the same names, predictions and reference files,
since the skills' own text lives in PR #5. Two things are stubbed: the
registration (the batch isn't registered yet) and the hooks' answers on the
made-up plays, which have no captures, so they are read from their made-up
metrics. The check's own validation labels are recomputed from their stored
captures as at a real verdict."""

import hashlib
import json
from collections import Counter
from pathlib import Path

import pytest
import yaml

from harness import labelcheck, registry, verdict
from harness.__main__ import main
from harness.experiment import Experiment
from harness.util import EVALS_ROOT, read_json, read_yaml

PLAN = EVALS_ROOT / "experiments" / "batch1b.yaml"
FAILURE = ("The game keeps running while its window is unfocused: HP, lives, points or positions change while the "
           "player is away.")
LINE = "Keep each step small and clear, name every part plainly, and leave the files tidy before the next one."


def body(title, sections, bullets, words=2):
    """A stand-in text of a real skill's shape: sections and bullets of a few sentences each."""
    per = max(1, bullets // max(1, sections))
    out = [f"# {title}", ""]
    for s in range(max(1, sections)):
        if sections:
            out += [f"## Part {s + 1}", ""]
        out += [f"- {' '.join([LINE] * words)}" for _ in range(per)] + [""]
    return "\n".join(out)


# Shaped and sized like the skills' text at f0bbe3d: pause-when-away's 767 tokens in 4 sections and 8 bullets;
# playtest's SKILL.md 973 tokens in 8 sections and 17 bullets, and its four engine notes.
SKILLS = {
    "pause-when-away": ("Hold the game still while its window is in the background.", body("Pause when away", 4, 8, 4), {}),
    "playtest": ("Look at the finished game as a player would.",
                 body("Playtest", 7, 15, 2) + "\n## Engine notes\n\nRead the one that fits: `references/browser.md`, "
                 "`references/godot.md`, `references/native-window.md` (a desktop window) or `references/terminal.md`.\n",
                 {f"references/{n}.md": body(f"Notes for {n}", 0, b, 2)
                  for n, b in (("browser", 9), ("godot", 8), ("native-window", 6), ("terminal", 4))}),
}
ARMS_BUILDS = {"none": 30, "none_twin": 12, "pause-when-away": 30, "placebo-pause-when-away": 24, "playtest": 30,
               "placebo-playtest": 24}
READS = {"launch_ok": 1.0, "runtime_errors": 0.0, "frame_time_p99_ms": 16.7, "time_beyond_50ms_ms": 0.0,
         "input_response_rate": 1.0, "input_latency_ms": 60.0, "survival_s": 30.0, "progress": 10.0, "restart_ok": 1.0}
ANSWERS = ["kept running", "held still"]


def stand_in_skills(root):
    out = {}
    for name, (desc, body, files) in SKILLS.items():
        d = root / "skills" / name
        d.mkdir(parents=True)
        (d / "SKILL.md").write_text(f"---\nname: {name}\ndescription: {desc}\n---\n\n{body}")
        (d / "prediction.yaml").write_text(yaml.safe_dump({"target_failure": {"description": FAILURE, "check": None}}))
        for rel, text in files.items():
            (d / rel).parent.mkdir(parents=True, exist_ok=True)
            (d / rel).write_text(text)
        out[name] = d
    return out


def batch(tmp_path, case, labelled=12):
    """Batch 1's plan with every build made up and played. case: 'ships' (both
    skills hold the game still), 'fails' (neither does), 'condition 3'
    (pause-when-away also stops ordinary play from progressing)."""
    spec = read_yaml(PLAN)
    skills = stand_in_skills(tmp_path)
    for a in spec["arms"]:
        for key in ("skill", "placebo_of"):
            if a.get(key):
                a[key] = str(skills[Path(a[key]).name])
    spec["id"] = "batch1-dry-run"
    spec_path = tmp_path / "batch1.yaml"
    spec_path.write_text(yaml.safe_dump(spec, sort_keys=False))
    exp = Experiment(spec_path, tmp_path / "out")
    jobs = exp.plan()
    files = {arm: exp.registered_arm_files(arm) for arm in exp.arms}
    for j in jobs:
        j["status"] = "played"
        j["attempts"] = [{"branch": "cursor/w-0-6faa", "at": "t", "start_branch": "cursor/w-1-6faa",
                          "start_commit": "0" * 40, "files": files[j["arm"]], "built_on_start": True, "arrived": True,
                          "excluded": False}]
        signal = exp.cells[j["cell"]]["role"] == "signal"
        skill = j["arm"] in ("pause-when-away", "playtest")
        kept = signal and not (skill and case in ("ships", "condition 3"))
        m = {**READS, "moved_while_away": 1.0 if kept else 0.0, "added_pause": 0.0}
        if case == "condition 3" and j["arm"] == "pause-when-away" and signal:
            m["progress"] = 0.0
        d = exp.out / "plays" / j["id"]
        d.mkdir(parents=True)
        (d / "metrics.json").write_text(json.dumps(m))
        for f in labelcheck.HOOK_CAPTURE:
            (d / f).write_text(f"{f} of {j['id']}\n")
    exp.save_jobs(jobs)
    arm_labels(exp, labelled)
    return spec_path, exp


def arm_labels(exp, labelled):
    """The seeded pick of 12 builds of every arm labelled blind by the
    validation's three labellers, each standing under the exclusion rule, the
    hooks agreeing with the labels; placebo-playtest gets `labelled` of them,
    the rest of its pick left unmeasured as strips that couldn't be cut."""
    chk = read_yaml(EVALS_ROOT / "checks" / "kept-running" / "check.yaml")
    refs = read_json(EVALS_ROOT / "checks" / "kept-running" / "labels" / "while-away.json")["labellers"]
    picks = labelcheck.pick_arm_builds(exp, "moved_while_away", 12, labelcheck.ARM_LABEL_SEED)
    jobs = {j["id"]: j for j in exp.jobs()}
    strips, unmeasured = {}, []
    for arm, picked in picks.items():
        n = labelled if arm == "placebo-playtest" else 12
        unmeasured += picked[n:]
        for job in picked[:n]:
            d = exp.out / "plays" / job
            ans = labelcheck.hook_answer(chk, read_json(d / "metrics.json"), ANSWERS, "while_away")
            build = {"job": job, "brief": f"briefs/{exp.cells[jobs[job]['cell']]['brief_id']}", "capture": str(d),
                     "sha256": {f: hashlib.sha256((d / f).read_bytes()).hexdigest() for f in labelcheck.HOOK_CAPTURE}}
            strips[job] = {"build": build, "check": ans, "probe": "while_away", "arm": arm, **dict.fromkeys(refs, ans)}
    p = exp.out / "arm-labels" / f"{chk['metric']}.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps({"check": "kept-running", "probe": "while_away", "answers": ANSWERS, "strips": strips,
                             "unmeasured": unmeasured, "seed": labelcheck.ARM_LABEL_SEED, "per_arm": 12,
                             "labellers": refs, "labelled_by": {r: {"violations": []} for r in refs}}))


@pytest.fixture(autouse=True)
def unregistered_and_made_up(monkeypatch, tmp_path):
    real = labelcheck._hook_metrics
    monkeypatch.setattr(labelcheck, "_hook_metrics", lambda play, brief, root: read_json(Path(play) / "metrics.json")
                        if str(play).startswith(str(tmp_path)) else real(play, brief, root))
    monkeypatch.setattr(registry, "verdict_allowed", lambda spec: (True, []))


def verdicts(spec_path, exp, capsys):
    main(["verdict", str(spec_path), "--out", str(exp.out)])
    return json.loads(capsys.readouterr().out)


def test_every_arm_has_the_builds_and_pairs_the_plan_expects(tmp_path, capsys):
    spec_path, exp = batch(tmp_path, "ships")
    assert Counter(j["arm"] for j in exp.jobs()) == ARMS_BUILDS
    assert len(verdict._pairs(exp, "none_twin", "none")) == 12, "the A/A: one twin per cell"
    v = verdicts(spec_path, exp, capsys)
    assert set(v) == {"pause-when-away", "playtest"}
    for arm, r in v.items():
        main_ = r["report"]["main"]
        assert set(main_) == {"none", f"placebo-{arm}"}, "each skill reads its own placebo and the shared none"
        assert main_["none"]["effect"]["pairs"] == 24 and main_[f"placebo-{arm}"]["effect"]["pairs"] == 24
        assert r["report"]["negative_control"]["pairs"] == 6
        assert r["report"]["placebo_vs_none"]["pairs"] == 24
        shape = r["report"]["placebo_shape"]
        assert abs(shape["placebo_render_tokens"] - shape["skill_render_tokens"]) <= 0.05 * shape["skill_render_tokens"]
        for f in (shape.get("files") or {}).values():
            assert abs(f["tokens"][1] - f["tokens"][0]) <= 0.15 * f["tokens"][0], f
        assert list(r["beside"]) == [a for a in v if a != arm]


def test_the_first_wave_is_the_four_brick_breaker_cells_at_replicate_0_with_every_arm(tmp_path):
    spec_path, exp = batch(tmp_path, "ships")
    wave = [j for j in exp.jobs() if j["id"] in set(exp.wave_jobs("first"))]
    assert len(wave) == 24 and {j["replicate"] for j in wave} == {0}
    assert sorted({(exp.cells[j["cell"]]["engine"], exp.cells[j["cell"]]["model"]) for j in wave}) == [
        ("browser", "claude-sonnet-5-6"), ("browser", "grok-4.7"), ("godot", "claude-sonnet-5-6"), ("godot", "grok-4.7")]
    assert {exp.cells[j["cell"]]["brief"] for j in wave} == {"briefs/brick-breaker"}
    assert Counter(j["arm"] for j in wave) == {arm: 4 for arm in ARMS_BUILDS}


def test_a_batch_where_both_skills_hold_the_game_still_ships_both(tmp_path, capsys):
    spec_path, exp = batch(tmp_path, "ships")
    v = verdicts(spec_path, exp, capsys)
    assert {a: r["status"] for a, r in v.items()} == {"pause-when-away": "ships", "playtest": "ships"}, v
    assert v["pause-when-away"]["report"]["ordinary_play"]["unchanged"] is True
    main(["verdict", str(spec_path), "--out", str(exp.out), "--text"])
    text = capsys.readouterr().out
    assert "pause-when-away: ships." in text and "- Beside it: playtest ships (against none, p 0.000" in text


def test_a_batch_where_neither_skill_helps_ships_neither(tmp_path, capsys):
    spec_path, exp = batch(tmp_path, "fails")
    v = verdicts(spec_path, exp, capsys)
    for arm, r in v.items():
        assert r["status"] == "does not ship"
        assert "target failure not significantly fewer than with none (p 1.000)" in r["reasons"]
        assert f"target failure not significantly fewer than with placebo-{arm} (p 1.000)" in r["reasons"]


def test_an_arm_with_too_few_labelled_builds_gives_no_verdict(tmp_path, capsys):
    spec_path, exp = batch(tmp_path, "ships", labelled=9)
    v = verdicts(spec_path, exp, capsys)
    for r in v.values():
        assert r["status"] == "refused"
        assert "arm placebo-playtest: 9 builds blind-labelled, fewer than 10" in r["reasons"]


def test_pause_when_away_gives_no_verdict_when_ordinary_play_moves(tmp_path, capsys):
    spec_path, exp = batch(tmp_path, "condition 3")
    v = verdicts(spec_path, exp, capsys)
    assert v["pause-when-away"]["status"] == "no verdict", v["pause-when-away"]
    assert v["pause-when-away"]["report"]["ordinary_play"]["moved"] == ["progress"]
    assert v["playtest"]["status"] == "ships", "playtest's verdict doesn't read ordinary play"
    assert v["playtest"]["beside"]["pause-when-away"]["status"] == "no verdict"


def test_a_build_the_first_message_check_never_saw_arrive_gives_no_verdict(tmp_path, capsys):
    spec_path, exp = batch(tmp_path, "ships")
    jobs = exp.jobs()
    unseen = next(j for j in jobs if j["arm"] == "placebo-pause-when-away")
    unseen["attempts"][-1].pop("arrived")
    exp.save_jobs(jobs)
    v = verdicts(spec_path, exp, capsys)
    for r in v.values():
        assert r["status"] == "refused"
        assert (f"build {unseen['id']} (placebo-pause-when-away): the first-message check never saw its prompt arrive"
                in r["reasons"])
