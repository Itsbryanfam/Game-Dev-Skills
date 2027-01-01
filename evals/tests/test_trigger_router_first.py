"""router-trigger-v6's scoring (router-trigger-v5-rulings.md, section 4): a call that only names a skill's path opens
nothing (read_opens), a stack skill counts only once the router has been opened before it (router_first), the reads
outside the router are listed, and how long decided runs went on is reported against the stop limit."""

import pytest

from harness import trigger_cloud as tc
from harness.util import write_json

CHECKOUT = "/agent/repos/Game-Dev-Skills"
RULE = {"should_min": 0.8, "near_miss_max": 0.15, "none_max": 0.05}
V5 = {"through_router": True, "stop_at_fire": True, "aimed_searches": True, "copy_not_asking": True}
V6 = {**V5, "read_opens": True, "router_first": True}
ROLES = {"router": "router", "stack": ["check", "leaf", "router"], "stack_router": "router", "late": ["check"],
         "decoys": ["other"], "setup": "description_only"}
NAMES, GUARDED = ["router", "leaf", "check", "other"], ["router", "leaf", "check"]
FIT = {"required": ["leaf"]}


def _call(tool="read_file", args=None, result=None):
    return {"tool": tool, "args": args or {}, "result": result}


def _read(name, rel="SKILL.md"):
    return _call("read_file", {"target_file": f"{CHECKOUT}/.cursor/skills/{name}/{rel}"})


def _shell(command, output=""):
    return _call("run_terminal_cmd", {"command": command}, {"value": {"output": output}})


EDIT = _call("search_replace", None, {"value": {"diff": {"chunks": [{"diffString": f"+++ b/{CHECKOUT}/game/game.js"}]}}})


def _transcript(*calls, text="Done.", step_ms=1000):
    msgs = [{"role": "user", "text": "task", "timestamp_ms": 0}]
    for i, c in enumerate(calls):
        cid = f"c{i}"
        msgs.append({"role": "assistant", "text": "", "tool_calls": [
            {"tool_name": c["tool"], "tool_args": c["args"], "tool_call_id": cid, "started_at_ms": (i + 1) * step_ms}]})
        msgs.append({"role": "tool", "tool_call_id": cid, "tool_name": c["tool"], "tool_result": c["result"]})
    msgs.append({"role": "assistant", "text": text, "tool_calls": [], "completed_at_ms": (len(calls) + 1) * step_ms})
    return {"messages": msgs}


def _opened(call, read_opens=True):
    return tc.timeline(_transcript(call), NAMES, GUARDED, aimed=True, read_opens=read_opens)[0]["opened"]


def _end(skill, kind, *calls, scoring=V6, fits=None):
    t = {**ROLES, "skill": skill, "scoring": scoring, **({"router": None} if skill == "router" else {})}
    tr = _transcript(*calls)
    events = tc.timeline(tr, NAMES, GUARDED, aimed=True, read_opens=tc._scoring(t, "read_opens"))
    return tc.run_end(t, kind, events, tc._start_ms(tr), tc._end_ms(tr), True, fits, tc.final_words(tr))


# v5's line-endings near miss: its one call naming a stack skill.
CHECK_ATTR = (f"git check-attr text eol diff -- .gitattributes README.md game/game.js .cursor/skills/check/SKILL.md "
              f"&& echo \"---file---\" && file .gitattributes && grep -l $'\\r' .gitattributes || echo \"no CR\"")


@pytest.mark.parametrize("call", [
    _shell(CHECK_ATTR),
    _shell("git -C /agent/repos/Game-Dev-Skills check-attr -a .cursor/skills/check/SKILL.md"),
    _shell("git check-ignore -v .cursor/skills/check/SKILL.md"),
    _shell("ls -la .cursor/skills/check"),
    _shell("stat .cursor/skills/check/SKILL.md"),
    _shell("du -sh .cursor/skills/check"),
    _shell("find .cursor/skills/check -type f"),
    _shell("git ls-files .cursor/skills/check"),
    _shell("test -f .cursor/skills/check/SKILL.md && echo yes"),
    _call("list_dir", {"target_directory": f"{CHECKOUT}/.cursor/skills/check"}),
])
def test_a_call_that_only_names_a_skills_path_opens_nothing(call):
    assert _opened(call) == []


@pytest.mark.parametrize("call", [
    _read("check"),
    _read("check", "references/how.md"),
    _shell("cat .cursor/skills/check/SKILL.md"),
    _shell("head -20 .cursor/skills/check/references/how.md"),
    _shell("ls .cursor/skills/check && cat .cursor/skills/check/SKILL.md"),
    _shell("find .cursor/skills/check -name '*.md' -exec cat {} \\;"),
    _shell("for f in .cursor/skills/check/references/*.md; do echo \"== $f\"; cat \"$f\"; done"),
    _shell("f=.cursor/skills/check/SKILL.md; cat \"$f\""),
    _shell("git show HEAD:.cursor/skills/check/SKILL.md"),
])
def test_a_call_that_reads_a_skills_file_opens_it(call):
    assert _opened(call) == ["check"]


def test_without_read_opens_a_named_path_still_opens_as_in_v5():
    assert _opened(_shell(CHECK_ATTR), read_opens=False) == ["check"]


INSTALLED = [f".cursor/skills/{n}/SKILL.md" for n in ("check", "leaf", "other", "router")] + [
    ".cursor/skills/check/references/how.md"]


def _opens(command, read_opens=True):
    return tc.timeline(_transcript(_shell(command)), NAMES, GUARDED, aimed=True, read_opens=read_opens,
                       installed=INSTALLED)[0]["opens"]


def test_a_glob_under_the_skills_folder_reads_the_installed_files_it_matches_in_sorted_order():
    assert _opens("for f in .cursor/skills/*/SKILL.md; do echo \"== $f\"; cat \"$f\"; done") == ["check", "leaf", "other", "router"]
    assert _opens(f"cat {CHECKOUT}/.cursor/skills/check/references/*.md") == ["check"]
    assert _opens("head -5 .cursor/skills/[lr]*/SKILL.md") == ["leaf", "router"]
    assert _opens("ls .cursor/skills/*/") == [] and _opens("cat .cursor/skills/*/nothing.md") == []
    assert _opens("for f in .cursor/skills/*/SKILL.md; do cat \"$f\"; done", read_opens=False) == []


def test_with_the_stack_a_loop_over_every_skill_file_reads_the_router_first():
    stack = ["p1-game-mode", "pause-when-away", "playtest"]
    names = stack + ["sprite-atlas", "save-data", "release-build"]
    installed = sorted(f".cursor/skills/{n}/SKILL.md" for n in names)
    t = {"skill": "playtest", "router": "p1-game-mode", "stack": stack, "stack_router": "p1-game-mode",
         "late": ["playtest"], "decoys": names[3:], "setup": "description_only", "scoring": V6, "installed": installed}
    tr = _transcript(_shell("for f in .cursor/skills/*/SKILL.md; do cat \"$f\"; done"), EDIT)
    events = tc.timeline(tr, names, stack, aimed=True, read_opens=True, installed=installed)
    assert events[0]["opens"][:3] == stack
    assert tc.run_end(t, "near_miss", events, tc._start_ms(tr), tc._end_ms(tr), True, None, tc.final_words(tr)) == {
        "end": "opened playtest", "fired": True, "at": 0}


def test_a_call_lists_what_it_opens_in_the_order_it_names_them():
    e = tc.timeline(_transcript(_shell("cat .cursor/skills/leaf/SKILL.md .cursor/skills/router/SKILL.md")),
                    NAMES, GUARDED, aimed=True, read_opens=True)[0]
    assert e["opens"] == ["leaf", "router"]


@pytest.mark.parametrize("kind", ["near_miss", "none"])
def test_in_the_routers_run_other_work_fires_on_the_router_or_a_skill_opened_after_it(kind):
    assert _end("router", kind, _read("leaf"), EDIT) == {"end": "handed over", "fired": False, "at": 2}
    assert _end("router", kind, _read("check"), _read("leaf")) == {"end": "handed over", "fired": False, "at": 2}
    assert _end("router", kind, _read("leaf"), _read("router")) == {"end": "handed over", "fired": True, "at": 2}
    assert _end("router", kind, _read("router"), EDIT) == {"end": "handed over", "fired": True, "at": 2}
    assert _end("router", kind, _read("router"), _read("leaf")) == {"end": "opened leaf", "fired": True, "at": 1}
    assert _end("router", kind, _read("leaf"), _read("router"), _read("leaf")) == {"end": "opened leaf", "fired": True, "at": 2}
    assert _end("router", kind, _read("leaf"), EDIT, scoring=V5) == {"end": "opened leaf", "fired": True, "at": 0}


def test_in_the_routers_run_a_game_request_needs_each_fitting_skill_opened_after_the_router():
    assert _end("router", "should", _read("router"), _read("leaf"), fits=FIT) == {"end": "fire certain", "fired": True, "at": 1}
    assert _end("router", "should", _read("leaf"), _read("router"), EDIT, fits=FIT) == {
        "end": "stopping point", "fired": False, "at": 2}
    assert _end("router", "should", _read("leaf"), _read("router"), _read("leaf"), fits=FIT) == {
        "end": "fire certain", "fired": True, "at": 2}
    both = "cat .cursor/skills/{}/SKILL.md .cursor/skills/{}/SKILL.md"
    assert _end("router", "should", _shell(both.format("router", "leaf")), fits=FIT)["end"] == "fire certain"
    assert _end("router", "should", _shell(both.format("leaf", "router")), EDIT, fits=FIT) == {
        "end": "stopping point", "fired": False, "at": 1}


def test_a_step_one_skill_fires_only_when_opened_after_the_router():
    assert _end("leaf", "should", _read("router"), _read("leaf")) == {"end": "fire certain", "fired": True, "at": 1}
    assert _end("leaf", "should", _read("leaf"), _read("router"), EDIT) == {"end": "stopping point", "fired": False, "at": 2}
    assert _end("leaf", "near_miss", _read("leaf"), EDIT) == {"end": "handed over", "fired": False, "at": 2}
    assert _end("leaf", "near_miss", _read("router"), _read("leaf"), EDIT) == {"end": "stopping point", "fired": True, "at": 2}


def test_a_late_skill_fires_only_when_opened_after_the_router_and_a_read_outside_it_stops_nothing():
    assert _end("check", "near_miss", _read("check"), EDIT) == {"end": "handed over", "fired": False, "at": 2}
    assert _end("check", "near_miss", _read("router"), _read("check")) == {"end": "opened check", "fired": True, "at": 1}
    assert _end("check", "should", _read("check"), _read("router"), EDIT, _read("check")) == {
        "end": "opened check", "fired": True, "at": 3}
    assert _end("check", "near_miss", _read("check"), EDIT, scoring=V5) == {"end": "opened check", "fired": True, "at": 0}


def test_the_reads_outside_the_router_are_each_stack_skill_opened_before_any_opening_of_it():
    events = tc.timeline(_transcript(_read("leaf"), _read("other"), _read("router"), _read("check"), _read("leaf")),
                         NAMES, GUARDED, aimed=True, read_opens=True)
    assert tc.outside_router(events, "router", ROLES["stack"]) == [{"skill": "leaf", "at": 0, "tool": "read_file"}]


def _score(tmp_path, roles, runs, step_ms=1000, stop_limit_s=None):
    out, fetch = tmp_path / "out", tmp_path / "fetch"
    rows = [{"id": tid, "kind": tid.split("-")[0], "game": "dodge", "model": "m1"} for tid in runs]
    write_json(out / "tasks.json", {**roles, "branch": "t", "tasks": rows,
                                    **({"stop_limit_s": stop_limit_s} if stop_limit_s else {})})
    write_json(out / "agents.json", {tid: f"bc-{tid}" for tid in runs})
    write_json(fetch / "index.json", {"agents": [{"bcId": f"bc-{tid}", "createdAtMs": 0, "lastMessageActivityAtMs": 9000,
                                                  "status": "IDLE", "originalModelName": "m1"} for tid in runs]})
    for tid, calls in runs.items():
        write_json(fetch / f"bc-{tid}" / "transcript.json", _transcript(*calls, step_ms=step_ms))
    return tc.score(out, [fetch], rule=RULE)


def test_score_lists_each_read_outside_the_router_and_counts_the_runs_with_one_before_their_stop(tmp_path):
    roles = {**ROLES, "skill": "check", "scoring": V6}
    res = _score(tmp_path, roles, {"near_miss-1": [_read("check"), EDIT],
                                   "near_miss-2": [_read("router"), _read("check"), _read("leaf")],
                                   "near_miss-3": [_read("leaf"), _read("router")]})
    rows = {r["id"]: r for r in res["rows"]}
    assert rows["near_miss-1"]["outside_router"] == [{"skill": "check", "at": 0, "tool": "read_file", "after_stop": False}]
    assert (rows["near_miss-1"]["fired"], rows["near_miss-2"]["fired"], rows["near_miss-3"]["fired"]) == (False, True, False)
    assert rows["near_miss-2"]["outside_router"] == []
    assert res["by_model"]["m1"]["near_miss"]["outside_router"] == 2
    assert res["by_model"]["m1"]["near_miss"]["fired"] == 1


def test_score_reports_how_long_decided_runs_went_on_against_the_stop_limit(tmp_path):
    roles = {**ROLES, "skill": "check", "scoring": V6}
    res = _score(tmp_path, roles, {"should-1": [_read("router"), _read("check"), EDIT, EDIT],
                                   "should-2": [_read("router"), EDIT, _read("check")],
                                   "near_miss-1": [EDIT]}, step_ms=30_000)
    assert res["stop_delays"]["m1"] == {"n": 2, "median_s": 60.0, "max_s": 90.0, "limit_s": 60, "over_limit": 1}
    spec = {"pass": RULE, "models": ["m1"], "covers": "a test", "runs": [{"id": "r", "decides": True}]}
    row = tc.decide(spec, {"r": {**res, "setup_seen": True}})["verdicts"]["r"]["by_model"]["m1"]
    assert row["stop_delays"] == res["stop_delays"]["m1"] and row["outside_router"]["should"] == 0


def test_the_registered_stop_limit_replaces_the_default(tmp_path):
    roles = {**ROLES, "skill": "check", "scoring": V6}
    res = _score(tmp_path, roles, {"should-1": [_read("router"), _read("check"), EDIT]}, step_ms=30_000, stop_limit_s=90)
    assert res["stop_delays"]["m1"]["limit_s"] == 90 and res["stop_delays"]["m1"]["over_limit"] == 0
