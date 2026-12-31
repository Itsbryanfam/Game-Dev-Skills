"""The command line an agent player uses, from the root of its play branch.

A session (session.json "mode": "session") holds two games, played one after
the other:

  python3 play.py open                      start Game 1
  python3 play.py <command> ...             play the open game: hold, tap, seq, click, mousedown, mouseup, move, drag, type, wait, look
  python3 play.py status                    which game is open, game time, commands left
  python3 play.py rules                     these instructions again
  python3 play.py next --notes TEXT --progress TEXT [--never-started]   close Game 1 for good and start Game 2
  python3 play.py end --notes TEXT --progress TEXT [--never-started]    close Game 2; the questions follow
  python3 play.py answer --game1 1-5 --game2 1-5 --higher 1|2 --by little|lot
  python3 play.py confirm --higher 1|2 --by little|lot                 only when `answer` asks it
  python3 play.py original --more 1|2                                  only when asked

A single-build part (the fallback set-ups) holds one game:

  python3 play.py open                      start the game (and replay the earlier parts of this playthrough)
  python3 play.py end --score 1-5 --notes TEXT --handoff TEXT --progress TEXT [--stop TEXT]
  python3 play.py end --never-started --notes TEXT   the game never started, or froze
  python3 play.py end --void                only when `open` says the game could not be restored

Each game runs in a background process on a frozen clock: it moves only while
a command runs. play.py saves the answers and hands them in on the branch
named in session.json; the player never runs git itself.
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

PLAY_RULES = """## Rules

- Play only through play.py. Don't open, list, copy or search the game's files, session.json, or any other file on this machine except the screenshots play.py gives you.
- Play the game yourself, as a person would: don't write code to work out moves or solve it for you.
- Look at the screenshots yourself, the way a person looks at a screen; don't measure or analyse them with code.
- Don't use web search, web fetch or a browser, don't look the game up, and don't call MCP tools or start other agents.
- Don't run git yourself: {hands_in} hands your answers in.
- Nobody can answer questions while you play, so don't ask any or wait for a reply: decide for yourself and go on.
- If you lose track of these instructions, run `python3 play.py rules`. If a command fails, run `python3 play.py status` and go on.
"""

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

""" + PLAY_RULES

SESSION_RULES = """# Play two games

You are playtesting two small video games, one after the other, the way a person would who has just opened them. They may be alike. Nobody will tell you anything about them: find out from each game itself what it is and how to play, and try to get as far as you can, through its first levels if it has them.

## How to play

`python3 play.py open` starts Game 1 and prints the path of a screenshot. Open each screenshot you are given and look at it before deciding what to do.

The game is paused while you think: it moves only while a command runs. Each command plays at most 3 seconds of game time and prints the path of a new image; for longer commands the image shows the moments at each second.

{usage}

Coordinates are pixels in the screenshots you are shown.

## The two games

You have {commands} commands for each game. Stop playing Game 1 when its commands run out, when it is over for good, or when you would stop playing it if it were up to you. Then run:

    python3 play.py next --notes "<what Game 1 was like to play, a sentence or two>" --progress "<how far you got>"

That closes Game 1 for good and starts Game 2. Stop playing Game 2 the same way, then run:

    python3 play.py end --notes "<what Game 2 was like to play, a sentence or two>" --progress "<how far you got>"

play.py then asks you a few questions about the two games. Answer them as it says, then reply with one line: done. If a game never started for you, because it stayed on a loading, blank or error screen whatever you tried, or it froze: nothing you tried changed the screen, add `--never-started` to its `next` or `end`.

""" + PLAY_RULES

PROMPT = """{rule}

You are on a fresh checkout of a branch that holds a small game and the tool to play it. Your hand-in branch is `{handin}`: `python3 play.py end` hands your answers in on it, so you never run git yourself.

## Set up

    cd {checkout} && pip install -q --user --break-system-packages -r requirements.txt && python3 play.py open

{part}

{rules}{notes}"""

SESSION_PROMPT = """{rule}

You are on a fresh checkout of a branch that holds two small games and the tool to play them. Your hand-in branch is `{handin}`: play.py hands your answers in on it, so you never run git yourself.

## Set up

    cd {checkout} && pip install -q --user --break-system-packages -r requirements.txt && python3 play.py open

{rules}"""

CHECKOUT = "/workspace"


def rules_text():
    from .players import USAGE

    return RULES.format(usage=USAGE, hands_in="`end`")


def session_rules_text(cfg):
    from .players import USAGE

    return SESSION_RULES.format(usage=USAGE, commands=cfg["commands"], hands_in="play.py")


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


def session_prompt(cfg):
    """The whole inline prompt for one session of two games (cfg: session.json)."""
    from .sealed import RULE

    return SESSION_PROMPT.format(rule=RULE, handin=cfg["handin"], checkout=CHECKOUT, rules=session_rules_text(cfg))


def obfuscate(obj):
    raw = json.dumps(obj).encode()
    return base64.b64encode(bytes(c ^ XOR[i % len(XOR)] for i, c in enumerate(raw))).decode()


def reveal(text):
    raw = base64.b64decode(text)
    return json.loads(bytes(c ^ XOR[i % len(XOR)] for i, c in enumerate(raw)).decode())


def _config():
    return json.loads((ROOT / "session.json").read_text())


def _work(cfg, slot=None):
    return Path("/tmp") / (f"play-{cfg['token']}-g{slot}" if slot else f"play-{cfg['token']}-{cfg['segment']}")


def _sock(cfg, slot=None):
    key = cfg["token"] + (f"g{slot}" if slot else str(cfg["segment"]))
    return Path("/tmp") / f"play-{hashlib.sha1(key.encode()).hexdigest()[:10]}.sock"


def _send(cfg, msg, slot=None, timeout=900):
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(timeout)
    s.connect(str(_sock(cfg, slot)))
    s.sendall((json.dumps(msg) + "\n").encode())
    data = b""
    while not data.endswith(b"\n"):
        chunk = s.recv(65536)
        if not chunk:
            break
        data += chunk
    s.close()
    return json.loads(data or b"{}")


def unpack_game(cfg, work, game=None):
    """The build: a URL, or files packed in a .pak (and a shared engine folder)."""
    game = reveal(game or cfg["game"])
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


def loaded_hash(game):
    """What a slot holds, as the harness hashed it when it packed the build: the
    masked pak's bytes, or the URL's description."""
    g = reveal(game)
    if "pak" in g:
        return hashlib.sha256((ROOT / g["pak"]).read_bytes()).hexdigest()
    return hashlib.sha256(json.dumps(g, sort_keys=True).encode()).hexdigest()


# ---------- the game process ----------

STALLED_TEXT = ("The game stopped responding and can't go on. Run `python3 play.py end --score <1-5> --notes \"...\" "
                "--progress \"...\" --handoff \"-\" --stop \"the game froze\"`.")
# Asked only once the score is saved, so thinking about originality can't move it.
ORIGINALITY = """Saved and handed in. One more question, which doesn't change your score: how original is this game next to others of its kind (1 = a familiar template, 5 = built around an idea you haven't seen), and what is its own rule, in one sentence, or "none"? Answer with:

    python3 play.py originality --score <1-5> --rule "<its own rule in one sentence, or none>"

Then reply with one line: done."""

QUESTIONS = """Both games are closed. What you wrote about them:

- Game 1: {n1} How far you got: {p1}. Its last screen: {s1}
- Game 2: {n2} How far you got: {p2}. Its last screen: {s2}

How would players rate each game overall, from 1 (poor) to 5 (excellent)? And which game would players rate higher overall, by a little or by a lot? Answer with:

    python3 play.py answer --game1 <1-5> --game2 <1-5> --higher <1 or 2> --by <little or lot>"""

CONFIRM = """Saved and handed in. You gave Game {hi} a {s_hi} and Game {lo} a {s_lo}, but said players would rate Game {lo} higher overall. Game 1 is the one you described as "{n1}"; Game 2 is the one you described as "{n2}". Which game would players rate higher overall, by a little or by a lot? Answer with:

    python3 play.py confirm --higher <1 or 2> --by <little or lot>"""

# Asked only once the pick is saved, so thinking about originality can't move it.
SESSION_ORIGINALITY = """Saved and handed in. One more question, which doesn't change your answers: which game is more original? Answer with:

    python3 play.py original --more <1 or 2>

Then reply with one line: done."""

DONE = "Saved and handed in. Reply with one line: done."


def _close_cmd(slot):
    return "next" if slot == 1 else "end"


def _stalled_text(slot):
    if not slot:
        return STALLED_TEXT
    return (f"Game {slot} stopped responding and can't go on. Run `python3 play.py {_close_cmd(slot)} --notes \"...\" "
            "--progress \"...\"`.")


def _game_of(cfg, slot):
    """A slot's game, seed, viewport and takeover time; a single-build part's when slot is None."""
    if not slot:
        return cfg["game"], cfg["seed"], cfg["viewport"], cfg.get("takeover_ms")
    i = slot - 1
    return cfg["games"][i], cfg["seeds"][i], cfg["viewports"][i], (cfg.get("takeover_ms") or [None, None])[i]


def serve(slot=None):
    from .players import Session
    from .stepper import Stalled, open_stepper

    cfg = _config()
    work = _work(cfg, slot)
    work.mkdir(parents=True, exist_ok=True)
    game, seed, viewport, takeover_ms = _game_of(cfg, slot)
    t_open = time.time()
    try:
        build = unpack_game(cfg, work, game)
        stepper = open_stepper(build, work / "raw", seed, viewport=viewport, takeover_ms=takeover_ms)
        sess = Session(stepper, work)
        first = sess.open(None if slot else cfg.get("history"), None if slot else cfg.get("expect_sig"))
    except Exception as e:
        (work / "open.json").write_text(json.dumps({"error": f"the game did not start: {e}"[:400]}))
        raise
    first["open_s"] = round(time.time() - t_open, 1)
    t_start = sess.t
    left = int(cfg["commands"])
    budget_ms = float(cfg.get("game_ms_max") or "inf")
    finish = f"run `python3 play.py {_close_cmd(slot) if slot else 'end'} ...` now"
    sock_path = _sock(cfg, slot)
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
                res = {"error": f"no commands left for this {'game' if slot else 'part'}: {finish}"}
            elif sess.t >= budget_ms and (msg.get("argv") or [""])[0] != "look":
                res = {"error": f"the playthrough has reached its time limit: {finish}"}
            elif stalled:
                res = {"error": _stalled_text(slot)}
            else:
                try:
                    res = sess.run(msg.get("argv", []))
                except ValueError as e:
                    res = {"error": f"{e}. Run `python3 play.py rules` for the commands."}
                except Stalled:
                    stalled = True
                    res = {"error": _stalled_text(slot)}
                except Exception as e:
                    res = {"error": f"the command failed: {e}"[:300]}
            res["left"] = max(0, left - len(sess.log))
        elif op == "status":
            res = {"t_s": round(sess.t / 1000, 1), "left": max(0, left - len(sess.log)), "used": len(sess.log)}
            res.update({"slot": slot} if slot else {"segment": cfg["segment"], "segments_max": cfg["segments_max"],
                                                    "restore": first["restore"]})
        elif op == "end":
            final = None
            if sess.log:
                final = sess.log[-1]
            rec = {"token": cfg["token"], "kit": cfg.get("kit"), "seed": seed, "viewport": viewport, "load": first["load"],
                   "open_s": first["open_s"], "play_s": round(time.time() - t_play, 1), "game_ms_start": round(t_start, 1),
                   "game_ms_end": round(sess.t, 1), "commands": sess.log, "stalled": stalled, "answers": msg.get("answers")}
            if slot:
                rec.update(slot=slot, loaded=loaded_hash(game), final_sig=final["sig"] if final else None)
                names = (f"game{slot}.json", f"final{slot}.jpg")
            else:
                rec.update(segment=cfg["segment"], restore=first["restore"], final_sig=final["sig"] if final else cfg.get("expect_sig"))
                names = ("segment.json", "final.jpg")
            out = ROOT / "handin"
            out.mkdir(exist_ok=True)
            (out / names[0]).write_text(json.dumps(rec, indent=1))
            if not stalled:
                shutil.copyfile(stepper.screenshot("final.jpg"), out / names[1])
            res = {"ok": True}
            conn.sendall((json.dumps(res) + "\n").encode())
            conn.close()
            break
        conn.sendall((json.dumps(res) + "\n").encode())
        conn.close()
    srv.close()
    sock_path.unlink(missing_ok=True)
    sess.close()


def _spawn(cfg, slot=None):
    """Starts a game's process and waits until it is open (or failed): what open.json says."""
    work = _work(cfg, slot)
    work.mkdir(parents=True, exist_ok=True)
    (work / "open.json").unlink(missing_ok=True)
    log = open(work / "game.log", "a")
    subprocess.Popen([sys.executable, str(ROOT / "play.py"), "_serve"] + ([str(slot)] if slot else []), stdout=log,
                     stderr=subprocess.STDOUT, start_new_session=True, cwd=ROOT)
    res = None
    for _ in range(3600):
        if (work / "open.json").exists():
            res = json.loads((work / "open.json").read_text())
            if res.get("error") or _sock(cfg, slot).exists():
                break
        time.sleep(0.5)
    return res


# ---------- printing ----------

def _show(res, slot=None):
    head = [f"Game {slot} of 2."] if slot else []
    left = (lambda n: f"Commands left for Game {slot}: {n}.") if slot else (lambda n: f"Commands left in this part: {n}.")
    if res.get("error"):
        print("\n".join(head + [res["error"]] + ([left(res["left"])] if "left" in res else [])))
        return
    lines = head + [f"Game time: {res.get('t_s')} s (the game is paused while you think)."]
    if res.get("screen"):
        extra = " (the moments at each second of this command)" if res.get("frames", 1) > 1 else ""
        lines.append(f"Screen: {res['screen']}{extra}  <- open this image")
    if res.get("happened"):
        lines.append("The game reported: " + ", ".join(res["happened"]))
    if res.get("errors"):
        lines.append("The page reported errors: " + " | ".join(str(e)[:160] for e in res["errors"]))
    if "left" in res:
        lines.append(left(res["left"]))
    print("\n".join(lines))


def _hand_in(cfg):
    branch = cfg["handin"]
    # No hooks: a machine's own commit hooks can add trailers that name people,
    # and hand-in branches are pushed to a public repository.
    git = ["git", "-c", "user.name=player", "-c", "user.email=player@example.invalid", "-c", "core.hooksPath=/dev/null"]
    what = f"part {cfg['segment']}" if "segment" in cfg else "session"
    steps = [["checkout", "-q", "-B", branch], ["add", "handin"], ["commit", "-q", "-m", f"play {cfg['token']} {what}"],
             ["push", "-q", "-u", "origin", branch]]
    for step in steps:
        # The orchestrator deletes a hand-in branch once it has copied it, so a
        # push can meet that deletion; it goes through a moment later.
        tries = 3 if step[0] == "push" else 1
        for attempt in range(tries):
            r = subprocess.run(git + step, cwd=ROOT, capture_output=True, text=True)
            if r.returncode == 0 or (step[0] == "commit" and "nothing to commit" in r.stdout + r.stderr):
                break
            if attempt + 1 < tries:
                time.sleep(2 ** attempt)
        else:
            return False, (r.stderr or r.stdout).strip()[:300]
    return True, branch


def _after_handin():
    """What a player sees once its part is handed in: the originality question,
    unless it was already answered or the game was never played."""
    out = ROOT / "handin"
    rec = json.loads((out / "segment.json").read_text()) if (out / "segment.json").exists() else {}
    ans = rec.get("answers") or {}
    if (out / "originality.json").exists() or rec.get("not_opened") or ans.get("void") or ans.get("never_started"):
        return DONE
    return ORIGINALITY


def _handed(cfg, then):
    ok, msg = _hand_in(cfg)
    print(then if ok else f"Saved, but handing in failed ({msg}). Run `python3 play.py handin` to try again.")


# ---------- a session of two games ----------

def _record(slot):
    p = ROOT / "handin" / f"game{slot}.json"
    return json.loads(p.read_text()) if p.exists() else None


def _open_slot(cfg):
    """The game a player is on: 1 until Game 1 is closed, then 2; None once both are."""
    return next((slot for slot in (1, 2) if _record(slot) is None), None)


def _close(cfg, slot, answers):
    if _sock(cfg, slot).exists():
        _send(cfg, {"op": "end", "answers": answers}, slot)
    else:
        out = ROOT / "handin"
        out.mkdir(exist_ok=True)
        (out / f"game{slot}.json").write_text(json.dumps({"token": cfg["token"], "slot": slot, "commands": [], "answers": answers,
                                                          "not_opened": True}, indent=1))


def _start(cfg, slot):
    res = _spawn(cfg, slot)
    if not res or res.get("error"):
        sys.exit((res or {}).get("error", f"Game {slot} did not start.") + f" Run `python3 play.py open` once more; if it fails "
                 f"again, run `python3 play.py {_close_cmd(slot)} --never-started --notes \"...\" --progress \"-\"`.")
    res["left"] = cfg["commands"]
    _show(res, slot)


def _unplayable(rec):
    return rec.get("not_opened") or rec.get("stalled") or (rec.get("answers") or {}).get("never_started")


def _questions():
    recs = {slot: _record(slot) for slot in (1, 2)}
    view = {}
    for slot, rec in recs.items():
        a = rec.get("answers") or {}
        view.update({f"n{slot}": a.get("notes") or "-", f"p{slot}": a.get("progress") or "-",
                     f"s{slot}": ROOT / "handin" / f"final{slot}.jpg"})
    return QUESTIONS.format(**view)


def _game_answers(argv, cmd):
    ap = argparse.ArgumentParser(prog=f"play.py {cmd}")
    ap.add_argument("--notes", default="")
    ap.add_argument("--progress", default="")
    ap.add_argument("--never-started", action="store_true")
    a = ap.parse_args(argv)
    if not a.notes.strip():
        sys.exit(f"{cmd} needs --notes: what the game was like to play, or, with --never-started, what you saw and tried.")
    return {"notes": a.notes, "progress": a.progress, "never_started": a.never_started}


def _pick(ap):
    ap.add_argument("--higher", type=int, choices=(1, 2), required=True)
    ap.add_argument("--by", choices=("little", "lot"), required=True)


def _session(op, argv, cfg):
    out = ROOT / "handin"
    slot = _open_slot(cfg)
    if op == "rules":
        print(session_rules_text(cfg))
        print(f"\nYou are on Game {slot} of 2." if slot else "\nBoth games are closed.")
        return
    if op == "handin":
        _handed(cfg, DONE)
        return
    if op == "open":
        if slot is None:
            sys.exit("Both games are closed. Run `python3 play.py status` to see what is left to answer.")
        if _sock(cfg, slot).exists():
            print(f"Game {slot} is already open. Go on playing, or run `python3 play.py status`.")
            return
        print(f"Starting Game {slot}; this can take a minute...", flush=True)
        _start(cfg, slot)
        return
    if op == "next":
        answers = _game_answers(argv[1:], "next")
        if slot != 1:
            sys.exit("Game 1 is already closed: finish Game 2 and run `python3 play.py end ...`.")
        _close(cfg, 1, answers)
        print(f"Game 1 is closed. Here are the instructions again before Game 2.\n\n{session_rules_text(cfg)}\nStarting Game 2...", flush=True)
        _start(cfg, 2)
        return
    if op == "end":
        answers = _game_answers(argv[1:], "end")
        if slot == 1:
            sys.exit("Game 1 is still open: run `python3 play.py next ...` to close it and start Game 2.")
        if slot is None:
            sys.exit("Both games are already closed. Run `python3 play.py status` to see what is left to answer.")
        _close(cfg, 2, answers)
        if any(_unplayable(_record(s)) for s in (1, 2)):
            _handed(cfg, DONE)
            return
        print(_questions())
        return
    if op == "answer":
        ap = argparse.ArgumentParser(prog="play.py answer")
        ap.add_argument("--game1", type=int, choices=range(1, 6), required=True)
        ap.add_argument("--game2", type=int, choices=range(1, 6), required=True)
        _pick(ap)
        a = ap.parse_args(argv[1:])
        if slot is not None or any(_unplayable(_record(s)) for s in (1, 2)):
            sys.exit("There is nothing to answer yet: finish both games first (`python3 play.py status`).")
        if (out / "answers.json").exists():
            sys.exit("Your answers are already handed in, and `answer` can't change them.")
        scores = {1: a.game1, 2: a.game2}
        other = 3 - a.higher
        contradiction = scores[a.higher] < scores[other]
        (out / "answers.json").write_text(json.dumps({"token": cfg["token"], "scores": {"1": a.game1, "2": a.game2},
                                                      "higher": a.higher, "by": a.by, "contradiction": contradiction}, indent=1))
        if contradiction:
            n = {s: ((_record(s).get("answers") or {}).get("notes") or "-") for s in (1, 2)}
            _handed(cfg, CONFIRM.format(hi=other, s_hi=scores[other], lo=a.higher, s_lo=scores[a.higher], n1=n[1], n2=n[2]))
        else:
            _handed(cfg, SESSION_ORIGINALITY)
        return
    if op == "confirm":
        ap = argparse.ArgumentParser(prog="play.py confirm")
        _pick(ap)
        a = ap.parse_args(argv[1:])
        ans = json.loads((out / "answers.json").read_text()) if (out / "answers.json").exists() else {}
        if not ans.get("contradiction"):
            sys.exit("There is nothing to confirm: run `python3 play.py status`.")
        if (out / "confirm.json").exists():
            sys.exit("Your answer is already handed in, and `confirm` can't change it.")
        (out / "confirm.json").write_text(json.dumps({"token": cfg["token"], "higher": a.higher, "by": a.by}, indent=1))
        _handed(cfg, SESSION_ORIGINALITY)
        return
    if op == "original":
        ap = argparse.ArgumentParser(prog="play.py original")
        ap.add_argument("--more", type=int, choices=(1, 2), required=True)
        a = ap.parse_args(argv[1:])
        ans = json.loads((out / "answers.json").read_text()) if (out / "answers.json").exists() else {}
        if not ans or (ans.get("contradiction") and not (out / "confirm.json").exists()):
            sys.exit("Answer the questions about the two games first: run `python3 play.py status`.")
        if (out / "originality.json").exists():
            sys.exit("Your answer is already handed in.")
        (out / "originality.json").write_text(json.dumps({"token": cfg["token"], "more": a.more}, indent=1))
        _handed(cfg, DONE)
        return
    if op == "status":
        if slot and _sock(cfg, slot).exists():
            _show(_send(cfg, {"op": "status"}, slot), slot)
        elif slot:
            print(f"Game {slot} is not open: run `python3 play.py open`.")
        elif any(_unplayable(_record(s)) for s in (1, 2)) or (out / "originality.json").exists():
            print("Both games are closed and everything is handed in. Reply with one line: done.")
        elif not (out / "answers.json").exists():
            print(_questions())
        else:
            ans = json.loads((out / "answers.json").read_text())
            print("Your answers are handed in. " + ("Answer the question `python3 play.py confirm --higher <1 or 2> --by <little or lot>`."
                                                   if ans.get("contradiction") and not (out / "confirm.json").exists()
                                                   else "One question is left: `python3 play.py original --more <1 or 2>`."))
        return
    if not slot or not _sock(cfg, slot).exists():
        sys.exit("No game is open: run `python3 play.py open` first." if slot else "Both games are closed: run `python3 play.py status`.")
    _show(_send(cfg, {"op": "act", "argv": argv}, slot), slot)


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0] in ("-h", "--help", "help"):
        print(__doc__)
        return
    op = argv[0]
    cfg = _config()
    if op == "_serve":
        serve(int(argv[1]) if len(argv) > 1 else None)
        return
    if cfg.get("mode") == "session":
        _session(op, argv, cfg)
        return
    if op == "rules":
        print(rules_text())
        print(f"\nThis is part {cfg['segment']} of one playthrough; you have {cfg['commands']} commands in it.")
        print(notes_text(cfg.get("notes")))
        return
    if op == "open":
        if _sock(cfg).exists():
            print("The game is already open. Go on playing, or run `python3 play.py status`.")
            return
        print("Starting the game" + (" and replaying the earlier parts of this playthrough" if cfg.get("history") else "") + "; this can take a few minutes...", flush=True)
        res = _spawn(cfg)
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
