"""A pilot whose requests change between waves keeps every job in its cell."""

import pytest
import yaml

from harness.experiment import Experiment

BUILDER = {"runner": "sealed", "model": "claude-sonnet-5-6"}


def write_spec(path, cells, pilot=True):
    spec = {"id": "rev", "cells": cells, "replicates": 2, "builder": BUILDER, "arms": [{"id": "none"}]}
    if pilot:
        spec["pilot"] = True
    path.write_text(yaml.safe_dump(spec))
    return path


def cell(brief, **kw):
    return {"brief": f"briefs/{brief}", "engine": "browser", **kw}


@pytest.fixture
def planned(tmp_path):
    spec = write_spec(tmp_path / "spec.yaml", [cell("slide-tiles"), cell("tetris")])
    e = Experiment(spec, tmp_path / "out")
    jobs = e.plan()
    tetris = [j for j in jobs if j["brief"] == "tetris"]
    tetris[0]["status"] = "built"
    e.save_jobs(jobs)
    return spec, tmp_path / "out", {j["id"]: j for j in jobs}, tetris


def test_a_retired_cell_keeps_its_builds_and_new_cells_are_planned(planned):
    spec, out, before, tetris = planned
    write_spec(spec, [cell("slide-tiles"), cell("tetris", retired=True), cell("snake")])
    e = Experiment(spec, out)
    dropped, added = e.revise()
    assert [j["id"] for j in dropped] == [tetris[1]["id"]]
    assert not (out / "prompts" / f"{tetris[1]['id']}.md").exists()
    assert sorted(j["brief"] for j in added) == ["snake", "snake"] and all(j["cell"] == 2 for j in added)
    assert all((out / "prompts" / f"{j['id']}.md").read_text().strip() for j in added)
    after = {j["id"]: j for j in e.jobs()}
    assert after[tetris[0]["id"]]["status"] == "built" and after[tetris[0]["id"]]["cell"] == 1
    for jid, j in before.items():
        if j["brief"] == "slide-tiles":
            assert after[jid] == j
    assert len(after) == 5
    assert e.revise() == ([], []), "revising again changes nothing"


def test_a_retired_cell_is_never_dispatched_again(planned):
    spec, out, _, tetris = planned
    write_spec(spec, [cell("slide-tiles"), cell("tetris", retired=True), cell("snake")])
    e = Experiment(spec, out)
    e.revise()
    jobs = e.jobs()
    for j in jobs:
        if j["id"] == tetris[0]["id"]:
            j["status"] = "replace"
    e.save_jobs(jobs)
    sent = {r["job"] for r in e.dispatch_sealed()}
    assert tetris[0]["id"] not in sent and len(sent) == 4


def test_a_retired_request_can_move_to_its_own_brief(planned, tmp_path):
    spec, out, _, tetris = planned
    write_spec(spec, [cell("slide-tiles"), cell("rock-dodge-b1", retired=True)])
    e = Experiment(spec, out)
    e.revise()
    assert {j["brief"] for j in e.jobs() if j["cell"] == 1} == {"rock-dodge-b1"}


def test_moved_cells_and_registered_experiments_are_refused(planned):
    spec, out, _, _ = planned
    write_spec(spec, [cell("tetris"), cell("slide-tiles")])
    with pytest.raises(SystemExit, match="no longer matches"):
        Experiment(spec, out).revise()
    write_spec(spec, [cell("slide-tiles"), cell("tetris")], pilot=False)
    with pytest.raises(SystemExit, match="only a pilot"):
        Experiment(spec, out).revise()


def test_a_fresh_plan_skips_retired_cells(tmp_path):
    spec = write_spec(tmp_path / "spec.yaml", [cell("slide-tiles"), cell("tetris", retired=True)])
    assert {j["brief"] for j in Experiment(spec, tmp_path / "out").plan()} == {"slide-tiles"}


def test_a_status_set_while_a_build_plays_stands(planned):
    spec, out, _before, tetris = planned
    e = Experiment(spec, out)
    jobs = e.jobs()
    built = next(j for j in jobs if j["id"] == tetris[0]["id"])
    built["status"] = "replace"
    e.save_jobs(jobs)
    e._mark_played(tetris[0]["id"])
    assert next(j for j in e.jobs() if j["id"] == tetris[0]["id"])["status"] == "replace", "an exclusion made mid-play stands"
    jobs = e.jobs()
    next(j for j in jobs if j["id"] == tetris[0]["id"])["status"] = "built"
    e.save_jobs(jobs)
    e._mark_played(tetris[0]["id"])
    assert next(j for j in e.jobs() if j["id"] == tetris[0]["id"])["status"] == "played"


def test_a_build_the_changed_rule_lets_stand_comes_back(planned):
    spec, out, _before, tetris = planned
    e = Experiment(spec, out)
    jid = tetris[0]["id"]
    jobs = e.jobs()
    next(j for j in jobs if j["id"] == jid)["attempts"] = [{"branch": "cursor/w-1-6faa", "at": "t"}]
    e.save_jobs(jobs)
    (out / "builds" / jid).mkdir(parents=True)
    (out / "builds" / jid / "index.html").write_text("<canvas>")
    found = [{"rule": "filesystem-wide search", "tool": "run_terminal_cmd", "text": "find / -name chrome"}]
    assert e.record_exclusion(jid, found) == "replace" and not (out / "builds" / jid).exists()
    assert e.rejudge(jid, []) == "built"
    j = next(x for x in e.jobs() if x["id"] == jid)
    assert (out / "builds" / jid / "index.html").exists()
    assert j["attempts"][-1]["excluded"] is False and j["attempts"][-1]["rejudged"][0]["was"] == found
    assert e.rejudge(jid, found) == "replace", "and the other way, it is set aside again"


def test_an_arm_can_be_built_only_on_cells_of_some_roles(tmp_path):
    spec = tmp_path / "spec.yaml"
    spec.write_text(yaml.safe_dump({
        "id": "roles", "replicates": 2, "builder": BUILDER,
        "cells": [cell("rock-dodge-b1", role="signal"), cell("slide-tiles", role="negative", replicates=1)],
        "arms": [{"id": "none"}, {"id": "none_twin", "same_as": "none", "replicates": 1},
                 {"id": "placebo_only_signal", "same_as": "none", "roles": ["signal"]}]}))
    jobs = Experiment(spec, tmp_path / "out").plan()
    count = lambda arm, brief: sum(1 for j in jobs if j["arm"] == arm and j["brief"] == brief)
    assert (count("none", "rock-dodge-b1"), count("none", "slide-tiles")) == (2, 1)
    assert (count("none_twin", "rock-dodge-b1"), count("none_twin", "slide-tiles")) == (1, 1), "one twin per cell"
    assert (count("placebo_only_signal", "rock-dodge-b1"), count("placebo_only_signal", "slide-tiles")) == (2, 0)
