"""The dispatch steps: each row's options and silence limit, the dispatcher's
instructions, and the first-message check on every builder as it starts."""

import json

import yaml

from harness import dispatcher, sealed
from harness.experiment import Experiment
from harness.util import EVALS_ROOT, read_json, read_yaml

BUILDER = {"runner": "sealed", "model": "claude-sonnet-5-6", "reasoning": "medium"}


def experiment(tmp_path):
    spec = {"id": "steps", "pilot": True, "replicates": 1, "builder": BUILDER, "arms": [{"id": "none"}, {"id": "twin", "same_as": "none"}],
            "cells": [{"brief": "briefs/slide-tiles", "engine": "browser"}],
            "builder_options": {"claude-sonnet-5-6": {"reasoning_effort": "medium"}},
            "dispatch": {"silence_minutes": 60, "silence_minutes_by_arm": {"twin": 90}}}
    p = tmp_path / "spec.yaml"
    p.write_text(yaml.safe_dump(spec))
    e = Experiment(p, tmp_path / "out")
    e.plan()
    return e


def transcript(path, first):
    path.mkdir(parents=True)
    (path / "transcript.json").write_text(json.dumps({"messages": [{"role": "user", "text": first},
                                                                    {"role": "assistant", "text": "Starting."}]}))


def test_each_row_carries_its_model_options_and_its_arms_silence_limit(tmp_path):
    e = experiment(tmp_path)
    rows = {e.jobs()[i]["arm"]: r for i, r in enumerate(e.dispatch_sealed())}
    assert {a: (r["options"], r["silence_minutes"]) for a, r in rows.items()} == {
        "none": ({"reasoning_effort": "medium"}, 60), "twin": ({"reasoning_effort": "medium"}, 90)}
    assert read_yaml(EVALS_ROOT / "experiments" / "batch1.yaml")["dispatch"]["silence_minutes_by_arm"] == {"playtest": 90}


def test_the_dispatchers_instructions_name_each_rows_branch_limit_and_the_stop_step(tmp_path):
    e = experiment(tmp_path)
    rows = e.dispatch_sealed()
    paths = dispatcher.write_round(e, rows, 3, "experiments/steps.yaml")
    text = paths["instructions"].read_text()
    assert read_json(paths["rows"]) == rows
    assert '"base_branch": <the row\'s base_branch>' in text and "its row's `silence_minutes`" in text
    assert "stop each of them at once with StopAgent" in text and sealed.QUOTE_PROMPT.splitlines()[0] in text
    assert "-m harness agents experiments/steps.yaml" in text and "Game build 3.{k+1}" in text


def test_the_first_message_check_replaces_a_builder_whose_prompt_didnt_arrive(tmp_path):
    e = experiment(tmp_path)
    rows = e.dispatch_sealed()
    e.record_agents({rows[0]["job"]: "bc-a", rows[1]["job"]: "bc-b"})
    fetch = tmp_path / "fetch"
    transcript(fetch / "bc-a", rows[0]["prompt"])
    transcript(fetch / "bc-b", rows[1]["prompt"].replace("Make the game", "Make a game", 1))
    res = e.check_arrivals(fetch)
    assert res == {"arrived": [rows[0]["job"]], "stop": [{"job": rows[1]["job"], "agent": "bc-b"}], "not_fetched": []}
    jobs = {j["id"]: j for j in e.jobs()}
    assert jobs[rows[0]["job"]]["status"] == "dispatched" and jobs[rows[0]["job"]]["attempts"][-1]["arrived"] is True
    assert jobs[rows[1]["job"]]["status"] == "replace"
    assert jobs[rows[1]["job"]]["attempts"][-1]["replaced_for"] == "prompt not delivered exactly"
    assert e.check_arrivals(tmp_path / "nothing") == {"arrived": [], "stop": [], "not_fetched": [rows[0]["job"]]}


def test_a_builder_fetched_before_its_first_message_shows_is_not_yet_checked(tmp_path):
    e = experiment(tmp_path)
    rows = e.dispatch_sealed()
    e.record_agents({rows[0]["job"]: "bc-a", rows[1]["job"]: "bc-b"})
    for agent in ("bc-a", "bc-b"):
        (tmp_path / "fetch" / agent).mkdir(parents=True)
        (tmp_path / "fetch" / agent / "transcript.json").write_text(json.dumps({"messages": []}))
    assert e.check_arrivals(tmp_path / "fetch") == {"arrived": [], "stop": [], "not_fetched": [r["job"] for r in rows]}
    assert all(j["status"] == "dispatched" and "replaced_for" not in j["attempts"][-1] for j in e.jobs())
