"""Edge probes: focus away and back, key repeat, clicks on on-screen buttons,
the state hook, and checks made of several probes. The adapters themselves
are checked end to end in test_e2e_edges.py."""

import hashlib
import json

import pytest

from harness import analysis, verdict
from harness.adapters.base import events_text
from harness.adapters.browser import BrowserAdapter
from harness.adapters.browser_keys import Keys, describe
from harness.adapters.godot import GodotAdapter
from harness.briefs import load_brief
from harness.inputplan import compile_plan, timeline
from harness.metrics import fn_state_changed
from harness.util import EVALS_ROOT, read_yaml


def plan(steps, duration=10000, **extra):
    return compile_plan({"duration_ms": duration, "steps": steps, **extra}, seed="t")


# -- input plans ----------------------------------------------------------------------------

@pytest.mark.parametrize("path,seed,sha", [
    ("briefs/rock-dodge/brief.yaml", "rock-dodge|browser|0", "afc3007fdc523b7ad14544d67d4de15762b8c7808613357b8dbc572101ba873a"),
    ("briefs/flag-hop/brief.yaml", "ci", "062ec2f8b1448ea709a59e4e66d72fe75c79f38751f5170b76f2a58a4f9d9ae1"),
])
def test_plans_without_edge_steps_compile_as_before(path, seed, sha):
    compiled = compile_plan(read_yaml(EVALS_ROOT / path)["input_plan"], seed)
    assert hashlib.sha256(json.dumps(compiled, sort_keys=True).encode()).hexdigest() == sha


def test_a_held_key_repeats_like_a_keyboard():
    p = plan([{"from": 1000, "to": 2000, "hold_key": "ArrowRight"}], key_repeat={"delay_ms": 500, "rate_hz": 20})
    reps = [e["t"] for e in p["events"] if e.get("repeat")]
    assert reps == [1500.0, 1550.0, 1600.0, 1650.0, 1700.0, 1750.0, 1800.0, 1850.0, 1900.0, 1950.0]
    assert all(e["down"] and e["code"] == "ArrowRight" for e in p["events"] if e.get("repeat"))


def test_only_the_last_key_pressed_repeats():
    p = plan([{"from": 1000, "to": 3000, "hold_key": "ArrowLeft"}, {"from": 1700, "to": 2000, "hold_key": "Space"}],
             key_repeat={"delay_ms": 500, "rate_hz": 10})
    reps = [(e["t"], e["code"]) for e in p["events"] if e.get("repeat")]
    assert reps == [(1500.0, "ArrowLeft"), (1600.0, "ArrowLeft")]


def test_keys_do_not_repeat_without_key_repeat():
    assert not any(e.get("repeat") for e in plan([{"from": 0, "to": 3000, "hold_key": "ArrowLeft"}])["events"])


def test_input_while_away_is_marked_and_focus_comes_first():
    p = plan([{"from": 1000, "to": 3000, "hold_key": "ArrowLeft"}, {"away": {"from": 2000, "to": 5000}},
              {"at": 4000, "tap": "KeyR"}, {"at": 5000, "tap": "KeyR"}, {"at": 4500, "click": {"button": "restart"}}])
    flags = [(e["t"], e["code"], e["down"], e.get("away", False)) for e in p["events"]]
    assert flags == [(1000.0, "ArrowLeft", True, False), (3000.0, "ArrowLeft", False, True), (4000.0, "KeyR", True, True),
                     (4080.0, "KeyR", False, True), (5000.0, "KeyR", True, False), (5080.0, "KeyR", False, False)]
    at_return = [(kind, item.get("focus") or item.get("code")) for kind, item in timeline(p) if item["t"] == 5000.0]
    assert at_return == [("action", "back"), ("key", "KeyR")]
    assert [a for a in p["actions"] if "click" in a][0]["away"] is True


def test_clicks_name_a_button_or_a_point():
    p = plan([{"at": 100, "click": {"button": "play again"}}, {"at": 200, "click": {"x": 0.5, "y": 0.25}, "hold": 90}])
    assert p["actions"] == [{"t": 100.0, "click": {"button": "play again"}, "hold": 60.0, "src": "click"},
                            {"t": 200.0, "click": {"x": 0.5, "y": 0.25}, "hold": 90.0, "src": "click"}]
    with pytest.raises(ValueError):
        plan([{"at": 100, "click": {"button": "a", "x": 0.1, "y": 0.1}}])


@pytest.mark.parametrize("steps", [
    [{"away": {"from": 3000, "to": 2000}}],
    [{"away": {"from": 1000, "to": 3000}}, {"away": {"from": 2000, "to": 4000}}],
    [{"away": {"from": 9000, "to": 11000}}],
])
def test_bad_away_spans_are_refused(steps):
    with pytest.raises(ValueError):
        plan(steps)


@pytest.mark.parametrize("repeat", [{"rate_hz": 0}, {"rate_hz": -5}, {"rate_hz": float("inf")}, {"rate_hz": 1000},
                                    {"delay_ms": -1}, {"delay_ms": float("inf")}])
def test_bad_key_repeat_settings_are_refused_rather_than_hanging(repeat):
    with pytest.raises(ValueError):
        plan([{"from": 0, "to": 3000, "hold_key": "ArrowLeft"}], key_repeat=repeat)


# -- browser keys ---------------------------------------------------------------------------

def test_key_messages_match_playwrights_dispatch():
    k = Keys()
    assert k.message("ArrowLeft", True) == {
        "type": "rawKeyDown", "modifiers": 0, "windowsVirtualKeyCode": 37, "code": "ArrowLeft", "key": "ArrowLeft",
        "location": 0, "isKeypad": False, "commands": [], "text": "", "unmodifiedText": "", "autoRepeat": False}
    assert k.message("Space", True, repeat=True)["autoRepeat"] is True
    assert k.message("Enter", True)["text"] == "\r"
    assert k.message("ShiftLeft", True)["modifiers"] == 8
    shifted = k.message("KeyA", True)
    assert (shifted["key"], shifted["text"], shifted["type"]) == ("A", "A", "keyDown")
    assert k.message("ShiftLeft", False)["modifiers"] == 0
    assert describe("ShiftLeft")["keyCodeWithoutLocation"] == 16 and describe("Numpad5", shift=True)["key"] == "5"
    with pytest.raises(ValueError):
        describe("NoSuchKey")


# -- hooks text -----------------------------------------------------------------------------

def test_existing_briefs_ask_for_the_same_hooks():
    """The browser hooks of Rock Dodge are the ones in every controls-v4 sealed prompt."""
    text = BrowserAdapter().hooks_text(load_brief("briefs/rock-dodge"))
    prompts = json.loads((EVALS_ROOT / "results/controls-v4/data/dispatch.json").read_text())
    assert all(text in r["prompt"] for r in prompts)
    flag_hop = load_brief("briefs/flag-hop")
    assert GodotAdapter().hooks_text(flag_hop).endswith(events_text(flag_hop))


def test_briefs_with_state_and_buttons_ask_for_their_hooks():
    brief = load_brief("fixtures/briefs/edge-probes.yaml")
    web, godot = BrowserAdapter().hooks_text(brief), GodotAdapter().hooks_text(brief)
    assert "window.getState" in web and "`repeats`: how many repeated key-downs" in web and "window.getButtons" in web
    assert "group `game_state`" in godot and "get_state()" in godot and "get_buttons()" in godot


# -- the state hook ---------------------------------------------------------------------------

def state(t, **v):
    return {"k": "state", "t": t, "v": v}


def ctx(states, away=((2000, 5000),)):
    acts = [a for f, b in away for a in ({"t": f, "focus": "away"}, {"t": b, "focus": "back"})]
    return {"events": states, "compiled": {"actions": acts}}


def test_state_changed_reads_the_time_away():
    still = [state(0, hp=3, x=10), state(1000, hp=3, x=12), state(6000, hp=2, x=12)]
    assert fn_state_changed(ctx(still), {"fields": ["hp", "x"]}) == 0.0
    hurt = still + [state(3000, hp=2, x=12)]
    hurt.sort(key=lambda e: e["t"])
    assert fn_state_changed(ctx(hurt), {"fields": ["hp"]}) == 1.0
    assert fn_state_changed(ctx(hurt), {"fields": ["x"]}) == 0.0
    late = [state(0, x=1), state(2200, x=2)]
    assert fn_state_changed(ctx(late), {"fields": ["x"]}) == 1.0
    assert fn_state_changed(ctx(late), {"fields": ["x"], "after": 300}) == 0.0
    assert fn_state_changed(ctx([]), {"fields": ["x"]}) is None
    assert fn_state_changed(ctx(late, away=()), {"fields": ["x"]}) is None
    assert fn_state_changed(ctx(late, away=()), {"fields": ["x"], "during": "span", "from": 2000, "to": 3000}) == 1.0


def test_a_window_can_start_when_the_games_state_changes():
    over = [state(0, screen="play", hp=3), state(4200, screen="game_over", hp=0), state(4350, screen="play", hp=3)]
    cfg = {"fields": ["screen"], "during": "change", "when": {"field": "screen", "to": "game_over"}, "for_ms": 300, "after": 1}
    assert fn_state_changed(ctx(over, away=()), cfg) == 1.0, "the end screen was gone within 0.3 s"
    held = [state(0, screen="play", hp=3), state(4200, screen="game_over", hp=0), state(6000, screen="play", hp=3)]
    assert fn_state_changed(ctx(held, away=()), cfg) == 0.0
    assert fn_state_changed(ctx(held, away=()), {**cfg, "from": 5000}) is None, "no change in the span searched"
    assert fn_state_changed(ctx([state(0, screen="play")], away=()), cfg) is None


def test_a_field_the_hook_never_reports_is_unmeasured_not_unchanged():
    no_hp = [state(0, x=1), state(3000, x=1)]
    assert fn_state_changed(ctx(no_hp), {"fields": ["hp"]}) is None
    assert fn_state_changed(ctx(no_hp), {"fields": ["x", "hp"]}) is None
    moved = [state(0, x=1), state(3000, x=2)]
    assert fn_state_changed(ctx(moved), {"fields": ["hp", "x"]}) == 1.0, "a change it can see decides"


# -- checks made of probes ---------------------------------------------------------------------

CHECK = {"metric": "edges", "probes": {"held": {"metric": "a", "fails_when": [">=", 1]},
                                       "screen": {"metric": "b", "fails_when": ["<", 300]}}}


@pytest.mark.parametrize("metrics,fails,unmeasured", [
    ({"a": 0, "b": 500}, 0.0, False),
    ({"a": 1, "b": 500}, 1.0, False),
    ({"a": 0, "b": 100}, 1.0, False),
    ({"a": 1, "b": None}, 1.0, False),
    ({"a": 0, "b": None}, 1.0, True),
    ({}, 1.0, True),
])
def test_a_build_fails_a_check_on_any_probe(metrics, fails, unmeasured):
    assert analysis.failed(metrics, CHECK) == fails
    assert analysis.unmeasured(metrics, CHECK) is unmeasured
    assert analysis.failed(metrics, {**CHECK, "missing_counts_as_failure": False}) == (None if unmeasured else fails)


def test_each_probe_is_reported_on_its_own():
    rows = {f"x{i}": {"metrics": m} for i, m in enumerate([{"a": 0, "b": 500}, {"a": 0, "b": 100}, {"a": 0, "b": 500},
                                                         {"a": 0, "b": 500}])}
    rows.update({f"y{i}": {"metrics": m} for i, m in enumerate([{"a": 1, "b": 500}, {"a": 1, "b": 100}, {"a": 1, "b": 100},
                                                               {"a": 0, "b": None}])})
    inst = [{"x": f"x{i}", "y": f"y{i}"} for i in range(4)]
    eff = verdict._failure_on(rows, inst, CHECK)
    assert (eff["failing_x_only"], eff["failing_y_only"], eff["both_fail"]) == (0, 3, 1)
    assert eff["missing_y"] == 1 and eff["missing_x"] == 0
    held, screen = eff["probes"]["held"], eff["probes"]["screen"]
    assert (held["failing_y_only"], held["both_fail"]) == (3, 0)
    assert (screen["failing_y_only"], screen["both_fail"], screen["missing_y"]) == (2, 1, 1)
