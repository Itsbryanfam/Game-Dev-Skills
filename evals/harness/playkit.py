"""Command line for an agent player (run from the folder that holds `harness/`).

  python -m harness.playkit start  --build DIR|URL|'{"fetch": URL, "sha256": HASH}' --engine browser|godot --brief BRIEF.yaml
                                   --skill novice|average|expert --seed N --out DIR --player NAME
  python -m harness.playkit step   --out DIR --keys '[{"key": "ArrowLeft", "hold_ms": 300}, {"click": [480, 270]}]'
                                   [--ms 1000] [--frames 3] [--note TEXT] [--confused TEXT]
  python -m harness.playkit finish --out DIR --rating 1-5 --notes TEXT [--gave-up TEXT]

`start` runs the game in a background process on virtual time: nothing moves
between commands, however long you think. Each `step` applies your keys after
a human-like reaction delay, plays the next moment, and prints what happened
plus the path of a fresh screenshot.
"""

import argparse
import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path


def _sock(out):
    # Unix sockets cannot live on network or FUSE file systems, so the socket
    # sits in /tmp under a name derived from the session folder.
    import hashlib

    return Path("/tmp") / f"playkit-{hashlib.sha1(str(Path(out).resolve()).encode()).hexdigest()[:12]}.sock"


def _send(out, msg, timeout=300):
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(timeout)
    s.connect(str(_sock(out)))
    s.sendall((json.dumps(msg) + "\n").encode())
    data = b""
    while not data.endswith(b"\n"):
        chunk = s.recv(65536)
        if not chunk:
            break
        data += chunk
    s.close()
    return json.loads(data or b"{}")


def _show(obs, left=None):
    lines = [f"Game time: {obs.get('t_s')} s (the game is paused while you think)."]
    if obs.get("screen"):
        lines.append(f"Screen: {obs['screen']}  <- open this image to see the game now")
    if obs.get("you"):
        lines.append(f"You are at x={obs['you']['x']:.0f}, y={obs['you']['y']:.0f} (pixels).")
    if obs.get("happened"):
        lines.append("Since your last move: " + ", ".join(obs["happened"]))
    if obs.get("errors"):
        lines.append("The game reported errors: " + " | ".join(obs["errors"]))
    if left is not None:
        lines.append(f"Moves left: {left}.")
    if obs.get("done"):
        lines.append("Time is up. Run finish now.")
    print("\n".join(lines))


def _build_ref(text):
    """--build takes a folder, a web page URL, or a JSON fetch spec."""
    return json.loads(text) if text.strip().startswith("{") else text


def serve(a):
    from .briefs import load_brief
    from .players import Session
    from .stepper import open_stepper

    out = Path(a.out)
    brief = load_brief(a.brief)
    stepper = open_stepper(a.engine, _build_ref(a.build), brief, a.seed, out / "screens")
    sess = Session(stepper, brief, a.skill, a.seed, out, max_ms=a.max_s * 1000, max_steps=a.max_steps)
    first = sess.begin()
    sock_path = _sock(out)
    if sock_path.exists():
        sock_path.unlink()
    srv = socket.socket(socket.AF_UNIX)
    srv.bind(str(sock_path))
    srv.listen(1)
    (out / "first.json").write_text(json.dumps(first))
    while True:
        conn, _ = srv.accept()
        buf = b""
        while not buf.endswith(b"\n"):
            chunk = conn.recv(65536)
            if not chunk:
                break
            buf += chunk
        msg = json.loads(buf or b"{}")
        if msg.get("op") == "act":
            try:
                res = sess.act(msg.get("keys", []), msg.get("ms", 1000), msg.get("note", ""), msg.get("confused"),
                               frames=msg.get("frames", 1))
                res["left"] = max(0, sess.max_steps - sess.steps)
            except Exception as e:
                res = {"error": f"step failed: {e}"}
            conn.sendall((json.dumps(res) + "\n").encode())
        elif msg.get("op") == "finish":
            rec = sess.finish(a.player, msg.get("notes", ""), msg.get("rating"), msg.get("gave_up"))
            conn.sendall((json.dumps({"ok": True, "deaths": len(rec["deaths"]), "stalls": len(rec["stalls"])}) + "\n").encode())
            conn.close()
            break
        conn.close()
    srv.close()
    sock_path.unlink(missing_ok=True)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="playkit")
    ap.add_argument("op", choices=["start", "step", "finish", "serve"])
    ap.add_argument("--build")
    ap.add_argument("--engine", default="browser")
    ap.add_argument("--brief")
    ap.add_argument("--skill", default="average")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--out")
    ap.add_argument("--player", default="agent")
    ap.add_argument("--max-s", type=float, default=40)
    ap.add_argument("--max-steps", type=int, default=40)
    ap.add_argument("--keys", default="[]")
    ap.add_argument("--ms", type=float, default=1000)
    ap.add_argument("--frames", type=int, default=1, help="queue up to 4 s of presses and get this many frames back in one image")
    ap.add_argument("--note", default="")
    ap.add_argument("--confused")
    ap.add_argument("--notes", default="")
    ap.add_argument("--rating", type=int)
    ap.add_argument("--gave-up")
    a = ap.parse_args(argv)
    out = Path(a.out)

    if a.op == "serve":
        serve(a)
    elif a.op == "start":
        out.mkdir(parents=True, exist_ok=True)
        (out / "first.json").unlink(missing_ok=True)
        args = [sys.executable, "-m", "harness.playkit", "serve", "--build", a.build, "--engine", a.engine, "--brief", a.brief,
                "--skill", a.skill, "--seed", str(a.seed), "--out", str(out), "--player", a.player,
                "--max-s", str(a.max_s), "--max-steps", str(a.max_steps)]
        log = open(out / "server.log", "w")
        subprocess.Popen(args, stdout=log, stderr=subprocess.STDOUT, start_new_session=True, cwd=os.getcwd())
        for _ in range(1200):
            if (out / "first.json").exists() and _sock(out).exists():
                break
            time.sleep(0.25)
        else:
            sys.exit("the game did not start; see " + str(out / "server.log"))
        _show(json.loads((out / "first.json").read_text()), left=a.max_steps)
    elif a.op == "step":
        try:
            keys = json.loads(a.keys)
        except json.JSONDecodeError as e:
            sys.exit(f"--keys must be JSON: {e}")
        res = _send(out, {"op": "act", "keys": keys, "ms": a.ms, "note": a.note, "confused": a.confused, "frames": a.frames})
        if res.get("error"):
            sys.exit(res["error"])
        _show(res, left=res.get("left"))
    elif a.op == "finish":
        res = _send(out, {"op": "finish", "notes": a.notes, "rating": a.rating, "gave_up": a.gave_up})
        print(f"Saved. Deaths logged: {res.get('deaths')}, stalls logged: {res.get('stalls')}.")


if __name__ == "__main__":
    main()
