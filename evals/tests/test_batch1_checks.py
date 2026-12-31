"""Batch 1's measurements, on hand-made captures: the game keeps running while
away or after coming back (pause-when-away), and input keeps acting after the
moment it was meant for (fresh-press)."""

import re

import pytest

from harness import analysis
from harness.briefs import load_brief
from harness.inputplan import compile_plan
from harness.metrics import (fn_added_pause, fn_end_screen_left_early, fn_held_move_stopped, fn_hotkey_after_click,
                             fn_moved_while_away, fn_resumed_on_its_own, fn_stuck_key_after_return, fn_turns_after_danger)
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


def test_going_on_after_coming_back_before_a_key_is_reported():
    base = [st(7000, lives=3, hostiles=BEES, screen="play"), pos(7000, 50), pos(14000, 50), press(14500)]
    resumed = base + [st(13600, lives=3, hostiles=MOVED_BEES, screen="play")]
    assert fn_resumed_on_its_own(ctx(resumed), AWAY) == 1.0
    waited = base + [st(14600, lives=3, hostiles=MOVED_BEES, screen="play")]
    assert fn_resumed_on_its_own(ctx(waited), AWAY) == 0.0, "moving after the player's key is fine"
    too_soon = [st(7000, lives=3, hostiles=BEES, screen="play"), pos(7000, 50), press(13050)]
    assert fn_resumed_on_its_own(ctx(too_soon), AWAY) is None


# The Left arrow goes down 0.3 s before focus leaves at 8 s and comes up while away;
# focus comes back at 13 s, and Esc, P and Enter follow from 15 s.
LEFT_HELD = [{"t": 7700, "code": "ArrowLeft", "down": True, "src": "away_hold"},
             {"t": 9500, "code": "ArrowLeft", "down": False, "src": "away_hold", "away": True},
             {"t": 15000, "code": "Escape", "down": True, "src": "resume"},
             {"t": 15400, "code": "KeyP", "down": True, "src": "resume"},
             {"t": 16200, "code": "Enter", "down": True, "src": "resume"}]
STUCK = {"player": True}


def walk(x0, t0, t1, dx_per_s, step=33):
    return [pos(t, x0 + dx_per_s * (t - t0) / 1000) for t in range(t0, t1, step)]


def test_a_key_that_acts_as_if_still_held_after_coming_back_fails():
    on = [st(7000, lives=3, screen="play")] + walk(436, 7700, 8000, -120)
    resumes_left = walk(400, 13000, 15400, 0) + walk(400, 15400, 16500, -120)
    assert fn_stuck_key_after_return(ctx(on + resumes_left, compiled_events=LEFT_HELD), STUCK) == 1.0
    right_instead = walk(400, 13000, 15400, 0) + walk(400, 15400, 16500, 120)
    assert fn_stuck_key_after_return(ctx(on + right_instead, compiled_events=LEFT_HELD), STUCK) == 0.0
    a_short_nudge = walk(400, 13000, 15400, 0) + walk(400, 15400, 15600, -120) + walk(376, 15600, 16500, 0)
    assert fn_stuck_key_after_return(ctx(on + a_short_nudge, compiled_events=LEFT_HELD), STUCK) == 0.0, \
        "under 0.3 s isn't a held key"
    respawn = walk(400, 13000, 16200, 0) + walk(80, 16200, 17000, 0)
    assert fn_stuck_key_after_return(ctx(on + respawn, compiled_events=LEFT_HELD), STUCK) == 0.0, "one jump isn't a run"


def test_the_stuck_key_is_unmeasured_off_play_or_without_its_hooks():
    over = [st(7000, lives=0, screen="game_over")] + walk(400, 13000, 16000, -120)
    assert fn_stuck_key_after_return(ctx(over, compiled_events=LEFT_HELD), STUCK) is None
    assert fn_stuck_key_after_return(ctx([st(7000, lives=3, screen="play")], compiled_events=LEFT_HELD), STUCK) is None
    assert fn_stuck_key_after_return(ctx([st(7000, lives=3, screen="play")]), STUCK) is None, "no held key in the plan"


def test_a_turn_based_count_that_keeps_going_up_with_no_key_fails():
    base = [st(7000, moves=10, screen="play"), st(7750, moves=11)]
    stuck = [st(13200, moves=12), st(13400, moves=13), st(13600, moves=14)]
    assert fn_stuck_key_after_return(ctx(base + stuck, compiled_events=LEFT_HELD), {"count": "moves"}) == 1.0
    after_keys = [st(15100, moves=12), st(15500, moves=13)]
    assert fn_stuck_key_after_return(ctx(base + after_keys, compiled_events=LEFT_HELD), {"count": "moves"}) == 0.0, \
        "a move right after a key is the key's"
    assert fn_stuck_key_after_return(ctx([st(7000, screen="play")], compiled_events=LEFT_HELD), {"count": "moves"}) is None
    no_turn = [st(7000, moves=10, screen="play")] + stuck
    assert fn_stuck_key_after_return(ctx(no_turn, compiled_events=LEFT_HELD), {"count": "moves"}) is None, \
        "a held key that took no turn before focus left shows nothing"


def test_the_stuck_key_is_unmeasured_when_the_key_never_moved_the_player_or_a_wall_stops_it():
    on = [st(7000, lives=3, screen="play")]
    keeps_left = walk(400, 13000, 15400, 0) + walk(400, 15400, 16500, -120)
    never_moved = walk(436, 7700, 8000, 0)
    assert fn_stuck_key_after_return(ctx(on + never_moved + keeps_left, compiled_events=LEFT_HELD), STUCK) is None
    to_the_wall = walk(66, 7700, 8000, -120) + walk(30, 13000, 16500, 0)
    assert fn_stuck_key_after_return(ctx(on + to_the_wall, compiled_events=LEFT_HELD), STUCK) is None, \
        "pinned at the wall, a held key can't show"
    wide_clamp = walk(216, 7700, 8000, -120) + walk(180, 13000, 16500, 0)
    assert fn_stuck_key_after_return(ctx(on + wide_clamp, compiled_events=LEFT_HELD), STUCK) is None, \
        "the farthest left it ever gets, near the side, is its wall"
    room = walk(436, 7700, 8000, -120) + walk(400, 13000, 16500, 0)
    assert fn_stuck_key_after_return(ctx(on + room, compiled_events=LEFT_HELD), STUCK) == 0.0


HELD = [{"t": 8400, "code": "ArrowLeft", "down": True, "src": "held_left"},
        {"t": 9200, "code": "ArrowLeft", "down": False, "src": "held_left"},
        {"t": 9200, "code": "ArrowRight", "down": True, "src": "held_right"},
        {"t": 10000, "code": "ArrowRight", "down": False, "src": "held_right"}]
HOLDS = {"tags": ["held_left", "held_right"]}


def held(left, right, x0=480, lo=0, hi=960):
    """The ship's x every 33 ms while Left then Right is held, kept within
    [lo, hi]: left/right give the speed in px/s for each 100 ms slice of the hold."""
    pts, x = [], x0
    for t in range(8400, 10000, 33):
        speeds = left if t < 9200 else right
        k = min((t - (8400 if t < 9200 else 9200)) // 100, len(speeds) - 1)
        x = min(hi, max(lo, x + speeds[k] * 0.033 * (-1 if t < 9200 else 1)))
        pts.append(pos(t, x))
    return pts


def test_held_movement_that_stops_while_a_key_is_held_fails():
    on = [st(8000, screen="play")]
    smooth = held([300] * 8, [300] * 8)
    assert fn_held_move_stopped(ctx(on + [pos(0, 900)] + smooth, away=None, compiled_events=HELD), HOLDS) == 0.0
    stutter = held([300, 300, 300, 300, 300, 0, 0, 0], [300] * 8)
    assert fn_held_move_stopped(ctx(on + [pos(0, 900)] + stutter, away=None, compiled_events=HELD), HOLDS) == 1.0, \
        "the ship stopped once key repeat began"
    at_edge = held([900] * 8, [300] * 8)
    assert fn_held_move_stopped(ctx(on + [pos(0, 900)] + at_edge, away=None, compiled_events=HELD), HOLDS) == 0.0, \
        "stopped at the screen's edge"
    wide_ship = held([900] * 8, [300] * 8, lo=150)
    assert fn_held_move_stopped(ctx(on + [pos(0, 900)] + wide_ship, away=None, compiled_events=HELD), HOLDS) == 0.0, \
        "a wide ship's clamp near the side, the farthest it gets in the play"
    assert fn_held_move_stopped(ctx([st(8000, screen="game_over")] + smooth, away=None, compiled_events=HELD), HOLDS) is None
    assert fn_held_move_stopped(ctx(on, away=None, compiled_events=HELD), HOLDS) is None


def test_rock_dodge_b1_holds_each_way_after_a_restart_and_comet_guard_mashes_in_bursts():
    b = load_brief(EVALS_ROOT / "briefs" / "rock-dodge-b1")
    plan = compile_plan(b.input_plan, seed="t")
    restarts = [e["t"] for e in plan["events"] if e.get("src") == "restart" and e["down"]]
    holds = {tag: [e["t"] for e in plan["events"] if e.get("src") == tag and not e.get("repeat")] for tag in ("held_left", "held_right")}
    assert holds["held_left"][0] - max(t for t in restarts if t < holds["held_left"][0]) >= 300
    assert holds["held_left"][1] - holds["held_left"][0] == 800 and holds["held_right"] == [holds["held_left"][1], holds["held_left"][1] + 800]
    assert b.metrics["held_move_stopped"]["tags"] == ["held_left", "held_right"]
    assert load_brief(EVALS_ROOT / "briefs" / "crypt-steps").metrics["stuck_key_after_return"] == \
        {"fn": "stuck_key_after_return", "count": "turn"}, "a hold timer can step more slowly than the position test allows"
    c = compile_plan(load_brief(EVALS_ROOT / "briefs" / "comet-guard").input_plan, seed="t")
    mash = [e["t"] for e in c["events"] if e.get("src") == "mash" and e["down"] and not e.get("repeat")]
    gaps = [b - a for a, b in zip(mash, mash[1:]) if b - a > 300]
    assert gaps and all(g >= 1000 for g in gaps), "1 s gaps between bursts"


TURN = LEFT_HELD + [{"t": 13500, "code": "Space", "down": True, "src": "turn_after_return"}]
PAUSE = {"tag": "turn_after_return", "fields": ["turn"]}


def test_a_turn_based_game_must_act_on_a_key_at_once_after_coming_back():
    base = [st(7000, turn=5, screen="play")]
    assert fn_added_pause(ctx(base + [st(13550, turn=6, screen="play")], compiled_events=TURN), PAUSE) == 0.0
    paused = [st(13000, turn=5, screen="paused"), st(13550, turn=5, screen="play")]
    assert fn_added_pause(ctx(base + paused, compiled_events=TURN), PAUSE) == 1.0, "the key only resumed it"
    late = [st(14000, turn=6, screen="play")]
    assert fn_added_pause(ctx(base + late, compiled_events=TURN), PAUSE) == 1.0, "not within 0.3 s"
    assert fn_added_pause(ctx([st(7000, turn=5, screen="game_over")], compiled_events=TURN), PAUSE) is None
    assert fn_added_pause(ctx(base, compiled_events=LEFT_HELD), PAUSE) is None, "no such press in the plan"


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


def test_leaving_the_end_screen_for_a_title_isnt_skipping_it():
    mash = tuple(range(18000, 30000, 150))
    to_title = end_screen((17000, "play"), (20000, "game_over"), (23000, "title"), (23200, "play"), presses=mash)
    assert fn_end_screen_left_early(to_title, END) == 0.0, "a timed return to the title, then a new round from it"
    flash = end_screen((17000, "play"), (20000, "game_over"), (20100, "title"), presses=mash)
    assert fn_end_screen_left_early(flash, END) == 0.0
    straight_on = end_screen((17000, "play"), (20000, "game_over"), (23000, "play"), presses=mash)
    assert fn_end_screen_left_early(straight_on, END) == 1.0


CLICKS = {"key": "Space", "effect": "shots", "buttons": {"speed": "speed", "upgrade": "fire_level"}, "window_ms": 1500}


def clicked(after_press_speed, after_press_shots, label="Speed"):
    events = [st(3000, speed=1, shots=3, fire_level=0, screen="play"),
              st(4000, speed=1, shots=5, fire_level=0, screen="play"),
              {"k": "click", "t": 5000, "label": label, "x": 900, "y": 30},
              st(5050, speed=2, shots=5, fire_level=0, screen="play"),
              press(5600, "Space"),
              st(5650, speed=after_press_speed, shots=after_press_shots, fire_level=0, screen="play")]
    c = ctx(events, away=None)
    c["compiled"]["actions"] = [{"t": 5000, "click": {"button": "\\bspeed"}, "src": "button"}]
    return c


def test_a_hotkey_taken_by_a_clicked_button_fails():
    assert fn_hotkey_after_click(clicked(2, 6), CLICKS) == 0.0
    assert fn_hotkey_after_click(clicked(1, 5), CLICKS) == 1.0, "Space pressed the focused Speed button"
    assert fn_hotkey_after_click(clicked(2, 5), CLICKS) == 1.0, "Space did nothing"
    assert fn_hotkey_after_click(ctx([st(4000, shots=0)], away=None), CLICKS) is None


def test_a_click_whose_window_sees_the_round_end_or_a_life_lost_shows_nothing():
    over = clicked(2, 5)
    over["events"] = sorted(over["events"] + [st(5400, speed=2, shots=5, fire_level=0, screen="game_over")],
                            key=lambda e: e["t"])
    assert fn_hotkey_after_click(over, CLICKS) is None, "the ship died: fire stopped for a reason of its own"
    hurt = clicked(2, 5)
    for e in hurt["events"]:
        if e["k"] == "state":
            e["v"]["lives"] = 3
    hurt["events"] = sorted(hurt["events"] + [st(5400, speed=2, shots=5, fire_level=0, screen="play", lives=2)],
                            key=lambda e: e["t"])
    assert fn_hotkey_after_click(hurt, CLICKS) is None, "a life lost in the window"


def test_a_game_whose_effect_never_moves_shows_nothing():
    c = clicked(2, 5)
    for e in c["events"]:
        if e["k"] == "state":
            e["v"]["shots"] = 0
    assert fn_hotkey_after_click(c, CLICKS) is None, "the hooks never count a shot, so the key's job can't be seen"


def test_only_the_clicks_the_plan_tagged_button_are_read():
    c = clicked(1, 5)
    c["compiled"]["actions"][0]["src"] = "speed_back"
    assert fn_hotkey_after_click(c, CLICKS) is None, "a click the plan tagged otherwise isn't read"


def test_toggles_that_end_where_they_started_still_count():
    c = clicked(1, 6)
    c["events"] += [press(6000, "Space"), st(6050, speed=2, shots=7, fire_level=0, screen="play")]
    assert fn_hotkey_after_click(c, CLICKS) == 1.0, "two presses toggled Speed off and on again"


LABELS = ["Speed", "[1] Speed x1", "Speed: 2x", "\u23e9 SPEED", "Double speed", "[2] Upgrade (5)", "UPGRADE"]


def test_buttons_are_found_and_matched_wherever_their_word_starts_in_the_label():
    clicks = sorted({s["click"]["button"] for s in load_brief(EVALS_ROOT / "briefs" / "comet-guard").input_plan["steps"]
                     if "click" in s and s.get("tag") == "button"})
    for label in LABELS:
        assert sum(bool(re.search("(?i)" + p, label)) for p in clicks) == 1, label
    assert fn_hotkey_after_click(clicked(1, 6, label="[1] Speed x1"), CLICKS) == 1.0, "the key also did the button's job"
    assert fn_hotkey_after_click(clicked(2, 6, label="[1] Speed x1"), CLICKS) == 0.0


def test_comet_guard_is_back_at_normal_speed_before_the_round_ends():
    b = load_brief(EVALS_ROOT / "briefs" / "comet-guard")
    speed = [s["at"] for s in b.input_plan["steps"] if "click" in s and "speed" in s["click"].get("button", "")]
    window = b.metrics["hotkey_after_click"]["window_ms"]
    assert len(speed) == 2 and speed[1] > speed[0] + window, "the switch back waits out the first click's window"
    assert speed[1] < b.metrics["end_screen_left_early"]["from"], "and comes before the fire key's window at the round's end"


def test_crypt_steps_names_no_play_again_key_and_mashes_its_wait_key_across_the_end():
    b = load_brief(EVALS_ROOT / "briefs" / "crypt-steps")
    assert not any("again" in c.lower() for c in b.controls)
    wait = next(c for c in b.controls if "wait" in c.lower()).split(":")[0].strip()
    probe = b.metrics["end_screen_left_early"]
    assert probe["key"] == wait == "Space"
    mash = [s["every"] for s in b.input_plan["steps"] if "every" in s and s["every"].get("tag") == "mash"]
    assert mash and all(m["key"] == wait for m in mash)
    assert probe["from"] <= mash[0]["from"] and mash[-1]["to"] <= probe["to"]
    tries = [s for s in b.input_plan["steps"] if s.get("tag") == "restart" and s.get("at", 0) > probe["to"]][:4]
    assert [s.get("tap") or ("button" if "button" in s["click"] else "point") for s in tries] == ["KeyR", "Enter", "button", "point"]
    away = next(s["away"]["from"] for s in b.input_plan["steps"] if "away" in s)
    assert tries[-1]["at"] < away - 300


def test_comet_guard_names_no_play_again_key_and_the_plan_tries_the_likely_ones():
    b = load_brief(EVALS_ROOT / "briefs" / "comet-guard")
    assert not any("again" in c.lower() for c in b.controls), "with R named, no build let the fire key leave the end screen"
    tries = [s for s in b.input_plan["steps"] if s.get("tag") == "restart"]
    away = next(s["away"]["from"] for s in b.input_plan["steps"] if "away" in s)
    assert [s.get("tap") or ("button" if "button" in s["click"] else "point") for s in tries] == ["KeyR", "Enter", "button", "point"]
    assert tries[0]["at"] > b.metrics["end_screen_left_early"]["to"] and tries[-1]["at"] < away - 300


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
        down, up = [e["t"] for e in plan["events"] if e.get("src") == "away_hold" and not e.get("repeat")]
        assert a - down == 300, "the key goes down 0.3 s before leaving, before key repeat starts"
        assert a < up < back, "and is let go in the other window"
        after = [(x["t"], x.get("src")) for x in plan["events"] + plan["actions"] if x["t"] >= back and "focus" not in x]
        turn = [x["t"] for x in plan["events"] if x.get("src") == "turn_after_return" and x["down"]]
        after = [(t, src) for t, src in after if src != "turn_after_return"]
        if "added_pause" in b.metrics:
            assert turn == [back + 500], "a turn-based game gets one key 0.5 s after the return"
        assert all(src == "resume" for t, src in after if t not in turn), "after the return, only the resume tries"
        if "stuck_key_after_return" in b.metrics:
            assert min(t for t, src in after if src == "resume") == back + 2000, "after a quiet 2 s"
            keys = [x.get("code") or "click" for x in sorted(plan["events"] + plan["actions"], key=lambda x: x["t"])
                    if x.get("src") == "resume" and (x.get("down") or "click" in x)]
            assert keys == ["Escape", "KeyP", "click", "Enter"]
            assert plan["duration_ms"] - back >= 4500
        else:
            assert not after and plan["duration_ms"] - back >= 2000
    assert all(m["fn"] for m in b.metrics.values())


def test_play_that_ended_before_the_read_starts_is_unmeasured_not_held_still():
    on = [st(7000, lives=3, hostiles=BEES, screen="play"), pos(7000, 50), pos(12000, 50)]
    over = on + [st(8150, lives=0, hostiles=BEES, screen="game_over")]
    assert fn_moved_while_away(ctx(over), AWAY) is None, "game over in the first 400 ms, then still"
    hurt = on + [st(8300, lives=2, hostiles=BEES, screen="play")]
    assert fn_moved_while_away(ctx(hurt), AWAY) is None, "a life lost in the first 400 ms, then still"
    paused = on + [st(8200, lives=3, hostiles=BEES, screen="paused")]
    assert fn_moved_while_away(ctx(paused), AWAY) == 0.0, "a game that pauses rightly still holds still"
    ticking = on + [st(8200, lives=3, hostiles=BEES, points=10, screen="play")]
    assert fn_moved_while_away(ctx(ticking), AWAY) == 0.0, "points that stop ticking don't end play"
    over_then_moving = over + [st(10000, lives=0, hostiles=MOVED_BEES, screen="game_over")]
    assert fn_moved_while_away(ctx(over_then_moving), AWAY) == 1.0, "what moves after the read's start still counts"
