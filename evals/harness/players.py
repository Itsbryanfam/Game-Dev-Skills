"""Agent players: the driver every player, replay and load check uses.

A player sees only the screen. It gets no description of the game, no list of
controls and nothing that says which build it is playing; it finds out what to
do from the game, as a person who has just opened it would. It types commands
(the calibration pilot's command language); each one plays at most
COMMAND_CAP_MS of game time on the frozen clock and returns one image. Inputs
are applied exactly as typed: no reaction delay or missed presses, as in the
pilot whose players' scores tracked people's ratings.

A playthrough is split into segments, each played by a fresh agent of the same
model family, so no agent's share outgrows its context. A segment starts by
replaying every earlier command on the frozen clock with the same seed and the
same takeover time, then checks that the screen matches the one the previous
agent left (a grey thumbnail within SIG_TOLERANCE). The log of every command,
with the screen signature after it, is what the next segment, the orchestrator's
replay check and the recordings all replay.
"""

import json
import shlex
import time
from pathlib import Path

COMMAND_CAP_MS = 3000.0
VIEW_WIDTH = 768
SIG_SIZE = (32, 18)
SIG_TOLERANCE = 6.0  # mean absolute grey-level difference of the thumbnails, 0-255
TAP_MS, CLICK_MS = 60.0, 60.0

USAGE = """Commands (each plays at most 3 s of game time; the game is paused between commands):
  hold <keys> <ms>          hold keys down, e.g. hold Right 500, hold Right+Space 300
  tap <key> [<key> ...]     quick presses, one after another, e.g. tap Space, tap Up Up Left
  seq "<keys>:<ms>,wait:<ms>,click:<x>:<y>,..."   a sequence, e.g. seq "Right:300,wait:200,Space:100"
  click <x> <y>             click at screenshot pixel x, y
  mousedown <x> <y> | mouseup <x> <y> | move <x> <y>
  drag <x1> <y1> <x2> <y2> <ms>
  type <text>               type text
  wait <ms>                 let the game run without input
  look                      show the screen again, without playing
Keys: Left Right Up Down (or ArrowLeft ...), Space, Enter, Escape, Shift, Control, Tab, Backspace, letters a-z, digits 0-9."""

KEY_ALIASES = {"space": "Space", " ": "Space", "enter": "Enter", "return": "Enter", "esc": "Escape", "escape": "Escape",
               "left": "ArrowLeft", "right": "ArrowRight", "up": "ArrowUp", "down": "ArrowDown", "arrowleft": "ArrowLeft",
               "arrowright": "ArrowRight", "arrowup": "ArrowUp", "arrowdown": "ArrowDown", "shift": "Shift", "ctrl": "Control",
               "control": "Control", "tab": "Tab", "backspace": "Backspace", "alt": "Alt"}


def norm_key(k):
    k = k.strip()
    if k.lower() in KEY_ALIASES:
        return KEY_ALIASES[k.lower()]
    if len(k) == 1 and k.isalpha():
        return "Key" + k.upper()
    if len(k) == 1 and k.isdigit():
        return "Digit" + k
    return k


def parse_keys(s):
    keys = [norm_key(k) for k in s.replace(" ", "").split("+") if k]
    if not keys:
        raise ValueError("no keys given")
    return keys


def _ms(v):
    try:
        return max(0.0, float(v))
    except ValueError:
        raise ValueError(f"not a number of milliseconds: {v}") from None


def parse_seq(s):
    steps = []
    for part in s.split(","):
        part = part.strip()
        if not part:
            continue
        bits = part.split(":")
        if bits[0].lower() == "wait":
            steps.append(("wait", _ms(bits[1])))
        elif bits[0].lower() == "click":
            steps.append(("click", float(bits[1]), float(bits[2])))
        else:
            steps.append(("hold", parse_keys(bits[0]), _ms(bits[1]) if len(bits) > 1 else 100.0))
    return steps


def parse_command(argv):
    """argv: the command words, e.g. ["hold", "Right", "500"]. Returns
    {"cmd": "act"|"look", "steps": [...], "raw": text}; raises ValueError."""
    if not argv:
        raise ValueError("no command")
    cmd, args = argv[0].lower(), list(argv[1:])
    raw = shlex.join([cmd] + args)
    try:
        if cmd == "look":
            return {"cmd": "look", "steps": [], "raw": raw}
        if cmd == "hold":
            steps = [("hold", parse_keys(args[0]), _ms(args[1]))]
        elif cmd == "tap":
            if not args:
                raise ValueError("tap needs a key")
            steps = [("tap", [norm_key(k) for a in args for k in a.split("+") if k])]
        elif cmd == "seq":
            steps = parse_seq(" ".join(args))
        elif cmd == "wait":
            steps = [("wait", _ms(args[0]))]
        elif cmd in ("click", "mousedown", "mouseup", "move"):
            steps = [(cmd, float(args[0]), float(args[1]))]
        elif cmd == "drag":
            steps = [("drag", float(args[0]), float(args[1]), float(args[2]), float(args[3]), _ms(args[4]))]
        elif cmd == "type":
            if not args:
                raise ValueError("type needs text")
            steps = [("type", " ".join(args))]
        else:
            raise ValueError(f"unknown command {cmd}")
    except IndexError:
        raise ValueError(f"{cmd}: missing arguments") from None
    if not steps:
        raise ValueError(f"{cmd}: nothing to do")
    return {"cmd": "act", "steps": steps, "raw": raw}


def compile_steps(steps, scale=1.0, cap_ms=COMMAND_CAP_MS):
    """Steps -> ([(offset_ms, action)], total_ms). Screenshot pixels are divided
    by scale to give page pixels. Anything past cap_ms is cut, and keys or the
    mouse button still held are released at cap_ms."""
    tl, t = [], 0.0

    def px(v):
        return v / scale

    for st in steps:
        kind = st[0]
        if kind == "hold":
            for k in st[1]:
                tl.append((t, ("down", k)))
            t += st[2]
            for k in st[1]:
                tl.append((t, ("up", k)))
        elif kind == "tap":
            for k in st[1]:
                tl.append((t, ("down", k)))
                tl.append((t + TAP_MS, ("up", k)))
                t += 2 * TAP_MS
        elif kind == "wait":
            t += st[1]
        elif kind == "click":
            tl += [(t, ("move", px(st[1]), px(st[2]))), (t, ("mdown",)), (t + CLICK_MS, ("mup",))]
            t += CLICK_MS + 90
        elif kind == "mousedown":
            tl += [(t, ("move", px(st[1]), px(st[2]))), (t, ("mdown",))]
            t += 50
        elif kind == "mouseup":
            tl += [(t, ("move", px(st[1]), px(st[2]))), (t, ("mup",))]
            t += 50
        elif kind == "move":
            tl.append((t, ("move", px(st[1]), px(st[2]))))
            t += 50
        elif kind == "drag":
            x1, y1, x2, y2, ms = st[1:]
            n = max(4, int(ms // 50))
            tl += [(t, ("move", px(x1), px(y1))), (t, ("mdown",))]
            for i in range(1, n + 1):
                tl.append((t + ms * i / n, ("move", px(x1 + (x2 - x1) * i / n), px(y1 + (y2 - y1) * i / n))))
            tl.append((t + ms, ("mup",)))
            t += ms + 50
        elif kind == "type":
            tl.append((t, ("type", st[1])))
            t += 100
        else:
            raise ValueError(f"unknown step {kind}")
    total = min(t, cap_ms)
    if t <= cap_ms:
        return tl, total
    kept = [(o, a) for o, a in tl if o < cap_ms]
    held, button = set(), False
    for _, a in kept:
        if a[0] == "down":
            held.add(a[1])
        elif a[0] == "up":
            held.discard(a[1])
        elif a[0] == "mdown":
            button = True
        elif a[0] == "mup":
            button = False
    kept += [(cap_ms, ("up", k)) for k in sorted(held)]
    if button:
        kept.append((cap_ms, ("mup",)))
    return kept, total


def marks_for(total_ms):
    """Moments within a command that a player is shown (each second), besides its end.
    Replays draw the same frames, so a game whose look depends on earlier draws
    replays alike."""
    return [m for m in (1000.0, 2000.0) if m < total_ms - 1e-6]


# ---------- screens ----------

def signature(path):
    """A small grey thumbnail of a screenshot, as hex, for checking that a replay
    reached the same screen."""
    from PIL import Image

    with Image.open(path) as im:
        return im.convert("L").resize(SIG_SIZE, Image.BILINEAR).tobytes().hex()


def sig_diff(a, b):
    if not a or not b or len(a) != len(b):
        return 255.0
    x, y = bytes.fromhex(a), bytes.fromhex(b)
    return sum(abs(p - q) for p, q in zip(x, y)) / len(x)


def _view(src, dst, width):
    from PIL import Image

    with Image.open(src) as im:
        im = im.convert("RGB")
        if im.width > width:
            im = im.resize((width, round(im.height * width / im.width)), Image.BILINEAR)
        im.save(dst, quality=75)
    return str(dst)


def _grid(cells, dst, cell_w=480, cols=2):
    """Labelled frames side by side: [(label, path)]."""
    from PIL import Image, ImageDraw

    ims = []
    for label, p in cells:
        with Image.open(p) as im:
            im = im.convert("RGB")
            ims.append((label, im.resize((cell_w, round(im.height * cell_w / im.width)), Image.BILINEAR)))
    cols = min(cols, len(ims))
    rows = (len(ims) + cols - 1) // cols
    h, cap, gap = ims[0][1].height, 18, 4
    sheet = Image.new("RGB", (cols * cell_w + (cols - 1) * gap, rows * (h + cap) + (rows - 1) * gap), (25, 25, 25))
    d = ImageDraw.Draw(sheet)
    for i, (label, im) in enumerate(ims):
        x, y = (i % cols) * (cell_w + gap), (i // cols) * (h + cap + gap)
        d.text((x + 4, y + 3), label, fill=(235, 235, 235))
        sheet.paste(im, (x, y + cap))
    sheet.save(dst, quality=75)
    return str(dst)


def _event_text(events):
    happened = []
    for e in events:
        v = e.get("v")
        if happened and happened[-1][0] == e["e"]:
            happened[-1][2] = v
            happened[-1][3] += 1
        else:
            happened.append([e["e"], v, v, 1])
    return [f"{n} {a} to {b}" if a is not None and k > 1 else (f"{n} {a}" if a is not None else (n if k == 1 else f"{n} x{k}"))
            for n, a, b, k in happened[-8:]]


class Session:
    """One segment of a playthrough on a stepper (harness/stepper.py)."""

    def __init__(self, stepper, out_dir, view_width=VIEW_WIDTH, cap_ms=COMMAND_CAP_MS):
        self.s = stepper
        self.dir = Path(out_dir)
        (self.dir / "shots").mkdir(parents=True, exist_ok=True)
        self.view_width = view_width
        self.cap_ms = cap_ms
        self.scale = min(1.0, view_width / float(stepper.viewport[0]))
        self.log = []          # this segment's commands
        self.t = 0.0           # game ms since the takeover
        self.restore = None
        self.wall0 = time.time()

    def _shot_name(self, tag):
        return self.dir / "shots" / f"{len(self.log) + 1:04d}-{tag}.jpg"

    def open(self, history=None, expect_sig=None, previously=6):
        """Start the game, replay the earlier segments' commands, and check the
        screen against the signature the previous agent left."""
        obs = self.s.start()
        self.t = obs.get("t") or 0.0
        shots = []
        history = list(history or [])
        if history:
            marks = {round(i * (len(history) - 1) / max(1, previously - 1)) for i in range(previously)} if previously else set()
            for i, raw in enumerate(history):
                cmd = parse_command(shlex.split(raw))
                if cmd["cmd"] != "act":
                    continue
                tl, total = compile_steps(cmd["steps"], self.scale, self.cap_ms)
                obs = self.s.step(tl, total, draw_at=marks_for(total))
                self.t += total
                if i in marks and obs.get("shot"):
                    shots.append((self.t, obs["shot"]))
            sig = signature(obs["shot"])
            diff = sig_diff(sig, expect_sig) if expect_sig else None
            self.restore = {"commands": len(history), "game_ms": round(self.t, 1), "diff": None if diff is None else round(diff, 2),
                            "matched": diff is None or diff <= SIG_TOLERANCE}
        view = _view(obs["shot"], self._shot_name("open"), self.view_width)
        sheet = _grid([(f"{t / 1000:.0f} s", p) for t, p in shots], self.dir / "previously.jpg", 320, 3) if shots else None
        return {"t_s": round(self.t / 1000, 1), "screen": view, "previously": sheet, "restore": self.restore,
                "errors": obs.get("errors", [])[-3:], "load": dict(self.s.info)}

    def run(self, argv):
        cmd = parse_command(argv)
        if cmd["cmd"] == "look":
            shot = self.s.screenshot()
            return {"t_s": round(self.t / 1000, 1), "screen": _view(shot, self._shot_name("look"), self.view_width), "look": True}
        tl, total = compile_steps(cmd["steps"], self.scale, self.cap_ms)
        marks = marks_for(total)
        t0 = self.t
        obs = self.s.step(tl, total, shots_at=marks)
        self.t += total
        final = obs["shot"]
        if obs.get("shots"):
            cells = [(f"+{off / 1000:.1f} s", p) for off, p in obs["shots"]] + [(f"+{total / 1000:.1f} s (now)", final)]
            view = _grid(cells, self._shot_name("cmd"))
        else:
            view = _view(final, self._shot_name("cmd"), self.view_width)
        rec = {"n": len(self.log) + 1, "raw": cmd["raw"], "t0": round(t0, 1), "t1": round(self.t, 1), "sig": signature(final),
               "events": _event_text(obs.get("events", [])), "errors": obs.get("errors", [])[:3]}
        self.log.append(rec)
        with open(self.dir / "commands.jsonl", "a") as f:
            f.write(json.dumps(rec) + "\n")
        return {"t_s": round(self.t / 1000, 1), "screen": view, "happened": rec["events"], "errors": rec["errors"],
                "frames": len(obs.get("shots") or []) + 1}

    def final_signature(self):
        if self.log:
            return self.log[-1]["sig"]
        return None

    def close(self):
        try:
            self.s.close()
        except Exception:
            pass


def replay(build, seed, viewport, takeover_ms, commands, work_dir, every_ms=None, view_width=VIEW_WIDTH):
    """Replays a playthrough's commands on the same clock and seed. Returns the
    screen signature after every command, and with every_ms a frame at that
    interval of game time (for recordings)."""
    from .stepper import open_stepper

    s = open_stepper(build, Path(work_dir) / "raw", seed, viewport=viewport, takeover_ms=takeover_ms)
    scale = min(1.0, view_width / float(s.viewport[0]))
    out = {"sigs": [], "frames": [], "errors": [], "takeover": None}
    try:
        obs = s.start()
        out["takeover"] = dict(s.info)
        t = 0.0
        if every_ms:
            out["frames"].append((0.0, obs["shot"], ""))
        for raw in commands:
            cmd = parse_command(shlex.split(raw))
            if cmd["cmd"] != "act":
                continue
            tl, total = compile_steps(cmd["steps"], scale)
            marks = [m for m in _marks(t, total, every_ms)] if every_ms else []
            obs = s.step(tl, total, shots_at=[m - t for m in marks], draw_at=marks_for(total))
            for (off, p) in obs.get("shots") or []:
                out["frames"].append((t + off, p, raw))
            t += total
            out["sigs"].append(signature(obs["shot"]))
            if every_ms:
                out["frames"].append((t, obs["shot"], raw))
            out["errors"] += obs.get("errors", [])[:2]
        out["game_ms"] = round(t, 1)
    finally:
        s.close()
    return out


def _marks(t, total, every):
    k = int(t // every) + 1
    while k * every < t + total - 1e-6:
        yield k * every
        k += 1
