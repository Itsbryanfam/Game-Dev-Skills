"""A hook check's registered answers are recomputed from each validation build's
stored capture, so a probe changed after validation can't lean on old answers."""

import json
import shutil

import pytest

from harness.briefs import load_brief
from harness.inputplan import compile_plan
from harness import labelcheck
from harness.labelcheck import hook_answer_problems, hook_strip
from harness.util import EVALS_ROOT

ANSWERS = ["kept going", "stopped"]
CHECK = {"metric": "kept_running", "method": "probes", "probes": {
    "while_away": {"metric": "moved_while_away", "fails_when": [">=", 1]},
    "after_return": {"metric": "resumed_on_its_own", "fails_when": [">=", 1]}}}


def capture(root, job, xs):
    """A Snake build's capture: the snake's head at each (t, x) while in play."""
    d = root / "plays" / job
    d.mkdir(parents=True)
    (d / "compiled_plan.json").write_text(json.dumps(compile_plan(load_brief(root / "briefs" / "snake").input_plan, seed=job)))
    ev = [{"k": "state", "t": t, "v": {"screen": "play", "head": {"x": x, "y": 5}, "length": 3, "points": 0}} for t, x in xs]
    (d / "events.jsonl").write_text("".join(json.dumps(e) + "\n" for e in ev))
    return d


@pytest.fixture
def labelled(tmp_path):
    shutil.copytree(EVALS_ROOT / "briefs" / "snake", tmp_path / "briefs" / "snake")
    kept = capture(tmp_path, "kept", [(21000, 5), (22100, 6), (23000, 7), (24000, 8)])
    paused = capture(tmp_path, "paused", [(21000, 5), (22100, 6)])
    strips = {}
    for sid, (d, probe) in {"s1": (kept, None), "s2": (paused, None), "s3": (kept, "while_away"),
                            "s4": (kept, "after_return")}.items():
        rec = hook_strip(d, "briefs/snake", d.name, CHECK, ANSWERS, probe=probe, root=tmp_path)
        strips[sid] = {"arm": "none", **rec, **dict.fromkeys(("ref-a", "ref-b", "ref-c"), rec["check"])}
    path = tmp_path / "labels.json"
    path.write_text(json.dumps({"answers": ANSWERS, "strips": strips, "labellers": ["check", "ref-a", "ref-b", "ref-c"]}))
    return tmp_path, path


def edit(path, fn):
    d = json.loads(path.read_text())
    fn(d["strips"])
    path.write_text(json.dumps(d))


def test_each_strip_names_its_build_and_the_hooks_answer_there(labelled):
    root, path = labelled
    s = json.loads(path.read_text())["strips"]
    assert [s[k]["check"] for k in ("s1", "s2", "s3", "s4")] == ["kept going", "stopped", "kept going", "stopped"]
    assert s["s1"]["build"]["capture"] == "plays/kept" and s["s1"]["build"]["brief"] == "briefs/snake"
    assert set(s["s1"]["build"]["sha256"]) == {"events.jsonl", "compiled_plan.json"} and "probe" not in s["s1"]
    assert hook_answer_problems(path, CHECK, root) == []


def test_a_probe_changed_after_validation_refuses_the_check(labelled):
    root, path = labelled
    stricter = {**CHECK, "probes": {**CHECK["probes"], "while_away": {"metric": "moved_while_away", "fails_when": [">", 1]}}}
    found = hook_answer_problems(path, stricter, root)
    assert found == ["strip s1: the hooks now answer 'stopped' on build kept, not the registered 'kept going'",
                     "strip s3: the hooks now answer 'stopped' on build kept, not the registered 'kept going'"]


def test_a_changed_or_missing_capture_refuses_the_check(labelled):
    root, path = labelled
    with open(root / "plays" / "paused" / "events.jsonl", "a") as f:
        f.write(json.dumps({"k": "state", "t": 25000, "v": {"screen": "play", "head": {"x": 9, "y": 5}}}) + "\n")
    (root / "plays" / "kept" / "compiled_plan.json").unlink()
    found = hook_answer_problems(path, CHECK, root)
    assert "strip s2: the capture of build paused changed since validation (events.jsonl)" in found
    assert sum("the capture of build kept has no compiled_plan.json" in p for p in found) == 3


def test_a_strip_without_its_build_or_with_another_answer_is_refused(labelled):
    root, path = labelled
    edit(path, lambda s: (s["s1"].pop("build"), s["s2"].update(check="kept going")))
    assert hook_answer_problems(path, CHECK, root) == [
        "strip s1 doesn't say which build it came from",
        "strip s2: the hooks now answer 'stopped' on build paused, not the registered 'kept going'"]


def test_strips_the_hooks_leave_unmeasured_stay_out_of_the_agreement(tmp_path):
    names = ["ref-a", "ref-b", "ref-c"]
    strips = {}
    for i in range(6):
        ans = "kept running" if i < 3 else "held still"
        strips[f"s{i}"] = {"build": {"job": f"j{i}"}, "check": ans, "arm": "none", **{n: ans for n in names}}
    strips["s6"] = {"build": {"job": "j6"}, "check": None, "arm": "none", **{n: "kept running" for n in names}}
    p = tmp_path / "labels.json"
    p.write_text(json.dumps({"answers": ["kept running", "held still"], "labellers": names, "strips": strips}))
    r = labelcheck.recompute(p)
    assert r["unmeasured_by_hooks"] == ["s6"] and r["n_unaided"] == 6 and r["agreement"] == 1.0
    assert r["per_answer"] == {"kept running": {"n": 3, "agree": 3}, "held still": {"n": 3, "agree": 3}}
