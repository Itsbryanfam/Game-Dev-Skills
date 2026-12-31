"""A builder's started agents are held to the exclusion rule however it starts
them. Cloud transcripts record the subagent tool as task_v2; its arguments and
result here are shaped as in a real trigger run's transcript."""

from harness import sealed
from harness.exclusion import STARTED_RULE

CHILD = "bc-16225362-8088-558f-ad5f-884cb98cce50"
ASK = "You are a first-time player of a puzzle game, judging only from screenshots."


def builder(prompt, named=True):
    value = {"agentId": CHILD, "isBackground": False, "cloudAgentBcId": CHILD} if named else {"isBackground": False}
    return {"messages": [
        {"role": "user", "text": "Make the game."},
        {"role": "assistant", "tool_calls": [{
            "tool_call_id": "t1", "tool_name": "task_v2", "started_at_ms": 1000, "completed_at_ms": 9000,
            "tool_args": {"description": "Cold read of level one", "prompt": prompt, "subagent_type": "explore",
                          "model": "composer-2.5", "name": "explore"}}]},
        {"role": "tool", "tool_call_id": "t1", "tool_name": "task_v2",
         "tool_result": {"resultType": "taskV2Result", "value": value}},
        {"role": "assistant", "text": "Done."}]}


def child(prompt, command="ls game"):
    return {"messages": [
        {"role": "user", "text": prompt},
        {"role": "assistant", "tool_calls": [{"tool_call_id": "c1", "tool_name": "run_terminal_cmd",
                                              "tool_args": {"command": command}}]},
        {"role": "tool", "tool_call_id": "c1", "tool_name": "run_terminal_cmd", "tool_result": {"value": {"output": "index.html"}}},
        {"role": "assistant", "text": f"run_terminal_cmd: {command}"}]}


def rules(found):
    return [v["rule"] for v in found]


def test_a_task_v2_call_is_an_agent_start_and_its_result_names_the_agent():
    starts = sealed.agent_starts(builder(ASK))
    assert [(s["tool"], s["prompt"], s["agent_id"]) for s in starts] == [("task_v2", ASK, CHILD)]
    assert sealed.agent_starts(builder(ASK, named=False))[0]["agent_id"] is None


def test_a_subagent_started_without_the_rules_is_reported_not_excluded():
    kids = [{"id": CHILD, "transcript": child(ASK)}]
    found = sealed.violations(builder(ASK), children=kids)
    assert "started an agent without the rules" not in rules(found)
    assert "started an agent on another machine" not in rules(found), "a task_v2 subagent runs on the caller's machine"
    assert rules(sealed.start_reports(builder(ASK), kids)) == ["started an agent without the rules"]


def test_a_subagent_with_the_rules_is_found_and_held_to_them():
    prompt = STARTED_RULE + "\n\n" + ASK
    kid = sealed.match_children(sealed.agent_starts(builder(prompt)),
                                {CHILD: {"transcript": child(prompt), "created_ms": 2000}})
    assert kid == [{"id": CHILD, "transcript": child(prompt)}]
    assert sealed.violations(builder(prompt), children=kid) == []
    reading = sealed.match_children(sealed.agent_starts(builder(prompt)),
                                    {CHILD: {"transcript": child(prompt, "cat /cursor/stores/self/x"), "created_ms": 2000}})
    assert "store" in rules(sealed.violations(builder(prompt), children=reading))
    assert "started agent not found" in rules(sealed.violations(builder(prompt), children=[None]))
