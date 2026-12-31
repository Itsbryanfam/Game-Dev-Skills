"""The command line an agent player uses, from the root of its play branch:

  python3 play.py open                      start the game (and replay the earlier parts of this playthrough)
  python3 play.py <command> ...             play: hold, tap, seq, click, mousedown, mouseup, move, drag, type, wait, look
  python3 play.py status                    game time, commands left
  python3 play.py rules                     these instructions again
  python3 play.py end --score 1-5 --notes TEXT --handoff TEXT --progress TEXT [--stop TEXT]
  python3 play.py end --never-started --notes TEXT   the game never started, or froze
  python3 play.py end --void                only when `open` says the game could not be restored

The game runs in a background process on a frozen clock: it moves only while
a command runs. `end` saves the answers and hands them in on the branch named
in session.json; the player never runs git itself.
"""

import argparse
import base64
import hashlib
import json
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path.cwd()
XOR = b"gds-play"

RULES = """# Play a game

You are playtesting a small video game, the way a person would who has just opened it. Nobody will tell you anything about it: find out from the game itself what it is and how to play, and try to get as far as you can, through its first levels if it has them.

## How to play

`python3 play.py open` starts the game and prints the path of a screenshot. Open each screenshot you are given and look at it before deciding what to do.

The game is paused while you think: it moves only while a command runs. Each command plays at most 3 seconds of game time and prints the path of a new image; for longer commands the image shows the moments at each second.

{usage}

Coordinates are pixels in the screenshots you are shown.

## Finish

Stop when your commands for this part run out, when the game is over for good, or when you would stop playing it if it were up to you. Then run:

    python3 play.py end --score <1-5> --notes "<what it was like to play, a sentence or two>" --progress "<how far you got>" --handoff "<what the next player should know: what to do, the controls you found, where you are>"

Add `--stop "<why>"` if you would stop playing this game here, or if it is finished. If the game never started for you, because it stayed on a loading, blank or error screen whatever you tried, or it froze: nothing you tried changed the screen, give `--never-started` in place of `--score`.

The score is your own rating of the game as a whole, so far:

- 1: you would quit within a minute: it is broken, you can't tell what to do, or there is nothing to it.
- 3: a typical small game of its kind: it works and is fine to play for a while, but nothing about it stands out.
- 5: one of the best small games you have played: a pleasure to play, and you would tell someone about it.

2 and 4 are in between. `end` saves your answers and hands them in; do what it prints, then reply with one line: done.

## Rules

- Play only through play.py. Don't open, list, copy or search the game's files, session.json, or any other file on this machine except the screenshots play.py gives you.
- Play the game yourself, as a person would: don't write code to work out moves or solve it for you.
- Look at the screenshots yourself, the way a person looks at a screen; don't measure or analyse them with code.
- Don't use web search, web fetch or a browser, don't look the game up, and don't call MCP tools or start other agents.
- Don't run git yourself: `end` hands your answers in.
- Nobody can answer questions while you play, so don't ask any or wait for a reply: decide for yourself and go on.
- If you lose track of these instructions, run `python3 play.py rules`. If a command fails, run `python3 play.py status` and go on.
"""


PROMPT = """{rule}

You are on a fresh checkout of a branch that holds a small game and the tool to play it. Your hand-in branch is `{handin}`: `python3 play.py end` hands your answers in on it, so you never run git yourself.

## Set up

    cd {checkout} && pip install -q --user --break-system-packages -r requirements.txt && python3 play.py open

{part}

{rules}{notes}"""

CHECKOUT = "/workspace"


def rules_text():
    from .players import USAGE

    return RULES.format(usage=USAGE)


def notes_text(notes):
    if not notes:
        return ""
    out = ["\n## Notes from the players of the earlier parts of this playthrough\n"]
    for n in notes:
        out.append(f"Part {n['segment']}:\n- how far they got: {n.get('progress') or '-'}\n- what it was like: {n.get('notes') or '-'}\n"
                   f"- for the next player: {n.get('handoff') or '-'}\n")
    return "\n".join(out)


def segment_prompt(cfg):
    """The whole inline prompt for one part of one playthrough (cfg: session.json)."""
    from .sealed import RULE

    k = cfg["segment"]
    part = f"This is part {k} of one playthrough of this game. You have {cfg['commands']} commands in this part."
    if k > 1:
        part += (" `open` first replays the earlier parts on the frozen clock, which can take a few minutes, so you carry on "
                 "where the last player stopped. Their notes are at the end of this message.")
    return PROMPT.format(rule=RULE, handin=cfg["handin"], checkout=CHECKOUT, part=part, rules=rules_text(),
                         notes=notes_text(cfg.get("notes")))


def obfuscate(obj):
    raw = json.dumps(obj).encode()
    return base64.b64encode(bytes(c ^ XOR[i % len(XOR)] for i, c in enumerate(raw))).decode()


def reveal(text):
    raw = base64.b64decode(text)
    return json.loads(bytes(c ^ XOR[i % len(XOR)] for i, c in enumerate(raw)).decode())


def _config():
    return json.loads((ROOT / "session.json").read_text())


def _work(cfg):
    return Path("/tmp") / f"play-{cfg['token']}-{cfg['segment']}"


def _sock(cfg):
    return Path("/tmp") / f"play-{hashlib.sha1((cfg['token'] + str(cfg['segment'])).encode()).hexdigest()[:10]}.sock"


def _send(cfg, msg, timeout=900):
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(timeout)
    s.connect(str(_sock(cfg)))
    s.sendall((json.dumps(msg) + "\n").encode())
    data = b""
    while not data.endswith(b"\n"):
        chunk = s.recv(65536)
        if not chunk:
            break
        data += chunk
    s.close()
    return json.loads(data or b"{}")


def unpack_game(cfg, work):
    """The build: a URL, or files packed in game.pak (and a shared engine folder)."""
    game = reveal(cfg["game"])
    if "url" in game:
        return {"url": game["url"], **({"click": game["click"]} if game.get("click") else {})}
    import zipfile

    dest = work / "game"
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    raw = (ROOT / game["pak"]).read_bytes()
    data = bytes(c ^ XOR[i % len(XOR)] for i, c in enumerate(raw))
    tmp = work / "game.zip"
    tmp.write_bytes(data)
    with zipfile.ZipFile(tmp) as z:
        z.extractall(dest)
    tmp.unlink()
    for name in game.get("engine", []):
        shutil.copyfile(ROOT / "engine" / name, dest / name)
    return str(dest)


# ---------- the game process ----------

STALLED_TEXT = ("The game stopped responding and can't go on. Run `python3 play.py end --score <1-5> --notes \"...\" "
                "--progress \"...\" --handoff \"-\" --stop \"the game froze\"`.")
# Asked only once the score is saved, so thinking about originality can't move it.
ORIGINALITY = """Saved and handed in. One more question, which doesn't change your score: how original is this game next to others of its kind (1 = a familiar template, 5 = built around an idea you haven't seen), and what is its own rule, in one sentence, or "none"? Answer with:

    python3 play.py originality --score <1-5> --rule "<its own rule in one sentence, or none>"

Then reply with one line: done."""


def serve():
    from .players import Session
    from .stepper import Stalled, open_stepper

    cfg = _config()
    work = _work(cfg)
    work.mkdir(parents=True, exist_ok=True)
    t_open = time.time()
    try:
        build = unpack_game(cfg, work)
        stepper = open_stepper(build, work / "raw", cfg["seed"], viewport=cfg["viewport"], takeover_ms=cfg.get("takeover_ms"))
        sess = Session(stepper, work)
        first = sess.open(cfg.get("history"), cfg.get("expect_sig"))
    except Exception as e:
        (work / "open.json").write_text(json.dumps({"error": f"the game did not start: {e}"[:400]}))
        raise
    first["open_s"] = round(time.time() - t_open, 1)
    t_start = sess.t
    left = int(cfg["commands"])
    budget_ms = float(cfg["game_ms_max"])
    sock_path = _sock(cfg)
    sock_path.unlink(missing_ok=True)
    srv = socket.socket(socket.AF_UNIX)
    srv.bind(str(sock_path))
    srv.listen(1)
    (work / "open.json").write_text(json.dumps(first))
    t_play = time.time()
    stalled = False
    while True:
        conn, _ = srv.accept()
        buf = b""
        while not buf.endswith(b"\n"):
            chunk = conn.recv(65536)
            if not chunk:
                break
            buf += chunk
        msg = json.loads(buf or b"{}")
        op = msg.get("op")
        res = {}
        if op == "act":
            restored = first["restore"] is None or first["restore"]["matched"]
            used = len(sess.log)
            if not restored:
                res = {"error": "the game could not be restored to where the last player left it: run `python3 play.py end --void`"}
            elif used >= left:
                res = {"error": "no commands left in this part: run `python3 play.py end ...` now"}
            elif sess.t >= budget_ms and (msg.get("argv") or [""])[0] != "look":
                res = {"error": "the playthrough has reached its time limit: run `python3 play.py end ...` now"}
            elif stalled:
                res = {"error": STALLED_TEXT}
            else:
                try:
                    res = sess.run(msg.get("argv", []))
                except ValueError as e:
                    res = {"error": f"{e}. Run `python3 play.py rules` for the commands."}
                except Stalled:
                    stalled = True
                    res = {"error": STALLED_TEXT}
                except Exception as e:
                    res = {"error": f"the command failed: {e}"[:300]}
            res["left"] = max(0, left - len(sess.log))
        elif op == "status":
            res = {"t_s": round(sess.t / 1000, 1), "left": max(0, left - len(sess.log)), "used": len(sess.log),
                   "segment": cfg["segment"], "segments_max": cfg["segments_max"], "restore": first["restore"]}
        elif op == "end":
            final = None
            if sess.log:
                final = sess.log[-1]
            rec = {"token": cfg["token"], "segment": cfg["segment"], "kit": cfg.get("kit"), "seed": cfg["seed"],
                   "viewport": cfg["viewport"], "load": first["load"], "restore": first["restore"], "open_s": first["open_s"],
                   "play_s": round(time.time() - t_play, 1), "game_ms_start": round(t_start, 1),
                   "game_ms_end": round(sess.t, 1), "commands": sess.log, "final_sig": final["sig"] if final else cfg.get("expect_sig"),
                   "stalled": stalled, "answers": msg.get("answers")}
            out = ROOT / "handin"
            out.mkdir(exist_ok=True)
            (out / "segment.json").write_text(json.dumps(rec, indent=1))
            if not stalled:
                shutil.copyfile(stepper.screenshot("final.jpg"), out / "final.jpg")
            res = {"ok": True}
            conn.sendall((json.dumps(res) + "\n").encode())
            conn.close()
            break
        conn.sendall((json.dumps(res) + "\n").encode())
        conn.close()
    srv.close()
    sock_path.unlink(missing_ok=True)
    sess.close()


# ---------- printing ----------

def _show(res):
    if res.get("error"):
        print(res["error"])
        if "left" in res:
            print(f"Commands left in this part: {res['left']}.")
        return
    lines = [f"Game time: {res.get('t_s')} s (the game is paused while you think)."]
    if res.get("screen"):
        extra = " (the moments at each second of this command)" if res.get("frames", 1) > 1 else ""
        lines.append(f"Screen: {res['screen']}{extra}  <- open this image")
    if res.get("happened"):
        lines.append("The game reported: " + ", ".join(res["happened"]))
    if res.get("errors"):
        lines.append("The page reported errors: " + " | ".join(str(e)[:160] for e in res["errors"]))
    if "left" in res:
        lines.append(f"Commands left in this part: {res['left']}.")
    print("\n".join(lines))


def _hand_in(cfg):
    branch = cfg["handin"]
    # No hooks: a machine's own commit hooks can add trailers that name people,
    # and hand-in branches are pushed to a public repository.
    git = ["git", "-c", "user.name=player", "-c", "user.email=player@example.invalid", "-c", "core.hooksPath=/dev/null"]
    steps = [git + ["checkout", "-q", "-B", branch], git + ["add", "handin"], git + ["commit", "-q", "-m", f"play {cfg['token']} part {cfg['segment']}"],
             git + ["push", "-q", "-u", "origin", branch]]
    for st in steps:
        r = subprocess.run(st, cwd=ROOT, capture_output=True, text=True)
        if r.returncode != 0 and not (st[5:6] == ["commit"] and "nothing to commit" in (r.stdout + r.stderr)):
            return False, (r.stderr or r.stdout).strip()[:300]
    return True, branch


def _after_handin():
    """What a player sees once its part is handed in: the originality question,
    unless it was already answered or the game was never played."""
    out = ROOT / "handin"
    rec = json.loads((out / "segment.json").read_text()) if (out / "segment.json").exists() else {}
    ans = rec.get("answers") or {}
    if (out / "originality.json").exists() or rec.get("not_opened") or ans.get("void") or ans.get("never_started"):
        return "Saved and handed in. Reply with one line: done."
    return ORIGINALITY


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0] in ("-h", "--help", "help"):
        print(__doc__)
        return
    op = argv[0]
    cfg = _config()
    if op == "_serve":
        serve()
        return
    if op == "rules":
        print(rules_text())
        print(f"\nThis is part {cfg['segment']} of one playthrough; you have {cfg['commands']} commands in it.")
        print(notes_text(cfg.get("notes")))
        return
    work = _work(cfg)
    if op == "open":
        if _sock(cfg).exists():
            print("The game is already open. Go on playing, or run `python3 play.py status`.")
            return
        work.mkdir(parents=True, exist_ok=True)
        (work / "open.json").unlink(missing_ok=True)
        log = open(work / "game.log", "a")
        subprocess.Popen([sys.executable, str(ROOT / "play.py"), "_serve"], stdout=log, stderr=subprocess.STDOUT,
                         start_new_session=True, cwd=ROOT)
        print("Starting the game" + (" and replaying the earlier parts of this playthrough" if cfg.get("history") else "") + "; this can take a few minutes...", flush=True)
        res = None
        for _ in range(3600):
            if (work / "open.json").exists():
                res = json.loads((work / "open.json").read_text())
                if res.get("error") or _sock(cfg).exists():
                    break
            time.sleep(0.5)
        if not res or res.get("error"):
            sys.exit((res or {}).get("error", "The game did not start.") +
                     " Run `python3 play.py open` once more; if it fails again, run `python3 play.py end --void`.")
        if res.get("restore") and not res["restore"]["matched"]:
            print("The game could not be restored to where the last player left it. Run `python3 play.py end --void`.")
            return
        if res.get("previously"):
            print(f"Earlier parts of this playthrough at a glance: {res['previously']}")
        res["left"] = cfg["commands"]
        _show(res)
        return
    if op == "status":
        _show(_send(cfg, {"op": "status"}))
        return
    if op == "end":
        ap = argparse.ArgumentParser(prog="play.py end")
        ap.add_argument("--score", type=int)
        ap.add_argument("--notes", default="")
        ap.add_argument("--handoff", default="")
        ap.add_argument("--progress", default="")
        ap.add_argument("--stop")
        ap.add_argument("--never-started", action="store_true")
        ap.add_argument("--void", action="store_true")
        a = ap.parse_args(argv[1:])
        if (ROOT / "handin" / "segment.json").exists():
            sys.exit("This part is already handed in, and `end` can't change it. If handing in failed, run `python3 play.py handin`.")
        if a.never_started and not a.notes.strip():
            sys.exit("end --never-started needs --notes: what you saw and what you tried.")
        if not (a.void or a.never_started) and (a.score not in (1, 2, 3, 4, 5) or not a.notes.strip()):
            sys.exit("end needs --score 1 to 5 and --notes (plus --progress and --handoff), or --never-started. Run `python3 play.py rules`.")
        answers = {"score": None if a.never_started else a.score, "notes": a.notes, "handoff": a.handoff, "progress": a.progress,
                   "stop": a.stop, "never_started": a.never_started, "void": a.void}
        if _sock(cfg).exists():
            _send(cfg, {"op": "end", "answers": answers})
        else:
            out = ROOT / "handin"
            out.mkdir(exist_ok=True)
            (out / "segment.json").write_text(json.dumps({"token": cfg["token"], "segment": cfg["segment"], "commands": [],
                                                          "answers": answers, "not_opened": True}, indent=1))
        ok, msg = _hand_in(cfg)
        print(_after_handin() if ok else f"Saved, but handing in failed ({msg}). Run `python3 play.py handin` to try again.")
        return
    if op == "handin":
        ok, msg = _hand_in(cfg)
        print(_after_handin() if ok else f"Handing in failed: {msg}")
        return
    if op == "originality":
        ap = argparse.ArgumentParser(prog="play.py originality")
        ap.add_argument("--score", type=int)
        ap.add_argument("--rule", default="")
        a = ap.parse_args(argv[1:])
        if not (ROOT / "handin" / "segment.json").exists():
            sys.exit("Run `python3 play.py end ...` first.")
        if a.score not in (1, 2, 3, 4, 5) or not a.rule.strip():
            sys.exit('originality needs --score 1 to 5 and --rule "<its own rule in one sentence, or none>".')
        (ROOT / "handin" / "originality.json").write_text(json.dumps({"token": cfg["token"], "segment": cfg["segment"],
                                                                      "score": a.score, "rule": a.rule}, indent=1))
        ok, msg = _hand_in(cfg)
        print("Saved and handed in. Reply with one line: done." if ok else
              f"Saved, but handing in failed ({msg}). Run `python3 play.py handin` to try again.")
        return
    if not _sock(cfg).exists():
        sys.exit("The game is not open: run `python3 play.py open` first.")
    _show(_send(cfg, {"op": "act", "argv": argv}))


if __name__ == "__main__":
    main()
