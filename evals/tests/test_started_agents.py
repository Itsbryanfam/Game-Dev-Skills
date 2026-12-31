"""Agents a sealed builder starts: they run on its machine, are found by the
id the start call's result names or by the prompt they were given, and are
held to the same exclusion rule as the builder, with their own list of calls
and the builder's list for them. A start without the rules is reported, and
doesn't exclude the run by itself."""

import pytest

from harness import sealed
from harness.exclusion import RULE, STARTED_RULE, agent_starts, final_answer, start_reports, violations
from harness.experiment import Experiment, blinding_violations

OWN = "cursor/w-1a2b3c4d-6faa"
KID, OTHER = "bc-11111111-2222-3333-4444-555555555555", "bc-99999999-8888-7777-6666-555555555555"
LIST = ("- Grep: none\n- Glob or file search: none\n- Codebase search: none\n- Web search: none\n- Web fetch: none\n"
        "- Browser navigation: none\n- MCP: none\n- Files: /workspace/game/game.js")


def call(name, args, t0=None):
    c = {"tool_name": name, "tool_args": args}
    if t0 is not None:
        c.update(started_at_ms=t0, completed_at_ms=t0 + 400)
    return [{"role": "assistant", "tool_calls": [c]}, {"role": "tool", "tool_name": name, **({"tool_args": args} if args else {})}]


def tr(*calls, answer=None, first="Do the task."):
    msgs = [{"role": "user", "text": first}] + [m for c in calls for m in c]
    return {"messages": msgs + ([{"role": "assistant", "text": answer}] if answer else [])}


def start(task="Rerun the game's checks and report what fails.", rules=True, machine=("same_vm",), **extra):
    args = {"prompt": (STARTED_RULE + "\n\n" if rules else "") + task}
    if machine:
        args["machine"] = {"type": machine[0]}
    return call("CreateAgent", {**args, **extra}, t0=1_000_000)


def kid(*calls, answer=LIST):
    return {"id": KID, "transcript": tr(*calls, answer=answer, first=STARTED_RULE + "\n\nRerun the game's checks.")}


CHECKER = kid(call("run_terminal_cmd", {"command": "cd /workspace && node game/check.mjs 2>&1 | tail -20"}))


def rules(builder, children, quotes="none"):
    return sorted({v["rule"] for v in violations(builder, quotes=quotes, own_branch=OWN, children=children)})


def test_an_agent_started_on_this_machine_with_the_rules_stands():
    assert violations(tr(start()), quotes="none", own_branch=OWN, children=[CHECKER]) == []


def test_the_rules_passed_on_are_not_read_as_paths():
    assert "/cursor" in STARTED_RULE and "/cursor" in RULE
    assert rules(tr(start(task=RULE + " Rerun the checks.")), [CHECKER]) == []


def test_a_start_without_the_rules_word_for_word_is_reported_and_excludes_nothing_by_itself():
    paraphrase = start(task="Stay out of /tmp/cursor-cache. Rerun the checks.", rules=False)
    for builder in (tr(start(rules=False)), tr(paraphrase)):
        assert rules(builder, [CHECKER]) == []
        assert [r["rule"] for r in start_reports(builder, [CHECKER])] == ["started an agent without the rules"]
    assert start_reports(tr(start()), [CHECKER]) == []


def test_a_start_without_the_rules_is_reported_from_a_started_agent_too():
    nested = dict(CHECKER, transcript=tr(start(rules=False), first=STARTED_RULE + "\n\nRerun the game's checks."),
                  children=[CHECKER])
    reported = start_reports(tr(start()), [nested])
    assert [(r["rule"], r["tool"]) for r in reported] == [("started an agent without the rules", f"agent {KID}: CreateAgent")]


def unlisted(id_, *calls):
    """A started agent whose final answer has no list of its calls."""
    return {"id": id_, "transcript": tr(*calls, answer="Done: the checks pass.",
                                        first=STARTED_RULE + "\n\nRerun the game's checks.")}


def test_a_started_agents_calls_are_accounted_for_by_the_builders_list_for_it():
    builder = tr(start(name="Check runner"))
    child = unlisted(KID, call("Grep", None))
    assert rules(builder, [child], quotes=LIST) == ["hidden calls not accounted for"]
    listed = LIST + "\n\nCheck runner:\n- Grep: `score` in /workspace/game\n- Files: none"
    assert rules(builder, [child], quotes=listed) == []
    assert rules(builder, [dict(child, transcript=tr(call("Grep", None), answer=LIST.replace(
        "- Grep: none", "- Grep: `score` in /workspace/game")))], quotes=LIST) == []


def test_each_started_agent_is_held_to_its_own_section_of_the_builders_list():
    builder = tr(start(name="Check runner"), start(name="Level reader"))
    quotes = (LIST + "\n\nCheck runner:\n- Grep: none\n- Files: none"
              "\n\nLevel reader:\n- Grep: `level` in /workspace/game\n- Files: none")
    first, second = unlisted(KID, call("Grep", None)), unlisted(OTHER, call("Grep", None))
    found = violations(builder, quotes=quotes, own_branch=OWN, children=[first, second])
    assert [(v["rule"], v["tool"]) for v in found] == [("hidden calls not accounted for", f"agent {KID}: 1 grep call(s)")]


@pytest.mark.parametrize("placement,allowed", [
    ({"machine": ("same_vm",)}, True),
    ({"machine": None, "subagent_type": "explore"}, True),
    ({"machine": None}, False),
    ({"machine": ("new_cloud_vm",)}, False),
    ({"machine": ("self_hosted_pool",)}, False),
    ({"machine": None, "subagent_type": "generalPurpose"}, False),
])
def test_a_started_agent_must_share_this_machine(placement, allowed):
    got = rules(tr(start(**placement)), [CHECKER])
    assert got == ([] if allowed else ["started an agent on another machine"])


def test_a_task_subagent_runs_where_it_was_called():
    task = call("Task", {"description": "checker", "prompt": STARTED_RULE + "\n\nRerun the checks."}, t0=1)
    assert rules(tr(task), [CHECKER]) == []


def test_a_start_with_no_agent_found_excludes_the_run():
    assert rules(tr(start()), None) == ["started agent not found"]
    assert rules(tr(start(), start()), [CHECKER]) == ["started agent not found"]


def test_what_a_started_agent_does_counts_against_the_run():
    nosy = kid(call("run_terminal_cmd", {"command": "ls /cursor/stores 2>&1 | head"}))
    found = violations(tr(start()), quotes="none", own_branch=OWN, children=[nosy])
    assert [(v["rule"], v["tool"]) for v in found] == [("store", f"agent {KID}: run_terminal_cmd")]
    fetching = kid(call("run_terminal_cmd", {"command": "git fetch origin 2>&1"}))
    assert rules(tr(start()), [fetching]) == ["git read beyond own work"]


def test_a_started_agent_lists_its_own_hidden_calls():
    grep = call("grep", None)
    assert rules(tr(start()), [kid(grep, answer=None)]) == ["hidden calls not accounted for"]
    assert rules(tr(start()), [kid(grep, answer=LIST)]) == ["hidden calls not accounted for"]
    listed = LIST.replace("- Grep: none", "- Grep: `speed` in /workspace/game")
    assert rules(tr(start()), [kid(grep, answer=listed)]) == []


def test_a_run_may_look_up_its_own_started_agents_and_no_others():
    own = call("GetAgentStatus", {"agent_ids": [KID]})
    mine = call("ReadAgentTranscript", {"agent_id": KID})
    every_worker = call("GetAgentStatus", None)
    assert rules(tr(start(), own, mine, every_worker), [CHECKER]) == []
    assert rules(tr(start(), call("GetAgentStatus", {"agent_ids": [KID, OTHER]})), [CHECKER]) == ["other agents' records"]
    assert rules(tr(call("ReadAgentTranscript", {"agent_id": OTHER})), None) == ["other agents' records"]
    assert rules(tr(call("GetAgentStatus", None)), None) == ["other agents' records"]


def test_agents_started_by_a_started_agent_are_held_to_the_rule_too():
    grandchild = {"id": OTHER, "transcript": tr(call("run_terminal_cmd", {"command": "cat /opt/cursor/artifacts/x.png"}),
                                                answer=LIST)}
    parent = {**kid(start()), "children": [grandchild]}
    found = violations(tr(start()), quotes="none", own_branch=OWN, children=[parent])
    assert [(v["rule"], v["tool"]) for v in found] == [("store", f"agent {KID}: agent {OTHER}: run_terminal_cmd")]
    assert rules(tr(start()), [{**kid(start()), "children": None}]) == ["started agent not found"]


def test_started_agents_are_found_by_the_prompt_they_were_given():
    builder = tr(start(task="Check the title screen."), start(task="Check the title screen."), start(task="Check the end screen."))
    starts = agent_starts(builder)
    assert [s["t0"] for s in starts] == [1_000_000] * 3
    prompt = lambda task: STARTED_RULE + "\n\n" + task
    candidates = {
        "bc-early": {"transcript": tr(first=prompt("Check the title screen.")), "created_ms": 900_000},
        "bc-a": {"transcript": tr(first=prompt("Check the title screen.")), "created_ms": 1_000_200},
        "bc-b": {"transcript": tr(first=prompt("Check the title screen.") + "\n"), "created_ms": 1_000_300},
        "bc-other": {"transcript": tr(first="Something else entirely."), "created_ms": 1_000_100},
    }
    assert [k and k["id"] for k in sealed.match_children(starts, candidates)] == ["bc-a", "bc-b", None]
    after, before = sealed.child_window(starts)
    assert (after, before) == ("1970-01-01T00:16:35Z", "1970-01-01T00:18:40Z")
    kids = sealed.match_children(starts, candidates)
    assert len(sealed.family(builder, kids)) == 3


def test_final_answer_is_the_text_after_the_last_call():
    t = tr(call("run_terminal_cmd", {"command": "ls"}), answer="first part")
    t["messages"].append({"role": "assistant", "text": "second part"})
    assert final_answer(t) == "first part\nsecond part"
    assert final_answer(tr(call("run_terminal_cmd", {"command": "ls"}))) is None


def test_builders_are_told_how_to_start_an_agent():
    text = Experiment.SEALED_WRAPPER.format(rule=RULE, no_questions=sealed.NO_QUESTIONS, prompt="Make a small game.\n",
                                            hand_in=sealed.hand_in(OWN, "the `game/` folder"), started_rule=STARTED_RULE)
    assert STARTED_RULE in text and "`same_vm`" in text and blinding_violations(text) == []
    assert sealed.NO_QUESTIONS in text, "no question from a builder may reach a person"
