"""`python -m harness.recordplay`: recording playthroughs for a check that
reads recorded play (house-rule's, checks/own-rule). One player per build,
told to see as much of the game as it can, on agent play's driver and run
steps, unchanged: harness/panel_cmd.py, playkit.py, players.py and panel.py of
the agent-play branch, as of its commit 30499ac.

  plan     --builds BUILDS.json --run RUN --suffix=-xxxx --agent-play-commit SHA   load-check every build; one playthrough each
  jobs     --run RUN              the parts ready to start, with the recording player's prompt
  record   --run RUN --out DIR [--skip ID ...]   a recording of each finished playthrough (harness/ownrule.py), listed in DIR/manifest.json

Between jobs and record, the run goes through agent play's own steps:
`python -m harness.panel_cmd started|collect|check|fail|status|cleanup --run RUN`.

BUILDS.json: {"builds": [{"id": NAME, "build": BUILD, "note": TEXT}]}, each
build as agent play takes one (a folder relative to the file, a URL, or
{"fetch": URL, "sha256": HASH}, with "viewport" and "click" where needed);
NAME names its recording, and the optional note (why a game is played with a
viewport or a load click, or recorded again) goes into the manifest.

How it uses agent play without changing it:
  - plan: agent play's plan, on a pairs file that pairs each build with
    itself, for the recording family alone, so each build gets one
    playthrough, every part deep. The run's pairs are never scored.
  - jobs: agent play's jobs publishes each part's branch and writes its
    prompt; the rules in that prompt are then swapped for RULES, and nothing
    else in it changes. A run keeps one set of instructions, as agent play
    keeps a run on one set-up: their hash is stored when the run is planned.
  - The kit still asks for a score at `end`, then for an originality answer.
    The player gives both, and neither is used. `play.py rules` prints agent
    play's rules for players who rate games, so RULES says this message wins.
"""

import argparse
from pathlib import Path

from .util import read_json, sha256_bytes, write_json

FAMILY = "anthropic"   # claude-sonnet-5-6 at medium reasoning, as agent play runs it

RULES = """# Play a game to see as much of it as you can

You are playing a small video game that nobody will tell you anything about: find out from the game itself what it is and how to play. Your aim is to see as much of the game as you can: get through as many of its levels, stages, waves or rounds as you can, and try what the game lets you do on the way.

- If you lose, start again and try to get further.
- If you are stuck on the same level for about 10 commands, look for the game's own way past it (a skip key or button, a level list, a next-level key) and use it. If there is none, keep trying.
- If the game shows a list of its levels (a level select or a map), open it once before you finish and look through it.

## How to play

`python3 play.py open` starts the game and prints the path of a screenshot. Open each screenshot you are given and look at it before deciding what to do.

The game is paused while you think: it moves only while a command runs. Each command plays at most 3 seconds of game time and prints the path of a new image; for longer commands the image shows the moments at each second.

{usage}

Coordinates are pixels in the screenshots you are shown.

## Finish

Stop only when your commands for this part run out, or when the game has ended for good and can't be continued or started again. Then run:

    python3 play.py end --score <1-5> --notes "<what it was like to play, a sentence or two>" --progress "<how far you got: the levels, stages or waves you reached>" --handoff "<what the next player should know: what to do, the controls you found, where you are>"

The tool asks for a score from 1 to 5: give your own rating of the game so far, though rating it isn't what this playthrough is for. Add `--stop "<why>"` only if the game has ended for good. If the game never started for you, because it stayed on a loading, blank or error screen whatever you tried, or it froze, give `--never-started` in place of `--score`. If `end` then asks you another question, answer it the way it says, then reply with one line: done.

## Rules

- Play only through play.py. Don't open, list, copy or search the game's files, session.json, or any other file on this machine except the screenshots play.py gives you.
- Look at the screenshots yourself, the way a person looks at a screen; don't measure or analyse them with code.
- Don't use web search, web fetch or a browser, don't look the game up, and don't call MCP tools or start other agents.
- Don't run git yourself: `end` hands your answers in.
- {no_questions}
- `python3 play.py rules` prints the rules for players who rate games, which differ from these: where they do, follow this message. If a command fails, run `python3 play.py status` and go on.
"""


def rules_text():
    from .players import USAGE
    from .sealed import NO_QUESTIONS

    return RULES.format(usage=USAGE, no_questions=NO_QUESTIONS)


def instructions_sha256():
    return sha256_bytes(rules_text().encode())


def prompt(cfg):
    """Agent play's prompt for one part (cfg: its session.json), with its
    rules swapped for the recording player's."""
    from . import playkit

    theirs, ours = playkit.segment_prompt(cfg), playkit.rules_text()
    if theirs.count(ours) != 1:
        raise SystemExit("agent play's prompt no longer holds its rules once; the recording prompt can't be made from it")
    return theirs.replace(ours, rules_text())


def _head(repo):
    import subprocess

    r = subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True, text=True)
    return r.stdout.strip() or None


def plan(builds_path, run, suffix, agent_play_commit, family=FAMILY, workers=3):
    """Agent play's plan, for one family, on BUILDS.json's builds each paired
    with itself (written beside BUILDS.json, so relative folders resolve):
    single-build playthroughs of every part (panel.FULL), named outright,
    since a later agent play plans two-build sessions unless told otherwise,
    and a recording is made from one build's playthrough. The run's state
    records the agent-play commit its code came from and the commit the
    harness ran from."""
    from . import panel
    from . import panel_cmd as pc

    builds_path = Path(builds_path).resolve()
    builds = read_json(builds_path)["builds"]
    ids = [b["id"] for b in builds]
    if len(set(ids)) != len(ids):
        raise SystemExit("every build in BUILDS.json needs an id of its own")
    pairs = builds_path.with_name(builds_path.stem + ".pairs.json")
    write_json(pairs, {"pairs": [{"id": b["id"], "a": b["build"], "b": b["build"]} for b in builds]})
    st = pc.plan(pairs, run, suffix, families=(family,), workers=workers, parts=panel.FULL)
    st["recording"] = {"family": family, "instructions_sha256": instructions_sha256(), "builds": str(builds_path),
                       "agent_play_commit": agent_play_commit, "harness_commit": _head(pc.REPO)}
    pc.save_state(run, st)
    return st


def jobs(run, repo=None):
    """Agent play's jobs, each with the recording player's prompt in place of
    the one agent play wrote. Refuses a run planned on other instructions."""
    from . import panel_cmd as pc

    run = Path(run)
    rec = pc.load_state(run).get("recording")
    if not rec:
        raise SystemExit(f"{run} wasn't planned as a recording run (python -m harness.recordplay plan)")
    if rec["instructions_sha256"] != instructions_sha256():
        raise SystemExit("the recording player's instructions changed after this run was planned, and every part of a "
                         "run gets the same ones: plan a new run")
    out = pc.jobs(run, repo or pc.REPO)
    st = pc.load_state(run)
    for j in out:
        s = st["sessions"][j["session"]]
        a = next(a for seg in s["segments"] for a in seg["attempts"] if a["job"] == j["job"])
        text = prompt(pc.session_config(st, j["session"], a["handin"]))
        (run / "prompts" / f"{j['job']}.md").write_text(text)
        a["prompt_sha256"] = sha256_bytes(text.encode())
        j["prompt"] = text
    pc.save_state(run, st)
    write_json(run / "jobs.json", out)
    return out


def record(run, out_dir, replay=None, skip=()):
    """A recording of every finished playthrough, named by BUILDS.json's ids,
    except those in skip, and an entry for each in out_dir/manifest.json: the
    run, the build as BUILDS.json gives it, the viewport and load click it was
    played with, the parts its recording keeps, and BUILDS.json's note for it.
    A game recorded again from another run replaces the earlier recording, and
    its entry names the run it replaced."""
    from . import ownrule

    run, out_dir = Path(run), Path(out_dir)
    st = read_json(run / "state.json")
    names = {p["a"]: p["id"] for p in st["pairs"] if p["id"] not in set(skip)}
    made = ownrule.recordings_from_run(run, out_dir, family=st["recording"]["family"], replay=replay, names=names,
                                       only=set(names))
    given = {b["id"]: b for b in read_json(st["recording"]["builds"])["builds"]} if st["recording"].get("builds") else {}
    dropped = read_json(out_dir / "dropped.json") if (out_dir / "dropped.json").exists() else {}
    path = out_dir / "manifest.json"
    manifest = read_json(path) if path.exists() else {}
    for bid, name in names.items():
        if name not in made and name not in dropped:
            continue
        b = st["builds"][bid]
        entry = {"run": str(run), "build": given.get(name, {}).get("build"), "viewport": b.get("viewport"),
                 "click": (b.get("ref") or {}).get("click"), "note": given.get(name, {}).get("note")}
        if name in made:
            info = read_json(Path(made[name]) / "frames.json")
            entry.update(parts=info.get("parts"), final_diff=info.get("final_diff"), game_ms=info.get("game_ms"))
        else:
            entry["dropped"] = dropped[name]
        old = manifest.get(name)
        if old and old.get("run") != entry["run"]:
            entry["replaces"] = old["run"]
        manifest[name] = {k: v for k, v in entry.items() if v is not None}
    write_json(path, manifest)
    return made


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m harness.recordplay")
    sub = ap.add_subparsers(dest="op", required=True)
    p = sub.add_parser("plan")
    p.add_argument("--builds", required=True)
    p.add_argument("--run", required=True)
    p.add_argument("--suffix", required=True)
    p.add_argument("--agent-play-commit", required=True, help="the agent-play commit this branch's agent-play code came from")
    p.add_argument("--workers", type=int, default=3)
    p = sub.add_parser("jobs")
    p.add_argument("--run", required=True)
    p = sub.add_parser("record")
    p.add_argument("--run", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--skip", nargs="*", default=(), help="BUILDS.json ids not to record from this run")
    a = ap.parse_args(argv)
    if a.op == "plan":
        st = plan(a.builds, a.run, a.suffix, a.agent_play_commit, workers=a.workers)
        print(f"{len(st['sessions'])} playthroughs planned; {sum(1 for b in st['builds'].values() if not b['load_check']['ok'])} "
              "builds failed the load check")
    elif a.op == "jobs":
        print(f"{len(jobs(a.run))} parts ready: {Path(a.run) / 'jobs.json'}")
    else:
        print(f"{len(record(a.run, a.out, skip=a.skip))} recordings in {a.out}")


if __name__ == "__main__":
    main()
