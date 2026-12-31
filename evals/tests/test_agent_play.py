import json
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


def test_heldout_scoring_against_its_criteria():
    crit = read_json_yaml(EVALS_ROOT / "calibration" / "heldout-v1.yaml")["criteria"]
    truth, results = {}, {}
    for i in range(50):
        truth[f"d{i}"] = {"preferred": "a", "kind": "decisive"}
        results[f"d{i}"] = P.pair_pick(_fams(4, 4, 4), _fams(3, 3, 3)) if i < 45 else P.pair_pick(_fams(3, 3, 3), _fams(4, 4, 4))
    for i in range(10):
        truth[f"c{i}"] = {"preferred": "b", "kind": "close"}
        results[f"c{i}"] = P.pair_pick(_fams(3, 3, 3), _fams(3, 3, 4))
    m = P.score_heldout(results, truth, crit)
    assert m["agreement"] == 0.9 and m["counted"] == 50 and m["counted_right"] == 45
    assert m["counted_lower95"] == pytest.approx(P.clopper_pearson_lower(45, 50))
    assert m["close_fired"] == 0 and m["passed"]
    for i in range(45, 50):
        results[f"d{i}"] = P.pair_pick(_fams(2, 2, 2), _fams(5, 5, 5))
    for i in range(40, 45):
        results[f"d{i}"] = P.pair_pick(_fams(2, 2, 2), _fams(5, 5, 5))
    m = P.score_heldout(results, truth, crit)
    assert m["agreement"] == 0.8 and not m["checks"]["counted picks lower bound"] and not m["passed"]


def read_json_yaml(path):
    import yaml

    return yaml.safe_load(Path(path).read_text())


def test_clopper_pearson_lower_bound():
    assert P.clopper_pearson_lower(36, 40) == pytest.approx(0.7856, abs=0.002)
    assert P.clopper_pearson_lower(0, 10) == 0.0
    assert P.clopper_pearson_lower(10, 10) == pytest.approx(0.05 ** 0.1, abs=1e-4)


def test_fix_skills_can_only_be_blocked_and_taste_skills_must_win(tmp_path, monkeypatch):
    calibrated = {"counted": True, "why": ""}
    picks_for = [{"pick": "a"}] * 12 + [{"pick": "b"}] * 2
    picks_against = [{"pick": "b"}] * 12 + [{"pick": "a"}] * 2
    even = [{"pick": "a"}] * 7 + [{"pick": "b"}] * 7
    assert P.stage2_reasons("fix", P.preference(picks_for, calibrated)) == []
    assert P.stage2_reasons("fix", P.preference(even, calibrated)) == []
    assert P.stage2_reasons("fix", P.preference(picks_against, calibrated))
    assert P.stage2_reasons("fix", P.preference(picks_against, {"counted": False, "why": "not yet"})) == []
    assert P.stage2_reasons("taste", P.preference(picks_for, calibrated)) == []
    assert P.stage2_reasons("taste", P.preference(even, calibrated))
    uncal = P.stage2_reasons("taste", P.preference(picks_for, {"counted": False, "why": "not yet"}))
    assert uncal and "don't count yet" in uncal[0]
    assert P.stage2_reasons(None, None)


def test_scores_count_only_for_the_setup_that_passed(tmp_path, monkeypatch):
    monkeypatch.setattr(P, "CAL_DIR", tmp_path)
    cfg = P.setup_config()
    assert P.calibration_status(cfg)["counted"] is False
    P.record_calibration(cfg, {"passed": True, "agreement": 0.9, "counted_lower95": 0.8}, {"chrome_major": "159"})
    assert P.calibration_status(cfg)["counted"] is True
    ran = {"models": list(P.PLAYER_MODELS.values()), "chrome": ["159.0.1"]}
    assert P.calibration_status(cfg, ran)["counted"] is True
    assert P.calibration_status(cfg, {**ran, "models": ["claude-opus-5-5"] + ran["models"][1:]})["counted"] is False
    assert P.calibration_status(cfg, {**ran, "chrome": ["160.0.1"]})["counted"] is False
    monkeypatch.setattr(P, "SEGMENTS", {**P.SEGMENTS, "commands_per_segment": 60})
    assert P.setup_config()["id"] != cfg["id"]
    assert P.calibration_status(P.setup_config())["counted"] is False


def test_the_setup_id_covers_the_whole_player_prompt(monkeypatch):
    from harness import sealed

    before = P.setup_config()["id"]
    monkeypatch.setattr(sealed, "RULE", sealed.RULE + " Also stay off the network.")
    assert P.setup_config()["id"] != before


def test_the_setup_id_covers_the_play_protocol(monkeypatch):
    before = P.setup_config()["id"]
    monkeypatch.setattr(panel_cmd, "MAX_ATTEMPTS", panel_cmd.MAX_ATTEMPTS + 1)
    assert P.setup_config()["id"] != before
    monkeypatch.undo()
    assert P.setup_config()["id"] == before
    monkeypatch.setattr(panel_cmd, "final_score", lambda s: (None, None))
    assert P.setup_config()["id"] != before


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
    panel_cmd.save_state(run, {"setup": dict(P.setup_config(), id="000000000000"), "suffix": "-x", "pairs": [], "builds": {}, "sessions": {}})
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
    later = playkit.segment_prompt(_cfg(segment=2, notes=[{"segment": 1, "progress": "level 2", "notes": "fun", "handoff": "jump with Up"}]))
    assert "part 2 of at most 3" in later and "jump with Up" in later and "level 2" in later


def test_reading_the_game_itself_excludes_a_player():
    def t(cmd):
        return {"messages": [{"role": "assistant", "tool_calls": [{"tool_name": "run_terminal_cmd", "tool_args": {"command": cmd}}]}]}

    assert panel_cmd.game_access(t("cat session.json"))
    assert panel_cmd.game_access(t("unzip game.pak"))
    assert panel_cmd.game_access(t("ls /tmp/play-t0a1b2c3d-1/game/"))
    assert panel_cmd.game_access(t("python3 -c 'from harness.playkit import reveal'"))
    assert not panel_cmd.game_access(t("python3 play.py hold Right 500"))
    assert not panel_cmd.game_access(t("ls /tmp/play-t0a1b2c3d-1/shots"))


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


def _hand_in(origin, play_branch, handin, rec, tmp):
    work = tmp / f"w-{handin.replace('/', '_')}"
    _git("clone", "-q", "--branch", play_branch, str(origin), str(work))
    cfg = json.loads((work / "session.json").read_text())
    (work / "handin").mkdir()
    (work / "handin" / "segment.json").write_text(json.dumps(rec))
    (work / "handin" / "final.jpg").write_bytes(b"jpg")
    _git("-C", str(work), "checkout", "-q", "-b", handin)
    _git("-C", str(work), "add", "handin")
    _git("-C", str(work), "-c", "user.name=p", "-c", "user.email=p@x", "commit", "-q", "-m", "hand in")
    _git("-C", str(work), "push", "-q", "origin", handin)
    return cfg


def _transcript(dirpath, agent, model, cmds):
    msgs = [{"role": "user", "text": "prompt", "timestamp_ms": 1000}]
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
    st = panel_cmd.plan(tmp_path / "pairs.json", run, "-b3d2", workers=1)
    assert len(st["sessions"]) == 6
    jobs = panel_cmd.jobs(run, repo)
    assert len(jobs) == 6 and {j["model"] for j in jobs} == set(P.PLAYER_MODELS.values())
    assert all(j["model_options"] == {"reasoning_effort": "medium"} for j in jobs)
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
        _hand_in(origin, j["base_branch"], handin, rec, tmp_path)
        bad = i == 0
        agents.append(_transcript(fetch, agent, j["model"], ["cd /workspace && python3 play.py open"] +
                                  (["cat session.json"] if bad else ["python3 play.py hold Right 500"])))
    write_json(fetch / "index.json", {"agents": agents})
    assert len(panel_cmd.collect(run, repo, workers=1)) == 5
    assert "cursor/hand-" not in _git("ls-remote", "--heads", str(origin))  # every hand-in branch deleted on collection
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
    st = read_json(run / "state.json")
    for sid, s in st["sessions"].items():
        s["status"] = "done"
        s["segments"][0]["result"] = {"score": score_of[sid]}
    write_json(run / "state.json", st)
    out = panel_cmd.score(run)
    assert out["pairs"]["p1"]["pick"] == "a" and out["pairs"]["p1"]["sum_a"] == 12
    panel_cmd.cleanup(run, repo)
    assert "cursor/play-" not in _git("ls-remote", "--heads", str(origin))


def test_a_playthrough_ends_when_it_should():
    def seg(k, n=45, stop=None, void=False, replay=True, end_ms=50000):
        return {"answers": {"score": 3, "stop": stop, "void": void}, "commands_log": [{}] * n, "game_ms_end": end_ms,
                "replay_check": {"matched": replay}, "restore": None, "takeover_ms": 10000.0, "load": {}}

    def run_one(a, k=1):
        s = {"segments": [{"k": k, "attempts": [a]}], "status": "active"}
        panel_cmd._advance(s, s["segments"][-1], a)
        return s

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
    from harness.adapters.browser import StaticServer
    from harness.stepper import EPOCH_MS, open_stepper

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
    from harness.adapters.browser import StaticServer
    from harness.stepper import open_stepper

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
    from harness.adapters.browser import StaticServer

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
    from harness.adapters.browser import StaticServer
    from harness.stepper import open_stepper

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


@pytest.mark.e2e
@pytest.mark.skipif(not HAVE_CHROME, reason="needs Chrome")
def test_browser_load_check_passes_a_game_and_fails_a_blank_page(tmp_path):
    ok = panel_cmd.load_check(str(FIXTURE), tmp_path / "ok", 1, [960, 540])
    assert ok["ok"], ok
    assert (tmp_path / "ok" / "frames.jsonl").exists() and read_json(tmp_path / "ok" / "play.json")["virtual"]
    (tmp_path / "blank").mkdir()
    (tmp_path / "blank" / "index.html").write_text("<!doctype html><body style='background:#000'></body>")
    bad = panel_cmd.load_check(str(tmp_path / "blank"), tmp_path / "bad", 1, [960, 540])
    assert not bad["ok"]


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
    assert "handed in" in r.stdout, r.stdout + r.stderr
    rec = json.loads(_git("show", "cursor/hand-t0a1b2c3d-1a-b3d2:handin/segment.json", cwd=origin))
    assert rec["answers"]["score"] == 4 and [c["raw"] for c in rec["commands"]] == ["tap Enter", "hold Right 2500"]
    assert rec["load"]["takeover_ms"] and rec["final_sig"] == rec["commands"][-1]["sig"]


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
