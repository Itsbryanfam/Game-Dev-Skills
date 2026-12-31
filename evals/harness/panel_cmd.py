"""`python -m harness panel`: one command, two builds, one pick.

    python -m harness panel --a BUILD_A --b BUILD_B --brief BRIEF.yaml --engine browser \
        --out DIR [--players gemini-4-neon:average,grok-4.7:novice] \
        [--models composer-2.5,claude-sonnet-5-6] [--via api|dispatch]

1. Agent players (each player config plays each build, blind, on virtual time).
2. The panel reads the play records and picks, in both orders.
3. Prints the pick with the panel's calibration status.

With vendor keys (`--via api`) it runs straight through. Without them
(`--via dispatch`) it writes task files for a coordinating agent to hand to
cloud agents and exits; run it again after they finish and it continues where it
stopped. `panel-score` runs this command over a calibration set of games people
already rated and writes the score that lets the panel's picks count.

Calibration set format (one folder):
    manifest.json  {"pairs": [{"id": "p01", "brief": "brief.yaml", "engine": "browser",
                               "build_a": "builds/x", "build_b": "builds/y", "preferred": "a"}]}
Builds are folders relative to the set, web page URLs played in place, or
{"fetch": URL, "sha256": HASH, "entry": "index.html"} downloaded at run time;
a URL may also be {"url": URL, "click": [x, y], "viewport": [w, h]} when the
game needs a click for focus. "preferred" is the build people preferred.
"""

import json
import os
import shlex
import shutil
from pathlib import Path

from . import buildref
from . import panel as P
from .api_agents import have_key, panel_item, play_session
from .briefs import load_brief
from .util import EVALS_ROOT, read_json, write_json

DEFAULT_PLAYERS = ["gemini-4-neon:average", "grok-4.7:novice"]
DEFAULT_MODELS = ["composer-2.5", "claude-sonnet-5-6"]

PLAYER_TASK = """# Play a small game

You are playtesting a small video game, the way a person would. Play it for about 40 seconds of game time, then say what it was like.

## The game: {title}

{text}

Controls:
{controls}

## Set up (once)

```bash
cd /tmp && rm -rf kit && cp -r {kit} kit && cd kit
pip install -q --user --break-system-packages -r requirements.txt
python3 -m harness.playkit start --build {build} --engine {engine} --brief brief.yaml --skill {skill} --seed {seed} --out {rec} --player {player}
```

## Play

After every command, open the screen image it names and look at it. Plan what to press for the next stretch of up to 3 seconds,
then run `python3 -m harness.playkit step --out {rec} --ms 3000 --frames 3 --keys '[{{"key": "ArrowLeft", "hold_ms": 400}}, {{"key": "ArrowRight", "at_ms": 1500, "hold_ms": 300}}]' --note "what you are trying to do"`.
The image you get back shows 3 moments from that stretch. Use a shorter stretch (--ms 1000 --frames 1) when you need to react quickly.
Key names: ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Space, Enter, KeyR, KeyA, KeyD, KeyW; time presses with "at_ms". To click, add {{"click": [x, y]}}.
Add `--confused "..."` when you do not understand what is happening. If you would stop playing, give the reason with `--gave-up` in finish.
Play only through these commands; do not read the game's files. When a step says time is up, run
`python3 -m harness.playkit finish --out {rec} --rating <1 to 5> --notes "what it was like to play"`.
Do not create git branches, commits or pull requests. Reply with one line: done.
"""


def _copy_files(src, dst):
    for root, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if d not in ("__pycache__", ".godot", "node_modules")]
        rel = Path(root).relative_to(src)
        (Path(dst) / rel).mkdir(parents=True, exist_ok=True)
        for f in files:
            if not f.endswith(".pyc"):
                shutil.copyfile(Path(root) / f, Path(dst) / rel / f)


def _ref_text(build):
    """A build reference as command-line text: a folder, a URL, or a JSON fetch spec."""
    if isinstance(build, dict):
        return json.dumps(build)
    if buildref.is_url(str(build)):
        return str(build)
    return str(Path(build).resolve())


def _ref_value(text):
    return json.loads(text) if text.strip().startswith("{") else text


def _ref_in_set(ref, set_dir):
    if isinstance(ref, dict) or buildref.is_url(str(ref)):
        return ref
    return Path(set_dir) / ref


def ensure_kit(out, brief_path):
    kit = Path(out) / "kit"
    if not (kit / "harness" / "playkit.py").exists():
        _copy_files(EVALS_ROOT / "harness", kit / "harness")
        (kit / "requirements.txt").write_text("pyyaml\npillow\nplaywright\nnumpy\n")
    shutil.copyfile(brief_path, kit / "brief.yaml")
    return kit


def run(build_a, build_b, brief_path, engine, out, players=None, models=None, via="auto", seed=1, builder_model=None):
    out = Path(out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    players = players or DEFAULT_PLAYERS
    models = models or DEFAULT_MODELS
    warnings = P.check_panel_families(models, [p.split(":")[0] for p in players], builder_model)
    cfg = P.panel_config(models, players)
    brief = load_brief(brief_path)
    if via == "auto":
        via = "api" if all(have_key(m) for m in [p.split(":")[0] for p in players] + models) else "dispatch"

    sessions = []
    for label, build in (("a", build_a), ("b", build_b)):
        for i, spec in enumerate(players):
            model, skill = spec.split(":")
            sessions.append({"label": label, "model": model, "skill": skill, "build": _ref_text(build),
                             "rec": out / "records" / f"{label}{i}"})
    pending = [s for s in sessions if not (s["rec"] / "record.json").exists()]
    if pending:
        if via == "api":
            from .players import Session
            from .stepper import open_stepper

            for s in pending:
                stepper = open_stepper(engine, _ref_value(s["build"]), brief, seed, s["rec"] / "screens")
                play_session(Session(stepper, brief, s["skill"], seed, s["rec"]), s["model"], brief)
        else:
            kit = ensure_kit(out, brief.path)
            tasks = []
            for s in pending:
                s["rec"].mkdir(parents=True, exist_ok=True)
                task = s["rec"] / "TASK.md"
                task.write_text(PLAYER_TASK.format(
                    title=brief.title, text=brief.text, controls="\n".join(f"- {c}" for c in brief.controls), kit=kit,
                    build=shlex.quote(s["build"]), engine=engine, skill=s["skill"], seed=seed, rec=s["rec"], player=s["rec"].name))
                tasks.append({"model": s["model"], "task": str(task)})
            write_json(out / "pending.json", {"stage": "players", "tasks": tasks})
            return {"status": "waiting for players", "tasks": tasks, "config": cfg, "warnings": warnings}

    if not (out / "panel-key.json").exists():
        recs = {lab: [str(s["rec"]) for s in sessions if s["label"] == lab and (s["rec"] / "record.json").exists()] for lab in "ab"}
        P.prepare([{"id": "pair", "brief": brief, "x_records": recs["a"], "y_records": recs["b"]}], out, out / "panel-sessions", models)
    rows, missing = P.collect(out)
    if missing:
        if via == "api":
            key = read_json(out / "panel-key.json")
            root = Path(read_json(out / "panel-sessions.json")["root"])
            for sid in missing:
                model = next(k["model"] for k in key.values() if k["session"] == sid)
                answers = [panel_item(model, P.instructions(), it) for it in read_json(root / sid / "items.json")]
                write_json(root / sid / "verdicts.json", answers)
            rows, missing = P.collect(out)
        else:
            key = read_json(out / "panel-key.json")
            tasks = [{"model": next(k["model"] for k in key.values() if k["session"] == sid),
                      "task": str(Path(read_json(out / "panel-sessions.json")["root"]) / sid / "INSTRUCTIONS.md")} for sid in missing]
            write_json(out / "pending.json", {"stage": "panel", "tasks": tasks})
            return {"status": "waiting for the panel", "tasks": tasks, "config": cfg, "warnings": warnings}

    score = P.x_scores(rows, "prefer").get("pair")
    fewer = P.x_scores(rows, "failures").get("pair")
    result = {"status": "done", "pick": "a" if score > 0.5 else "b" if score < 0.5 else "same", "score_a": score,
              "fewer_failures_a": fewer, "calibration": P.calibration_status(cfg), "config": cfg, "warnings": warnings}
    write_json(out / "result.json", result)
    (out / "pending.json").unlink(missing_ok=True)
    return result


def score_set(set_dir, out, players=None, models=None, via="auto"):
    set_dir, out = Path(set_dir), Path(out)
    man = read_json(set_dir / "manifest.json")
    picks, human, waiting = {}, {}, []
    for pair in man["pairs"]:
        res = run(_ref_in_set(pair["build_a"], set_dir), _ref_in_set(pair["build_b"], set_dir), set_dir / pair["brief"],
                  pair.get("engine", "browser"),
                  out / pair["id"], players, models, via)
        human[pair["id"]] = pair["preferred"]
        if res["status"] == "done":
            picks[pair["id"]] = res["score_a"]
        else:
            waiting.append({"pair": pair["id"], **res})
    cfg = P.panel_config(models or DEFAULT_MODELS, players or DEFAULT_PLAYERS)
    if waiting:
        write_json(out / "waiting.json", waiting)
        return {"status": "waiting", "pairs_done": len(picks), "pairs": len(man["pairs"]), "waiting": waiting}
    return P.score_calibration(picks, human, cfg)
