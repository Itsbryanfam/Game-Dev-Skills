import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

from harness import panel as P
from harness import panel_cmd, playkit
from harness.players import COMMAND_CAP_MS, compile_steps, parse_command, sig_diff
from harness.util import EVALS_ROOT, read_json, write_json

FIXTURE = EVALS_ROOT / "fixtures/rock-dodge-browser"
HAVE_CHROME = bool(shutil.which("google-chrome") or shutil.which("google-chrome-stable"))


# ---------- the command language ----------

def test_commands_compile_to_timed_inputs():
    tl, total = compile_steps(parse_command(["hold", "Right+Space", "500"])["steps"])
    assert total == 500
    assert tl == [(0.0, ("down", "ArrowRight")), (0.0, ("down", "Space")), (500.0, ("up", "ArrowRight")), (500.0, ("up", "Space"))]
    tl, total = compile_steps(parse_command(["tap", "a", "Up"])["steps"])
    assert [a for _, a in tl] == [("down", "KeyA"), ("up", "KeyA"), ("down", "ArrowUp"), ("up", "ArrowUp")] and total == 240
    tl, total = compile_steps(parse_command(["seq", "Left:300,wait:200,click:384:216"])["steps"], scale=0.8)
    assert (500.0, ("move", 480.0, 270.0)) in tl and total == 650
    tl, total = compile_steps(parse_command(["drag", "0", "0", "80", "0", "200"])["steps"])
    assert tl[1] == (0.0, ("mdown",)) and tl[-1] == (200.0, ("mup",)) and total == 250


def test_a_command_is_cut_at_the_cap_and_releases_what_it_held():
    tl, total = compile_steps(parse_command(["seq", "Right:2500,Space:2000"])["steps"])
    assert total == COMMAND_CAP_MS
    held = {}
    for _, a in tl:
        if a[0] in ("down", "up"):
            held[a[1]] = a[0] == "down"
    assert not any(held.values())
    assert max(o for o, _ in tl) <= COMMAND_CAP_MS


@pytest.mark.parametrize("argv", [[], ["hold", "Right"], ["fly", "1"], ["wait", "soon"], ["tap"]])
def test_bad_commands_are_refused(argv):
    with pytest.raises(ValueError):
        parse_command(argv)


def test_signatures_compare_screens(tmp_path):
    from PIL import Image

    from harness.players import signature

    a, b, c = tmp_path / "a.jpg", tmp_path / "b.jpg", tmp_path / "c.jpg"
    Image.new("RGB", (320, 180), (40, 40, 40)).save(a)
    Image.new("RGB", (320, 180), (41, 40, 40)).save(b)
    Image.new("RGB", (320, 180), (200, 200, 200)).save(c)
    assert sig_diff(signature(a), signature(b)) < 2
    assert sig_diff(signature(a), signature(c)) > 100


# ---------- the decision ----------

def _fams(*scores):
    return dict(zip(P.FAMILIES, scores))


def test_a_pick_needs_sums_two_apart_and_every_family():
    assert P.pair_pick(_fams(4, 4, 3), _fams(3, 3, 3))["pick"] == "a"
    close = P.pair_pick(_fams(4, 3, 3), _fams(3, 3, 3))
    assert close["pick"] is None and close["lean"] == "a"
    assert P.pair_pick(_fams(2, 2, 2), _fams(4, 2, 2))["pick"] == "b"
    missing = P.pair_pick(_fams(5, 5, None), _fams(1, 1, 1))
    assert missing["pick"] is None and missing["missing"]


RIGHT, TIE, WRONG = (4, 4, 4), (4, 4, 3), (3, 3, 3)


def _heldout(outcomes, complete=None):
    """Decisive pairs in play order; each outcome is how the build people preferred (a) scored against b."""
    truth, results = {}, {}
    for i, o in enumerate(outcomes, 1):
        truth[f"d{i}"] = {"preferred": "a", "kind": "decisive"}
        a, b = ((4, 4, 4), (3, 3, 3)) if o == "right" else ((3, 3, 3), (3, 3, 3)) if o == "tie" else ((3, 3, 3), (4, 4, 4))
        results[f"d{i}"] = {**P.pair_pick(_fams(*a), _fams(*b)), "slot": i, "complete": complete is None or i not in complete}
    return results, truth


def test_the_heldout_looks_are_the_reviewed_rule():
    import math

    looks = read_json_yaml(EVALS_ROOT / "calibration" / "heldout-v1.yaml")["criteria"]["looks"]
    assert [lk["pairs"] for lk in looks] == [25, 30, 35, 40, 45, 50]
    for lk in looks[:5]:
        assert lk["pass_at"] == math.ceil((0.6 * lk["pairs"] + 8) * 2) / 2
    for lk in looks[1:5]:
        assert lk["fail_at"] == math.floor((0.6 * lk["pairs"] + 0.5) * 2) / 2
    assert looks[0]["fail_at"] == 15 and looks[5]["pass_at"] == 36 and looks[5]["fail_at"] == 35.5


def test_heldout_scoring_stops_at_the_first_look_that_decides():
    crit = read_json_yaml(EVALS_ROOT / "calibration" / "heldout-v1.yaml")["criteria"]
    res, truth = _heldout(["right"] * 23 + ["wrong"] * 2 + ["right"] * 25)
    m = P.score_heldout(res, truth, crit)
    assert m["decision"] == "pass" and m["look"] == 25 and m["points"] == 23 and m["passed"] and m["decisive"] == 25
    res, truth = _heldout(["right"] * 21 + ["tie"] * 2 + ["wrong"] * 2 + ["right"] * 5)
    m = P.score_heldout(res, truth, crit)  # 22 points at 25 goes on; 27 at 30 passes
    assert m["decision"] == "pass" and m["look"] == 30 and m["points"] == 27
    res, truth = _heldout(["right"] * 15 + ["wrong"] * 10 + ["right"] * 25)
    assert P.score_heldout(res, truth, crit)["decision"] == "fail" and P.score_heldout(res, truth, crit)["look"] == 25
    res, truth = _heldout(["right"] * 22 + ["wrong"] * 3, complete={10})
    m = P.score_heldout(res, truth, crit)
    assert m["decision"] == "continue" and m["complete"] == 9 and not m["passed"]  # a look waits for every play of its pairs
    between = ["right"] * 20 + ["wrong"] * 5 + (["right"] * 3 + ["wrong"] * 2) * 4  # 20, 23, 26, 29, 32: undecided until 50
    res, truth = _heldout(between + ["right"] * 4 + ["wrong"])
    assert (P.score_heldout(res, truth, crit)["look"], P.score_heldout(res, truth, crit)["decision"]) == (50, "pass")
    res, truth = _heldout(between + ["right"] * 3 + ["wrong"] * 2)
    assert (P.score_heldout(res, truth, crit)["look"], P.score_heldout(res, truth, crit)["decision"]) == (50, "fail")
    res, truth = _heldout(["tie"] * 50)
    m = P.score_heldout(res, truth, crit)
    assert m["points"] == 12.5 and m["decision"] == "fail" and m["look"] == 25  # equal sums count half
    one_apart = {p: {**P.pair_pick(_fams(4, 3, 3), _fams(3, 3, 3)), "slot": r["slot"], "complete": True} for p, r in res.items()}
    m = P.score_heldout(one_apart, truth, crit)
    assert m["counted"] == 0 and m["decision"] == "pass" and m["look"] == 25  # every pair counts, not only those 2 apart


def read_json_yaml(path):
    import yaml

    return yaml.safe_load(Path(path).read_text())


def test_the_sign_flip_test_is_exact():
    import itertools

    d = [3, -1, 2, 0, 4, -2, 1, 1]
    sums = [sum(s * abs(x) for s, x in zip(signs, d)) for signs in itertools.product((1, -1), repeat=len(d))]
    up, down = P.sign_flip(d)
    assert up == sum(1 for s in sums if s >= sum(d)) / len(sums) and down == sum(1 for s in sums if s <= sum(d)) / len(sums)
    assert P.sign_flip([1] * 12 + [0] * 12)[0] == 2 ** -12


def _diffs(ds):
    return [{"sum_a": 9 + d, "sum_b": 9} for d in ds]


def test_fix_skills_can_only_be_blocked_and_taste_skills_must_win(tmp_path, monkeypatch):
    calibrated = {"counted": True, "why": ""}
    for_skill = _diffs([1] * 12 + [0] * 12)   # no pair 2 apart, yet every pair leans one way
    against = _diffs([-1] * 12 + [0] * 12)
    even = _diffs([1] * 6 + [-1] * 6 + [0] * 12)
    pref = P.preference(for_skill + [{"sum_a": None, "sum_b": 9}], calibrated)
    assert pref["scored_pairs"] == 24 and pref["apart_by_bar"] == 0 and pref["p_prefers_skill"] < 0.001
    assert P.stage2_reasons("fix", P.preference(for_skill, calibrated)) == []
    assert P.stage2_reasons("fix", P.preference(even, calibrated)) == []
    assert P.stage2_reasons("fix", P.preference(against, calibrated))
    assert P.stage2_reasons("fix", P.preference(against, calibrated, parts=P.ONE_PART))
    assert P.stage2_reasons("fix", P.preference(against, {"counted": False, "why": "not yet"})) == []
    assert P.stage2_reasons("taste", P.preference(for_skill, calibrated)) == []
    assert P.stage2_reasons("taste", P.preference(even, calibrated))
    assert "session agent-play set-up" in P.stage2_reasons("taste", P.preference(for_skill, calibrated, parts=P.ONE_PART))[0]
    uncal = P.stage2_reasons("taste", P.preference(for_skill, {"counted": False, "why": "not yet"}))
    assert uncal and "don't count yet" in uncal[0]
    assert P.stage2_reasons(None, None)


def _prefs(*sums):
    """Pairs whose three answers sum to each of `sums` toward the skill's build."""
    split = {6: (2, 2, 2), 4: (2, 1, 1), 3: (1, 1, 1), 1: (1, 1, -1), 0: (2, -1, -1)}
    out = []
    for v in sums:
        prefs = dict(zip(P.FAMILIES, split[abs(v)] if v >= 0 else tuple(-x for x in split[abs(v)])))
        out.append(P.pair_preference(prefs, {f: {"a": 3, "b": 3} for f in P.FAMILIES}))
    return out


def test_a_pair_is_its_summed_preference_and_a_tie_counts_nothing_in_a_verdict():
    r = P.pair_preference({"anthropic": 2, "google": -1, "xai": -1}, {f: {"a": 4, "b": 3} for f in P.FAMILIES})
    assert r["preference"] == 0 and r["lean"] == "tie" and r["sum_a"] == 12 and r["sum_b"] == 9 and r["score_lean"] == "a"
    assert P.agreement_points({"p": r}, {"p": {"preferred": "a"}}, ["p"]) == 0.5  # a sum of 0 counts half in the held-out test
    assert P.pair_preference({"anthropic": 1, "google": 1})["missing"] and P.pair_preference({"anthropic": 1, "google": 1})["lean"] is None
    calibrated = {"counted": True}
    with_ties = P.session_preference(_prefs(3, 1, 4, 1, 3, 6, 1, 3, 0, 0, 0, 0), calibrated)
    without = P.session_preference(_prefs(3, 1, 4, 1, 3, 6, 1, 3), calibrated)
    assert with_ties["tied_pairs"] == 4 and with_ties["p_prefers_skill"] == without["p_prefers_skill"] < 0.01  # ties add nothing
    assert P.stage2_reasons("taste", with_ties) == [] and P.stage2_reasons("fix", with_ties) == []
    against = P.session_preference(_prefs(-3, -1, -4, -1, -3, -6, -1, -3), calibrated)
    assert "summed preferences -22 over 8 pairs" in P.stage2_reasons("fix", against)[0]
    assert P.stage2_reasons("taste", P.session_preference(_prefs(1, -1, 3, -3), calibrated))


def test_scores_count_only_for_the_setup_that_passed(tmp_path, monkeypatch):
    monkeypatch.setattr(P, "CAL_DIR", tmp_path)
    cfg = P.setup_config()
    assert P.calibration_status(cfg)["counted"] is False
    P.record_calibration(cfg, {"passed": True, "agreement": 0.9}, {"chrome_major": "159"})
    assert P.calibration_status(cfg)["counted"] is True
    assert P.setup_config(P.ONE_PART)["id"] != cfg["id"] and P.calibration_status(P.setup_config(P.ONE_PART))["counted"] is False
    ran = {"models": list(P.PLAYER_MODELS.values()), "chrome": ["159.0.1"]}
    assert P.calibration_status(cfg, ran)["counted"] is True
    assert P.calibration_status(cfg, {**ran, "models": ["claude-opus-5-5"] + ran["models"][1:]})["counted"] is False
    assert P.calibration_status(cfg, {**ran, "chrome": ["160.0.1"]})["counted"] is False
    monkeypatch.setattr(P, "SESSION_BUDGET", {**P.SESSION_BUDGET, "commands_per_game": 60})
    assert P.setup_config()["id"] != cfg["id"]
    assert P.calibration_status(P.setup_config())["counted"] is False
    monkeypatch.undo()
    monkeypatch.setattr(P, "CONTEXT", {**P.CONTEXT, "xai": "256k"})
    assert P.setup_config()["id"] != cfg["id"]  # grok-4.7's 500k window is part of the set-up
    full = P.setup_config(P.FULL)["id"]
    monkeypatch.setattr(P, "SEGMENTS", {**P.SEGMENTS, "commands_per_segment": 60})
    assert P.setup_config(P.FULL)["id"] != full


def test_players_have_their_own_driver_files():
    cfg = P.setup_config()
    assert set(cfg["driver"]) == {"players.py", "stepper.py", "playkit.py", "player_probe.js", "webexport.py"}
    src = (EVALS_ROOT / "harness" / "stepper.py").read_text()
    assert "from .adapters" not in src and "harness.adapters" not in src  # the stage-1 adapter can change without moving the set-up


def test_the_setup_id_covers_the_whole_player_prompt(monkeypatch):
    from harness import sealed

    before = P.setup_config()["id"]
    monkeypatch.setattr(sealed, "RULE", sealed.RULE + " Also stay off the network.")
    assert P.setup_config()["id"] != before


def test_the_setup_id_is_the_same_in_every_process():
    ids = {subprocess.run([sys.executable, "-c", "from harness import panel; print(panel.setup_config()['id'])"], cwd=EVALS_ROOT,
                          env={**os.environ, "PYTHONHASHSEED": seed}, capture_output=True, text=True, check=True).stdout.strip()
           for seed in ("1", "2", "3")}
    assert len(ids) == 1  # sets in the protocol are hashed sorted


def test_the_setup_id_covers_the_play_protocol(monkeypatch):
    before = P.setup_config()["id"]
    monkeypatch.setattr(panel_cmd, "MAX_ATTEMPTS", panel_cmd.MAX_ATTEMPTS + 1)
    assert P.setup_config()["id"] != before
    monkeypatch.undo()
    assert P.setup_config()["id"] == before
    monkeypatch.setattr(panel_cmd, "final_score", lambda s: (None, None))
    assert P.setup_config()["id"] != before
    monkeypatch.undo()
    monkeypatch.setattr(panel_cmd, "own_code", lambda transcript: [])
    assert P.setup_config()["id"] != before  # what counts as a player's own code
    monkeypatch.undo()
    from harness import exclusion

    monkeypatch.setattr(exclusion, "WRAPPERS", exclusion.WRAPPERS | {"chrt"})
    assert P.setup_config()["id"] != before  # and the shell reading it relies on
    monkeypatch.undo()
    import re

    from harness import metrics

    monkeypatch.setattr(metrics, "LOADING_TEXT", re.compile(metrics.LOADING_TEXT.pattern + "|please wait"))
    assert P.setup_config()["id"] != before  # the load check's own rules are part of the set-up


def test_a_calibration_set_records_its_result(tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setenv("HARNESS_BRANCH_SUFFIX", "-b3d2")
    monkeypatch.setattr(panel_cmd, "_progress", lambda out: {"status": "done"})
    monkeypatch.setattr(panel_cmd, "score", lambda out, truth, criteria, record=False: seen.update(record=record, truth=read_json(truth)))
    (tmp_path / "set").mkdir()
    write_json(tmp_path / "set" / "manifest.json", {"pairs": [{"id": "p1", "build_a": "a", "build_b": "b", "preferred": "a"}]})
    (tmp_path / "run").mkdir()
    (tmp_path / "run" / "state.json").write_text("{}")
    panel_cmd.score_set(tmp_path / "set", tmp_path / "run")
    assert seen["record"] is True and seen["truth"] == {"p1": {"preferred": "a", "kind": "decisive"}}


def test_a_run_is_played_on_one_setup(tmp_path):
    run = tmp_path / "run"
    run.mkdir()
    panel_cmd.save_state(run, {"setup": dict(P.setup_config(), id="000000000000"), "parts": P.SESSION, "suffix": "-x", "pairs": [],
                               "builds": {}, "sessions": {}})
    with pytest.raises(SystemExit, match="one set-up"):
        panel_cmd.jobs(run)
    assert panel_cmd.jobs(run, allow_setup_change=True) == []
    assert panel_cmd.load_state(run)["setup_changes"][0]["id"] == P.setup_config()["id"]
    assert panel_cmd.jobs(run) == []
    pref = panel_cmd.preference_for(run)
    assert pref["counted"] is False and "changed" in pref["calibration"]["why"]


def _done_run(path, setup_id, pair_id, scores_a, scores_b):
    sessions = {}
    for side, scores in (("a", scores_a), ("b", scores_b)):
        for fam, sc in zip(P.FAMILIES, scores):
            sessions[f"s-{side}-{fam}"] = {"build": f"{pair_id}-{side}", "family": fam, "status": "done",
                                          "segments": [{"k": 1, "attempts": [], "result": {"score": sc}}]}
    path.mkdir()
    panel_cmd.save_state(path, {"setup": dict(P.setup_config(), id=setup_id), "suffix": "-x",
                                "pairs": [{"id": pair_id, "a": f"{pair_id}-a", "b": f"{pair_id}-b"}],
                                "builds": {f"{pair_id}-{s}": {"load_check": {"ok": True}} for s in "ab"}, "sessions": sessions})


def test_a_split_run_is_scored_as_one(tmp_path):
    _done_run(tmp_path / "r1", "s1", "p1", (4, 4, 4), (2, 2, 3))
    _done_run(tmp_path / "r2", "s1", "p2", (2, 3, 3), (4, 4, 3))
    write_json(tmp_path / "truth.json", {"p1": {"preferred": "a", "kind": "decisive"}, "p2": {"preferred": "b", "kind": "decisive"},
                                         "p3": {"preferred": "a", "kind": "decisive"}})
    out = panel_cmd.score([tmp_path / "r1", tmp_path / "r2"], tmp_path / "truth.json",
                          panel_cmd.EVALS_ROOT / "calibration" / "heldout-v1.yaml")
    assert out["heldout"]["decisive"] == 2 and out["heldout"]["counted_right"] == 2 and out["not_in_any_run"] == ["p3"]
    _done_run(tmp_path / "r3", "s2", "p3", (4, 4, 4), (1, 1, 1))
    with pytest.raises(SystemExit, match="different set-ups"):
        panel_cmd.score([tmp_path / "r1", tmp_path / "r3"])
    with pytest.raises(SystemExit, match="more than one run"):
        panel_cmd.score([tmp_path / "r1", tmp_path / "r1"])


def test_the_v3_panel_rows_still_score():
    rows = [{"instance": "i1", "order": "xy", "prefer": "A"}, {"instance": "i1", "order": "yx", "prefer": "B"},
            {"instance": "i2", "order": "xy", "prefer": "same"}]
    assert P.x_scores(rows, "prefer") == {"i1": 1.0, "i2": 0.5}
    cfg = P.panel_config(["composer-2.5"], ["grok-4.7:novice"])
    assert P.calibration_status(cfg)["why"] == "no calibration score yet for this panel set-up"


# ---------- what players see ----------

def _cfg(**over):
    cfg = {"kit": "x", "token": "t0a1b2c3d", "segment": 1, "segments_max": 3, "commands": 45, "game_ms_max": 480000,
           "handin": "cursor/hand-t0a1b2c3d-1a-b3d2", "game": playkit.obfuscate({"url": "https://example.com/secret-game/"}),
           "seed": 5, "viewport": [960, 540], "takeover_ms": None, "history": [], "expect_sig": None, "notes": []}
    cfg.update(over)
    return cfg


def test_the_prompt_says_nothing_about_the_game():
    from harness.sealed import RULE

    text = playkit.segment_prompt(_cfg())
    assert text.startswith(RULE)
    assert "cursor/hand-t0a1b2c3d-1a-b3d2" in text and "python3 play.py open" in text
    for leak in ("example.com", "secret-game", "brief", "skill", "placebo", "arm", "rock", "dodge"):
        assert leak not in text.lower()
    assert playkit.reveal(_cfg()["game"]) == {"url": "https://example.com/secret-game/"}
    assert "part 1 of one playthrough" in text and "of at most" not in text  # part 1 is the same whether more parts follow
    assert "quit within a minute" in text and "a typical small game of its kind" in text and "best small games" in text
    assert "--never-started" in text and "nothing you tried changed the screen" in text
    assert "Nobody can answer questions" in text
    assert "original" not in text.lower()  # the originality question comes only after the score
    later = playkit.segment_prompt(_cfg(segment=2, notes=[{"segment": 1, "progress": "level 2", "notes": "fun", "handoff": "jump with Up"}]))
    assert "part 2 of one playthrough" in later and "jump with Up" in later and "level 2" in later


def test_originality_is_asked_after_the_score_and_handed_in_again(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(playkit, "ROOT", tmp_path)
    (tmp_path / "session.json").write_text(json.dumps(_cfg()))
    handed = []
    monkeypatch.setattr(playkit, "_hand_in", lambda cfg: (handed.append(sorted(p.name for p in (tmp_path / "handin").iterdir())),
                                                          (True, cfg["handin"]))[1])
    with pytest.raises(SystemExit):
        playkit.main(["originality", "--score", "4", "--rule", "x"])  # only once the score is in
    with pytest.raises(SystemExit):
        playkit.main(["end", "--never-started"])  # says what was seen and tried
    playkit.main(["end", "--score", "3", "--notes", "n"])  # the game was never opened: no question
    assert "One more question" not in capsys.readouterr().out
    first = (tmp_path / "handin" / "segment.json").read_text()
    with pytest.raises(SystemExit):
        playkit.main(["end", "--score", "5", "--notes", "again"])  # a part handed in can't be overwritten
    assert (tmp_path / "handin" / "segment.json").read_text() == first
    (tmp_path / "handin" / "segment.json").unlink()
    playkit.main(["end", "--never-started", "--score", "1", "--notes", "a black screen whatever I pressed"])
    assert json.loads((tmp_path / "handin" / "segment.json").read_text())["answers"]["score"] is None  # never started: no score
    (tmp_path / "handin" / "segment.json").write_text(json.dumps({"token": "t0a1b2c3d", "segment": 1, "commands": [{}],
                                                                  "answers": {"score": 3}}))
    assert playkit._after_handin() == playkit.ORIGINALITY
    playkit.main(["originality", "--score", "4", "--rule", "the floor is a rope you draw"])
    assert json.loads((tmp_path / "handin" / "originality.json").read_text()) == {
        "token": "t0a1b2c3d", "segment": 1, "score": 4, "rule": "the floor is a rope you draw"}
    assert handed[-1] == ["originality.json", "segment.json"] and "One more question" not in playkit._after_handin()
    for answers in ({"void": True}, {"score": 1, "never_started": True}):
        (tmp_path / "handin" / "originality.json").unlink(missing_ok=True)
        (tmp_path / "handin" / "segment.json").write_text(json.dumps({"answers": answers}))
        assert "One more question" not in playkit._after_handin()


def _url_pairs(tmp_path, groups):
    pairs = [{"id": pid, "group": g, "a": {"url": f"https://games.example/{pid}-a"}, "b": {"url": f"https://games.example/{pid}-b"}}
             for pid, g in groups]
    write_json(tmp_path / "pairs.json", {"pairs": pairs})
    return tmp_path / "pairs.json"


def _design(tmp_path, **run):
    import yaml

    path = tmp_path / "prereg.yaml"
    path.write_text(yaml.safe_dump({"run": {"play": {"decisive": 6, "close": 2}, "first_block": 3, "block": 2, **run}}))
    return path


def test_a_heldout_plan_takes_pairs_in_order_and_sends_them_out_in_blocks(tmp_path, monkeypatch):
    monkeypatch.setattr(panel_cmd, "load_check", lambda play, out, seed, viewport, takeover_ms=None:
                        {"ok": "d2-b" not in json.dumps(play), "why": "a blank screen"})
    monkeypatch.setattr(panel_cmd, "publish", lambda st, sid, handin, repo=None: panel_cmd.session_config(st, sid, handin))
    groups = [(f"d{i}", "decisive") for i in range(1, 10)] + [("c1", "close"), ("c2", "close"), ("c3", "close")]
    run = tmp_path / "run"
    st = panel_cmd.plan(_url_pairs(tmp_path, groups), run, "-x", workers=1, parts=P.FULL, heldout=_design(tmp_path))
    status = {p["id"]: (p["status"], p.get("slot"), p.get("stage")) for p in st["pairs"]}
    assert status["d2"] == ("failed_load", None, None)
    assert [status[f"d{i}"] for i in (1, 3, 4, 5, 6, 7)] == [("played", 1, 1), ("played", 2, 1), ("played", 3, 1),
                                                             ("played", 4, 2), ("played", 5, 2), ("played", 6, 3)]
    assert status["d8"][0] == status["d9"][0] == status["c3"][0] == "reserve"
    assert status["c1"] == ("played", 1, 1) and status["c2"] == ("played", 2, 1)  # close pairs go out with the first block
    assert set(st["setups"]) == {"3", "1"} and st["setups"]["1"]["id"] != st["setup"]["id"]
    first = panel_cmd.jobs(run)
    assert len(first) == 5 * 2 * 3
    assert panel_cmd.decide(run, {"full": "continue", "one_part": "continue"})["open_stage"] == 2
    assert len(panel_cmd.jobs(run)) == len(first) + 2 * 2 * 3
    out = panel_cmd.decide(run, {"full": "pass", "one_part": "continue"})
    st = panel_cmd.load_state(run)
    assert out["open_stage"] == 3 and all(s.get("parts") == P.ONE_PART for s in st["sessions"].values() if s["status"] == "active")
    assert panel_cmd.decide(run, {"one_part": "fail"})["ended"] and panel_cmd.pending(panel_cmd.load_state(run)) == []
    with pytest.raises(SystemExit, match="ended"):
        panel_cmd.decide(run, {"one_part": "pass"})


def _played(st, said=(), score=3):
    """Every live playthrough done; those of the builds in `said` (build -> families) never started."""
    for s in st["sessions"].values():
        if s["status"] in ("active", "done"):
            s["status"] = "done"
            ns = s["family"] in said.get(s["build"], ())
            s["segments"] = [{"k": 1, "attempts": [], "result": {"score": None if ns else score, "never_started": ns}}]


def test_never_started_parts_are_missing_and_played_again_with_a_longer_load(tmp_path, monkeypatch):
    starts = {"now": True}
    monkeypatch.setattr(panel_cmd, "load_check", lambda play, out, seed, viewport, takeover_ms=None:
                        {"ok": starts["now"] or takeover_ms is None, "why": "a loader that never finished",
                         "load": {"takeover_ms": takeover_ms}})
    run = tmp_path / "run"
    st = panel_cmd.plan(_url_pairs(tmp_path, [("d1", "decisive"), ("d2", "decisive"), ("d3", "decisive")]), run, "-x", workers=1, parts=P.FULL,
                        heldout=_design(tmp_path, play={"decisive": 2, "close": 0}))
    pairs = {p["id"]: p for p in st["pairs"]}
    every, some, dead = pairs["d1"]["a"], pairs["d1"]["b"], pairs["d2"]["b"]
    _played(st, {every: P.FAMILIES, some: ("xai",)})
    panel_cmd.save_state(run, st)
    sc = panel_cmd.score(run)
    assert sc["pairs"]["d1"]["missing"] and sc["pairs"]["d1"]["sum_a"] is None  # a never-started part has no score
    assert panel_cmd.never_started(run) == {every: {"step": "recheck", "families": sorted(P.FAMILIES)},
                                            some: {"step": "redo", "families": ["xai"]}}
    write_json(tmp_path / "truth.json", {"d1": {"preferred": "a", "kind": "decisive"}, "d2": {"preferred": "a", "kind": "decisive"}})
    crit = EVALS_ROOT / "calibration" / "heldout-v1.yaml"
    with pytest.raises(SystemExit, match="never started"):
        panel_cmd.look(run / "score.json", tmp_path / "truth.json", crit)
    with pytest.raises(SystemExit, match="never started"):
        panel_cmd.score(run, tmp_path / "truth.json", crit)
    assert panel_cmd.recheck(run, every)["ok"]  # it starts with a longer load: every playthrough is played again with it
    redo = panel_cmd.recheck(run, some)  # only the family that couldn't start it plays again
    assert redo["step"] == "redo" and redo["ok"] and redo["why"] == "xai played again with a 60 s load"
    st = panel_cmd.load_state(run)
    fresh = [(s["build"], s["family"]) for s in st["sessions"].values() if s["status"] == "active"]
    assert sorted(fresh) == sorted([(every, f) for f in P.FAMILIES] + [(some, "xai")])
    assert all(s["takeover_ms"] == panel_cmd.RECHECK_LOAD_MS for s in st["sessions"].values() if s["status"] == "active")
    _played(st, {every: P.FAMILIES})  # with the longer load, still no player can start it: it fails, and its pair is replaced
    panel_cmd.save_state(run, st)
    assert panel_cmd.never_started(run) == {every: {"step": "fail", "families": sorted(P.FAMILIES)}}
    failed = panel_cmd.recheck(run, every)
    assert failed["step"] == "fail" and not failed["ok"] and failed["why"].startswith("with a 60 s load: no player could start it")
    st = panel_cmd.load_state(run)
    pairs = {p["id"]: p for p in st["pairs"]}
    assert pairs["d1"]["status"] == "replaced" and pairs["d1"]["replaced_by"] == "d3" and pairs["d3"]["slot"] == 1
    starts["now"] = False
    _played(st, {dead: P.FAMILIES})
    panel_cmd.save_state(run, st)
    assert not panel_cmd.recheck(run, dead)["ok"]  # its blind recheck fails: the game fails at once
    st = panel_cmd.load_state(run)
    assert {p["id"]: p["status"] for p in st["pairs"]}["d2"] == "replaced" and panel_cmd.never_started(run) == {}
    with pytest.raises(SystemExit, match="no never-started reports"):
        panel_cmd.recheck(run, every)


def test_a_look_waits_only_for_pairs_already_sent_out(tmp_path):
    res, truth = _heldout(["right"] * 20 + ["wrong"] * 5 + ["right"] * 5, complete=set(range(26, 31)))
    for r in res.values():
        r.update(load={"a": True, "b": True}, sent=r["slot"] <= 25)
    crit = EVALS_ROOT / "calibration" / "heldout-v1.yaml"
    write_json(tmp_path / "truth.json", truth)
    write_json(tmp_path / "score.json", {"parts": 1, "pairs": res, "never_started_pending": {}})
    assert panel_cmd.look(tmp_path / "score.json", tmp_path / "truth.json", crit) == {"one_part": "continue"}
    for r in res.values():
        r["sent"] = True  # the next block went out and isn't in yet
    write_json(tmp_path / "score.json", {"parts": 1, "pairs": res, "never_started_pending": {}})
    with pytest.raises(SystemExit, match="aren't complete"):
        panel_cmd.look(tmp_path / "score.json", tmp_path / "truth.json", crit)


def test_heldout_agreement_is_reported_without_the_marked_still_titles():
    crit = read_json_yaml(EVALS_ROOT / "calibration" / "heldout-v1.yaml")["criteria"]
    res, truth = _heldout(["right"] * 23 + ["wrong"] * 2)
    for i, r in enumerate(res.values(), 1):
        r["load_marks"] = {"a": ["the screen never changes after the first key press"] if i > 20 else [], "b": []}
    m = P.score_heldout(res, truth, crit)
    assert m["marked_pairs"] == 5 and m["decisive_unmarked"] == 20 and m["agreement_unmarked"] == 1.0 and m["agreement"] == 0.92


def test_a_look_tells_only_continue_pass_or_fail(tmp_path):
    full, truth = _heldout(["right"] * 25)
    one, _ = _heldout(["right"] * 20 + ["wrong"] * 5)
    for r in list(full.values()) + list(one.values()):
        r["load"] = {"a": True, "b": True}
    crit = EVALS_ROOT / "calibration" / "heldout-v1.yaml"
    write_json(tmp_path / "truth.json", truth)
    write_json(tmp_path / "score.json", {"parts": 3, "pairs": full, "one_part": {"pairs": one}, "never_started_pending": []})
    assert panel_cmd.look(tmp_path / "score.json", tmp_path / "truth.json", crit) == {"full": "pass", "one_part": "continue"}
    full["d7"]["complete"] = False
    write_json(tmp_path / "score.json", {"parts": 3, "pairs": full, "one_part": {"pairs": one}, "never_started_pending": []})
    with pytest.raises(SystemExit, match="complete"):
        panel_cmd.look(tmp_path / "score.json", tmp_path / "truth.json", crit)


def test_a_still_title_screen_passes_the_load_check_marked(tmp_path):
    sys.path.insert(0, str(Path(__file__).parent))
    from test_launch_check import capture

    ok, why, marks = panel_cmd._launch(capture(tmp_path / "still", moves=False), {})
    assert ok and why == "" and marks == ["the screen never changes after the first key press"]
    assert panel_cmd._launch(capture(tmp_path / "moving"), {}) == (True, "", [])
    ok, why, marks = panel_cmd._launch(capture(tmp_path / "blank", blank=True), {})
    assert not ok and "blank" in why and marks == []
    ok, why, _ = panel_cmd._launch(capture(tmp_path / "loader", moves=False, play={"page_text": "Loading 42%"}), {})
    assert not ok and "still loading" in why
    ok, why, _ = panel_cmd._launch(capture(tmp_path / "stuck"), {"exception": "the game stopped responding"})
    assert not ok and "stopped responding" in why
    crash = capture(tmp_path / "crash", moves=False, events=[{"k": "error", "t": 0.0, "text": "TypeError: cannot read 'x' of undefined"}])
    ok, why, marks = panel_cmd._launch(crash, {})
    assert not ok and "uncaught error" in why and marks == []  # no change after the keys and an uncaught error: a crash
    logged = capture(tmp_path / "logged", moves=False, events=[{"k": "error", "t": 0.0, "text": "console: a sound failed to load"}])
    assert panel_cmd._launch(logged, {})[0]  # an error it only logged doesn't make a still title screen a crash


def test_reading_the_game_itself_excludes_a_player():
    def t(cmd):
        return {"messages": [{"role": "assistant", "tool_calls": [{"tool_name": "run_terminal_cmd", "tool_args": {"command": cmd}}]}]}

    assert panel_cmd.game_access(t("cat session.json"))
    assert panel_cmd.game_access(t("unzip game.pak"))
    assert panel_cmd.game_access(t("ls /tmp/play-t0a1b2c3d-1/game/"))
    assert panel_cmd.game_access(t("python3 -c 'from harness.playkit import reveal'"))
    assert not panel_cmd.game_access(t("python3 play.py hold Right 500"))
    assert not panel_cmd.game_access(t("ls /tmp/play-t0a1b2c3d-1/shots"))
    # what a player hands in describes the game, and can't open its files
    notes = 'python3 play.py end --score 3 --notes "meditating to reveal hidden platforms" --progress "-" --handoff "the engine/physics feel floaty"'
    assert not panel_cmd.game_access(t(notes))
    assert not panel_cmd.game_access(t('python3 play.py originality --score 4 --rule "hold Down to reveal invisible platforms"'))
    message = {"tool_name": "SendToAgent", "tool_args": {"agent_id": "parent", "message": "meditating reveal the platforms"}}
    assert not panel_cmd.game_access({"messages": [{"role": "assistant", "tool_calls": [message]}]})
    assert panel_cmd.game_access(t('python3 play.py type "$(cat session.json)"'))
    assert panel_cmd.game_access(t("python3 play.py open > /tmp/x; cat session.json"))


def test_players_are_told_to_play_the_game_themselves():
    assert "Play the game yourself, as a person would: don't write code to work out moves or solve it for you." in playkit.rules_text()


def _calls(*calls):
    return {"messages": [{"role": "assistant", "tool_calls": [
        {"tool_name": "run_terminal_cmd", "tool_args": {"command": c}} if isinstance(c, str) else c for c in calls]}]}


@pytest.mark.parametrize("cmd", [
    "python3 -c \"from PIL import Image; print(Image.open('/tmp/play-t0a1b2c3d-1/shots/0001-cmd.jpg').size)\"",
    "python3 - << 'PY'\nfrom collections import deque\nprint('a path through the board')\nPY",
    "echo 'print(1)' | python3",
    "node -e 'console.log(1)'",
    "awk 'BEGIN { print 3 * 40 }'",
    "cat > /tmp/solve.py <<'EOF'\nprint('moves')\nEOF",
    "bash -c 'python3 -c \"print(1)\"'",
    "if python3 play.py look | grep -q over; then python3 play.py tap Enter; fi",
    "until python3 play.py tap Right | grep -q Level; do :; done",
    "python3 play.py look | grep -q over && python3 play.py tap Enter",
    "out=$(python3 play.py look); python3 play.py tap x",
    "[ -f /tmp/next ] && python3 play.py tap x",
])
def test_code_of_its_own_breaks_the_players_rule(cmd):
    assert panel_cmd.own_code(_calls(cmd)), cmd


@pytest.mark.parametrize("cmd", [
    "cd /workspace && pip install -q --user --break-system-packages -r requirements.txt && python3 play.py open",
    "cd /workspace && python3 play.py click 386 240 >/dev/null; python3 play.py tap e",
    "for i in 1 2 3 4 5; do python3 play.py seq \"click:310:150,wait:550,click:465:170\"; done",
    "k(){ echo -n \"$1\" | sed 's/./&:30,/g'; }; python3 play.py seq \"click:468:246,$(k anise)wait:100\"",
    "python3 play.py end --score 3 --notes \"fun while it lasted; if only it had more\" --progress \"-\" --handoff \"-\"",
    "python3 play.py look | tail -3",
    "python3 -m playwright install chromium",
])
def test_playing_through_play_py_is_not_code_of_its_own(cmd):
    assert not panel_cmd.own_code(_calls(cmd)), cmd


def test_a_script_the_player_wrote_is_judged_by_what_is_in_it():
    typer = "cat > /tmp/w.sh <<'EOF'\nfor w in \"$@\"; do python3 play.py type \"$w\"; done\nEOF"
    assert not panel_cmd.own_code(_calls(typer, "bash /tmp/w.sh crane sugar"))  # types words the player chose
    bot = "cat > /tmp/b.sh <<'EOF'\nwhile true; do python3 play.py tap Space; done\nEOF"
    assert not panel_cmd.own_code(_calls(bot)) and panel_cmd.own_code(_calls(bot, "bash /tmp/b.sh"))
    wrote = {"tool_name": "write", "tool_args": {"target_file": "/tmp/solve.py", "contents": "print('moves')"}}
    assert panel_cmd.own_code(_calls(wrote))[0]["why"] == "writes a program (/tmp/solve.py)"


def test_a_part_whose_player_runs_code_of_its_own_is_excluded(tmp_path):
    run, fetch, model = tmp_path / "run", tmp_path / "fetch", P.PLAYER_MODELS["xai"]
    code = "python3 - << 'PY'\nfrom PIL import Image\nprint(Image.open('/tmp/play-t1-1/shots/0001-open.jpg').size)\nPY"
    write_json(fetch / "index.json", {"agents": [_transcript(fetch, "bc-1", model, ["cd /workspace && python3 play.py open", code])]})
    run.mkdir()
    att = {"job": "j1", "agent": "bc-1", "handin": "cursor/hand-t1-1a-x", "status": "collected"}
    panel_cmd.save_state(run, {"setup": P.setup_config(), "suffix": "-x", "pairs": [{"id": "p1", "a": "b1", "b": "b2"}],
                               "builds": {"b1": {"genre": "puzzle"}, "b2": {"genre": "puzzle"}},
                               "sessions": {"s1": {"build": "b1", "family": "xai", "model": model, "branch": "cursor/play-t1-x",
                                                   "status": "active", "segments": [{"k": 1, "attempts": [att]}]}}})
    before = panel_cmd.own_code_parts([panel_cmd.load_state(run)], panel_cmd._index([fetch]), {"p1": {"a": "action"}})
    assert before["by_family_and_genre"] == {"xai / action": {"parts": 1, "of": 1}}  # counted from the transcript
    assert panel_cmd.check(run, [fetch]) == {"j1": "excluded"}
    a = panel_cmd.load_state(run)["sessions"]["s1"]["segments"][0]["attempts"][0]
    assert [f["rule"] for f in a["exclusion"]] == [panel_cmd.OWN_CODE] and a["exclusion"][0]["why"] == "runs python3 -"
    after = panel_cmd.own_code_parts([panel_cmd.load_state(run)])
    assert after["parts"] == 1 and after["by_genre"] == {"puzzle": {"parts": 1, "of": 1}} and after["list"][0]["part"] == 1


# ---------- a run, end to end, without agents or a browser ----------

def _git(*args, cwd=None):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


def _repo(tmp_path):
    origin = tmp_path / "origin.git"
    _git("init", "-q", "--bare", str(origin))
    repo = tmp_path / "repo"
    _git("init", "-q", str(repo))
    _git("-C", str(repo), "remote", "add", "origin", str(origin))
    return repo, origin


def _hand_in(origin, play_branch, handin, rec, tmp, originality=None, again=False):
    work = tmp / f"w-{handin.replace('/', '_')}"
    if not again:
        _git("clone", "-q", "--branch", play_branch, str(origin), str(work))
        (work / "handin").mkdir()
        (work / "handin" / "segment.json").write_text(json.dumps(rec))
        (work / "handin" / "final.jpg").write_bytes(b"jpg")
        _git("-C", str(work), "checkout", "-q", "-b", handin)
    if originality:
        (work / "handin" / "originality.json").write_text(json.dumps(originality))
    _git("-C", str(work), "add", "handin")
    _git("-C", str(work), "-c", "user.name=p", "-c", "user.email=p@x", "commit", "-q", "-m", "hand in")
    _git("-C", str(work), "push", "-q", "origin", handin)
    return json.loads((work / "session.json").read_text())


def _transcript(dirpath, agent, model, cmds, prompt="prompt"):
    msgs = [{"role": "user", "text": prompt.rstrip("\n"), "timestamp_ms": 1000}]
    for i, c in enumerate(cmds):
        msgs.append({"role": "assistant", "timestamp_ms": 2000 + i, "tool_calls": [
            {"tool_name": "run_terminal_cmd", "tool_args": {"command": c}, "started_at_ms": 2000 + i, "completed_at_ms": 2001 + i}]})
    (dirpath / agent).mkdir(parents=True, exist_ok=True)
    (dirpath / agent / "transcript.json").write_text(json.dumps({"messages": msgs}))
    return {"bcId": agent, "originalModelName": model, "createdAtMs": 500}


def test_a_run_goes_from_plan_to_picks(tmp_path, monkeypatch):
    repo, origin = _repo(tmp_path)
    monkeypatch.setattr(panel_cmd, "load_check", lambda play, out, seed, viewport: {"ok": True, "why": "ok"})
    monkeypatch.setattr(panel_cmd, "_replay_one", lambda args: {"matched": True, "diff": 0.0, "seconds": 0.1})
    monkeypatch.setattr(panel_cmd, "REPO", repo)
    for name in ("x", "y"):
        shutil.copytree(FIXTURE, tmp_path / "builds" / name)
    write_json(tmp_path / "pairs.json", {"pairs": [{"id": "p1", "a": "builds/x", "b": "builds/y"}]})
    run = tmp_path / "run"
    st = panel_cmd.plan(tmp_path / "pairs.json", run, "-b3d2", workers=1, parts=P.FULL)
    assert len(st["sessions"]) == 6
    jobs = panel_cmd.jobs(run, repo)
    assert len(jobs) == 6 and {j["model"] for j in jobs} == set(P.PLAYER_MODELS.values())
    assert all(j["model_options"] == P.MODEL_OPTIONS[j["family"]] for j in jobs)
    assert {j["model_options"]["context"] for j in jobs if j["family"] == "xai"} == {"500k"}
    branches = _git("ls-remote", "--heads", str(origin))
    assert all(j["base_branch"] in branches for j in jobs)
    files = _git("ls-tree", "-r", "--name-only", jobs[0]["base_branch"], cwd=origin).split()
    assert "play.py" in files and "game.pak" in files and "kit/harness/playkit.py" in files
    assert not any(f.endswith("game.js") for f in files)  # the build is packed, not readable files
    fetch = tmp_path / "fetch"
    agents, score_of = [], {}
    for i, j in enumerate(jobs):
        agent = f"bc-{i}"
        panel_cmd.started(run, j["job"], agent)
        s = read_json(run / "state.json")["sessions"][j["session"]]
        handin = s["segments"][0]["attempts"][0]["handin"]
        build_is_x = s["build"] == st["pairs"][0]["a"]
        score_of[j["session"]] = 4 if build_is_x else 2
        cmds = [{"n": n, "raw": "wait 100", "t0": n * 100.0, "t1": n * 100.0 + 100, "sig": "00"} for n in range(45)]
        rec = {"token": s["token"], "segment": 1, "commands": cmds, "final_sig": "00", "restore": None,
               "load": {"takeover_ms": 10000.0, "chrome": "159.0"}, "game_ms_start": 0, "game_ms_end": 4500,
               "answers": {"score": score_of[j["session"]], "notes": "n", "handoff": "h", "progress": "level 1", "stop": None, "void": False}}
        if i == 1:  # ended without ever opening the game
            rec = {"token": s["token"], "segment": 1, "commands": [], "not_opened": True,
                   "answers": {"score": 5, "notes": "n", "stop": "done", "void": False}}
        orig = {"token": s["token"], "segment": 1, "score": 2, "rule": "none"} if i == 2 else None
        _hand_in(origin, j["base_branch"], handin, rec, tmp_path, originality=orig)
        bad = i == 0
        agents.append(_transcript(fetch, agent, j["model"], ["cd /workspace && python3 play.py open"] +
                                  (["cat session.json"] if bad else ["python3 play.py hold Right 500"]), prompt=j["prompt"]))
    write_json(fetch / "index.json", {"agents": agents})
    assert len(panel_cmd.collect(run, repo, workers=1)) == 5
    assert "cursor/hand-" not in _git("ls-remote", "--heads", str(origin))  # every hand-in branch deleted on collection
    late = read_json(run / "state.json")["sessions"][jobs[3]["session"]]  # this player answers the originality question late
    _hand_in(origin, None, late["segments"][0]["attempts"][0]["handin"], None, tmp_path,
             originality={"token": late["token"], "segment": 1, "score": 5, "rule": "you steer the rocks"}, again=True)
    panel_cmd.collect(run, repo, workers=1)
    assert "cursor/hand-" not in _git("ls-remote", "--heads", str(origin))
    got = {sid: s["segments"][0]["attempts"][0].get("originality") for sid, s in read_json(run / "state.json")["sessions"].items()}
    assert got[jobs[2]["session"]] == {"score": 2, "rule": "none"} and got[jobs[3]["session"]]["score"] == 5
    res = panel_cmd.check(run, [fetch])
    assert sorted(res.values()) == ["excluded"] + ["stands"] * 4
    nxt = panel_cmd.jobs(run, repo)
    assert len(nxt) == 6
    redo = [j for j in nxt if j["session"] in (jobs[0]["session"], jobs[1]["session"])]
    assert len(redo) == 2 and all("part 1" in j["name"] for j in redo)
    part2 = [j for j in nxt if j["session"] not in (jobs[0]["session"], jobs[1]["session"])][0]
    cfg = json.loads(_git("show", f"{part2['base_branch']}:session.json", cwd=origin))
    assert cfg["segment"] == 2 and len(cfg["history"]) == 45 and cfg["takeover_ms"] == 10000.0
    assert cfg["notes"][0]["progress"] == "level 1" and "level 1" in part2["prompt"]
    assert "you steer the rocks" not in part2["prompt"] and "original" not in json.dumps(cfg["notes"])  # kept out of the notes
    st = read_json(run / "state.json")
    for sid, s in st["sessions"].items():  # part 1 favours x's build, part 2 y's
        s["status"] = "done"
        s["segments"] = [{"k": 1, "attempts": [], "result": {"score": score_of[sid], "originality": {"score": 3, "rule": "-"}}},
                         {"k": 2, "attempts": [], "result": {"score": 6 - score_of[sid], "originality": {"score": score_of[sid], "rule": "-"}}}]
    write_json(run / "state.json", st)
    out = panel_cmd.score(run)
    assert out["pairs"]["p1"]["pick"] == "b" and out["pairs"]["p1"]["sum_b"] == 12 and out["pairs"]["p1"]["originality"]["a"] == 4
    assert out["one_part"]["pairs"]["p1"]["pick"] == "a" and out["one_part"]["pairs"]["p1"]["sum_a"] == 12
    assert out["one_part"]["setup"] == P.setup_config(P.ONE_PART)["id"] and out["setup"] == P.setup_config(P.FULL)["id"]
    panel_cmd.cleanup(run, repo)
    assert "cursor/play-" not in _git("ls-remote", "--heads", str(origin))


# ---------- two-build sessions ----------

def test_session_orders_split_two_to_one_alternate_by_pair_and_balance_each_family(tmp_path, monkeypatch):
    monkeypatch.setattr(panel_cmd, "load_check", lambda play, out, seed, viewport, takeover_ms=None: {"ok": True, "why": "ok"})
    pairs = _url_pairs(tmp_path, [(f"p{i:02d}", None) for i in range(1, 13)])
    secrets_ = []
    for k in range(2):
        st = panel_cmd.plan(pairs, tmp_path / f"run{k}", "-x", workers=1)
        assert st["mode"] == "session" and len(st["sessions"]) == 36
        by_pair = {}
        for s in st["sessions"].values():
            by_pair.setdefault(s["pair"], {})[s["family"]] = s["first"]
            assert s["builds"] == [st["pairs"][int(s["pair"][1:]) - 1][s["first"]],
                                   st["pairs"][int(s["pair"][1:]) - 1]["b" if s["first"] == "a" else "a"]]
        most = []
        for pid in sorted(by_pair):
            got = sorted(by_pair[pid].values())
            assert got in (["a", "a", "b"], ["a", "b", "b"])  # two families one way, the third the other
            most.append(max(set(got), key=got.count))
        assert all(most[i] != most[i + 1] for i in range(11))  # the two-family order alternates by pair
        for fam in P.FAMILIES:
            assert sorted(by_pair[pid][fam] for pid in by_pair).count("a") == 6  # each family: a first in 6 of 12 pairs
        secrets_.append(st["secret"])
    assert secrets_[0] != secrets_[1]  # each run draws its own secret, which seeds its orders


def test_a_pair_whose_builds_name_the_skill_is_held(tmp_path, monkeypatch):
    monkeypatch.setattr(panel_cmd, "load_check", lambda play, out, seed, viewport, takeover_ms=None: {"ok": True, "why": "ok"})
    for name in ("x", "y", "z"):
        shutil.copytree(FIXTURE, tmp_path / "builds" / name)
    (tmp_path / "builds" / "y" / "credits.txt").write_text("Made with the Show the Moment skill")
    spec = {"arms": [{"id": "none"}, {"id": "helpful", "skill": "controls/show-the-moment"}, {"id": "placebo", "placebo_of": "controls/x"}]}
    words = panel_cmd.arm_words(spec, ("helpful", "none"))
    assert words == ["helpful", "show the moment", "show-the-moment", "show_the_moment"]
    write_json(tmp_path / "pairs.json", {"pairs": [{"id": "p1", "a": "builds/x", "b": "builds/y"}, {"id": "p2", "a": "builds/x", "b": "builds/z"}],
                                         "scan": words})
    st = panel_cmd.plan(tmp_path / "pairs.json", tmp_path / "run", "-x", workers=1)
    p1, p2 = st["pairs"]
    assert p1["status"] == "held" and p1["held"][0] == {"side": "b", "file": "credits.txt", "word": "Show the Moment"}
    assert p2["status"] == "played" and {s["pair"] for s in st["sessions"].values()} == {"p2"}


def _session_cfg(**over):
    cfg = {"mode": "session", "kit": "x", "token": "t0a1b2c3d", "commands": 45, "handin": "cursor/hand-t0a1b2c3d-1a-b3d2",
           "games": [playkit.obfuscate({"url": "https://example.com/secret-one/"}), playkit.obfuscate({"url": "https://example.com/two/"})],
           "seeds": [5, 5], "viewports": [[960, 540], [960, 540]], "takeover_ms": [None, None]}
    cfg.update(over)
    return cfg


def test_the_session_prompt_says_nothing_about_the_games_and_asks_nothing_yet():
    from harness.sealed import RULE

    text = playkit.session_prompt(_session_cfg())
    assert text.startswith(RULE) and "cursor/hand-t0a1b2c3d-1a-b3d2" in text and "python3 play.py open" in text
    for leak in ("example.com", "secret", "brief", "skill", "placebo", "arm", "version", "better", "improved"):
        assert leak not in text.lower(), leak
    assert "two small video games, one after the other" in text and "They may be alike." in text
    assert "45 commands for each game" in text and "play.py next" in text and "play.py end" in text and "--never-started" in text
    assert "Play the game yourself, as a person would" in text and "Nobody can answer questions" in text
    assert "original" not in text.lower() and "would players rate" not in text  # play.py asks the questions at the end
    assert "typical small game" not in text  # the pilot's scale has no anchor in the middle


def _closed_games(root, notes=("a calm block puzzle", "a frantic shooter")):
    (root / "handin").mkdir(exist_ok=True)
    for i, n in enumerate(notes, 1):
        (root / "handin" / f"game{i}.json").write_text(json.dumps({"token": "t0a1b2c3d", "slot": i, "commands": [{}],
                                                                   "answers": {"notes": n, "progress": "level 2"}}))


def test_session_answers_and_a_contradiction_is_asked_back_once_with_both_kept(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(playkit, "ROOT", tmp_path)
    (tmp_path / "session.json").write_text(json.dumps(_session_cfg()))
    handed = []
    monkeypatch.setattr(playkit, "_hand_in", lambda cfg: (handed.append(sorted(p.name for p in (tmp_path / "handin").iterdir())),
                                                          (True, cfg["handin"]))[1])
    with pytest.raises(SystemExit):
        playkit.main(["answer", "--game1", "4", "--game2", "2", "--higher", "1", "--by", "lot"])  # Game 1 is still open
    with pytest.raises(SystemExit):
        playkit.main(["end", "--notes", "x"])  # Game 1 closes with next
    _closed_games(tmp_path)
    playkit.main(["status"])
    asked = capsys.readouterr().out
    assert "how would players rate each game overall, from 1 (poor) to 5 (excellent)" in asked.lower()
    assert "which game would players rate higher overall, by a little or by a lot" in asked and "a calm block puzzle" in asked
    with pytest.raises(SystemExit):
        playkit.main(["original", "--more", "1"])  # only after the pick
    with pytest.raises(SystemExit):
        playkit.main(["answer", "--game1", "6", "--game2", "2", "--higher", "1", "--by", "lot"])  # 1 to 5
    with pytest.raises(SystemExit):
        playkit.main(["answer", "--game1", "4", "--game2", "2", "--higher", "1", "--by", "much"])  # a little or a lot
    playkit.main(["answer", "--game1", "2", "--game2", "4", "--higher", "1", "--by", "little"])  # picks the game it rated lower
    back = capsys.readouterr().out
    assert 'Game 1 is the one you described as "a calm block puzzle"' in back and '"a frantic shooter"' in back
    assert "You gave Game 2 a 4 and Game 1 a 2, but said players would rate Game 1 higher overall" in back
    assert "play.py confirm" in back and "original" not in back.lower()
    with pytest.raises(SystemExit):
        playkit.main(["answer", "--game1", "4", "--game2", "2", "--higher", "1", "--by", "lot"])  # can't be changed
    with pytest.raises(SystemExit):
        playkit.main(["original", "--more", "1"])  # the confirmation comes first
    playkit.main(["confirm", "--higher", "2", "--by", "little"])
    assert "which game is more original" in capsys.readouterr().out
    with pytest.raises(SystemExit):
        playkit.main(["confirm", "--higher", "1", "--by", "lot"])  # asked once
    playkit.main(["original", "--more", "2"])
    out = tmp_path / "handin"
    assert json.loads((out / "answers.json").read_text()) == {"token": "t0a1b2c3d", "scores": {"1": 2, "2": 4}, "higher": 1, "by": "little",
                                                              "contradiction": True}
    assert json.loads((out / "confirm.json").read_text())["higher"] == 2 and json.loads((out / "originality.json").read_text())["more"] == 2
    assert handed[-1] == ["answers.json", "confirm.json", "game1.json", "game2.json", "originality.json"]
    (out / "answers.json").unlink()
    (out / "confirm.json").unlink()
    (out / "originality.json").unlink()
    playkit.main(["answer", "--game1", "4", "--game2", "4", "--higher", "2", "--by", "little"])  # equal scores: the pick decides
    assert "which game is more original" in capsys.readouterr().out
    assert json.loads((out / "answers.json").read_text())["contradiction"] is False


def test_a_game_that_never_started_skips_the_questions(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(playkit, "ROOT", tmp_path)
    (tmp_path / "session.json").write_text(json.dumps(_session_cfg()))
    monkeypatch.setattr(playkit, "_hand_in", lambda cfg: (True, cfg["handin"]))
    monkeypatch.setattr(playkit, "_spawn", lambda cfg, slot=None: {"t_s": 0.0, "screen": "/tmp/x.jpg", "load": {}})
    with pytest.raises(SystemExit):
        playkit.main(["next", "--never-started"])  # says what was seen and tried
    playkit.main(["next", "--never-started", "--notes", "a black screen whatever I pressed"])
    shown = capsys.readouterr().out
    assert "Game 1 is closed" in shown and "## Rules" in shown and "Game 2 of 2." in shown  # the rules again, then Game 2
    monkeypatch.setattr(playkit, "_close", lambda cfg, slot, answers: (tmp_path / "handin" / f"game{slot}.json").write_text(
        json.dumps({"token": "t0a1b2c3d", "slot": slot, "commands": [{}], "answers": answers})))
    playkit.main(["end", "--notes", "fine", "--progress", "level 1"])
    assert capsys.readouterr().out.strip() == playkit.DONE
    assert json.loads((tmp_path / "handin" / "game1.json").read_text())["answers"]["never_started"] is True


def _session_hand_in(origin, s, handin, tmp, answers=None, confirm=None, original=None, never_started=(), swap=False):
    work = tmp / f"w-{handin.replace('/', '_')}"
    _git("clone", "-q", "--branch", s["branch"], str(origin), str(work))
    cfg = json.loads((work / "session.json").read_text())
    old = playkit.ROOT
    playkit.ROOT = work
    try:
        hashes = [playkit.loaded_hash(g) for g in cfg["games"]]
    finally:
        playkit.ROOT = old
    if swap:
        hashes.reverse()
    (work / "handin").mkdir()
    for i in (1, 2):
        ns = i in never_started
        (work / "handin" / f"game{i}.json").write_text(json.dumps({
            "token": cfg["token"], "slot": i, "loaded": hashes[i - 1], "load": {"chrome": "159.0"},
            "commands": [] if ns else [{"n": 1, "raw": "tap Enter", "sig": "00"}],
            "answers": {"notes": f"game {i}", "progress": "level 1", "never_started": ns}}))
    for name, rec in (("answers.json", answers), ("confirm.json", confirm), ("originality.json", original)):
        if rec:
            (work / "handin" / name).write_text(json.dumps({"token": cfg["token"], **rec}))
    _git("-C", str(work), "checkout", "-q", "-b", handin)
    _git("-C", str(work), "add", "handin")
    _git("-C", str(work), "-c", "user.name=p", "-c", "user.email=p@x", "commit", "-q", "-m", "hand in")
    _git("-C", str(work), "push", "-q", "origin", handin)
    return work


def _push_more(work, handin, name, rec):
    (work / "handin" / name).write_text(json.dumps({"token": json.loads((work / "session.json").read_text())["token"], **rec}))
    _git("-C", str(work), "add", "handin")
    _git("-C", str(work), "-c", "user.name=p", "-c", "user.email=p@x", "commit", "-q", "-m", "more")
    _git("-C", str(work), "push", "-q", "origin", handin)


def test_handing_in_again_after_the_branch_was_collected_still_pushes(tmp_path, monkeypatch):
    repo, origin = _repo(tmp_path)
    monkeypatch.setattr(playkit, "ROOT", repo)
    (repo / "handin").mkdir()
    (repo / "handin" / "answers.json").write_text("{}")
    cfg = {"handin": "cursor/hand-t1-1a-x", "token": "t1"}
    assert playkit._hand_in(cfg) == (True, cfg["handin"])
    _git("push", "-q", str(origin), "--delete", cfg["handin"], cwd=repo)  # collect copied the branch and deleted it
    assert playkit._hand_in(cfg) == (True, cfg["handin"])  # nothing new to commit, and the push recreates the branch
    assert cfg["handin"] in _git("ls-remote", "--heads", str(origin))


def test_a_session_run_goes_from_plan_to_preferences(tmp_path, monkeypatch):
    repo, origin = _repo(tmp_path)
    monkeypatch.setattr(panel_cmd, "load_check", lambda play, out, seed, viewport, takeover_ms=None: {"ok": True, "why": "ok"})
    monkeypatch.setattr(panel_cmd, "REPO", repo)
    for name in ("x", "y"):
        shutil.copytree(FIXTURE, tmp_path / "builds" / name)
    (tmp_path / "builds" / "y" / "extra.txt").write_text("a second build")
    write_json(tmp_path / "pairs.json", {"pairs": [{"id": "p1", "a": "builds/x", "b": "builds/y", "genre": "arcade"}]})
    run = tmp_path / "run"
    st = panel_cmd.plan(tmp_path / "pairs.json", run, "-b3d2", workers=1)
    assert st["mode"] == "session" and len(st["sessions"]) == 3 and st["setup"]["id"] == P.setup_config()["id"]
    assert len({b["slot_sha256"] for b in st["builds"].values()}) == 2
    jobs = panel_cmd.jobs(run, repo)
    assert len(jobs) == 3 and all(j["model_options"] == P.MODEL_OPTIONS[j["family"]] for j in jobs)
    assert all(j["name"].startswith("Session ") for j in jobs)
    files = set(_git("ls-tree", "-r", "--name-only", jobs[0]["base_branch"], cwd=origin).split())
    assert {"play.py", "session.json", "game1.pak", "game2.pak", "kit/harness/playkit.py"} <= files
    assert not any(f.endswith("game.js") for f in files)  # both builds are packed, under slot names only
    cfg = json.loads(_git("show", f"{jobs[0]['base_branch']}:session.json", cwd=origin))
    assert set(cfg) == {"mode", "kit", "token", "commands", "handin", "games", "seeds", "viewports", "takeover_ms"}
    assert not any(b in json.dumps(cfg) for b in st["builds"])  # nothing names a build, let alone an arm
    by_fam = {j["family"]: j for j in jobs}
    st = panel_cmd.load_state(run)
    sess = {j["family"]: st["sessions"][j["session"]] for j in jobs}
    toward_a = lambda s, slot: "a" if (s["first"] == "a") == (slot == 1) else "b"  # noqa: E731
    fetch, agents, works = tmp_path / "fetch", [], {}
    for i, (fam, j) in enumerate(by_fam.items()):
        agent = f"bc-{i}"
        panel_cmd.started(run, j["job"], agent)
        att = panel_cmd.load_state(run)["sessions"][j["session"]]["segments"][0]["attempts"][0]
        if fam == "anthropic":  # picks Game 1 by a lot
            works[fam] = _session_hand_in(origin, sess[fam], att["handin"], tmp_path, original={"more": 2},
                                          answers={"scores": {"1": 4, "2": 2}, "higher": 1, "by": "lot", "contradiction": False})
        elif fam == "google":  # contradicts its scores, then confirms the other game after it was collected
            works[fam] = _session_hand_in(origin, sess[fam], att["handin"], tmp_path,
                                          answers={"scores": {"1": 2, "2": 4}, "higher": 1, "by": "little", "contradiction": True})
        else:  # its slots don't hold what the harness put in them
            works[fam] = _session_hand_in(origin, sess[fam], att["handin"], tmp_path, swap=True,
                                          answers={"scores": {"1": 3, "2": 3}, "higher": 2, "by": "little", "contradiction": False})
        cmds = ["cd /workspace && python3 play.py open", "python3 play.py tap Enter"]
        agents.append(_transcript(fetch, agent, j["model"], cmds, prompt=j["prompt"]))
    write_json(fetch / "index.json", {"agents": agents})
    assert len(panel_cmd.collect(run, repo, workers=1)) == 3
    st = panel_cmd.load_state(run)
    xai = st["sessions"][by_fam["xai"]["session"]]["segments"][0]["attempts"][0]
    assert xai["status"] == "failed" and "held something other than the build" in xai["why"] and xai["slot_check"] is False
    _push_more(works["google"], st["sessions"][by_fam["google"]["session"]]["segments"][0]["attempts"][0]["handin"],
               "confirm.json", {"higher": 2, "by": "little"})
    panel_cmd.collect(run, repo, workers=1)  # the confirmation arrives after the session was collected
    g = panel_cmd.load_state(run)["sessions"][by_fam["google"]["session"]]["segments"][0]["attempts"][0]
    assert g["confirm"] == {"higher": 2, "by": "little"}
    assert panel_cmd.check(run, [fetch]) == {by_fam["anthropic"]["job"]: "stands", by_fam["google"]["job"]: "stands"}
    redo = panel_cmd.jobs(run, repo)
    assert [j["family"] for j in redo] == ["xai"]
    panel_cmd.started(run, redo[0]["job"], "bc-9")
    att = panel_cmd.load_state(run)["sessions"][redo[0]["session"]]["segments"][0]["attempts"][1]
    _session_hand_in(origin, sess["xai"], att["handin"], tmp_path, original={"more": 1},
                     answers={"scores": {"1": 3, "2": 3}, "higher": 2, "by": "little", "contradiction": False})
    compacted = _transcript(fetch / "2", "bc-9", redo[0]["model"], ["python3 play.py open"], prompt=redo[0]["prompt"])
    tp = fetch / "2" / "bc-9" / "transcript.json"
    t = json.loads(tp.read_text())
    t["messages"].insert(2, {"role": "user", "text": "This session is being continued from a previous conversation. Summary: ..."})
    tp.write_text(json.dumps(t))
    write_json(fetch / "2" / "index.json", {"agents": [compacted]})
    panel_cmd.collect(run, repo, workers=1)
    assert panel_cmd.check(run, [fetch, fetch / "2"]) == {redo[0]["job"]: "excluded"}
    assert panel_cmd.load_state(run)["sessions"][redo[0]["session"]]["segments"][0]["attempts"][1]["exclusion"][0]["rule"] == panel_cmd.COMPACTED
    third = panel_cmd.jobs(run, repo)
    panel_cmd.started(run, third[0]["job"], "bc-10")
    att = panel_cmd.load_state(run)["sessions"][third[0]["session"]]["segments"][0]["attempts"][2]
    _session_hand_in(origin, sess["xai"], att["handin"], tmp_path, original={"more": 1},
                     answers={"scores": {"1": 3, "2": 3}, "higher": 2, "by": "little", "contradiction": False})
    write_json(fetch / "3" / "index.json", {"agents": [_transcript(fetch / "3", "bc-10", third[0]["model"], ["python3 play.py open"],
                                                                   prompt=third[0]["prompt"])]})
    panel_cmd.collect(run, repo, workers=1)
    assert panel_cmd.check(run, [fetch / "3"]) == {third[0]["job"]: "stands"}
    out = panel_cmd.score(run)
    r = out["pairs"]["p1"]
    expect = {"anthropic": 2 if toward_a(sess["anthropic"], 1) == "a" else -2,
              "google": 1 if toward_a(sess["google"], 2) == "a" else -1,  # the confirmation counts
              "xai": 1 if toward_a(sess["xai"], 2) == "a" else -1}
    assert {f: d["pref"] for f, d in r["families"].items()} == expect and r["preference"] == sum(expect.values())
    assert r["complete"] and r["lots"] == 1 and r["genre"] == "arcade"
    assert r["families"]["google"]["contradiction"] == {"first": {"picked": toward_a(sess["google"], 1), "by": "little"},
                                                         "confirmed": True, "changed": True}
    assert r["sum_a"] + r["sum_b"] == 4 + 2 + 2 + 4 + 3 + 3
    assert out["slot_checks"] == {"passed": 4, "failed": 1} and out["compacted"] == 1
    assert out["sessions"] == {"done": 3, "of": 3}
    assert sum(v["a_first"] + v["b_first"] for v in out["orders"].values()) == 3
    pref = panel_cmd.preference_for(run)
    assert pref["setup_kind"] == P.SESSION and pref["preference_sum"] == r["preference"] and not pref["counted"]
    panel_cmd.cleanup(run, repo)
    assert "cursor/" not in _git("ls-remote", "--heads", str(origin))


def test_a_session_whose_player_could_not_start_a_game_is_played_again_with_a_longer_load_for_it(tmp_path, monkeypatch):
    monkeypatch.setattr(panel_cmd, "load_check", lambda play, out, seed, viewport, takeover_ms=None: {"ok": True, "why": "ok"})
    run = tmp_path / "run"
    st = panel_cmd.plan(_url_pairs(tmp_path, [("p1", None)]), run, "-x", workers=1)
    bad = st["pairs"][0]["b"]
    for s in st["sessions"].values():
        s["status"] = "done"
        games = [{"answers": {"never_started": s["family"] == "xai" and bid == bad}, "stalled": False} for bid in s["builds"]]
        s["segments"][0]["attempts"] = [{"job": f"j-{s['family']}", "status": "stands", "games": games, "unplayable": s["family"] == "xai",
                                         "answers": {"scores": {"1": 3, "2": 4}, "higher": 2, "by": "little", "contradiction": False}}]
    panel_cmd.save_state(run, st)
    sc = panel_cmd.score(run)
    assert sc["pairs"]["p1"]["missing"] and sc["pairs"]["p1"]["families"]["xai"] is None
    assert panel_cmd.never_started(run) == {bad: {"step": "redo", "families": ["xai"]}}
    res = panel_cmd.recheck(run, bad)
    assert res["ok"] and res["why"] == "xai played again with a 60 s load"
    st = panel_cmd.load_state(run)
    fresh = [s for s in st["sessions"].values() if s["status"] == "active"]
    assert len(fresh) == 1 and fresh[0]["family"] == "xai" and fresh[0]["takeover_ms"] == {bad: panel_cmd.RECHECK_LOAD_MS}
    cfg = panel_cmd.pair_session_config(st, next(k for k, s in st["sessions"].items() if s is fresh[0] or s == fresh[0]), "h")
    assert cfg["takeover_ms"][fresh[0]["builds"].index(bad)] == panel_cmd.RECHECK_LOAD_MS
    assert cfg["takeover_ms"][1 - fresh[0]["builds"].index(bad)] is None


def test_a_session_look_reads_the_summed_preferences(tmp_path, monkeypatch):
    monkeypatch.setattr(panel_cmd, "load_check", lambda play, out, seed, viewport, takeover_ms=None: {"ok": True, "why": "ok"})
    run = tmp_path / "run"
    groups = [(f"d{i}", "decisive") for i in range(1, 7)] + [("c1", "close"), ("c2", "close")]
    st = panel_cmd.plan(_url_pairs(tmp_path, groups), run, "-x", workers=1, heldout=_design(tmp_path))
    assert set(st["setups"]) == {P.SESSION} and st["setup"]["id"] == P.setup_config(P.SESSION)["id"]
    for s in st["sessions"].values():
        s["status"] = "done"
        higher = 1 if s["first"] == "a" else 2  # every player picks build a
        s["segments"][0]["attempts"] = [{"job": "j", "status": "stands", "games": [], "unplayable": False,
                                         "answers": {"scores": {"1": 4, "2": 3} if higher == 1 else {"1": 3, "2": 4},
                                                     "higher": higher, "by": "lot" if s["family"] == "xai" else "little",
                                                     "contradiction": False}}]
    panel_cmd.save_state(run, st)
    sc = panel_cmd.score(run)
    assert all(r["preference"] == 4 and r["lean"] == "a" for r in sc["pairs"].values() if r["stage"] == 1)
    write_json(tmp_path / "truth.json", {p: {"preferred": "a", "kind": g} for p, g in groups})
    crit = tmp_path / "crit.yaml"
    crit.write_text("criteria:\n  looks:\n    - {pairs: 3, pass_at: 3, fail_at: 0}\n")
    assert panel_cmd.look(run / "score.json", tmp_path / "truth.json", crit) == {"session": "pass"}
    out = panel_cmd.score(run, tmp_path / "truth.json", crit)
    h = out["heldout"]
    assert h["decision"] == "pass" and h["agreement"] == 1.0 and h["graded_mean"] == 4.0 and h["ties"] == 0
    assert h["a_lot"]["xai"] == {"lot": h["a_lot"]["xai"]["of"], "of": h["a_lot"]["xai"]["of"]} and h["a_lot"]["google"]["lot"] == 0
    assert h["score_sums_agreement"] == 1.0
    res = panel_cmd.decide(run, {"session": "pass"})
    assert res["ended"] == "every set-up was decided"


def test_a_compacted_transcript_is_one_that_lost_its_prompt_or_got_a_message():
    ok = {"messages": [{"role": "user", "text": "the prompt"}, {"role": "assistant", "text": "x"}]}
    assert panel_cmd.compacted(ok, "the prompt\n") == []
    assert panel_cmd.compacted({"messages": [{"role": "user", "text": "Summary of the conversation so far"}]}, "the prompt")
    quoted = {"messages": ok["messages"] + [{"role": "user", "text": "Thanks. " + panel_cmd.sealed.QUOTE_PROMPT}]}
    assert panel_cmd.compacted(quoted, "the prompt") == []  # the quote follow-up is part of the protocol
    later = {"messages": ok["messages"] + [{"role": "user", "text": "Please continue."}]}
    assert panel_cmd.compacted(later, "the prompt")[0]["rule"] == panel_cmd.COMPACTED


def test_a_playthrough_ends_when_it_should():
    def seg(k, n=45, stop=None, void=False, replay=True, end_ms=50000):
        return {"answers": {"score": 3, "stop": stop, "void": void}, "commands_log": [{}] * n, "game_ms_end": end_ms,
                "replay_check": {"matched": replay}, "restore": None, "takeover_ms": 10000.0, "load": {}}

    def run_one(a, k=1, parts=P.FULL):
        s = {"segments": [{"k": k, "attempts": [a]}], "status": "active"}
        panel_cmd._advance(s, s["segments"][-1], a, parts)
        return s

    assert "every part" in run_one(seg(1), parts=P.ONE_PART)["end"]
    started_not = seg(1)
    started_not["answers"]["never_started"] = True
    assert run_one(started_not)["segments"][0]["result"]["never_started"]
    assert run_one(seg(1))["status"] == "active"
    assert run_one(seg(1, n=20))["status"] == "active"  # ending a part early without --stop hands over to the next part
    assert "stopped" in run_one(seg(1, stop="boring"))["end"]
    assert "does not replay" in run_one(seg(1, replay=False))["end"]
    assert "every part" in run_one(seg(3), k=3)["end"]
    assert "time limit" in run_one(seg(1, end_ms=P.SEGMENTS["game_ms_max"]))["end"]
    v = run_one(seg(2, void=True), k=2)
    assert v["segments"][-1]["result"] == {"void": True}


# ---------- the driver in a browser ----------

CLOCK_PAGE = """<!doctype html><html><body style="margin:0;background:#123">
<canvas id="c" width="320" height="180"></canvas>
<script>
const nav = performance.getEntriesByType("navigation")[0];
window.navOk = !!nav && typeof nav.domContentLoadedEventEnd === "number";
let frames = 0; window.loaded = false;
setTimeout(() => { window.loaded = true; }, 300);
const ctx = document.getElementById("c").getContext("2d");
let x = 0;
function loop(ts) { frames++; if (window.go) x += 2; ctx.fillStyle = "#123"; ctx.fillRect(0, 0, 320, 180);
  ctx.fillStyle = "#fc3"; ctx.fillRect(x % 300, 80, 20, 20); requestAnimationFrame(loop); }
requestAnimationFrame(loop);
window.state = () => ({frames, now: performance.now(), date: Date.now(), navOk: window.navOk, loaded: window.loaded, x});
document.addEventListener("keydown", e => { window.go = true; window.keyTs = e.timeStamp; window.keyNow = performance.now(); });
</script></body></html>"""


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_page_loads_on_the_real_clock_then_the_clock_is_taken_over(tmp_path):
    from harness.stepper import EPOCH_MS, StaticServer, open_stepper

    (tmp_path / "site").mkdir()
    (tmp_path / "site" / "index.html").write_text(CLOCK_PAGE)
    with StaticServer(tmp_path / "site") as srv:
        s = open_stepper({"url": srv.url + "/index.html", "viewport": [320, 180]}, tmp_path / "shots", 3)
        s.start()
        ev = lambda: s.page.evaluate("window.state()")  # noqa: E731
        a = ev()
        assert a["navOk"] and a["loaded"] and a["frames"] > 5  # real timers and frames ran while it loaded
        assert a["now"] == pytest.approx(s.info["takeover_ms"]) and not s.info["takeover_late"]
        assert a["date"] == pytest.approx(EPOCH_MS + s.info["takeover_ms"], abs=1)
        time.sleep(1.0)
        assert ev() == a  # frozen while the player thinks
        o = s.step([(0, ("down", "Space")), (60, ("up", "Space"))], 500)
        b = ev()
        assert b["frames"] - a["frames"] == 30 and b["now"] - a["now"] == pytest.approx(500, abs=0.01)
        assert s.page.evaluate("window.keyTs") == s.page.evaluate("window.keyNow")
        assert o["t"] == pytest.approx(500, abs=0.01)
        s.close()


GL_PAGE = """<!doctype html><html><body style="margin:0"><canvas id="c" width="320" height="180"></canvas><script>
const gl = document.getElementById("c").getContext("webgl");
window.ticks = 0;
function loop(ts) { window.ticks++; gl.clearColor((window.ticks % 60) / 60, 0.2, 0.4, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  requestAnimationFrame(loop); }
requestAnimationFrame(loop);
</script></body></html>"""


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_webgl_draws_only_on_frames_a_player_is_shown(tmp_path):
    from harness.stepper import StaticServer, open_stepper

    (tmp_path / "site").mkdir()
    (tmp_path / "site" / "index.html").write_text(GL_PAGE)
    with StaticServer(tmp_path / "site") as srv:
        s = open_stepper({"url": srv.url + "/index.html", "viewport": [320, 180]}, tmp_path / "shots", 1)
        s.start()
        ticks0, d0 = s.page.evaluate("window.ticks"), s.page.evaluate("({...window.__harness.draws})")
        s.step([], 3000, draw_at=[1000.0, 2000.0])
        d1 = s.page.evaluate("({...window.__harness.draws})")
        assert s.page.evaluate("window.ticks") - ticks0 == 180  # the game's code ran on every frame
        assert d1["passed"] - d0["passed"] == 3 and d1["skipped"] - d0["skipped"] == 177  # it drew on the shown ones
        s.close()


HANG_PAGE = """<!doctype html><html><body style="margin:0;background:#234"><canvas width="320" height="180"></canvas><script>
let spin = false;
document.addEventListener("keydown", () => { spin = true; });
function loop() { if (spin) { const x = new Uint32Array(1); for (;;) { x[0]++; } } requestAnimationFrame(loop); }
requestAnimationFrame(loop);
</script></body></html>"""


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_a_game_that_hangs_with_its_clock_paused_is_stopped_and_fails_the_load_check(tmp_path, monkeypatch):
    from harness import stepper
    from harness.stepper import StaticServer

    monkeypatch.setattr(stepper, "STALL_S", 3.0)
    (tmp_path / "site").mkdir()
    (tmp_path / "site" / "index.html").write_text(HANG_PAGE)
    with StaticServer(tmp_path / "site") as srv:
        s = stepper.open_stepper({"url": srv.url + "/index.html", "viewport": [320, 180]}, tmp_path / "shots", 1)
        s.start()
        t0 = time.time()
        with pytest.raises(stepper.Stalled):
            s.step([(0, ("down", "Enter")), (60, ("up", "Enter"))], 500)
        assert time.time() - t0 < 30
        s.close()
        res = panel_cmd.load_check({"url": srv.url + "/index.html"}, tmp_path / "lc", 1, [320, 180])
    assert not res["ok"] and "stopped responding" in res["why"]


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_replay_reaches_the_same_screens(tmp_path):
    import shlex

    from harness.players import Session, replay
    from harness.stepper import open_stepper

    cmds = ["tap Enter", "hold Right 800", "seq \"Left:400,wait:200,Right:300\"", "hold Left 2500", "wait 1500"]
    sess = Session(open_stepper(str(FIXTURE), tmp_path / "raw", 7), tmp_path / "s1")
    sess.open()
    for c in cmds:
        sess.run(shlex.split(c))
    sigs, takeover = [r["sig"] for r in sess.log], sess.s.info["takeover_ms"]
    assert any("start" in e for e in sess.log[0]["events"])
    sess.close()
    rp = replay(str(FIXTURE), 7, None, takeover, cmds, tmp_path / "rp")
    assert [round(sig_diff(a, b), 1) for a, b in zip(sigs, rp["sigs"])] == [0.0] * len(cmds)
    s2 = Session(open_stepper(str(FIXTURE), tmp_path / "raw2", 7, takeover_ms=takeover), tmp_path / "s2")
    o = s2.open(history=cmds, expect_sig=sigs[-1])
    assert o["restore"]["matched"] and o["previously"]
    s2.close()


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_game_inside_an_iframe_plays_on_virtual_time(tmp_path):
    from harness.stepper import StaticServer, open_stepper

    site = tmp_path / "site"
    shutil.copytree(FIXTURE, site / "game")
    (site / "index.html").write_text(
        '<!doctype html><html><body style="margin:0;background:#222">'
        '<p style="color:#ccc;margin:4px">A page that embeds a game</p>'
        '<iframe src="game/index.html" width="960" height="540" style="border:0"></iframe></body></html>')
    with StaticServer(site) as srv:
        s = open_stepper({"url": srv.url + "/index.html", "click": [480, 300], "viewport": [980, 600]}, tmp_path / "shots", 7)
        s.start()
        o = s.step([(0, ("down", "Enter")), (80, ("up", "Enter"))], 600)
        assert any(e["e"] == "start" for e in o["events"]), o["events"]
        assert o["player"] is not None
        x0, t0 = o["player"]["x"], o["t"]
        time.sleep(1.0)
        o = s.step([], 0.0)
        assert o["t"] == t0 and o["player"]["x"] == x0
        o = s.step([(0, ("down", "ArrowRight")), (400, ("up", "ArrowRight"))], 500)
        assert o["player"]["x"] > x0 + 50
        s.close()


TITLE_PAGE = """<!doctype html><html><body style="margin:0;background:#235;overflow:hidden">
<canvas id="c" width="960" height="540" style="display:block"></canvas><script>
const cv = document.getElementById("c"), c = cv.getContext("2d");
c.fillStyle = "#235"; c.fillRect(0, 0, 960, 540); c.fillStyle = "#fff"; c.font = "48px sans-serif"; c.fillText("A Title", 380, 200);
c.fillStyle = "#c33"; c.fillRect(780, 440, 140, 60); c.fillStyle = "#fff"; c.font = "24px sans-serif"; c.fillText("Start", 818, 478);
cv.addEventListener("click", e => { if (e.offsetX > 780 && e.offsetY > 440) { c.fillStyle = "#3c3"; c.fillRect(0, 0, 960, 540); } });
</script></body></html>"""


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_load_check_passes_a_game_and_fails_a_blank_page(tmp_path):
    ok = panel_cmd.load_check(str(FIXTURE), tmp_path / "ok", 1, [960, 540])
    assert ok["ok"] and ok["marks"] == [], ok
    assert (tmp_path / "ok" / "frames.jsonl").exists() and read_json(tmp_path / "ok" / "play.json")["virtual"]
    (tmp_path / "blank").mkdir()
    (tmp_path / "blank" / "index.html").write_text("<!doctype html><body style='background:#000'></body>")
    bad = panel_cmd.load_check(str(tmp_path / "blank"), tmp_path / "bad", 1, [960, 540])
    assert not bad["ok"]
    (tmp_path / "title").mkdir()
    (tmp_path / "title" / "index.html").write_text(TITLE_PAGE)  # waits for a click on its Start button
    still = panel_cmd.load_check(str(tmp_path / "title"), tmp_path / "still", 1, [960, 540])
    assert still["ok"] and "never changes" in still["marks"][0], still


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_play_kit_from_open_to_hand_in(tmp_path):
    """What a player's machine does: a play branch checkout, play.py, and the hand-in push."""
    repo, origin = _repo(tmp_path)
    st = {"setup": {"id": "x"}, "suffix": "-b3d2", "builds": {"b1": {"kind": "local", "play": str(FIXTURE), "seed": 9, "viewport": [960, 540]}},
          "sessions": {"s1": {"build": "b1", "family": "anthropic", "token": "t0a1b2c3d", "branch": "cursor/play-t0a1b2c3d-b3d2",
                              "segments": [{"k": 1, "attempts": []}]}}}
    panel_cmd.publish(st, "s1", "cursor/hand-t0a1b2c3d-1a-b3d2", repo)
    work = tmp_path / "checkout"
    _git("clone", "-q", "--branch", "cursor/play-t0a1b2c3d-b3d2", str(origin), str(work))

    def play(*args):
        return subprocess.run([sys.executable, "play.py", *args], cwd=work, capture_output=True, text=True, timeout=600)

    r = play("open")
    assert "Screen:" in r.stdout, r.stdout + r.stderr
    assert "Commands left in this part: 45" in r.stdout
    r = play("tap", "Enter")
    assert "start" in r.stdout and "Commands left in this part: 44" in r.stdout
    assert "the moments at each second" in play("hold", "Right", "2500").stdout
    assert "--score" in play("end", "--notes", "x").stderr  # answers are checked before anything is handed in
    r = play("end", "--score", "4", "--notes", "steady", "--progress", "first wave", "--handoff", "dodge with arrows")
    assert "handed in" in r.stdout and "how original is this game" in r.stdout, r.stdout + r.stderr
    r = play("originality", "--score", "2", "--rule", "none")
    assert "handed in" in r.stdout, r.stdout + r.stderr
    assert json.loads(_git("show", "cursor/hand-t0a1b2c3d-1a-b3d2:handin/originality.json", cwd=origin))["score"] == 2
    rec = json.loads(_git("show", "cursor/hand-t0a1b2c3d-1a-b3d2:handin/segment.json", cwd=origin))
    assert rec["answers"]["score"] == 4 and [c["raw"] for c in rec["commands"]] == ["tap Enter", "hold Right 2500"]
    assert rec["load"]["takeover_ms"] and rec["final_sig"] == rec["commands"][-1]["sig"]


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_a_session_plays_two_games_and_hands_in_both_with_their_slots(tmp_path):
    """A player's machine in a session: two packed games, one open at a time, the questions, and the hand-ins."""
    repo, origin = _repo(tmp_path)
    run = tmp_path / "run"
    st = {"setup": {"id": "x"}, "suffix": "-b3d2",
          "builds": {"b1": {"kind": "local", "play": str(FIXTURE), "seed": 9, "viewport": [960, 540]},
                     "b2": {"kind": "local", "play": str(EVALS_ROOT / "fixtures/edge-probes-browser"), "seed": 9, "viewport": [960, 540]}},
          "sessions": {"s1": {"pair": "p1", "first": "b", "builds": ["b2", "b1"], "family": "anthropic", "token": "t0a1b2c3d",
                              "branch": "cursor/play-t0a1b2c3d-b3d2", "segments": [{"k": 1, "attempts": []}]}}}
    for bid, b in st["builds"].items():
        panel_cmd._pack_build(run, bid, b)
    panel_cmd.publish_session(st, "s1", "cursor/hand-t0a1b2c3d-1a-b3d2", repo)
    work = tmp_path / "checkout"
    _git("clone", "-q", "--branch", "cursor/play-t0a1b2c3d-b3d2", str(origin), str(work))

    def play(*args):
        return subprocess.run([sys.executable, "play.py", *args], cwd=work, capture_output=True, text=True, timeout=600)

    r = play("open")
    assert "Game 1 of 2." in r.stdout and "Commands left for Game 1: 45" in r.stdout, r.stdout + r.stderr
    assert "Commands left for Game 1: 44" in play("tap", "Enter").stdout
    assert "--notes" in play("next").stderr
    r = play("next", "--notes", "a plain test page", "--progress", "the first screen")
    assert "## Rules" in r.stdout and "Game 2 of 2." in r.stdout and "Commands left for Game 2: 45" in r.stdout, r.stdout + r.stderr
    r = play("tap", "Enter")
    assert "start" in r.stdout and "Commands left for Game 2: 44" in r.stdout
    r = play("end", "--notes", "steady rock dodging", "--progress", "first wave")
    assert "which game would players rate higher overall" in r.stdout and "a plain test page" in r.stdout, r.stdout + r.stderr
    r = play("answer", "--game1", "2", "--game2", "4", "--higher", "2", "--by", "lot")
    assert "which game is more original" in r.stdout, r.stdout + r.stderr
    assert "handed in" in play("original", "--more", "1").stdout

    def show(name):
        return json.loads(_git("show", f"cursor/hand-t0a1b2c3d-1a-b3d2:handin/{name}", cwd=origin))

    g1, g2 = show("game1.json"), show("game2.json")
    assert g1["loaded"] == st["builds"]["b2"]["slot_sha256"] and g2["loaded"] == st["builds"]["b1"]["slot_sha256"]
    assert [c["raw"] for c in g2["commands"]] == ["tap Enter"] and g2["answers"]["notes"] == "steady rock dodging"
    assert show("answers.json")["higher"] == 2 and show("originality.json")["more"] == 1


def _godot_web_ready():
    if not (shutil.which("godot") and HAVE_CHROME):
        return False
    from harness import webexport

    try:
        return (webexport.templates_dir() / "web_nothreads_release.zip").exists()
    except Exception:
        return False


@pytest.mark.e2e
@pytest.mark.skipif(not _godot_web_ready(), reason="needs Godot, its web export templates and Chrome")
def test_godot_build_plays_as_a_web_export_in_the_browser_driver(tmp_path):
    from harness import webexport
    from harness.stepper import open_stepper

    web = webexport.export(EVALS_ROOT / "fixtures/flag-hop-godot", tmp_path / "web")
    assert all((web / n).exists() for n in webexport.ENGINE_FILES)
    s = open_stepper(str(web), tmp_path / "shots", 7)
    s.start()
    o = s.step([(0, ("down", "Enter")), (100, ("up", "Enter"))], 600)
    assert any(e["e"] == "start" for e in o["events"]), o["events"]
    s.close()
