"""The batch's running agent-hours."""
import json

import pytest

from harness import hours, sealed


T0 = 1_798_750_000_000


def transcript(tmp_path, name, minutes, follow_up_at=None):
    at = lambda m: str(T0 + int(m * 60000))
    msgs = [{"role": "user", "text": "Make the game.", "timestamp_ms": at(0)},
            {"role": "assistant", "text": "Done.", "timestamp_ms": at(minutes)}]
    if follow_up_at is not None:
        msgs += [{"role": "user", "text": sealed.QUOTE_PROMPT, "timestamp_ms": at(follow_up_at)},
                 {"role": "assistant", "text": "- Grep: none", "timestamp_ms": at(follow_up_at + 1)}]
    p = tmp_path / f"{name}.json"
    p.write_text(json.dumps({"messages": msgs}))
    return str(p)


def test_counted_hours_leave_out_waiting_and_what_runs_inside_a_build(tmp_path):
    agents = [{"id": "b1", "kind": "builder", "transcript": transcript(tmp_path, "b1", 30, follow_up_at=90)},
              {"id": "l1", "kind": "labeller", "transcript": transcript(tmp_path, "l1", 30)},
              {"id": "d1", "kind": "dispatcher", "transcript": transcript(tmp_path, "d1", 120)},
              {"id": "s1", "kind": "started", "transcript": transcript(tmp_path, "s1", 12)}]
    t = hours.running_total(agents)
    assert t["counted"] == 1.0, "a builder counts to the follow-up, not the wait for it"
    assert t["apart"] == 2.2 and not t["alert"] and "1.0 of 100" in t["line"]


def test_the_report_line_says_when_to_tell_the_coordinator_and_when_to_stop(tmp_path):
    many = [{"id": f"b{i}", "kind": "builder", "transcript": transcript(tmp_path, f"b{i}", 60)} for i in range(71)]
    t = hours.running_total(many)
    assert t["alert"] and not t["stop"] and "tell the coordinator" in t["line"]
    t = hours.running_total(many, limit=70)
    assert t["stop"] and "stop" in t["line"]
    with pytest.raises(ValueError):
        hours.running_total([{"id": "x", "kind": "judge", "transcript": many[0]["transcript"]}])

