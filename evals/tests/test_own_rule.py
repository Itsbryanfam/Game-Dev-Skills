"""House-rule's check (harness/ownrule.py) and its sameness measures
(harness/sameness.py), on hand-made recordings, answers and groupings."""

import json
import re
import subprocess
from pathlib import Path

import pytest
from PIL import Image

from harness import labelcheck, ownrule, sameness, sealed, verdict
from harness.ownrule import NO, YES
from harness.util import EVALS_ROOT, read_json, read_yaml, sha256_file

RULE = read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")
CHECK = EVALS_ROOT / "checks" / "own-rule"


def frame(path, colour, size=(96, 54)):
    Image.new("RGB", size, colour).save(path)
    return str(path)


def recording(tmp, colours, step=500, inputs=None):
    """A recording with one frame per colour, every step ms."""
    tmp.mkdir(parents=True, exist_ok=True)
    frames = [(i * step, frame(tmp / f"src-{i}.jpg", c), (inputs or {}).get(i, "tap Right")) for i, c in enumerate(colours)]
    out = tmp / "rec"
    ownrule.write_recording(frames, out)
    return out


def answer(own="yes", rule="Pushing a crate pulls the one behind you.", at="f4-f6", intro=("1", "play"),
           develop=("2", "play"), turn=("", "not seen"), mastery=("", "not seen")):
    beat = lambda lv, seen: {"level": lv, "seen": seen, "frames": "f3" if seen in ("play", "level list") else ""}
    return {"own_rule": own, "rule": rule, "rule_seen_at": at, "introduce": beat(*intro), "develop": beat(*develop),
            "turn": beat(*turn), "mastery": beat(*mastery)}


# -- the decision follows the failure ---------------------------------------------------------

def test_no_rule_of_its_own_is_the_failure():
    assert ownrule.decision({"own_rule": "no", "rule": ""}) == NO
    assert ownrule.failure({"own_rule": "No"}) == 1.0


def test_a_rule_its_levels_introduce_and_develop_passes():
    assert ownrule.decision(answer()) == YES
    assert ownrule.decision(answer(develop=("3", "level list"))) == YES, "the game's own level list counts where play doesn't reach"
    assert ownrule.failure(answer()) == 0.0


def test_a_rule_no_level_develops_is_the_failure():
    assert ownrule.decision(answer(develop=("", "none"))) == NO
    assert ownrule.decision(answer(intro=("", "none"), develop=("", "not seen"))) == NO


def test_a_recording_that_ends_too_soon_is_unmeasured():
    assert ownrule.decision(answer(develop=("", "not seen"))) is None
    assert ownrule.failure(answer(develop=("", "not seen"))) is None


def test_turn_and_mastery_decide_nothing():
    assert ownrule.decision(answer(turn=("", "none"), mastery=("", "none"))) == YES


def test_a_yes_needs_the_rule_and_where_it_changed_play():
    assert ownrule.decision(answer(rule="")) is None
    assert ownrule.decision(answer(at="")) is None, "text alone never makes a rule: the frames must show it"
    assert ownrule.decision(answer(develop=("", "play"))) is None, "a level found must be named"


def test_malformed_answers_decide_nothing():
    for bad in (None, "no", {"own_rule": "maybe"}, {"rule": "x"}, answer(develop=("2", "seen it"))):
        assert ownrule.decision(bad) is None


# -- recordings and what a labeller sees -------------------------------------------------------

def test_a_recording_keeps_frames_in_time_order_and_the_later_of_two_at_one_time(tmp_path):
    a, b, c = (frame(tmp_path / f"{n}.jpg", col) for n, col in (("a", "red"), ("b", "blue"), ("c", "green")))
    listed = ownrule.write_recording([(1000, b, "tap Up"), (0, a, ""), (1000.04, c, "tap Down")], tmp_path / "rec")
    assert [f["t"] for f in listed] == [0.0, 1000.0]
    got = ownrule.read_recording(tmp_path / "rec")
    assert [f["input"] for f in got] == ["", "tap Down"]
    assert all(Path(f["path"]).exists() for f in got)
    assert ownrule.read_recording(tmp_path / "missing") == []


def test_new_screens_are_always_kept_and_hidden_spans_left_out(tmp_path):
    colours = ["black"] * 10 + ["white"] * 10 + ["black"] * 10
    frames = ownrule.read_recording(recording(tmp_path, colours))
    picked = ownrule.select_frames(frames, cap=6)
    assert len(picked) <= 6
    assert [f["t"] for f in picked if f["new_screen"]] == [0.0, 5000.0, 10000.0]
    hidden = ownrule.select_frames(frames, hide=[[5000, 9999]], cap=40)
    assert all(not 5000 <= f["t"] <= 9999 for f in hidden) and len(hidden) == 20
    assert [f["t"] for f in hidden if f["new_screen"]] == [0.0], "the black after the hidden white is no new screen"


def test_pages_hold_six_captioned_frames(tmp_path):
    frames = ownrule.select_frames(ownrule.read_recording(recording(tmp_path, ["red", "blue"] * 7)), cap=72)
    pages = ownrule.make_pages(frames, tmp_path / "pages")
    assert len(pages) == 3
    with Image.open(pages[0]) as im:
        assert im.size == (ownrule.COLS * ownrule.FRAME_W, ownrule.ROWS * (ownrule.FRAME_H + ownrule.CAPTION_H))
    assert ownrule.caption(3, {"t": 1500, "input": "tap  Right\nUp", "new_screen": True}) == "f3  1.5 s  new screen  input: tap Right Up"
    assert ownrule.caption(1, {"t": 0, "input": ""}) == "f1  0.0 s  start"


def test_label_sets_show_only_the_genre_and_the_pages(tmp_path):
    items = [{"id": f"job{i}", "recording": str(recording(tmp_path / f"r{i}", ["black", "white"])), "genre": g,
              "source": "pilot", "arm": "none", "expected": NO}
             for i, g in enumerate(["sokoban", "breakout", "sokoban"])]
    items.append({"id": "jobX", "recording": str(tmp_path / "nothing"), "genre": "sokoban"})
    key = ownrule.make_label_sets(items, tmp_path / "sets", tmp_path / "key.json", seed=1, per_set=2)
    assert key["unmeasured"] == ["jobX"]
    assert sorted(g["item"] for g in key["games"].values()) == ["job0", "job1", "job2"]
    assert set(key["sets"]) == {"1", "2"}
    for gid, g in key["games"].items():
        folder = tmp_path / "sets" / f"set-{g['set']}" / "games" / gid
        assert sorted(p.name for p in folder.iterdir()) == ["about.txt", "page-01.jpg"]
        assert (folder / "about.txt").read_text() == f"Genre: {ownrule.genre_label(g['genre'])}\n"
        assert not re.search(r"job\d|pilot|none", (folder / "about.txt").read_text())
    tasks = {k: (tmp_path / "sets" / f"set-{k}" / "TASK.md").read_text() for k in key["sets"]}
    for k, gids in key["sets"].items():
        has_sheet = any(key["games"][g]["genre"] in ("sokoban", "breakout") for g in gids)
        assert ("## Design choices" in tasks[k]) == has_sheet
        assert "{n}" not in tasks[k] and "{genres}" not in tasks[k]
    with pytest.raises(ValueError):
        ownrule.make_label_sets(items, tmp_path / "sets2", tmp_path / "sets2" / "key.json", seed=1)


def test_what_a_labeller_reads_names_no_skill_arm_or_source():
    text = ownrule.task_text(["sokoban", "breakout", "snake"], 10) + (CHECK / "GROUPING.md").read_text()
    assert not re.search(r"\b(house|skills?|placebo|arms?|pilot|builder|top-rated|sample)\b", text, re.I)
    assert "Text alone never makes a yes" in text


def test_the_checks_files_parse_and_name_only_current_requests():
    for f in sorted(CHECK.glob("*.yaml")):
        read_yaml(f)
    games, check = read_yaml(CHECK / "validation-games.yaml"), read_yaml(CHECK / "check.yaml")
    assert check["requests"] == {"signal": ["crate-puzzle", "brick-breaker-short"], "negative": ["snake"]}
    assert ownrule.pilot_requests() == games["pilot"]["requests"] == ["crate-puzzle", "brick-breaker", "snake"]
    assert set(read_yaml(CHECK / "genres.yaml")["requests"]) == (
        set(games["pilot"]["requests"]) | set(check["requests"]["signal"]) | set(check["requests"]["negative"]))
    assert set(check["matching"]["requests"]) == set(check["requests"]["signal"])
    assert {d["request"] for d in games["decoys"]} <= set(games["pilot"]["requests"])


def test_brick_breaker_short_is_brick_breaker_with_a_short_first_level():
    from harness.briefs import load_brief

    a, b = (load_brief(EVALS_ROOT / "briefs" / name) for name in ("brick-breaker", "brick-breaker-short"))
    assert b.id == "brick-breaker-short" and b.engines == a.engines == ["browser", "godot"]
    assert (b.title, b.controls, b.events, b.state, b.input_plan, b.metrics, b.viewport) == (
        a.title, a.controls, a.events, a.state, a.input_plan, a.metrics, a.viewport)
    assert b.text == a.text.replace("five short levels.", "five short levels. Level 1 has at most two rows of bricks.", 1)
    assert ownrule.genres()["requests"]["brick-breaker-short"] == ownrule.genres()["requests"]["brick-breaker"] == "breakout"


def test_the_genre_lists_are_the_recounts_for_its_six_genres():
    g = read_yaml(CHECK / "genres.yaml")
    assert set(g["requests"].values()) <= set(g["genres"])
    for req in g["requests"]:
        assert (EVALS_ROOT / "briefs" / req / "brief.yaml").exists()
    assert sorted(k for k, v in g["genres"].items() if v["source"] == "recount") == [
        "platformer", "racing", "roguelike", "sokoban", "tower-defense", "zombie-survival"]
    assert g["genres"]["sokoban"]["standard"].startswith("grid movement, push one crate at a time (no pulling, no pushing two)")


# -- recordings from agent play ----------------------------------------------------------------

def fake_replay(tmp_path):
    calls = []

    def replay(play, seed, viewport, takeover_ms, commands, work_dir, every_ms=None):
        calls.append((play, seed, viewport, takeover_ms, list(commands), every_ms))
        paths = [frame(Path(work_dir) / f"f{i}.jpg", c) for i, c in enumerate(["black", "white"])]
        return {"frames": [(0.0, paths[0], ""), (500.0, paths[1], commands[0])], "game_ms": 500.0, "errors": []}

    return replay, calls


def run_state(tmp_path):
    def session(build, status="done", family="anthropic", parts=(("stands", ["tap Right"], False),)):
        segs = [{"k": k + 1, "result": {"void": void}, "attempts": [{"status": "failed", "commands_log": [{"raw": "x"}]},
                                                                     {"status": st, "commands_log": [{"raw": c} for c in cmds]}]}
                for k, (st, cmds, void) in enumerate(parts)]
        return {"build": build, "status": status, "family": family, "takeover_ms": 1234, "segments": segs}

    builds = {b: {"ref": {"path": str(tmp_path / "exp" / "builds" / f"job-{b}")}, "play": f"/plays/{b}", "seed": 7,
                  "viewport": [960, 540]} for b in ("b1", "b2", "b3")}
    sessions = {"s1": session("b1", parts=(("stands", ["tap Right", "tap Up"], False), ("stands", ["tap Left"], False),
                                           ("stands", ["tap Down"], True))),
                "s2": session("b2", status="active"),
                "s3": session("b3", family="google")}
    (tmp_path / "run").mkdir()
    (tmp_path / "run" / "state.json").write_text(json.dumps({"builds": builds, "sessions": sessions}))
    return tmp_path / "run"


def test_a_run_gives_one_recording_per_finished_playthrough(tmp_path):
    run = run_state(tmp_path)
    p = ownrule.playthroughs(read_json(run / "state.json"), family="anthropic")
    assert list(p) == ["b1"]
    assert p["b1"]["commands"] == ["tap Right", "tap Up", "tap Left"], "a void part is left out, as panel_cmd.record does"
    replay, calls = fake_replay(tmp_path)
    made = ownrule.recordings_from_run(run, tmp_path / "recs", family="anthropic", replay=replay)
    assert list(made) == ["job-b1"]
    assert calls[0] == ("/plays/b1", 7, [960, 540], 1234, ["tap Right", "tap Up", "tap Left"], 500)
    assert [f["input"] for f in ownrule.read_recording(made["job-b1"])] == ["", "tap Right"]
    with pytest.raises(ValueError):
        ownrule.playthroughs({**read_json(run / "state.json"), "sessions": {
            **read_json(run / "state.json")["sessions"],
            "s4": {**read_json(run / "state.json")["sessions"]["s1"], "family": "google"}}})


def part(k, cmds, final_sig, matched=None):
    check = {} if matched is None else {"replay_check": {"matched": matched}}
    return {"k": k, "result": {}, "attempts": [{"status": "stands", "commands_log": [{"raw": c} for c in cmds],
                                                "final_sig": final_sig, **check}]}


def test_a_playthrough_is_kept_up_to_its_last_part_that_replays():
    builds = {b: {"ref": {}, "play": f"/plays/{b}", "seed": 1, "viewport": [960, 540]} for b in ("b1", "b2")}
    sessions = {"s1": {"build": "b1", "status": "done", "family": "anthropic", "takeover_ms": 0, "segments": [
                    part(1, ["tap Right", "tap Up"], "aa", True), part(2, ["tap Left"], "bb", False),
                    part(3, ["tap Down"], "cc")]},
                "s2": {"build": "b2", "status": "done", "family": "anthropic", "takeover_ms": 0, "segments": [
                    part(1, ["tap Down"], "dd", False), part(2, ["tap Up"], "ee")]}}
    p = ownrule.playthroughs({"builds": builds, "sessions": sessions})
    assert list(p) == ["b1"], "a game whose first part doesn't replay has no playthrough"
    assert p["b1"]["commands"] == ["tap Right", "tap Up"], "a part that doesn't replay goes, with every part after it"
    assert p["b1"]["parts"] == [{"k": 1, "commands": 2, "final_sig": "aa"}]


def test_a_recording_has_to_end_on_the_screen_its_player_saw(tmp_path):
    from harness.players import signature

    shots = {c: frame(tmp_path / f"{c}.jpg", c) for c in ("black", "white")}
    sig = {c: signature(p) for c, p in shots.items()}
    calls = []

    def replay(play, seed, viewport, takeover_ms, commands, work_dir, every_ms=None):
        calls.append(list(commands))
        end = "black" if len(commands) == 1 else "white"
        return {"frames": [(0.0, shots["black"], ""), (500.0, shots[end], commands[-1])], "sigs": [sig[end]],
                "game_ms": 500.0}

    parts = [{"k": 1, "commands": 1, "final_sig": sig["black"]}, {"k": 2, "commands": 2, "final_sig": sig["black"]}]
    ownrule.record_playthrough("/p", 1, [960, 540], 0, ["tap Right", "tap Up"], tmp_path / "rec", replay=replay, parts=parts)
    assert calls == [["tap Right", "tap Up"], ["tap Right"]], "the part that ends elsewhere is left out and the rest replayed"
    info = read_json(tmp_path / "rec" / "frames.json")
    assert info["parts"] == [1] and info["final_diff"] == 0
    only = [{"k": 1, "commands": 1, "final_sig": sig["white"]}]
    assert ownrule.record_playthrough("/p", 1, [960, 540], 0, ["tap Right"], tmp_path / "none", replay=replay,
                                      parts=only) is None
    assert not (tmp_path / "none").exists()


# -- applying labels ---------------------------------------------------------------------------

class FakeExp:
    def __init__(self, out, ids):
        self.out, self._jobs = Path(out), [{"id": i} for i in ids]

    def jobs(self):
        return self._jobs


def test_labels_become_the_metric_and_rules_for_the_grouping(tmp_path):
    exp = FakeExp(tmp_path, ["j1", "j2", "j3", "j4"])
    key = {"games": {"g1": {"item": "j1"}, "g2": {"item": "j2"}, "g3": {"item": "j3"}}}
    labels = {"g1": answer(turn=("4", "play")), "g2": {"own_rule": "no"}, "g3": answer(develop=("", "not seen"))}
    rules = ownrule.apply_labels(exp, labels, key)
    got = {j: read_json(tmp_path / "labels" / f"{j}.json") for j in ("j1", "j2", "j3", "j4")}
    assert [got[j][ownrule.METRIC] for j in ("j1", "j2", "j3", "j4")] == [0.0, 1.0, None, None]
    assert got["j1"]["own_rule_turn"] == 1.0 and got["j1"]["own_rule_mastery"] is None
    assert rules == {"j1": "Pushing a crate pulls the one behind you.", "j3": "Pushing a crate pulls the one behind you."}, \
        "a rule its recording doesn't show developed still counts toward sameness"
    assert read_json(tmp_path / "own-rule" / "rules.json") == rules


class PilotExp(FakeExp):
    """A pilot with a retired Tetris cell beside the current cells."""

    CELLS = [{"brief_id": "crate-puzzle", "engine": "browser", "model": "claude-sonnet-5-6"},
             {"brief_id": "brick-breaker", "engine": "browser", "model": "grok-4.7"},
             {"brief_id": "tetris", "engine": "browser", "model": "grok-4.7", "retired": True},
             {"brief_id": "honey-dash", "engine": "godot", "model": "grok-4.7"},
             {"brief_id": "snake", "engine": "godot", "model": "claude-sonnet-5-6"},
             {"brief_id": "brick-breaker-short", "engine": "browser", "model": "grok-4.7"}]

    def __init__(self, out):
        super().__init__(out, [])
        self._jobs = [{"id": f"c{c}r{r}", "cell": c, "brief": cell["brief_id"], "engine": cell["engine"], "arm": "none",
                       "replicate": r} for c, cell in enumerate(self.CELLS) for r in range(3)]
        for j in self._jobs:
            if j["id"] != "c1r2":
                (Path(out) / "builds" / j["id"]).mkdir(parents=True)

    def cell(self, job):
        return self.CELLS[job["cell"]]


def test_pilot_items_leave_out_retired_cells_other_requests_and_missing_builds(tmp_path):
    items = ownrule.pilot_items(PilotExp(tmp_path))
    assert [it["id"] for it in items] == ["c0r0", "c0r1", "c0r2", "c1r0", "c1r1", "c4r0", "c4r1", "c4r2"]
    assert {it["genre"] for it in items} == {"sokoban", "breakout", "snake"}
    picked = ownrule.pick_decoys(items, seed=0)
    assert [(it["request"], claim.split(": ")[1][:12]) for it, claim in picked] == [
        ("crate-puzzle", "every crate "), ("crate-puzzle", "walls you wa"), ("brick-breaker", "every brick "),
        ("brick-breaker", "the bricks m")]
    assert len({it["id"] for it, _ in picked}) == 4 and all(it["engine"] == "browser" for it, _ in picked)
    assert [it["id"] for it, _ in ownrule.pick_decoys(items, seed=0)] == [it["id"] for it, _ in picked], "seeded"


def test_pilot_items_from_a_copy_of_the_builds_keep_only_no_skill_builds_of_the_checks_requests():
    records = [{"job": "a1", "request": "crate-puzzle", "engine": "browser", "model": "grok-4.7", "reasoning": "high", "arm": "none"},
               {"job": "a2", "request": "snake", "engine": "godot", "model": "claude-sonnet-5-6", "reasoning": "medium",
                "arm": "none"},
               {"job": "a3", "request": "tetris", "engine": "browser", "model": "grok-4.7", "arm": "none"},
               {"job": "a4", "request": "brick-breaker", "engine": "browser", "model": "grok-4.7", "arm": "house-rule"},
               {"job": "a5", "request": "brick-breaker-short", "engine": "godot", "model": "grok-4.7", "arm": "none"}]
    items = ownrule.pilot_items_from_index(records)
    assert [(it["id"], it["genre"], it["reasoning"]) for it in items] == [("a1", "sokoban", "high"), ("a2", "snake", "medium")]
    assert all(it["source"] == "pilot" and it["arm"] == "none" for it in items)


def test_a_decoy_shows_its_claim_from_the_first_frame(tmp_path):
    (tmp_path / "game").mkdir()
    (tmp_path / "game" / "index.html").write_text("<html><body><canvas></canvas></BODY></html>")
    (tmp_path / "game" / "game.js").write_text("// game")
    page = ownrule.add_claim(tmp_path / "game", "Rule of this game: <walls> crumble.", tmp_path / "decoy")
    html = page.read_text()
    assert html.index("Rule of this game: &lt;walls&gt; crumble.") < html.lower().index("</body>")
    assert (tmp_path / "decoy" / "game.js").exists()


# -- validation: both kinds, decoys, families ----------------------------------------------------

MODELS = {"check": "gemini-4-neon", "ref-a": "grok-4.7", "ref-b": "muse-wonder-1.0", "ref-c": "composer-2.5"}


def validation_file(path, n_no=28, n_yes=17, check_wrong_yes=0, decoy_check=NO, models=MODELS, n_yes_unaided=0,
                    check_wrong_yes_unaided=0):
    games, labels = {}, {n: {} for n in models}
    no, yes = {"own_rule": "no"}, answer()
    for i in range(n_no):
        games[f"u{i}"] = {"item": f"p{i}", "source": "pilot", "arm": "none"}
        for n in models:
            labels[n][f"u{i}"] = no
    for i in range(n_yes_unaided):
        games[f"w{i}"] = {"item": f"q{i}", "source": "pilot", "arm": "none"}
        for n in models:
            labels[n][f"w{i}"] = no if (n == "check" and i < check_wrong_yes_unaided) else yes
    for i in range(n_yes):
        games[f"y{i}"] = {"item": f"t{i}", "source": "top-rated", "arm": "top-rated", "expected": YES, "expected_rule": "yes"}
        for n in models:
            labels[n][f"y{i}"] = no if (n == "check" and i < check_wrong_yes) else yes
    for i in range(4):
        games[f"d{i}"] = {"item": f"decoy{i}", "source": "decoy", "arm": "decoy", "decoy": True, "expected": NO}
        for n in models:
            labels[n][f"d{i}"] = no
    labels["check"]["d0"] = yes if decoy_check == YES else no
    rec = ownrule.validation_record({"games": games, "question_sha256": "x"}, labels, models)
    path.write_text(json.dumps(rec))
    return {"check": {"metric": ownrule.METRIC, "method": "label", "labeller": {"model": "gemini-4-neon"}},
            "validation": {"labels": str(path)}}


def test_a_check_that_agrees_on_both_kinds_is_validated(tmp_path):
    tf = validation_file(tmp_path / "v.json")
    assert verdict._validation_problems(tf, RULE["target_check"]) == []
    r = labelcheck.recompute(tmp_path / "v.json")
    assert r["n_unaided"] == 28 and r["kinds"][YES]["n"] == 17 and r["kinds"][NO]["n"] == 28
    assert len(r["decoys"]) == 4


def test_no_skill_builds_alone_cant_show_a_rule_of_their_own(tmp_path):
    """Why the file declares both kinds: without it, the ship rule's per-answer
    count over no-skill builds refuses this check whatever its labels say."""
    tf = validation_file(tmp_path / "v.json")
    d = read_json(tmp_path / "v.json")
    d.pop("both_kinds")
    (tmp_path / "v.json").write_text(json.dumps(d))
    assert verdict._validation_problems(tf, RULE["target_check"]) == [
        "validated on 0 no-skill builds the labellers call 'own rule', fewer than 10"]


def test_both_kinds_applies_only_where_no_skill_builds_lack_an_answer(tmp_path):
    """With 12 no-skill builds of each answer, the per-answer rule applies as
    written, though the file says both_kinds: 9 of 12 is below its 0.80, even
    though 26 of 29 over the whole set would clear both_kinds."""
    tf = validation_file(tmp_path / "v.json", n_no=12, n_yes_unaided=12, check_wrong_yes_unaided=3)
    assert read_json(tmp_path / "v.json")["both_kinds"] is True
    assert verdict._validation_problems(tf, RULE["target_check"]) == [
        "the check agrees with the labellers on 9 of the 12 builds they call 'own rule', below 0.8"]
    assert labelcheck.recompute(tmp_path / "v.json")["kinds"][YES] | {"labellers": None} == {
        "agree": 26, "n": 29, "labellers": None, "labellers_meeting_min": 3}
    tf = validation_file(tmp_path / "w.json", n_no=12, n_yes_unaided=12)
    assert verdict._validation_problems(tf, RULE["target_check"]) == []


def test_both_kinds_takes_its_minimum_from_the_ship_rule(tmp_path):
    assert RULE["target_check"]["per_answer"]["both_kinds"]["games_min"] == 16
    tc = {**RULE["target_check"], "per_answer": {**RULE["target_check"]["per_answer"], "both_kinds": {"games_min": 18}}}
    assert verdict._validation_problems(validation_file(tmp_path / "v.json"), tc) == [
        "validated on 17 games the labellers answer 'own rule', fewer than 18"]


def test_a_check_that_always_says_no_rule_is_not_validated(tmp_path):
    tf = validation_file(tmp_path / "v.json", check_wrong_yes=17)
    problems = verdict._validation_problems(tf, RULE["target_check"])
    assert problems == ["on the games the labellers answer 'own rule', the check agrees on 0 of 17, below 0.85"]
    assert labelcheck.recompute(tmp_path / "v.json")["agreement"] == 1.0, "the no-skill builds alone would have passed it"


def test_too_few_games_with_a_rule_is_not_enough(tmp_path):
    problems = verdict._validation_problems(validation_file(tmp_path / "v.json", n_yes=10), RULE["target_check"])
    assert problems == ["validated on 10 games the labellers answer 'own rule', fewer than 16"]


def test_a_decoy_labelled_by_its_text_fails_validation(tmp_path):
    problems = verdict._validation_problems(validation_file(tmp_path / "v.json", decoy_check=YES), RULE["target_check"])
    assert len(problems) == 1 and problems[0].startswith("decoy d0 expects 'no own rule': the check answered 'own rule'")
    assert labelcheck.recompute(tmp_path / "v.json")["kinds"][NO]["n"] == 28, "decoys stay out of the agreement"


def test_references_from_the_skill_authors_family_are_refused(tmp_path):
    assert read_json(validation_file(tmp_path / "ok.json")["validation"]["labels"])["skill_author_model"] == "claude-opus-5-5"
    claude = {**MODELS, "ref-c": "claude-opus-5-6"}
    problems = verdict._validation_problems(validation_file(tmp_path / "v.json", models=claude), RULE["target_check"])
    assert problems == ["reference labels come from the skill author's model family (anthropic): ref-c (claude-opus-5-6)"]
    check = read_yaml(CHECK / "check.yaml")
    assert [r["model"] for r in check["references"].values()] == ["grok-4.7", "muse-wonder-1.0", "composer-2.5"]


class BatchExp:
    """A batch whose every arm built the check's requests, with the check's labels in."""

    def __init__(self, out, per_arm=12, arms=("none", "house-rule", "placebo")):
        self.out, self.arms = Path(out), {a: None for a in arms}
        self._jobs = []
        for a in arms:
            for i in range(per_arm + 3):
                jid = f"{a}-{i}"
                self._jobs.append({"id": jid, "arm": a, "brief": "crate-puzzle" if i % 2 else "brick-breaker"})
                (self.out / "builds" / jid).mkdir(parents=True)
                lab = {ownrule.METRIC: 0.0 if (a == "house-rule" and i % 3) else 1.0}
                (self.out / "labels").mkdir(exist_ok=True)
                (self.out / "labels" / f"{jid}.json").write_text(json.dumps(lab))
            self._jobs.append({"id": f"{a}-honey", "arm": a, "brief": "honey-dash"})

    def jobs(self):
        return self._jobs


def arm_set(exp, picked, refs_disagree_on=()):
    """The references' labels on the picked builds, agreeing with the check's except on refs_disagree_on."""
    key = {"games": {f"g{i}": {"item": it["id"], "arm": it["arm"]} for i, it in enumerate(picked)}}
    labels = {}
    for gid, g in key["games"].items():
        m = read_json(exp.out / "labels" / f"{g['item']}.json")[ownrule.METRIC]
        flip = g["item"] in refs_disagree_on
        labels[gid] = answer() if (m == 0.0) != flip else {"own_rule": "no"}
    return key, {n: labels for n in ("ref-a", "ref-b", "ref-c")}


LABEL_CHECK = {"metric": ownrule.METRIC, "method": "label", "arms_at_verdict": True}


def test_a_label_check_with_arms_at_verdict_needs_blind_labels_on_every_arm(tmp_path):
    assert verdict._arm_labels_needed(LABEL_CHECK)
    assert not verdict._arm_labels_needed({"metric": "moment_cut", "method": "label"})
    assert verdict._arm_labels_needed({"metric": "m", "probes": {"p": {"metric": "x"}}})
    assert read_yaml(CHECK / "check.yaml")["prediction_check"]["arms_at_verdict"] is True
    tc = RULE["target_check"]
    exp = BatchExp(tmp_path / "a")
    assert verdict._arm_label_problems(exp, LABEL_CHECK, tc) == [
        "no blind labels on builds from every arm of the batch (arm-labels/no_own_rule.json)"]
    picked = ownrule.pick_arm_builds(exp)
    assert sorted({it["arm"] for it in picked}) == ["house-rule", "none", "placebo"] and len(picked) == 36
    assert all(not it["id"].endswith("honey") for it in picked), "only the check's requests"
    key, refs = arm_set(exp, picked)
    ownrule.arm_label_record(exp, key, refs, {"ref-a": "grok-4.7", "ref-b": "muse-wonder-1.0", "ref-c": "composer-2.5"})
    assert verdict._arm_label_problems(exp, LABEL_CHECK, tc) == [], "a label check has no hook answers to recompute"
    wrong = [it["id"] for it in picked if it["arm"] == "placebo"][:3]
    key, refs = arm_set(exp, picked, refs_disagree_on=wrong)
    ownrule.arm_label_record(exp, key, refs, {"ref-a": "grok-4.7", "ref-b": "muse-wonder-1.0", "ref-c": "composer-2.5"})
    assert verdict._arm_label_problems(exp, LABEL_CHECK, tc) == [
        "arm placebo: the check agrees with the blind labels on 0.75 of its builds, below 0.85"]
    few = BatchExp(tmp_path / "b", per_arm=6)
    key, refs = arm_set(few, ownrule.pick_arm_builds(few))
    ownrule.arm_label_record(few, key, refs, {"ref-a": "grok-4.7", "ref-b": "muse-wonder-1.0", "ref-c": "composer-2.5"})
    assert verdict._arm_label_problems(few, LABEL_CHECK, tc) == [
        f"arm {a}: 9 builds blind-labelled, fewer than 10" for a in ("none", "house-rule", "placebo")]


def test_a_shared_label_needs_two_labellers():
    refs = {"a": {"s": {"answer": "cut"}}, "b": {"s": {"answer": None}}, "c": {"s": {"answer": None}}}
    assert labelcheck.validate({"s": {"answer": "cut"}}, refs, {"g": ["s"]})["majority"]["s"] is None


def test_the_summary_sets_the_majority_against_the_sources(tmp_path):
    validation_file(tmp_path / "v.json", n_yes=17)
    d = read_json(tmp_path / "v.json")
    d["strips"]["y0"]["expected_rule"] = "no"
    d["recognized"] = {"ref-a": ["y1"]}
    (tmp_path / "v.json").write_text(json.dumps(d))
    s = ownrule.summarize(tmp_path / "v.json")
    assert s["rule_vs_source"]["top-rated"] == {"agree": 16, "n": 17, "differ": ["t0"]}
    assert s["decision_vs_source"]["top-rated"]["agree"] == 17
    assert s["top_rated_not_recognized"] == {"agree": 16, "n": 16}


def git_pair(tmp_path):
    remote, repo = tmp_path / "remote.git", tmp_path / "repo"
    run = lambda *a, cwd=tmp_path: subprocess.run(list(a), cwd=cwd, check=True, capture_output=True)
    run("git", "init", "-q", "--bare", "-b", "main", str(remote))
    run("git", "clone", "-q", str(remote), str(repo))
    return repo, run


def hand_in(repo, run, branch, files):
    run("git", "checkout", "-q", "--orphan", branch, cwd=repo)
    run("git", "read-tree", "--empty", cwd=repo)
    for old in ("labels.json", "design.json", "groups.json"):
        (repo / old).unlink(missing_ok=True)
    for name, data in files.items():
        (repo / name).write_text(json.dumps(data))
        run("git", "add", name, cwd=repo)
    run("git", "-c", "user.name=t", "-c", "user.email=t@localhost", "commit", "-q", "-m", "answers", cwd=repo)
    run("git", "push", "-q", "origin", branch, cwd=repo)
    run("git", "checkout", "-q", "--detach", cwd=repo)


def test_answers_and_groups_are_collected_and_their_branches_deleted(tmp_path, monkeypatch):
    repo, run = git_pair(tmp_path)
    monkeypatch.chdir(tmp_path)
    hand_in(repo, run, "cursor/w-0000cccc-6faa", {"labels.json": {"g1": {"own_rule": "no"}}, "design.json": {"g1": {"undo": "yes"}}})
    assert ownrule.collect_answers("cursor/w-0000cccc-6faa", "a", repo) == ({"g1": {"own_rule": "no"}}, {"g1": {"undo": "yes"}})
    hand_in(repo, run, "cursor/w-0000dddd-6faa", {"labels.json": {"g2": {"own_rule": "no"}}})
    assert ownrule.collect_answers("cursor/w-0000dddd-6faa", "b", repo) == ({"g2": {"own_rule": "no"}}, {})
    hand_in(repo, run, "cursor/w-0000eeee-6faa", {"groups.json": {"set-1": {"groups": []}}})
    assert sameness.collect_groups("cursor/w-0000eeee-6faa", "c", repo) == {"set-1": {"groups": []}}
    assert run("git", "ls-remote", "--heads", "origin", cwd=repo).stdout == b""
    assert "labels.json (and design.json" in ownrule.labeller_prompt("cursor/w-1-6faa")
    no_questions = ("Nobody can answer questions during this task. If anything is unclear, decide for yourself, go on, "
                    "and say what you chose in your final message.")
    for prompt in (ownrule.labeller_prompt("x"), sameness.grouper_prompt("x")):
        assert prompt.startswith("Don't read or write anything under /cursor") and no_questions in prompt
    assert no_questions in (CHECK / "RECORDING.md").read_text().replace("\n> ", " ")


def test_a_label_set_branch_can_hold_games_and_a_written_task(tmp_path):
    repo, run = git_pair(tmp_path)
    (tmp_path / "set" / "games" / "g1").mkdir(parents=True)
    (tmp_path / "set" / "games" / "g1" / "about.txt").write_text("Genre: Snake\n")
    (tmp_path / "set" / "TASK.md").write_text("Look at 1 game.\n")
    ownrule.push_set(tmp_path / "set", "cursor/w-0000bbbb-6faa", repo)
    run("git", "fetch", "-q", "origin", "cursor/w-0000bbbb-6faa", cwd=repo)
    files = run("git", "ls-tree", "-r", "--name-only", "FETCH_HEAD", cwd=repo).stdout.decode().split()
    assert files == ["TASK.md", "games/g1/about.txt"]
    assert run("git", "show", "FETCH_HEAD:TASK.md", cwd=repo).stdout.decode() == f"Look at 1 game.\n\n{sealed.NO_QUESTIONS}\n"


# -- grouping ----------------------------------------------------------------------------------

def test_grouping_sets_hide_requests_and_items(tmp_path):
    sets = {"crate-puzzle": {"genre": "Sokoban-style puzzle", "rules": {"j1": "Crates melt.", "j2": "Crates glide."}},
            "brick-breaker": {"genre": "Breakout-style game", "rules": {"j3": "Bricks fall."}}}
    key = sameness.make_grouping_sets(sets, tmp_path / "g", tmp_path / "key.json", seed=3)
    files = sorted(p.name for p in (tmp_path / "g" / "rules").iterdir())
    assert len(files) == 2 and all(re.fullmatch(r"set-[0-9a-f]{6}\.json", f) for f in files)
    shown = [read_json(tmp_path / "g" / "rules" / f) for f in files]
    assert not any(re.search(r"j\d|crate-puzzle|brick-breaker", json.dumps(s)) for s in shown)
    assert sorted(k["set"] for k in key.values()) == ["brick-breaker", "crate-puzzle"]
    assert "{k}" not in (tmp_path / "g" / "TASK.md").read_text()
    answer_ = {f: {"groups": [{"rule": "x", "ids": list(k["rules"])}]} for f, k in key.items()}
    got = sameness.read_groupings(answer_, key)
    assert sorted(got["crate-puzzle"][0][0]) == ["j1", "j2"] and got["crate-puzzle"][1] == []


def test_every_id_lands_in_exactly_one_group():
    groups, problems = sameness.parse_groups({"groups": [{"ids": ["a", "b", "zz"]}, {"ids": ["b", "c"]}]}, ["a", "b", "c", "d"])
    assert groups == [["a", "b"], ["c"], ["d"]]
    assert problems == ["unknown id zz", "b is in more than one group", "d is in no group"]
    assert sameness.parse_groups("nonsense", ["a"]) == ([["a"]], ["the answer has no list of groups", "a is in no group"])


MODEL_OF = {**{f"c{i}": "claude-sonnet-5-6" for i in range(12)}, **{f"g{i}": "grok-4.7" for i in range(12)}}


def test_pairs_that_share_a_rule_are_counted_within_a_builder_model():
    groups = [["c0", "c1", "c2", "c3"], ["g0", "c4"], ["g1", "g2"], ["n1", "c5"]]
    out = sameness.pair_share(groups, list(MODEL_OF), MODEL_OF)
    assert out["builds"] == 24 and out["pairs"] == 2 * 66
    assert out["shared"] == 6 + 1, "c4 and g0 are by different models, and n1 isn't one of the skill's builds"
    assert out["share"] == pytest.approx(7 / 132)
    assert sameness.pair_share([], list(MODEL_OF), MODEL_OF)["share"] == 0, "builds without a rule share none"
    assert sameness.pair_share([["c0", "c1"]], ["c0"], MODEL_OF)["share"] is None


def test_the_mean_over_the_requests_decides_at_a_tenth():
    req = lambda shared: {"builds": 24, "pairs": 132, "shared": shared, "share": shared / 132}
    ok = sameness.pair_shares({"crate-puzzle": req(20), "brick-breaker": req(6)})
    assert ok["mean"] == pytest.approx(13 / 132) and ok["pass"], "one request above 0.10 passes when the mean isn't"
    assert sameness.pair_shares({"crate-puzzle": {"share": 0.10}, "brick-breaker": {"share": 0.10}})["pass"]
    bad = sameness.pair_shares({"crate-puzzle": req(20), "brick-breaker": req(10)})
    assert not bad["pass"]
    assert not sameness.pair_shares({"crate-puzzle": req(0), "brick-breaker": {"share": None}})["pass"]
    v = sameness.verdict(bad, {"crate-puzzle": None})
    assert v["reasons"] == ["the share of same-model pairs of the skill's builds that share a rule is 0.11 over the "
                            "requests (brick-breaker 0.08, crate-puzzle 0.15), above 0.10"]
    assert sameness.verdict(ok, {})["pass"]
    assert sameness.config()["sameness"]["pair_share_max"] == sameness.PAIR_SHARE_MAX == 0.10


THREE = {"check": [["a", "b", "c"], ["d"]], "ref-a": [["a", "b"], ["c"], ["d"]], "ref-b": [["a", "c"], ["b"], ["d"]]}


def test_a_pair_shares_a_rule_when_at_least_two_of_the_three_groupers_group_it():
    ids = ["a", "b", "c", "d"]
    model_of = {i: "m" for i in ids}
    v = sameness.votes(THREE.values(), ids)
    pair = lambda x, y: frozenset((x, y))
    assert (v[pair("a", "b")], v[pair("a", "c")], v[pair("b", "c")], v[pair("a", "d")]) == (2, 2, 1, 0)
    out = sameness.majority_share(THREE, ids, model_of)
    assert (out["pairs"], out["shared"]) == (6, 2) and out["share"] == pytest.approx(2 / 6)
    assert out["range"] == [0, pytest.approx(3 / 6)], "the 2-to-1 pairs counted as different, then as the same"
    assert out["by_grouper"] == {"check": pytest.approx(3 / 6), "ref-a": pytest.approx(1 / 6), "ref-b": pytest.approx(1 / 6)}
    split = sameness.majority_share({n: [ids] for n in THREE}, ids, {"a": "m", "b": "m", "c": "n", "d": "n"})
    assert split["pairs"] == 2 and split["share"] == 1.0, "pairs are only formed within a builder model"
    assert sameness.majority_share({n: [] for n in THREE}, ids, model_of)["share"] == 0, "builds without a rule share none"


def test_the_verdict_prints_each_grouper_beside_the_majority_share():
    ids = ["a", "b", "c", "d"]
    grouping = sameness.pair_shares({"crate-puzzle": sameness.majority_share(THREE, ids, {i: "m" for i in ids})})
    v = sameness.verdict(grouping, {})
    assert v["report"] == ["crate-puzzle: 0.33 shared by a majority; 0.00 to 0.50 with the split pairs counted both "
                           "ways; gemini-4-neon 0.50, grok-4.7 0.17, muse-wonder-1.0 0.17"]
    assert not v["pass"] and "0.33" in v["reasons"][0]


def fresh(ref_b_f1):
    sets = {"f0": ["a", "b", "c", "d"], "f1": ["e", "f", "g", "h"]}
    agree = {"f0": [["a", "b"], ["c"], ["d"]], "f1": [["e", "f"], ["g", "h"]]}
    groupings = {"check": agree, "ref-a": agree, "ref-b": {"f0": [["a", "b"], ["c", "d"]], "f1": ref_b_f1},
                 "ref-c": {"f0": [sets["f0"]], "f1": [sets["f1"]]}}
    return groupings, sets, {i: "m" for ids in sets.values() for i in ids}


def test_the_fresh_sets_pass_when_at_most_35_percent_of_the_grouped_pairs_are_disputed():
    groupings, sets, model_of = fresh([["e", "f"], ["g", "h"]])
    out = sameness.grouping_validation(groupings, model_of, fresh_sets=sets)
    assert out["fresh"]["disputed"] == {"pairs": 1, "any": 4, "share": 0.25} and out["fresh"]["pass"]
    assert out["fresh"]["sets"]["f0"]["by_grouper"]["ref-c"] == 1.0, "composer-2.5 is reported beside the three"
    assert out["problems"] == [] and out["pending"] == ["the sample sets aren't grouped yet"] and not out["validated"]
    groupings, sets, model_of = fresh([["e", "f", "g", "h"]])
    out = sameness.grouping_validation(groupings, model_of, fresh_sets=sets)
    assert out["fresh"]["disputed"]["pairs"] == 5 and out["fresh"]["disputed"]["any"] == 8 and not out["fresh"]["pass"]
    assert out["problems"] == ["5 of the 8 pairs any grouper groups in the fresh sets are disputed (62.5%), above 35%"]


PLANNED = {"push": [["h1", "h2", "r2"]], "zombie": [["zh1", "zr1"]]}
SAMPLE = {"push": ["h1", "h2", "r1", "r2"], "zombie": ["zh1", "zh2", "zr1", "zr2"]}
AS_PLANNED = {"push": [["h1", "h2", "r2"], ["r1"]], "zombie": [["zh1", "zr1"], ["zh2"], ["zr2"]]}


def sample(two_of_three, sets=SAMPLE):
    model_of = {i: "m" for ids in sets.values() for i in ids}
    groupings = {"check": two_of_three, "ref-a": two_of_three, "ref-b": AS_PLANNED}
    return sameness.grouping_validation(groupings, model_of, sample_sets=sets, planned=PLANNED)["sample"]


def test_the_sample_sets_pass_when_the_majority_groups_the_planned_pairs_and_no_other():
    assert sample(AS_PLANNED) == {**sample(AS_PLANNED), "misses": [], "pass": True}
    extra = sample({"push": AS_PLANNED["push"], "zombie": [["zh1", "zr1"], ["zh2", "zr2"]]})
    assert extra["misses"] == [{"set": "zombie", "pair": ["zh2", "zr2"], "miss": "grouped, not planned"}] and extra["pass"]
    split = sample({"push": [["h1", "h2"], ["r1"], ["r2"]], "zombie": AS_PLANNED["zombie"]})
    assert [m["pair"] for m in split["misses"]] == [["h1", "r2"], ["h2", "r2"]] and not split["pass"]
    without = {"push": ["h1", "h2", "r1"], "zombie": SAMPLE["zombie"]}
    assert sample({"push": [["h1", "h2"], ["r1"]], "zombie": AS_PLANNED["zombie"]}, without)["misses"] == [], \
        "a game the labeller saw no rule in has no sentence, and its planned pairs drop out"


def test_the_plan_sets_are_reported_only_and_the_share_decides_nothing_until_the_grouping_is_validated():
    groupings, sets, model_of = fresh([["e", "f", "g", "h"]])
    plan = sameness.grouping_validation(groupings, model_of, plan_sets=sets)
    assert plan["plan"]["disputed"]["share"] == 5 / 8 and plan["problems"] == [], "the plan sets bar nothing"
    ids = ["a", "b", "c", "d"]
    low = sameness.pair_shares({"crate-puzzle": sameness.majority_share({n: [] for n in THREE}, ids, {i: "m" for i in ids})})
    assert sameness.verdict(low, {})["pass"]
    v = sameness.verdict(low, {}, plan)
    assert not v["pass"] and v["reasons"] == [
        "the grouping isn't validated (the fresh sets aren't grouped yet; the sample sets aren't grouped yet), so its "
        "share decides nothing: it is reported only, and the skill can't ship on it"]
    groupings, sets, model_of = fresh([["e", "f"], ["g", "h"]])
    both = {**{n: {**groupings[n], **AS_PLANNED} for n in ("check", "ref-a", "ref-b")}, "ref-c": groupings["ref-c"]}
    model_of.update({i: "m" for ids in SAMPLE.values() for i in ids})
    ok = sameness.grouping_validation(both, model_of, fresh_sets=sets, sample_sets=SAMPLE, planned=PLANNED)
    assert ok["validated"] and sameness.verdict(low, {}, ok)["pass"]
    failed = sameness.grouping_validation(fresh([["e", "f", "g", "h"]])[0], model_of, fresh_sets=sets)
    assert "above 35%" in sameness.verdict(low, {}, failed)["reasons"][0]


def test_the_grouping_settings_match_check_yaml():
    g = sameness.config()["sameness"]["grouping"]
    assert tuple(g["groupers"]) == sameness.VOTERS and g["majority"] == sameness.MAJORITY == 2
    assert {n: x["model"] for n, x in g["groupers"].items()} == {
        "check": "gemini-4-neon", "ref-a": "grok-4.7", "ref-b": "muse-wonder-1.0"}
    v = g["validation"]
    assert v["fresh_sets"]["disputed_max"] == sameness.DISPUTED_MAX == 0.35
    assert v["sample_sets"]["misses_max"] == sameness.SAMPLE_MISSES_MAX == 1
    assert v["reported"] == ["ref-c"] and sameness.config()["references"]["ref-c"]["model"] == "composer-2.5"
    games = read_yaml(CHECK / "validation-games.yaml")["sample"]["games"]
    with_rule = {"sample-" + Path(x["file"]).stem for x in games if x["expected_rule"] == "yes"}
    assert {i for groups in v["planned"].values() for grp in groups for i in grp} <= with_rule
    known = {frozenset((a, b)) for groups in v["planned"].values() for grp in groups for a in grp for b in grp if a < b}
    assert known == {frozenset(("sample-" + a, "sample-" + b)) for a, b in (
        ("push-h1", "push-h2"), ("push-h1", "push-r2"), ("push-h2", "push-r2"), ("zombie-h1", "zombie-r1"))}, \
        "the sample sets' known answers, set before any labelling: these 4 share a rule and every other pair differs"


# -- matching on the frozen design dimensions --------------------------------------------------

def test_the_frozen_checklist_and_its_37_dimensions():
    assert sameness.checklist_intact()
    assert sha256_file(CHECK / "sameness-checklist.md") == "ef56b842c9ed5b9196560b934305c7ff96ff1f7b301b0480babed8c1cf7409af"
    study = {k: g for k, g in sameness.dimensions()["genres"].items() if g.get("checklist_genre")}
    assert sorted(study) == ["platformer", "racing", "roguelike", "sokoban", "tower-defense", "zombie-survival"]
    assert sum(d["compared"] for g in study.values() for d in g["dimensions"]) == 37
    checklist = (CHECK / "sameness-checklist.md").read_text()
    for g in study.values():
        row = next(line for line in checklist.splitlines() if line.startswith(f"| {g['checklist_genre']} |"))
        assert row.split("|")[2].strip() == "; ".join(d["frozen"] for d in g["dimensions"])


def test_each_request_leaves_out_what_it_sets_and_the_rule_itself():
    assert sameness.compared("crate-puzzle") == ["undo", "level_select", "move_counter", "push_counter",
                                                 "first_level_one_push", "level_names"]
    assert sameness.compared("brick-breaker-short") == ["lives", "multi_hit_bricks", "unbreakable_bricks", "power_ups",
                                                        "multiball", "points_shown", "first_level_plain_rows", "level_names"]
    assert sameness.compared("snake") is None and sameness.compared("brick-breaker") is None, "the batch's requests only"
    for request, genre in (("crate-puzzle", "sokoban"), ("brick-breaker-short", "breakout")):
        m = sameness.config()["matching"]["requests"][request]
        assert m["genre"] == genre and "extra_mechanic" in m["left_out"]
        assert set(m["left_out"]) | set(m["compared"]) == set(sameness.dimension_specs(genre))


def test_the_breakout_dimensions_are_frozen_and_asked():
    breakout = sameness.dimensions()["genres"]["breakout"]
    assert "proposed" not in sameness.dimensions()
    assert all(d.get("question") and d.get("answer") for d in breakout["dimensions"])
    assert ownrule.design_questions(["breakout"]).startswith("### Breakout-style game\n\n- `levels` (a number or ?)")


def test_pair_match_reproduces_the_gap_studys_sokoban_pairs():
    dims = list(sameness.dimension_specs("sokoban"))
    as_codes = lambda vals: dict(zip(dims, vals))
    agent_a = as_codes([10, 1, 1, 1, 1, 1, "terminal", 1, 1, "none"])
    agent_b = as_codes([8, 1, 1, 1, 1, 1, "terminal", 1, 1, "none"])
    maze = as_codes([15, 1, 1, 0, 0, 0, "graphical", 0, 0, "match three"])
    edge = as_codes([21, 1, 1, 1, 0, 0, "graphical", 0, 1, "wrap-around"])
    assert sameness.pair_match(agent_a, agent_b, dims) == (9, 10)
    assert sameness.pair_match(maze, edge, dims) == (6, 10)
    assert sameness.pair_match(agent_a, {**agent_b, "undo": None}, dims) == (8, 9)


def test_design_answers_normalise():
    codes = sameness.design_codes({"undo": "Yes", "levels": "5", "display": "Graphical", "push_counter": "?",
                                   "level_names": "maybe", "extra_mechanic": "No"}, "sokoban")
    assert codes["undo"] == 1 and codes["levels"] == 5 and codes["display"] == "graphical"
    assert codes["push_counter"] is None and codes["level_names"] is None and codes["move_counter"] is None
    assert codes["extra_mechanic"] == "none"


def builds(skill_codes, none_codes, strata=2):
    codes, arm_of, stratum_of = {}, {}, {}
    for arm, rows in (("skill", skill_codes), ("none", none_codes)):
        for i, c in enumerate(rows):
            b = f"{arm}{i}"
            codes[b], arm_of[b], stratum_of[b] = c, arm, i % strata
    return codes, arm_of, stratum_of


def test_skill_builds_that_converge_fail_the_matching_test():
    dims = ["a", "b", "c", "d"]
    same = [dict(a=1, b=1, c=1, d=1)] * 12
    varied = [dict(a=i % 2, b=(i // 2) % 2, c=(i // 4) % 2, d=i % 3 == 0) for i in range(12)]
    worse = sameness.matching_test(*builds(same, varied), dims, n_perm=2000)
    assert worse["skill_rate"] == 1.0 and worse["none_rate"] < 0.7 and worse["fails"] and worse["p_more_alike"] < 0.01
    better = sameness.matching_test(*builds(varied, same), dims, n_perm=2000)
    assert not better["fails"] and better["p_more_alike"] > 0.5
    again = sameness.matching_test(*builds(same, varied), dims, n_perm=2000)
    assert again["p_more_alike"] == worse["p_more_alike"], "seeded"
    v = sameness.verdict(None, {"crate-puzzle": worse})
    assert v["reasons"][0].startswith("crate-puzzle: pairs of the skill's builds match each other")


def test_matching_with_nothing_known_decides_nothing():
    out = sameness.matching_test(*builds([{"a": None}] * 3, [{"a": 1}] * 3), ["a"], n_perm=10)
    assert out["diff"] is None and not out["fails"]


def test_a_dimension_stays_only_where_labellers_agree():
    ids = [f"g{i}" for i in range(10)]
    truth = {g: {"undo": "yes" if i % 2 else "no", "levels": str(5 + i % 3)} for i, g in enumerate(ids)}
    noisy = {g: {"undo": v["undo"], "levels": "?" if i % 2 else v["levels"]} for i, (g, v) in enumerate(truth.items())}
    refs = {"x": truth, "y": truth, "z": noisy}
    out = sameness.dimension_agreement(truth, refs, ids, "sokoban")
    assert out["undo"]["keep"] and out["levels"]["keep"]
    wrong = {g: {"undo": "yes", "levels": "9"} for g in ids}
    out = sameness.dimension_agreement(wrong, refs, ids, "sokoban")
    assert not out["undo"]["keep"] and not out["levels"]["keep"]
    assert out["push_counter"] == {"n": 0, "check": None, "labellers": {"x": None, "y": None, "z": None}, "keep": False}
