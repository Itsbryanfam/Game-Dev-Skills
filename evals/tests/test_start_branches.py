"""delivery: branch. Each attempt starts on a branch holding exactly its arm's
registered files; the builder does nothing to get them, and the verdict counts
a build only with the hashes it was made on."""

import hashlib
import json
import subprocess

import pytest
import yaml

from harness import sealed, verdict
from harness.experiment import Experiment
from harness.prompt import IN_CHECKOUT

BUILDER = {"runner": "sealed", "model": "claude-sonnet-5-6"}
SKILL_MD = """---
name: demo-skill
description: Keeps a small game honest. Use when making a small game.
---

# Demo skill

Read `references/notes.md` before you start.
"""
NOTES = "# Notes\n\nThe game holds still while its window is away.\n"
PREDICTION = {"target_failure": {"description": "the game keeps running while its window is away"}}
PLACEBO_REFERENCES = {"files": {"references/notes.md": {"path": "references/general.md", "title": "# General notes"}},
                      "pointer": "## Notes\n\nRead `references/general.md` before you start."}

sha = lambda b: hashlib.sha256(b).hexdigest()
git = lambda *a, cwd: subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture
def repo(tmp_path):
    origin = tmp_path / "origin.git"
    git("init", "-q", "--bare", str(origin), cwd=tmp_path)
    git("clone", "-q", str(origin), "repo", cwd=tmp_path)
    return tmp_path / "repo"


def skill_dir(tmp_path):
    d = tmp_path / "skills" / "demo-skill"
    (d / "references").mkdir(parents=True, exist_ok=True)
    (d / "SKILL.md").write_text(SKILL_MD)
    (d / "references" / "notes.md").write_text(NOTES)
    (d / "prediction.yaml").write_text(yaml.safe_dump(PREDICTION))
    return d


def write_spec(tmp_path, pins=True, placebo_pin=None, skill_pins=None):
    d = skill_dir(tmp_path)
    spec = {"id": "route", "pilot": True, "delivery": "branch", "replicates": 1, "builder": BUILDER,
            "cells": [{"brief": "briefs/slide-tiles", "engine": "browser"}],
            "arms": [{"id": "none"}, {"id": "demo", "skill": str(d)},
                     {"id": "placebo-demo", "placebo_of": str(d), "placebo_references": PLACEBO_REFERENCES,
                      **({"sha256": placebo_pin} if placebo_pin else {})}]}
    if pins:
        spec["skills"] = {"demo-skill": {"sha256": skill_pins or {
            "SKILL.md": sha(SKILL_MD.encode()), "references/notes.md": sha(NOTES.encode()), "prediction.yaml": "f" * 64}}}
    p = tmp_path / "spec.yaml"
    p.write_text(yaml.safe_dump(spec))
    return p


def experiment(tmp_path, **kw):
    """The batch with its placebo's files pinned by their hashes, as a registration pins them."""
    e = Experiment(write_spec(tmp_path, **kw), tmp_path / "out")
    placebo = e.arms["placebo-demo"].skills[0]
    pins = {"SKILL.md": sha(placebo.render().encode()), **{rel: sha(t.encode()) for rel, t in placebo.files.items()}}
    e = Experiment(write_spec(tmp_path, placebo_pin=pins, **kw), tmp_path / "out")
    e.plan()
    return e


def test_each_attempt_starts_on_a_branch_with_exactly_its_arms_files(tmp_path, repo):
    e = experiment(tmp_path)
    rows = e.dispatch_sealed(repo)
    jobs = {j["id"]: j for j in e.jobs()}
    by_arm = {jobs[r["job"]]["arm"]: r for r in rows}
    assert len({r["base_branch"] for r in rows}) == 3, "a start branch of its own for each attempt"
    seen = {}
    for arm, r in by_arm.items():
        a = jobs[r["job"]]["attempts"][-1]
        found, commit = sealed.branch_files(r["base_branch"], repo)
        assert found == a["files"] and commit == a["start_commit"] and a["start_branch"] == r["base_branch"]
        assert git("log", "-1", "--format=%an <%ae>|%cn <%ce>|%B", commit, cwd=repo) == (
            "Cursor Agent <cursoragent@cursor.com>|Cursor Agent <cursoragent@cursor.com>|Workspace")
        seen[arm] = sorted(found)
    assert seen["none"] == ["README.md"]
    assert seen["demo"] == [".cursor/skills/demo-skill/SKILL.md", ".cursor/skills/demo-skill/references/notes.md", "README.md"]
    assert seen["placebo-demo"] == [".cursor/skills/general-practice/SKILL.md",
                                    ".cursor/skills/general-practice/references/general.md", "README.md"]
    assert "prediction.yaml" not in str(seen), "only the files a builder gets: never the prediction"
    assert IN_CHECKOUT in by_arm["demo"]["prompt"] and IN_CHECKOUT in by_arm["placebo-demo"]["prompt"]
    assert "# Skills" not in by_arm["none"]["prompt"]


def test_a_file_that_differs_from_its_registered_hash_stops_the_dispatch(tmp_path, repo):
    e = experiment(tmp_path, skill_pins={"SKILL.md": sha(SKILL_MD.encode()), "references/notes.md": "0" * 64})
    with pytest.raises(SystemExit, match="notes.md differs from its registered hash"):
        e.dispatch_sealed(repo)
    assert all(j["status"] == "planned" and not j.get("attempts") for j in e.jobs()), "nothing dispatched"
    assert git("ls-remote", "--heads", "origin", cwd=repo) == "", "and the branches it made are deleted"


def test_a_delivered_file_without_a_registered_hash_stops_the_dispatch(tmp_path, repo):
    e = experiment(tmp_path, skill_pins={"SKILL.md": sha(SKILL_MD.encode())})
    with pytest.raises(SystemExit, match="notes.md isn't registered"):
        e.dispatch_sealed(repo)


def test_a_registered_batch_refuses_an_arm_whose_files_have_no_registered_hashes(tmp_path, repo):
    e = experiment(tmp_path, pins=False)
    e.spec["pilot"] = False
    with pytest.raises(SystemExit, match="arm demo: its files have no registered hashes"):
        e.dispatch_sealed(repo)


def test_the_dispatch_refuses_while_the_stores_hold_a_path_a_lookup_would_match(tmp_path, repo):
    e = experiment(tmp_path)
    stores = tmp_path / "stores"
    (stores / "proj" / "builds" / "x").mkdir(parents=True)
    assert e.dispatch_sealed(repo, store_root=stores), "an unmatched store lets it dispatch"
    for i, name in enumerate(["godot-export", "notes-on-Demo-Skill.md", "general-practice"]):
        e = experiment(tmp_path / f"again{i}")
        (stores / "proj" / "builds" / "x" / name).mkdir()
        with pytest.raises(SystemExit, match="the stores hold 1 paths a builder's lookup would match"):
            e.dispatch_sealed(repo, store_root=stores)
        (stores / "proj" / "builds" / "x" / name).rmdir()


def hand_in(repo, tmp_path, row, on_start=True):
    """A builder's hand-in: its game committed on top of its checkout, or on a branch with no history."""
    work = tmp_path / f"builder-{row['job']}"
    git("clone", "-q", "-b", row["base_branch"], str(repo / ".." / "origin.git"), str(work), cwd=tmp_path)
    if not on_start:
        git("checkout", "-q", "--orphan", "other", cwd=work)
        git("rm", "-rq", "--cached", ".", cwd=work)
    git("checkout", "-q", "-b", row["branch"], cwd=work)
    (work / "game").mkdir(exist_ok=True)
    (work / "game" / "index.html").write_text("<canvas></canvas>")
    git("add", "game", cwd=work)
    git("-c", "core.hooksPath=/dev/null", "-c", "user.name=Cursor Agent", "-c", "user.email=cursoragent@cursor.com",
        "commit", "-q", "-m", "Game", cwd=work)
    git("push", "-q", "origin", row["branch"], cwd=work)


def test_a_build_counts_only_if_it_was_made_on_its_start_branch(tmp_path, repo):
    e = experiment(tmp_path)
    rows = e.dispatch_sealed(repo)
    hand_in(repo, tmp_path, rows[0])
    hand_in(repo, tmp_path, rows[1], on_start=False)
    got = e.collect_sealed(repo)
    jobs = {j["id"]: j for j in e.jobs()}
    assert got == [rows[0]["job"]] and jobs[rows[0]["job"]]["attempts"][-1]["built_on_start"] is True
    other = jobs[rows[1]["job"]]
    assert other["status"] == "replace" and other["attempts"][-1]["replaced_for"] == "not built on its start branch"
    left = git("ls-remote", "--heads", "origin", cwd=repo)
    assert rows[0]["base_branch"] not in left and rows[1]["base_branch"] not in left, "start branches go once collected"
    assert rows[2]["base_branch"] in left


def started(e, rows, tmp_path):
    """Each builder starts, and the first-message check sees its prompt arrive."""
    e.record_agents({r["job"]: f"bc-{i}" for i, r in enumerate(rows)})
    for i, r in enumerate(rows):
        (tmp_path / "fetch" / f"bc-{i}").mkdir(parents=True)
        (tmp_path / "fetch" / f"bc-{i}" / "transcript.json").write_text(
            json.dumps({"messages": [{"role": "user", "text": r["prompt"]}]}))
    assert len(e.check_arrivals(tmp_path / "fetch")["arrived"]) == len(rows)


def test_the_verdict_refuses_a_build_whose_hashes_differ_from_its_arms(tmp_path, repo):
    e = experiment(tmp_path)
    rows = e.dispatch_sealed(repo)
    started(e, rows, tmp_path)
    for r in rows:
        hand_in(repo, tmp_path, r)
    e.collect_sealed(repo)
    assert verdict.delivery_problems(e) == []
    jobs = e.jobs()
    demo = next(j for j in jobs if j["arm"] == "demo")
    demo["attempts"][-1]["files"][".cursor/skills/demo-skill/SKILL.md"] = "0" * 64
    e.save_jobs(jobs)
    assert verdict.delivery_problems(e) == [
        f"build {demo['id']} (demo): .cursor/skills/demo-skill/SKILL.md differs from its registered hash"]


def test_the_verdict_refuses_a_build_the_first_message_check_never_saw_arrive(tmp_path, repo):
    e = experiment(tmp_path)
    rows = e.dispatch_sealed(repo)
    for r in rows:
        hand_in(repo, tmp_path, r)
    e.collect_sealed(repo)
    assert sorted(verdict.delivery_problems(e)) == sorted(
        f"build {j['id']} ({j['arm']}): the first-message check never saw its prompt arrive" for j in e.jobs())


def test_a_prompt_arrived_only_if_the_first_message_is_it_word_for_word():
    sent = "# Task\n\nMake the game.\n"
    said = lambda text: {"messages": [{"role": "user", "text": text}, {"role": "user", "text": sent}]}
    assert sealed.prompt_arrived(said("\n" + sent + "  \n"), sent)
    assert not sealed.prompt_arrived(said(sent.replace("game", "gmae")), sent)
    assert not sealed.prompt_arrived({"messages": []}, sent)


def test_replacements_are_counted_by_cause_and_held_to_the_exclusions_bound(tmp_path, repo):
    e = experiment(tmp_path)
    rows = e.dispatch_sealed(repo)
    demo = next(r for r in rows if r["job"] in {j["id"] for j in e.jobs() if j["arm"] == "demo"})
    assert e.record_replacement(demo["job"], "prompt not delivered exactly", repo) == "replace"
    assert demo["base_branch"] not in git("ls-remote", "--heads", "origin", cwd=repo)
    d = verdict.exclusions_detail(e)
    assert d["demo"] == {"runs": 1, "excluded": 0, "replaced": 1, "by_cause": {"prompt not delivered exactly": 1},
                         "reported": {}}
    main = {"none": {"effect": {"n": 24, "failing_x_only": 0, "failing_y_only": 8}}}
    b = verdict.exclusion_bound(main, {"demo": {"excluded": 1, "replaced": 2}, "none": {"excluded": 1}}, "demo")
    assert b["none"]["k"] == 2
