"""The recording mode (harness/recordplay.py) on stand-ins for agent play's
run steps, which reach this branch with the agent-play PR."""

import json
import re
from pathlib import Path

import pytest
from PIL import Image

from harness import ownrule, panel, panel_cmd, playkit, players, recordplay, sealed
from harness.util import EVALS_ROOT, read_json, read_yaml, sha256_bytes

AGENT_RULES = "# Play a game\n\nRate the game from 1 to 5 when you stop.\n"


@pytest.fixture
def agent_play(monkeypatch):
    """Stand-ins for agent play's functions, with what they were called with."""
    calls = {}

    def load_state(run):
        return read_json(Path(run) / "state.json")

    def save_state(run, st):
        (Path(run) / "state.json").write_text(json.dumps(st))

    def plan(pairs_path, run, suffix, families=None, workers=3, parts="session"):
        pairs = read_json(pairs_path)["pairs"]
        calls["plan"] = {"pairs": pairs, "families": families, "suffix": suffix, "pairs_path": str(pairs_path),
                         "parts": parts}
        st = {"setup": {"id": "s0"}, "pairs": [{"id": p["id"], "a": f"b{i}", "b": f"b{i}"} for i, p in enumerate(pairs)],
              "builds": {f"b{i}": {"load_check": {"ok": True}} for i in range(len(pairs))}, "sessions": {}}
        Path(run).mkdir(parents=True, exist_ok=True)
        save_state(run, st)
        return st

    def jobs(run, repo):
        st = load_state(run)
        st["sessions"] = {"s1": {"segments": [{"k": 1, "attempts": [
            {"job": "j1", "handin": "cursor/hand-t1-1a-xxxx", "status": "ready", "prompt_sha256": "agent play's"}]}]}}
        save_state(run, st)
        (Path(run) / "prompts").mkdir(exist_ok=True)
        (Path(run) / "prompts" / "j1.md").write_text("agent play's prompt")
        calls["jobs"] = repo
        return [{"job": "j1", "session": "s1", "model": "claude-sonnet-5-6", "prompt": "agent play's prompt"}]

    monkeypatch.setattr(panel_cmd, "plan", plan, raising=False)
    monkeypatch.setattr(panel_cmd, "jobs", jobs, raising=False)
    monkeypatch.setattr(panel_cmd, "load_state", load_state, raising=False)
    monkeypatch.setattr(panel_cmd, "save_state", save_state, raising=False)
    monkeypatch.setattr(panel_cmd, "REPO", "/repo", raising=False)
    monkeypatch.setattr(panel_cmd, "session_config", lambda st, sid, handin: {"segment": 1, "commands": 45, "handin": handin},
                        raising=False)
    monkeypatch.setattr(playkit, "segment_prompt", lambda cfg: f"RULE\n\nHand in on {cfg['handin']}.\n\n{AGENT_RULES}\nNotes.",
                        raising=False)
    monkeypatch.setattr(playkit, "rules_text", lambda: AGENT_RULES, raising=False)
    monkeypatch.setattr(players, "USAGE", "Commands: tap, hold, look", raising=False)
    return calls


def builds_file(tmp_path, ids=("job1", "job2")):
    p = tmp_path / "builds.json"
    p.write_text(json.dumps({"builds": [{"id": i, "build": f"games/{i}"} for i in ids]}))
    return p


def test_plan_gives_each_build_one_playthrough_by_the_recording_family(tmp_path, agent_play):
    st = recordplay.plan(builds_file(tmp_path), tmp_path / "run", "-xxxx", "31e4aed")
    assert agent_play["plan"]["families"] == ("anthropic",) and agent_play["plan"]["suffix"] == "-xxxx"
    assert agent_play["plan"]["parts"] == panel.FULL == read_yaml(EVALS_ROOT / "checks" / "own-rule" / "check.yaml")[
        "recording"]["budget"]["parts"] == 3, "single-build playthroughs of every part, whatever agent play's default"
    assert agent_play["plan"]["pairs"] == [{"id": "job1", "a": "games/job1", "b": "games/job1"},
                                           {"id": "job2", "a": "games/job2", "b": "games/job2"}]
    assert Path(agent_play["plan"]["pairs_path"]).parent == tmp_path, "relative folders resolve beside BUILDS.json"
    assert st["recording"]["instructions_sha256"] == recordplay.instructions_sha256()
    rec = read_json(tmp_path / "run" / "state.json")["recording"]
    assert rec["family"] == "anthropic" and rec["agent_play_commit"] == "31e4aed"
    with pytest.raises(SystemExit):
        recordplay.plan(builds_file(tmp_path, ("same", "same")), tmp_path / "run2", "-xxxx", "31e4aed")


def test_jobs_swap_only_the_rules_in_agent_plays_prompt(tmp_path, agent_play):
    recordplay.plan(builds_file(tmp_path), tmp_path / "run", "-xxxx", "31e4aed")
    out = recordplay.jobs(tmp_path / "run")
    want = f"RULE\n\nHand in on cursor/hand-t1-1a-xxxx.\n\n{recordplay.rules_text()}\nNotes."
    assert out[0]["prompt"] == want and agent_play["jobs"] == "/repo"
    assert (tmp_path / "run" / "prompts" / "j1.md").read_text() == want
    attempt = read_json(tmp_path / "run" / "state.json")["sessions"]["s1"]["segments"][0]["attempts"][0]
    assert attempt["prompt_sha256"] == sha256_bytes(want.encode())
    assert read_json(tmp_path / "run" / "jobs.json")[0]["prompt"] == want


def test_a_run_keeps_the_instructions_it_was_planned_with(tmp_path, agent_play, monkeypatch):
    recordplay.plan(builds_file(tmp_path), tmp_path / "run", "-xxxx", "31e4aed")
    monkeypatch.setattr(recordplay, "RULES", recordplay.RULES.replace("about 10 commands", "about 20 commands"))
    with pytest.raises(SystemExit, match="instructions changed"):
        recordplay.jobs(tmp_path / "run")
    (tmp_path / "other").mkdir()
    (tmp_path / "other" / "state.json").write_text(json.dumps({"sessions": {}}))
    with pytest.raises(SystemExit, match="wasn't planned as a recording run"):
        recordplay.jobs(tmp_path / "other")


def test_a_prompt_without_agent_plays_rules_is_refused(agent_play, monkeypatch):
    monkeypatch.setattr(playkit, "segment_prompt", lambda cfg: "a prompt with other rules", raising=False)
    with pytest.raises(SystemExit, match="holds its rules once"):
        recordplay.prompt({"segment": 1, "handin": "x"})


def test_record_names_each_recording_by_its_build_id(tmp_path):
    run = tmp_path / "run"
    run.mkdir()
    st = {"recording": {"family": "anthropic"}, "pairs": [{"id": "job7", "a": "b0", "b": "b0"}],
          "builds": {"b0": {"ref": {"path": "/cache/abc"}, "play": "/plays/b0", "seed": 3, "viewport": [960, 540]}},
          "sessions": {"s1": {"build": "b0", "status": "done", "family": "anthropic", "takeover_ms": 0, "segments": [
              {"k": 1, "result": {}, "attempts": [{"status": "stands", "commands_log": [{"raw": "tap Right"}]}]}]}}}
    (run / "state.json").write_text(json.dumps(st))

    def replay(play, seed, viewport, takeover_ms, commands, work_dir, every_ms=None):
        shot = Path(work_dir) / "f.jpg"
        Image.new("RGB", (32, 18), "black").save(shot)
        return {"frames": [(0.0, str(shot), "")], "game_ms": 0.0, "errors": []}

    made = recordplay.record(run, tmp_path / "recs", replay=replay)
    assert list(made) == ["job7"] and ownrule.read_recording(made["job7"])[0]["t"] == 0.0


def test_a_game_recorded_again_in_a_later_run_replaces_the_first_and_the_manifest_says_why(tmp_path):
    def make_run(name, viewport, note=None):
        run = tmp_path / name
        run.mkdir()
        game1 = {"url": "https://example.com/game/", "viewport": viewport}
        builds = [{"id": "game1", "build": game1, **({"note": note} if note else {})}, {"id": "game2", "build": "games/g2"}]
        (run / "builds.json").write_text(json.dumps({"builds": builds}))
        st = {"recording": {"family": "anthropic", "builds": str(run / "builds.json")},
              "pairs": [{"id": "game1", "a": "b1", "b": "b1"}, {"id": "game2", "a": "b2", "b": "b2"}],
              "builds": {"b1": {"ref": game1, "play": {"url": game1["url"]}, "seed": 3, "viewport": viewport},
                         "b2": {"ref": {"path": "/cache/g2"}, "play": "/plays/b2", "seed": 3, "viewport": [960, 540]}},
              "sessions": {b: {"build": b, "status": "done", "family": "anthropic", "takeover_ms": 0, "segments": [
                  {"k": 1, "result": {}, "attempts": [{"status": "stands", "commands_log": [{"raw": "tap Right"}]}]}]}
                  for b in ("b1", "b2")}}
        (run / "state.json").write_text(json.dumps(st))
        return run

    played = []

    def replay(play, seed, viewport, takeover_ms, commands, work_dir, every_ms=None):
        played.append(viewport)
        shot = Path(work_dir) / "f.jpg"
        Image.new("RGB", (32, 18), "black").save(shot)
        return {"frames": [(0.0, str(shot), "")], "game_ms": 0.0, "errors": []}

    first = make_run("rec1", [960, 540])
    second = make_run("rec2", [960, 720], note="its bottom was cut off at 960x540")
    out = tmp_path / "recs"
    recordplay.record(first, out, replay=replay)
    recordplay.record(second, out, replay=replay, skip=["game2"])
    assert played == [[960, 540], [960, 540], [960, 720]], "game2 isn't recorded again from the second run"
    m = read_json(out / "manifest.json")
    assert m["game1"] == {"run": str(second), "build": {"url": "https://example.com/game/", "viewport": [960, 720]},
                          "viewport": [960, 720], "note": "its bottom was cut off at 960x540", "parts": [1],
                          "game_ms": 0.0, "replaces": str(first)}
    assert m["game2"]["run"] == str(first) and "replaces" not in m["game2"] and m["game2"]["build"] == "games/g2"


def test_the_recording_players_rules(agent_play):
    text = recordplay.rules_text()
    assert sealed.NO_QUESTIONS in text and "Commands: tap, hold, look" in text
    assert "or when you would stop playing it if it were up to you" not in text
    quoted = [line[2:].lstrip("- ").strip() for line in (EVALS_ROOT / "checks/own-rule/RECORDING.md").read_text().splitlines()
              if line.startswith("> ") and line[2:].strip()]
    assert len(quoted) == 6 and all(q in text for q in quoted), "RECORDING.md quotes the rules as they are"
    assert not re.search(r"\b(house|skill|arm|placebo|check|label)", text, re.I)
