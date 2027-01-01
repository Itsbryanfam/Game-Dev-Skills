"""Steps of a batch that run after registration and so must be registered
code: every file under harness/ in the code hash, the workspace branch a
batch's builders start on, the exclusion rule over fetched transcripts with
the agents a builder started, and the verdict-time labels on every arm."""

import json
import shutil
import subprocess

import pytest
import yaml

from harness import labelcheck, probestrips, sealed, verdict
from harness.__main__ import main
from harness.exclusion import STARTED_RULE
from harness.experiment import Experiment
from harness.registry import CODE_GLOBS
from harness.util import EVALS_ROOT, read_json, read_yaml, write_json

BUILDER = {"runner": "sealed", "model": "claude-sonnet-5-6", "reasoning": "medium"}
CHILD = "bc-16225362-8088-558f-ad5f-884cb98cce50"
LIST = ("- Grep: none\n- Glob or file search: none\n- Codebase search: none\n- Web search: none\n- Web fetch: none\n"
        "- Browser navigation: none\n- MCP: none\n- Files: /workspace/game/game.js")
CHECK = "checks/kept-running"
LABELS = "checks/kept-running/labels/while-away.json"
git = lambda *a, cwd: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@localhost", *a], cwd=cwd,
                                     check=True, capture_output=True, text=True).stdout.strip()


def test_the_code_hash_covers_every_file_under_harness():
    root = EVALS_ROOT / "harness"
    hashed = {p for g in CODE_GLOBS for p in root.glob(g) if p.is_file()}
    every = {p for p in root.rglob("*") if p.is_file() and "__pycache__" not in p.parts}
    assert every - hashed == set()
    assert root / "adapters" / "us_keyboard_layout.json" in hashed


# -- the workspace branch ----------------------------------------------------------------

@pytest.fixture
def repo(tmp_path):
    origin = tmp_path / "origin.git"
    git("init", "-q", "--bare", str(origin), cwd=tmp_path)
    git("clone", "-q", str(origin), "repo", cwd=tmp_path)
    r = tmp_path / "repo"
    git("checkout", "-q", "--orphan", sealed.WORKSPACE_BRANCH, cwd=r)
    (r / "README.md").write_bytes(sealed.WORKSPACE_README)
    git("add", "README.md", cwd=r)
    git("commit", "-q", "-m", "Empty workspace", cwd=r)
    git("push", "-q", "origin", sealed.WORKSPACE_BRANCH, cwd=r)
    return r


def registered_inject(tmp_path):
    spec = {"id": "inject", "replicates": 1, "builder": BUILDER, "delivery": "inject", "arms": [{"id": "none"}],
            "cells": [{"brief": "briefs/slide-tiles", "engine": "browser"}]}
    p = tmp_path / "spec.yaml"
    p.write_text(yaml.safe_dump(spec))
    e = Experiment(p, tmp_path / "out")
    e.plan()
    return e


def test_a_registered_batch_dispatches_only_while_its_workspace_branch_holds_the_readme_alone(tmp_path, repo):
    e = registered_inject(tmp_path)
    with pytest.raises(SystemExit, match="needs repo="):
        e.dispatch_sealed()
    with pytest.raises(SystemExit, match="not registered"):
        e.dispatch_sealed(repo)
    (repo / "notes.md").write_text("Hints.\n")
    git("add", "notes.md", cwd=repo)
    git("commit", "-q", "-m", "Notes", cwd=repo)
    git("push", "-q", "origin", sealed.WORKSPACE_BRANCH, cwd=repo)
    with pytest.raises(SystemExit, match="not the workspace README alone"):
        e.dispatch_sealed(repo)


# -- the exclusion rule over fetched transcripts -------------------------------------------

def pilot(tmp_path, replicates=2):
    spec = {"id": "steps", "pilot": True, "replicates": replicates, "builder": BUILDER, "arms": [{"id": "none"}],
            "cells": [{"brief": "briefs/slide-tiles", "engine": "browser"}]}
    p = tmp_path / "spec.yaml"
    p.write_text(yaml.safe_dump(spec))
    e = Experiment(p, tmp_path / "out")
    e.plan()
    return p, e


def collected(e, agents):
    """Dispatched, with agents recorded and hand-ins collected."""
    rows = e.dispatch_sealed()
    e.record_agents({r["job"]: a for r, a in zip(rows, agents)})
    jobs = e.jobs()
    for j in jobs:
        j["status"] = "built"
    e.save_jobs(jobs)
    return [r["job"] for r in rows]


def builder(start_prompt=None, quotes=LIST, followed_up=True, named=True, t0=1000):
    msgs = [{"role": "user", "text": "Make the game."}]
    if start_prompt:
        value = {"agentId": CHILD, "cloudAgentBcId": CHILD} if named else {}
        msgs += [{"role": "assistant", "tool_calls": [{
                     "tool_call_id": "t1", "tool_name": "task_v2", "started_at_ms": t0, "completed_at_ms": t0 + 8000,
                     "tool_args": {"description": "Check the build", "prompt": start_prompt, "name": "explore"}}]},
                 {"role": "tool", "tool_call_id": "t1", "tool_name": "task_v2", "tool_result": {"value": value}}]
    msgs.append({"role": "assistant", "text": "Done and pushed."})
    if followed_up:
        msgs.append({"role": "user", "text": sealed.QUOTE_PROMPT})
    if quotes:
        msgs.append({"role": "assistant", "text": quotes})
    return {"messages": msgs}


def fetch(folder, agent, transcript):
    (folder / agent).mkdir(parents=True, exist_ok=True)
    write_json(folder / agent / "transcript.json", transcript)


def followed_up_at(e, job, at):
    jobs = e.jobs()
    next(j for j in jobs if j["id"] == job)["attempts"][-1]["follow_up_at"] = at
    e.save_jobs(jobs)


def test_a_build_waits_for_its_transcript_quotes_and_started_agents_then_is_judged_with_them(tmp_path):
    spec, e = pilot(tmp_path, replicates=3)
    a, b, c = (f"bc-aaaaaaaa-0000-0000-0000-00000000000{i}" for i in (1, 2, 3))
    first, second, third = collected(e, [a, b, c])
    f = tmp_path / "fetched"
    fetch(f, a, builder("Play the game and list what breaks."))
    fetch(f, b, builder(quotes=None))
    res = e.check_exclusions(f)
    assert res[first]["waiting"]["fetch"] == [CHILD]
    assert res[second]["waiting"]["quotes"] is False
    assert res[third] == {"waiting": {"transcript": False}}, "a build whose transcript isn't fetched isn't skipped"
    with pytest.raises(SystemExit, match="never recorded"):
        e.check_exclusions(f, final=[second])
    e.record_follow_up(second)
    with pytest.raises(SystemExit, match="younger than its silence limit of 60 minutes"):
        e.check_exclusions(f, final=[second])
    followed_up_at(e, first, "2026-01-01T00:00:00Z")
    with pytest.raises(SystemExit, match="it answered the follow-up"):
        e.check_exclusions(f, final=[first])
    followed_up_at(e, second, "2026-01-01T00:00:00Z")
    fetch(f, CHILD, {"messages": [{"role": "user", "text": "Play the game and list what breaks."},
                                  {"role": "assistant", "text": "Nothing breaks.\n\n" + LIST}]})
    jobs = e.jobs()
    next(j for j in jobs if j["id"] == second)["status"] = "played"
    e.save_jobs(jobs)
    res = e.check_exclusions(f, record=True, final=[second])
    assert res[first]["violations"] == [] and res[second]["violations"] == [], "a played build without a decision is judged"
    assert [r["rule"] for r in res[first]["reported"]] == ["started an agent without the rules"]
    assert verdict.exclusions_detail(e)["none"]["reported"] == {"started an agent without the rules": 1}
    assert e.check_exclusions(f) == {third: {"waiting": {"transcript": False}}}, "a decided build isn't judged again"


def test_a_start_whose_result_names_no_agent_waits_for_a_listing_of_its_window_with_every_agent_fetched(tmp_path):
    spec, e = pilot(tmp_path, replicates=1)
    a, other = "bc-aaaaaaaa-0000-0000-0000-000000000004", "bc-bbbbbbbb-0000-0000-0000-000000000005"
    [job] = collected(e, [a])
    f = tmp_path / "fetched"
    fetch(f, a, builder("Play the game.", named=False, t0=1_798_700_000_000))
    window = sealed.child_window(sealed.agent_starts(read_json(f / a / "transcript.json")))
    assert e.check_exclusions(f)[job]["waiting"]["list_created_between"] == [window]
    write_json(f / "listings" / "one.json", {"created_after": window[0], "created_before": window[1],
                                             "agents": [CHILD, {"bcId": other}]})
    assert e.check_exclusions(f)[job]["waiting"]["list_created_between"], "every listed agent must be fetched"
    fetch(f, CHILD, {"messages": [{"role": "user", "text": "Play the game."}, {"role": "assistant", "text": LIST}]})
    fetch(f, other, {"messages": [{"role": "user", "text": "Another task."}, {"role": "assistant", "text": "Done."}]})
    res = e.check_exclusions(f)
    assert res[job]["violations"] == [] and [r["rule"] for r in res[job]["reported"]] == ["started an agent without the rules"]


def test_a_started_agent_that_breaks_the_rule_excludes_the_build_from_the_command_line(tmp_path, capsys):
    spec, e = pilot(tmp_path, replicates=1)
    a = "bc-aaaaaaaa-0000-0000-0000-000000000003"
    [job] = collected(e, [a])
    f = tmp_path / "fetched"
    fetch(f, a, builder(STARTED_RULE + "\n\nPlay the game."))
    fetch(f, CHILD, {"messages": [
        {"role": "user", "text": STARTED_RULE + "\n\nPlay the game."},
        {"role": "assistant", "tool_calls": [{"tool_call_id": "c1", "tool_name": "run_terminal_cmd",
                                              "tool_args": {"command": "ls /cursor/stores"}}]},
        {"role": "tool", "tool_call_id": "c1", "tool_name": "run_terminal_cmd", "tool_result": {"value": {"output": ""}}},
        {"role": "assistant", "text": LIST}]})
    main(["exclusions", str(spec), "--out", str(e.out), "--fetch", str(f), "--record"])
    res = json.loads(capsys.readouterr().out)
    assert res[job]["violations"] and all(v["tool"].startswith(f"agent {CHILD}") for v in res[job]["violations"])
    assert res[job]["reported"] == [] and res[job]["status"] == "replace"


def test_the_verdict_refuses_a_counted_build_the_exclusion_rule_never_judged(tmp_path):
    spec, e = pilot(tmp_path, replicates=1)
    [job] = collected(e, ["bc-aaaaaaaa-0000-0000-0000-000000000006"])
    assert verdict.exclusion_decision_problems(e) == [f"build {job} (none): the exclusion rule never judged it"]
    e.record_exclusion(job, [])
    assert verdict.exclusion_decision_problems(e) == []


# -- verdict-time labels on every arm --------------------------------------------------------

def labelled_builds():
    """Validation builds the hooks measured, as stand-ins for a batch's plays:
    brick-breaker's kept running and slide-tiles' held still."""
    d = read_json(EVALS_ROOT / LABELS)
    by = {}
    for s in d["strips"].values():
        if s["check"] is not None and s["build"]["brief"] in ("briefs/brick-breaker", "briefs/slide-tiles"):
            by.setdefault(s["build"]["brief"], []).append((s["build"]["job"], s["check"]))
    return by


def played(tmp_path):
    by = labelled_builds()
    spec = {"id": "arm-labels", "pilot": True, "replicates": 2, "builder": BUILDER,
            "arms": [{"id": "none"}, {"id": "twin", "same_as": "none"}],
            "cells": [{"brief": "briefs/brick-breaker", "engine": "browser"}, {"brief": "briefs/slide-tiles", "engine": "browser"}],
            "verdicts": {"twin": {"check": CHECK, "validation": {"labels": LABELS}}}}
    p = tmp_path / "spec.yaml"
    p.write_text(yaml.safe_dump(spec))
    e = Experiment(p, tmp_path / "out")
    e.plan()
    jobs, answers = e.jobs(), {}
    pools = {b: list(v) for b, v in by.items()}
    for j in jobs:
        brief = e.cell(j)["brief"]
        src, answer = pools[brief].pop()
        play = e.out / "plays" / j["id"]
        play.mkdir(parents=True)
        for f in ("events.jsonl", "compiled_plan.json", "metrics.json"):
            shutil.copyfile(EVALS_ROOT / "checks/kept-running/labels/while-away-captures" / src / f, play / f)
        j.update(status="played", attempts=[{"agent": f"bc-{j['id']}", "branch": sealed.new_branch()}])
        answers[j["id"]] = answer
    e.save_jobs(jobs)
    return e, answers


def test_each_arms_builds_are_picked_from_measured_counted_builds_with_a_fixed_seed(tmp_path):
    e, _ = played(tmp_path)
    picks = labelcheck.pick_arm_builds(e, "moved_while_away", 3)
    assert picks == labelcheck.pick_arm_builds(e, "moved_while_away", 3)
    cell = {j["id"]: e.cell(j)["brief"] for j in e.jobs()}
    assert {a: len(v) for a, v in picks.items()} == {"none": 3, "twin": 3}
    assert all({cell[j] for j in v} == {"briefs/brick-breaker", "briefs/slide-tiles"} for v in picks.values()), \
        "taken in turn from each request"
    jobs = e.jobs()
    jobs[0]["attempts"][-1]["excluded"] = True
    e.save_jobs(jobs)
    assert jobs[0]["id"] not in labelcheck.pick_arm_builds(e, "moved_while_away", 3)[jobs[0]["arm"]]


def labeller(prompt, command=None):
    calls = []
    if command:
        calls = [{"role": "assistant", "tool_calls": [{"tool_call_id": "c1", "tool_name": "run_terminal_cmd",
                                                       "tool_args": {"command": command}}]},
                 {"role": "tool", "tool_call_id": "c1", "tool_name": "run_terminal_cmd", "tool_result": {"value": {"output": ""}}}]
    return {"messages": [{"role": "user", "text": prompt}, *calls, {"role": "assistant", "text": "Labelled."},
                         {"role": "user", "text": sealed.QUOTE_PROMPT}, {"role": "assistant", "text": LIST}]}


def test_the_verdict_reads_labels_made_and_collected_by_the_registered_steps(tmp_path, monkeypatch):
    e, answers = played(tmp_path)
    pushed, closed, handins = [], [], {}

    def cut(items, probe, out_dir, key_path, seed):
        key = {f"s{i:02d}": {"job": it["job"], "probe": probe} for i, it in enumerate(items)}
        (out_dir / "strips").mkdir(parents=True)
        for sid in key:
            (out_dir / "strips" / f"{sid}.jpg").write_bytes(b"jpg")
        write_json(key_path, {"strips": key, "unmeasured": [], "order": list(key)})
        return key, []

    monkeypatch.setattr(probestrips, "make_label_set", cut)
    monkeypatch.setattr(labelcheck, "push_label_set", lambda strips, question, branch, repo: pushed.append((question, branch)))
    monkeypatch.setattr(labelcheck, "close_label_set", lambda branch, repo: closed.append(branch))
    monkeypatch.setattr(labelcheck, "collect_labels", lambda branch, dest, repo: handins[branch])

    made = labelcheck.arm_label_set(e, CHECK, LABELS, "unused", 12)
    assert made["per_arm"] == {"none": 4, "twin": 4} and pushed[0][0] == EVALS_ROOT / read_json(EVALS_ROOT / LABELS)["question"]
    draft = read_json(e.out / "arm-labels" / "kept_running-set" / "draft.json")
    assert {x["build"]["job"]: x["check"] for x in draft["strips"].values()} == answers, "the hooks' answers recomputed"
    rows = read_json(e.out / "arm-labels" / "kept_running-set" / "labellers.json")
    assert [r["model"] for r in rows] == read_json(EVALS_ROOT / LABELS)["labellers"]
    assert all(r["base_branch"] == made["label_set"] and sealed.RULE in r["prompt"] and labelcheck.LABELLER_TASK in r["prompt"]
               and f"git checkout -b {r['handin']}" in r["prompt"] for r in rows)

    with pytest.raises(SystemExit, match="no recorded exclusion"):
        labelcheck.replace_labeller(e, CHECK, rows[0]["model"], "no reason")
    agents = {r["model"]: f"bc-0000000{i}-0000-0000-0000-000000000000" for i, r in enumerate(rows)}
    labelcheck.arm_label_agents(e, CHECK, agents)
    f = tmp_path / "fetched"
    fetch(f, agents[rows[0]["model"]], labeller(rows[0]["prompt"], "ls /cursor/stores"))
    fetch(f, agents[rows[1]["model"]], labeller(rows[1]["prompt"] + " Also count the levels."))
    fetch(f, agents[rows[2]["model"]], labeller(rows[2]["prompt"]))
    write_json(f / "index.json", {"agents": [{"bcId": agents[rows[2]["model"]], "originalModelName": "claude-sonnet-5-6"}]})
    res = labelcheck.collect_arm_labels(e, CHECK, "unused", f)
    assert list(res["excluded"]) == [rows[0]["model"]] and res["not_arrived"] == [rows[1]["model"]]
    assert res["wrong_model"] == {rows[2]["model"]: "claude-sonnet-5-6"} and not res["waiting"]
    recorded = read_json(e.out / "arm-labels" / "kept_running-set" / "labellers.json")
    assert recorded[0]["violations"] and recorded[1]["not_arrived"] and recorded[2]["wrong_model"] == "claude-sonnet-5-6"
    fresh = [labelcheck.replace_labeller(e, CHECK, r["model"], "replaced") for r in rows]
    assert all(n["handin"] not in {r["handin"] for r in rows} and n["replaces"] == "replaced" for n in fresh)
    ids = {n["model"]: f"bc-0000001{i}-0000-0000-0000-000000000000" for i, n in enumerate(fresh)}
    labelcheck.arm_label_agents(e, CHECK, ids)
    assert set(labelcheck.collect_arm_labels(e, CHECK, "unused", f)["waiting"]) == set(ids)
    for n in fresh:
        fetch(f, ids[n["model"]], labeller(n["prompt"]))
    write_json(f / "index.json", {"agents": [{"bcId": ids[n["model"]], "originalModelName": n["model"] + "-high"} for n in fresh]})
    sids = {x["build"]["job"]: sid for sid, x in draft["strips"].items()}
    for n in fresh:
        handins[n["handin"]] = {sids[job]: {"away": "the ball moved", "answer": a} for job, a in answers.items()}
    res = labelcheck.collect_arm_labels(e, CHECK, "unused", f)
    assert closed == [made["label_set"]]
    check = read_yaml(EVALS_ROOT / CHECK / "check.yaml")
    agree = labelcheck.arm_agreement(res["written"], ["none", "twin"])
    assert {a: (v["n"], v["agreement"]) for a, v in agree.items()} == {"none": (4, 1.0), "twin": (4, 1.0)}
    assert labelcheck.hook_answer_problems(res["written"], check) == []
    tc = read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")["target_check"]
    fewer = ["arm none: 4 builds blind-labelled, fewer than 10", "arm twin: 4 builds blind-labelled, fewer than 10"]
    assert verdict._arm_label_problems(e, check, tc, {"labels": LABELS}) == fewer, "made by the registered steps"


def test_the_verdict_checks_where_the_arm_labels_come_from(tmp_path):
    e, answers = played(tmp_path)
    check = read_yaml(EVALS_ROOT / CHECK / "check.yaml")
    tc = read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")["target_check"]
    refs = read_json(EVALS_ROOT / LABELS)["labellers"]
    picks = labelcheck.pick_arm_builds(e, "moved_while_away", 12)
    strips = {}
    for arm, jobs in picks.items():
        for job in jobs:
            d = e.out / "plays" / job
            strips[job] = {**labelcheck.hook_strip(d, e.cell(next(j for j in e.jobs() if j["id"] == job))["brief"], job,
                                                   check, ["kept running", "held still"], probe="while_away"),
                           "arm": arm, **dict.fromkeys(refs, answers[job])}
    good = {"answers": ["kept running", "held still"], "strips": strips, "unmeasured": [], "seed": labelcheck.ARM_LABEL_SEED,
            "per_arm": 12, "labellers": refs, "labelled_by": {r: {"violations": []} for r in refs}}
    path = e.out / "arm-labels" / "kept_running.json"
    path.parent.mkdir(parents=True)
    problems = lambda d: (write_json(path, d), verdict._arm_label_problems(e, check, tc, {"labels": LABELS}))[1]
    base = problems(good)
    assert all("fewer than 10" in x for x in base)
    assert any("registered seed" in x for x in problems({**good, "seed": "another"}))
    assert any("aren't the seeded pick" in x for x in problems({**good, "unmeasured": ["0000000x"]}))
    assert any("aren't the validation's" in x for x in problems({**good, "labellers": refs[:2] + ["claude-sonnet-5-6"]}))
    assert any("no recorded standing" in x for x in problems({**good, "labelled_by": {**good["labelled_by"], refs[0]: {}}}))
    job = next(iter(strips))
    (e.out / "plays" / job / "events.jsonl").write_text("{}\n")
    assert any(f"isn't build {job}'s play" in x for x in problems(good))
