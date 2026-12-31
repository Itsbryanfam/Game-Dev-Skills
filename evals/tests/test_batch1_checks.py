"""Batch 1's measurements, on hand-made captures: the game keeps running while
away or after coming back (pause-when-away), and input keeps acting after the
moment it was meant for (fresh-press)."""

import re

import pytest

from harness import analysis
from harness.briefs import load_brief
from harness.inputplan import compile_plan
from harness.metrics import (fn_end_screen_left_early, fn_hotkey_after_click, fn_moved_after_return,
                             fn_moved_while_away, fn_turns_after_danger)
from harness.util import EVALS_ROOT


def st(t, **v):
    return {"k": "state", "t": t, "v": v}


def pos(t, x, y=300):
    return {"k": "pos", "t": t, "x": x, "y": y}


def press(t, code="ArrowUp"):
    return {"k": "input", "t": t, "code": code, "down": True}


def ctx(events, away=(8000, 13000), compiled_events=(), duration=30000):
    acts = [{"t": away[0], "focus": "away"}, {"t": away[1], "focus": "back"}] if away else []
    return {"events": sorted(events, key=lambda e: e["t"]), "compiled": {"events": list(compiled_events), "actions": acts},
            "duration": duration}


AWAY = {"fields": ["lives", "hostiles"], "player": True, "after": 400}
BEES = [{"x": 100, "y": 100}]
MOVED_BEES = [{"x": 140, "y": 120}]


# -- pause-when-away ----------------------------------------------------------------------------

def test_a_game_that_keeps_running_while_away_fails():
    running = [st(7000, lives=3, hostiles=BEES, screen="play"), st(10000, lives=3, hostiles=MOVED_BEES, screen="play")]
    assert fn_moved_while_away(ctx(running + [pos(7000, 50), pos(12000, 50)]), AWAY) == 1.0
    hurt = [st(7000, lives=3, hostiles=BEES, screen="play"), st(11000, lives=2, hostiles=BEES, screen="play")]
    assert fn_moved_while_away(ctx(hurt + [pos(7000, 50), pos(12000, 50)]), AWAY) == 1.0


def test_a_game_that_holds_still_while_away_passes_and_its_first_moment_is_forgiven():
    still = [st(7000, lives=3, hostiles=BEES, screen="play"), st(8200, lives=3, hostiles=MOVED_BEES, screen="play")]
    player = [pos(7000, 50), pos(8100, 60), pos(8300, 60), pos(12900, 60)]
    assert fn_moved_while_away(ctx(still + player), AWAY) == 0.0, "changes in the first 400 ms are forgiven"
    drifting = [pos(7000, 50), pos(9000, 50), pos(12000, 80)]
    assert fn_moved_while_away(ctx(still + drifting), AWAY) == 1.0, "a held key the game never let go of"


def test_away_is_unmeasured_off_play_or_without_the_hook():
    over = [st(7000, lives=0, hostiles=BEES, screen="game_over")]
    assert fn_moved_while_away(ctx(over + [pos(7000, 50)]), AWAY) is None
    no_bees = [st(7000, lives=3, screen="play")]
    assert fn_moved_while_away(ctx(no_bees + [pos(7000, 50)]), AWAY) is None
    assert fn_moved_while_away(ctx([st(7000, lives=3, hostiles=BEES, screen="play")], away=None), AWAY) is None


def test_moving_after_coming_back_before_a_key_fails():
    base = [st(7000, lives=3, hostiles=BEES, screen="play"), pos(7000, 50), pos(14000, 50), press(14500)]
    resumed = base + [st(13600, lives=3, hostiles=MOVED_BEES, screen="play")]
    assert fn_moved_after_return(ctx(resumed), AWAY) == 1.0
    waited = base + [st(14600, lives=3, hostiles=MOVED_BEES, screen="play")]
    assert fn_moved_after_return(ctx(waited), AWAY) == 0.0, "moving after the player's key is fine"
    too_soon = [st(7000, lives=3, hostiles=BEES, screen="play"), pos(7000, 50), press(13050)]
    assert fn_moved_after_return(ctx(too_soon), AWAY) is None


# -- fresh-press ----------------------------------------------------------------------------------

HOLD = [{"t": 3500, "code": "Space", "down": True, "src": "wait_hold"},
        {"t": 4000, "code": "Space", "down": True, "src": "repeat", "repeat": True},
        {"t": 7500, "code": "Space", "down": False, "src": "wait_hold"}]


def turns(*rows):
    return ctx([st(t, turn=n, hp=hp, hostiles=BEES, screen="play") for t, n, hp in rows], away=None, compiled_events=HOLD)


def test_turns_that_keep_passing_after_a_hit_are_counted():
    c = turns((3000, 4, 10), (4100, 6, 10), (4200, 7, 9), (4300, 8, 8), (4400, 9, 7), (5000, 15, 1))
    assert fn_turns_after_danger(c, {"tag": "wait_hold"}) == 8.0
    stopped = turns((3000, 4, 10), (4100, 6, 10), (4200, 7, 9))
    assert fn_turns_after_danger(stopped, {"tag": "wait_hold"}) == 0.0


def test_a_game_that_ignores_key_repeat_passes_and_repeats_without_danger_are_unmeasured():
    assert fn_turns_after_danger(turns((3000, 4, 10), (3600, 5, 10)), {"tag": "wait_hold"}) == 0.0
    assert fn_turns_after_danger(turns((3000, 4, 10), (4100, 9, 10)), {"tag": "wait_hold"}) is None


def end_screen(*screens, presses=()):
    events = [st(t, screen=s, lives=1) for t, s in screens] + [press(t, "Space") for t in presses]
    return ctx(events, away=None, duration=40000)


END = {"key": "Space", "from": 18000, "to": 37000, "end": "game_over", "min_dwell_ms": 300}


def test_an_end_screen_skipped_by_the_main_action_fails():
    assert fn_end_screen_left_early(end_screen((17000, "play"), (20000, "game_over"), (20120, "play"),
                                               presses=(19950, 20100)), END) == 1.0
    assert fn_end_screen_left_early(end_screen((17000, "play"), (20000, "game_over"), (21500, "play"),
                                               presses=(21400,)), END) == 1.0


def test_an_end_screen_that_waits_for_its_own_key_passes():
    assert fn_end_screen_left_early(end_screen((17000, "play"), (20000, "game_over"), (37600, "play"),
                                               presses=(20100, 20250, 20400)), END) == 0.0
    assert fn_end_screen_left_early(end_screen((17000, "play")), END) is None


CLICKS = {"key": "Space", "effect": "shots", "buttons": {"speed": "speed", "upgrade": "fire_level"}, "window_ms": 1500}


def clicked(after_press_speed, after_press_shots, label="Speed"):
    events = [st(4000, speed=1, shots=5, fire_level=0, screen="play"),
              {"k": "click", "t": 5000, "label": label, "x": 900, "y": 30},
              st(5050, speed=2, shots=5, fire_level=0, screen="play"),
              press(5600, "Space"),
              st(5650, speed=after_press_speed, shots=after_press_shots, fire_level=0, screen="play")]
    return ctx(events, away=None)


def test_a_hotkey_taken_by_a_clicked_button_fails():
    assert fn_hotkey_after_click(clicked(2, 6), CLICKS) == 0.0
    assert fn_hotkey_after_click(clicked(1, 5), CLICKS) == 1.0, "Space pressed the focused Speed button"
    assert fn_hotkey_after_click(clicked(2, 5), CLICKS) == 1.0, "Space did nothing"
    assert fn_hotkey_after_click(ctx([st(4000, shots=0)], away=None), CLICKS) is None


LABELS = ["Speed", "[1] Speed x1", "Speed: 2x", "\u23e9 SPEED", "Double speed", "[2] Upgrade (5)", "UPGRADE"]


def test_buttons_are_found_and_matched_wherever_their_word_starts_in_the_label():
    clicks = sorted({s["click"]["button"] for s in load_brief(EVALS_ROOT / "briefs" / "comet-guard").input_plan["steps"]
                     if "click" in s})
    for label in LABELS:
        assert sum(bool(re.search("(?i)" + p, label)) for p in clicks) == 1, label
    assert fn_hotkey_after_click(clicked(1, 6, label="[1] Speed x1"), CLICKS) == 1.0, "the key also did the button's job"
    assert fn_hotkey_after_click(clicked(2, 6, label="[1] Speed x1"), CLICKS) == 0.0


def test_comet_guard_is_back_at_normal_speed_before_the_round_ends():
    b = load_brief(EVALS_ROOT / "briefs" / "comet-guard")
    speed = [s["at"] for s in b.input_plan["steps"] if "click" in s and "speed" in s["click"]["button"]]
    window = b.metrics["hotkey_after_click"]["window_ms"]
    assert len(speed) == 2 and speed[1] > speed[0] + window, "the switch back waits out the first click's window"
    assert speed[1] < b.metrics["end_screen_left_early"]["from"], "and comes before the fire key's window at the round's end"


# -- checks made of probes, over requests they apply to --------------------------------------------

FRESH = {"metric": "input_after_moment", "probes": {
    "repeats_wait": {"metric": "turns_after_danger_wait", "fails_when": [">", 1]},
    "end_screen": {"metric": "end_screen_left_early", "fails_when": [">=", 1]},
    "hotkey": {"metric": "hotkey_after_click", "fails_when": [">=", 1]}}}


def test_probes_a_request_doesnt_declare_dont_apply():
    crypt = {"turns_after_danger_wait": 0.0}
    assert analysis.failed(crypt, FRESH) == 0.0 and not analysis.unmeasured(crypt, FRESH)
    comet = {"end_screen_left_early": None, "hotkey_after_click": 0.0}
    assert analysis.unmeasured(comet, FRESH) and analysis.failed(comet, FRESH) == 1.0
    assert analysis.failed({"end_screen_left_early": None, "hotkey_after_click": 1.0}, FRESH) == 1.0
    assert analysis.unmeasured({"launch_ok": 1.0}, FRESH)


@pytest.mark.parametrize("brief", ["honey-dash", "crypt-steps", "comet-guard", "crate-puzzle", "brick-breaker",
                                   "slide-tiles", "rock-dodge-b1", "snake"])
def test_batch1_requests_compile_and_probe_while_playing(brief):
    b = load_brief(EVALS_ROOT / "briefs" / brief)
    plan = compile_plan(b.input_plan, seed="t")
    if "moved_while_away" in b.metrics:
        focus = [(x["focus"], x["t"]) for x in plan["actions"] if "focus" in x]
        assert [f for f, _ in focus] == ["away", "back"]
        (_, a), (_, back) = focus
        assert back - a == 5000, "five seconds away, as the failure's check says"
        held = [e for e in plan["events"] if e.get("src") == "away_hold" and not e["down"]]
        assert held and a < held[0]["t"] < back, "the held key is let go in the other window"
        assert not [e for e in plan["events"] if e["t"] >= back] and not [x for x in plan["actions"] if x["t"] > back], \
            "the time away comes last, so a game that waits for its own key loses nothing after it"
        assert plan["duration_ms"] - back >= 2000
    assert all(m["fn"] for m in b.metrics.values())
