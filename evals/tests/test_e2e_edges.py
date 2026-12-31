"""Known answers for the edge probes, through the real adapters: the fixture
games record what they were sent, and the captures must agree with them."""

import json
import shutil

import pytest

from harness.briefs import load_brief
from harness.inputplan import compile_plan
from harness.metrics import compute
from harness.util import EVALS_ROOT

needs_chrome = pytest.mark.skipif(
    not any(shutil.which(c) for c in ("google-chrome", "google-chrome-stable", "chromium")), reason="needs Chrome"
)
needs_godot = pytest.mark.skipif(
    not all(shutil.which(t) for t in ("godot", "xvfb-run", "xdotool", "xmessage")),
    reason="needs Godot, Xvfb, xdotool and xmessage",
)

BRIEF = load_brief(EVALS_ROOT / "fixtures/briefs/edge-probes.yaml")
PLAN = compile_plan(BRIEF.input_plan, seed="ci")
DELIVERED_REPEATS = sum(1 for e in PLAN["events"] if e.get("repeat") and not e.get("away"))
AWAY_INPUT = sum(1 for e in PLAN["events"] if e.get("away"))


def capture(play_dir):
    events = [json.loads(line) for line in (play_dir / "events.jsonl").read_text().splitlines()]
    return events, [e for e in events if e["k"] == "state"]


def state_at(states, t):
    """The game's state at t: the last sample at or before it (samples are taken when it changes)."""
    return [s["v"] for s in states if s["t"] <= t][-1]


@pytest.mark.e2e
@needs_chrome
def test_browser_keys_reach_the_page_as_playwrights_do():
    from playwright.sync_api import sync_playwright

    from harness.adapters.browser import find_chrome
    from harness.adapters.browser_keys import Keys

    page_html = """<script>window.log = [];
for (const type of ["keydown", "keypress", "keyup"])
  addEventListener(type, (e) => log.push([e.type, e.key, e.code, e.keyCode, e.which, e.charCode, e.location,
                                          e.repeat, e.shiftKey, e.ctrlKey, e.altKey, e.metaKey]), true);
</script>"""
    steps = [("ArrowLeft", True), ("ArrowLeft", True, True), ("ArrowLeft", False), ("Space", True), ("Space", False),
             ("Enter", True), ("Enter", False), ("KeyR", True), ("KeyR", False), ("Digit1", True), ("Digit1", False),
             ("ShiftLeft", True), ("KeyA", True), ("KeyA", False), ("Digit1", True), ("Digit1", False),
             ("ShiftLeft", False), ("ControlLeft", True), ("KeyZ", True), ("KeyZ", False), ("ControlLeft", False),
             ("Escape", True), ("Escape", False), ("Numpad5", True), ("Numpad5", False)]
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=find_chrome())
        ctx = browser.new_context()
        ours, theirs = ctx.new_page(), ctx.new_page()
        for pg in (ours, theirs):
            pg.set_content(page_html)
        cdp, keys = ctx.new_cdp_session(ours), Keys()
        for code, down, *rep in steps:
            cdp.send("Input.dispatchKeyEvent", keys.message(code, down, bool(rep)))
            (theirs.keyboard.down if down else theirs.keyboard.up)(code)
        got, want = ours.evaluate("log"), theirs.evaluate("log")
        browser.close()
    assert len(want) >= len(steps) and got == want


@pytest.mark.e2e
@needs_chrome
def test_browser_edge_probes_match_what_the_page_saw(tmp_path):
    from harness.adapters.browser import BrowserAdapter

    summary = BrowserAdapter().play(EVALS_ROOT / "fixtures/edge-probes-browser", BRIEF, PLAN, tmp_path / "play", seed=1)
    events, states = capture(tmp_path / "play")
    last = states[-1]["v"]
    assert summary["focused_at_start"] is True and summary["webgpu"] is False and len(summary["page_text"]) == 2
    assert last["repeats"] == summary["key_repeats_seen"] == DELIVERED_REPEATS == 18
    focus = [(e["t"], e["v"]) for e in events if e["k"] == "focus" and e["t"] >= 0]
    assert [v for _, v in focus] == ["out", "in"]
    assert abs(focus[0][0] - 2500) < 200 and abs(focus[1][0] - 5500) < 200
    assert state_at(states, 4000)["focused"] is False and last["focused"] is True
    assert len([e for e in events if e["k"] == "input_away"]) == AWAY_INPUT
    assert last["held"] == ["ArrowLeft"], "the release happened in the other window, so the page still holds it"
    assert last["clicks"] == ["Restart", "Play again", "point 320,324"]
    clicks = [e for e in events if e["k"] == "click"]
    assert [c.get("via") for c in clicks] == ["page", "hook", None, None] and clicks[2]["missed"] is True
    m = compute(tmp_path / "play", BRIEF, PLAN)
    assert m["launch_ok"] == 1.0 and m["moved_while_away"] == 1.0 and m["moved_late_in_away"] == 1.0


@pytest.mark.e2e
@needs_godot
def test_godot_edge_probes_match_what_the_game_saw(tmp_path):
    from harness.adapters.godot import GodotAdapter

    build = tmp_path / "build"
    shutil.copytree(EVALS_ROOT / "fixtures/edge-probes-godot", build)
    summary = GodotAdapter().play(build, BRIEF, PLAN, tmp_path / "play", seed=1)
    events, states = capture(tmp_path / "play")
    last = states[-1]["v"]
    assert summary["load_ok"] and summary["focused_at_start"] is True and summary["focus_tools"] is True
    assert last["repeats"] == summary["key_repeats_sent"] == DELIVERED_REPEATS
    focus = [(e["t"], e["v"]) for e in events if e["k"] == "focus" and e["t"] >= 0]
    assert [v for _, v in focus] == ["window_out", "out", "window_in", "in"]
    window_out, app_out = focus[0][0], focus[1][0]
    assert abs(window_out - 2500) < 100 and 200 <= app_out - window_out <= 500, focus
    assert state_at(states, 4000)["focused"] is False and last["focused"] is True
    assert len([e for e in events if e["k"] == "input_away"]) == AWAY_INPUT
    assert last["held"] == ["Left"] and last["engine_left"] is False, "Godot releases held keys on focus loss; events don't say so"
    assert last["clicks"] == ["Restart", "Play again", "point 160,162"]
    assert [c.get("via") for c in events if c["k"] == "click"] == ["control", "hook", None, None]
    m = compute(tmp_path / "play", BRIEF, PLAN)
    assert m["launch_ok"] == 1.0 and m["moved_while_away"] == 1.0 and m["moved_late_in_away"] == 0.0
