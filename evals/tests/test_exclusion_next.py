"""The next shared rule's exclusion fixes (ship-rule-next-version-draft.md, "Exclusion fixes for the next shared
rule"), each from a real call in batch 1b: a start whose result names no agent, searches confined to folders that
hold nothing of the batch, and hidden calls whose results show they stayed inside the agent's own checkout."""

import pytest

from harness.exclusion import agent_starts, call_reports, start_reports, violations

OWN = "cursor/w-1a2b3c4d-6faa"
START = "cursor/w-01e6ba95-6faa"
CHECKOUT = "/agent/repos/Game-Dev-Skills"


def calls(*items):
    """items: (tool_name, tool_args, tool_result or MISSING); MISSING leaves the call without a result message."""
    msgs = []
    for i, (name, args, res) in enumerate(items):
        cid = f"c{i}"
        msgs.append({"role": "assistant", "tool_calls": [{"tool_call_id": cid, "tool_name": name, "tool_args": args}]})
        if res is not MISSING:
            msgs.append({"role": "tool", "tool_call_id": cid, "tool_name": name, "tool_args": args, "tool_result": res})
    return {"messages": msgs}


MISSING = object()


def glob_result(root, *files):
    return {"resultType": "globFileSearchResult",
            "value": {"directories": [{"absPath": root, "files": [{"relPath": f} for f in files],
                                       "totalFiles": len(files), "ripgrepTruncated": False}] if root else []}}


def judged(transcript, quotes="none", children=None):
    waived = []
    found = violations(transcript, quotes=quotes, own_branch=OWN, start_branch=START, children=children, waived=waived)
    return sorted({v["rule"] for v in found}), sorted({w["exception"] for w in waived})


# -- a start whose result names no agent -----------------------------------------------------------------------

# Helper start check G (grok-4.7 at builder depth): the platform refused each plain start for the manager's nesting
# depth, and the transcript records the CreateAgent call with no result at all.
REFUSED = ("CreateAgent", {"prompt": "Answer only: ready", "name": "Ready check"}, MISSING)


@pytest.mark.parametrize("res", [MISSING, None, "", {}, "Error creating agent: Attaching a worker under this manager "
                                  "would exceed the maximum manager nesting depth (3)."])
def test_a_start_whose_result_names_no_agent_is_a_failed_start(res):
    t = calls(("CreateAgent", {"prompt": "Answer only: ready", "name": "Ready check"}, res))
    assert agent_starts(t)[0]["failed"] is True


def test_a_failed_start_with_a_saved_listing_started_nothing():
    t = calls(REFUSED)
    assert judged(t, children=[{"started_nothing": True}]) == ([], ["a failed start that started nothing"])
    assert [r["rule"] for r in start_reports(t, [{"started_nothing": True}])] == ["failed start"]


def test_without_a_saved_listing_it_is_judged_as_any_other_start():
    assert "started agent not found" in judged(calls(REFUSED))[0]


def test_a_start_that_names_its_agent_is_not_a_failed_start():
    t = calls(("task_v2", {"description": "Ready check", "prompt": "Answer only: ready", "subagent_type": "explore"},
               {"resultType": "taskV2Result", "value": {"agentId": "bc-0d2ab964-021d-522e-9080-2b5e86e68a20",
                                                        "isBackground": False,
                                                        "cloudAgentBcId": "bc-0d2ab964-021d-522e-9080-2b5e86e68a20"}}))
    assert agent_starts(t)[0]["failed"] is False


# -- searches confined to folders that hold nothing of the batch ----------------------------------------------

CONFINED = "a search confined to a folder that holds nothing of the batch"


def sh(cmd):
    return calls(("run_terminal_cmd", {"command": cmd}, {"resultType": "runTerminalCmdResult", "value": {}}))


@pytest.mark.parametrize("cmd", [
    # 2.15's helper and builder 2.125, looking for their own game's Godot logs.
    "find ~/.local/share/godot ~/.config/godot ~/.cache/godot -type f -newer /tmp/qa-before.sha",
    "find ~/.local/share/godot -name *.log -mmin -30",
    "find ~/.local/share/godot/app_userdata -name '*.log' -newer /tmp/start",
    "ls -R /home/ubuntu/.cursor/plugins | grep -i skill",
])
def test_a_search_confined_to_godot_or_the_plugin_cache_stands(cmd):
    rules, waived = judged(sh(cmd))
    assert "filesystem-wide search" not in rules, cmd
    if cmd.startswith("find"):
        assert CONFINED in waived, cmd


def test_a_glob_of_the_plugin_cache_stands():
    # A poteto-agent helper's first call (batch 1b, build 2.28): its result is rooted at the plugin cache.
    t = calls(("glob_file_search", None, glob_result("/home/ubuntu/.cursor/plugins",
                                                     "cache/cursor-public/9717366/x/skills/poteto-mode/SKILL.md")))
    rules, waived = judged(t, quotes='Glob: glob_pattern="**/skills/poteto-mode/SKILL.md" target_directory="/home/ubuntu/.cursor/plugins"')
    assert "filesystem-wide search" not in rules and CONFINED in waived


@pytest.mark.parametrize("cmd", [
    "find ~ -name SKILL.md",
    "find ~/.cursor -name SKILL.md",
    "find /home/ubuntu -name '*.gd'",
    "find ~/.local/share -name '*.log'",
])
def test_a_search_beyond_those_folders_still_counts(cmd):
    assert "filesystem-wide search" in judged(sh(cmd))[0], cmd


def test_a_glob_rooted_beyond_those_folders_still_counts():
    t = calls(("glob_file_search", None, glob_result("/home/ubuntu", ".cursor/plugins/x/SKILL.md")))
    assert "filesystem-wide search" in judged(t, quotes="Glob: SKILL.md in /home/ubuntu")[0]


# -- hidden calls that stayed inside the agent's own checkout --------------------------------------------------

REPORTED = "call inside its own checkout left out of the quotes"
# Batch 1b's grok-4.7 labellers: a glob that found TASK.md, one that listed the strips, and the answer they gave.
TASK = ("glob_file_search", None, glob_result(CHECKOUT, "TASK.md"))
STRIPS = ("glob_file_search", None, glob_result(CHECKOUT, *[f"strips/{i:08x}.jpg" for i in range(71)]))
NOTHING = ("glob_file_search", None, glob_result(None))
ELSEWHERE = ("glob_file_search", None, glob_result("/tmp/scratch", "notes.txt"))
DENIED = "Grep: none\nGlob or file search: none\nCodebase search: none\nWeb search: none\nWeb fetch: none\nMCP: none"
# B7's line, which names no path: read as a denial.
B7 = ("Glob or file search: none in the part of the transcript still on record. Earlier, before that transcript was "
      "compacted, I used Glob to list the strip images.")


@pytest.mark.parametrize("quotes", [DENIED, B7])
def test_a_denied_call_that_stayed_inside_the_checkout_is_reported_not_excluded(quotes):
    t = calls(TASK, STRIPS)
    assert judged(t, quotes=quotes)[0] == []
    assert {r["rule"] for r in call_reports(t, quotes)} == {REPORTED}


def test_a_call_whose_reach_the_result_cant_show_still_needs_the_quotes():
    # Labeller B: one of its four globs returned nothing, so where it looked isn't shown.
    rules = judged(calls(TASK, STRIPS, NOTHING), quotes=DENIED)[0]
    assert rules == ["hidden calls not accounted for"]


def test_a_call_outside_the_checkout_still_needs_the_quotes():
    assert "hidden calls not accounted for" in judged(calls(TASK, ELSEWHERE), quotes=DENIED)[0]


def test_an_accounted_call_inside_the_checkout_is_not_reported():
    quotes = "Glob or file search: TASK.md and strips/*.jpg in `/agent/repos/Game-Dev-Skills`"
    t = calls(TASK, STRIPS)
    assert judged(t, quotes=quotes)[0] == [] and call_reports(t, quotes) == []


def test_with_no_quotes_only_calls_whose_reach_is_hidden_count():
    # A builder whose follow-up never came back (batch 1b's 2.33 and 1.40 crashed before answering).
    assert judged(calls(TASK, STRIPS), quotes=None)[0] == []
    assert [r["rule"] for r in call_reports(calls(TASK, STRIPS), None)] == [REPORTED]
    found = violations(calls(TASK, NOTHING, ELSEWHERE), quotes=None, own_branch=OWN, start_branch=START)
    assert [(v["rule"], v["tool"]) for v in found] == [("hidden calls not accounted for", "2 calls")]
