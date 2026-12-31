"""Virtual-time stepping for agent players.

A stepper runs a build so that game time advances only when asked:

    s = open_stepper("browser", build_dir, brief, seed, work_dir)
    obs = s.start()                         # first observation (title screen)
    obs = s.step([(0, "Enter", True), (80, "Enter", False)], advance_ms=500)
    s.close()

Inputs are real key events in the engine's own input pipeline, scheduled at
offsets (ms) inside the step. Each observation has the virtual time, a
screenshot, the player position, and the telemetry events since the last one.
Slow agents therefore play real-time games at full speed: nothing moves while
they think.
"""

import json
import shutil
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import buildref
from .adapters.browser import PROBE_JS, StaticServer, find_chrome
from .adapters.godot import GODOT, PROBE_DIR, find_project_root


def _tel(raw):
    try:
        d = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return None
    if not isinstance(d, dict):
        return None
    name = d.get("e", d.get("event", d.get("type")))
    if name is None:
        return None
    payload = {k: v for k, v in d.items() if k not in ("e", "t")}
    if "t" in d:
        payload["game_t"] = d["t"]
    return {**payload, "e": str(name)}


OBSERVE_JS = (
    "(c) => { const h = window.__harness; if (!h) return null; return {t: h.advance(0), tel: h.tel.slice(c.tel), "
    "pos: h.pos.slice(-1), nt: h.tel.length, np: h.pos.length, errors: h.errors.slice(c.errors), ne: h.errors.length}; }"
)


class BrowserStepper:
    """Plays a local build (served from 127.0.0.1, other hosts blocked) or a web
    page by URL (network allowed). The probe runs in every frame, so a game
    inside an iframe is on virtual time too."""

    def __init__(self, build, brief, seed, work_dir, shot_width=480):
        self.ref = build if isinstance(build, dict) and "kind" in build else buildref.resolve(build)
        self.brief = brief
        self.seed = seed
        self.work = Path(work_dir).resolve()
        self.work.mkdir(parents=True, exist_ok=True)
        self.shot_width = shot_width
        self.n = 0
        self.cursors = {}
        self._server = None

    def start(self):
        from playwright.sync_api import sync_playwright

        self._pw = sync_playwright().start()
        args = dict(headless=True, args=["--disable-gpu-compositing", "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--mute-audio"])
        chrome = find_chrome()
        if chrome:
            args["executable_path"] = chrome
        self._browser = self._pw.chromium.launch(**args)
        w, h = self.ref.get("viewport") or self.brief.viewport
        self._ctx = self._browser.new_context(viewport={"width": w, "height": h})
        self._ctx.add_init_script(f"window.__HARNESS_VIRTUAL = true; window.__HARNESS_SEED = {int(self.seed) % 4294967296};")
        self._ctx.add_init_script(PROBE_JS)
        self.page = self._ctx.new_page()
        if self.ref["kind"] == "url":
            url = self.ref["url"]
        else:
            self._server = StaticServer(Path(self.ref["path"])).__enter__()
            self.page.route("**/*", lambda r: r.continue_() if "127.0.0.1" in r.request.url or r.request.url.startswith("data:") else r.abort())
            url = self._server.url + "/index.html"
        self.page.goto(url, wait_until="load", timeout=60000)
        self._advance(500)
        if self.ref.get("click"):
            self.page.mouse.click(*self.ref["click"])
            self._advance(100)
        return self._observe()

    def _advance(self, ms):
        for f in self.page.frames:
            try:
                f.evaluate(f"window.__harness && window.__harness.advance({ms})")
            except Exception:
                pass

    def step(self, inputs, advance_ms):
        t = 0.0
        for off, code, down in sorted(inputs, key=lambda i: i[0]):
            off = max(0.0, min(float(off), advance_ms))
            if off > t:
                self._advance(off - t)
                t = off
            if code == "Click":
                self.page.mouse.click(*down)
            elif down:
                self.page.keyboard.down(code)
            else:
                self.page.keyboard.up(code)
        if advance_ms > t:
            self._advance(advance_ms - t)
        return self._observe()

    def _observe(self):
        self.n += 1
        t, pos, tel, errors = None, None, [], []
        for f in self.page.frames:
            key = id(f)
            try:
                H = f.evaluate(OBSERVE_JS, self.cursors.get(key, {"tel": 0, "pos": 0, "errors": 0}))
            except Exception:
                continue
            if H is None:
                continue
            self.cursors[key] = {"tel": H["nt"], "pos": H["np"], "errors": H["ne"]}
            if t is None or f == self.page.main_frame:
                t = H["t"]
            if H["pos"]:
                pos = H["pos"][-1]
            tel += H["tel"]
            errors += H["errors"]
        shot = self.work / f"step-{self.n:03d}.jpg"
        self.page.screenshot(path=str(shot), type="jpeg", quality=70, scale="css")
        _shrink(shot, self.shot_width)
        return {
            "t": round(t, 1) if t is not None else None,
            "shot": str(shot),
            "player": {"x": pos[1], "y": pos[2]} if pos else None,
            "events": [{**e, "t_ms": round(tt, 1)} for tt, e in ((tt, _tel(raw)) for tt, raw in tel) if e],
            "errors": [msg for _, msg in errors],
        }

    def close(self):
        server_exit = (lambda: self._server.__exit__(None, None, None)) if self._server else (lambda: None)
        for fn in (lambda: self._ctx.close(), lambda: self._browser.close(), lambda: self._pw.stop(), server_exit):
            try:
                fn()
            except Exception:
                pass


class GodotStepper:
    fps = 30
    start_frame = 20

    def __init__(self, build_dir, brief, seed, work_dir, shot_width=480):
        self.build_dir = Path(build_dir).resolve()
        self.brief = brief
        self.seed = seed
        self.work = Path(work_dir).resolve()
        self.work.mkdir(parents=True, exist_ok=True)
        self.shot_width = shot_width
        self.n = 0
        self.lines = []
        self.frame_seen = -1
        self.tel_cursor = 0

    def start(self):
        import tempfile

        root = find_project_root(self.build_dir)
        # A local copy: the record folder may be on a network file system that
        # refuses copied metadata, and importing there would be slow.
        proj = Path(tempfile.mkdtemp(prefix="playkit-godot-")) / "project"
        shutil.copytree(root, proj, ignore=shutil.ignore_patterns(".godot"), copy_function=shutil.copyfile)
        (proj / "__harness__").mkdir(exist_ok=True)
        shutil.copy(PROBE_DIR / "harness_probe.gd", proj / "__harness__" / "harness_probe.gd")
        ov = proj / "override.cfg"
        text = ov.read_text() if ov.exists() else ""
        entry = 'HarnessProbe="*res://__harness__/harness_probe.gd"'
        text = text.replace("[autoload]", "[autoload]\n\n" + entry, 1) if "[autoload]" in text else (text.rstrip() + "\n\n[autoload]\n\n" + entry + "\n")
        ov.write_text(text)
        # Import before the plan and socket exist: the import pass can load the
        # probe too, and it must not connect.
        subprocess.run([GODOT, "--headless", "--path", str(proj), "--import"], capture_output=True, timeout=300)
        srv = socket.socket()
        srv.bind(("127.0.0.1", 0))
        srv.listen(4)
        port = srv.getsockname()[1]
        first = self.work / "step-001.jpg"
        plan = {"events": [], "duration_ms": 1e12, "fps": self.fps, "start_frame": self.start_frame,
                "seed": int(self.seed) % 2147483647, "interactive": True, "port": port, "first_shot": str(first)}
        (proj / "__harness__" / "plan.json").write_text(json.dumps(plan))
        self.proc = subprocess.Popen(
            ["xvfb-run", "-a", "-s", "-screen 0 1920x1080x24", GODOT, "--path", str(proj),
             "--rendering-method", "gl_compatibility", "--rendering-driver", "opengl3", "--audio-driver", "Dummy",
             "--fixed-fps", str(self.fps)],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
        )
        threading.Thread(target=self._read, daemon=True).start()
        srv.settimeout(120)
        first = None
        while first is None:
            self.conn, _ = srv.accept()
            self.rfile = self.conn.makefile("r", errors="replace")
            first = self._read_json()
            if first is None:
                self.conn.close()
        srv.close()
        return self._observe(first)

    def _read_json(self):
        """Next JSON line from the probe; anything else is logged and skipped."""
        for _ in range(50):
            line = self.rfile.readline()
            if not line:
                return None
            if not line.strip():
                continue
            try:
                return json.loads(line)
            except json.JSONDecodeError:
                print(f"stepper: skipped a non-JSON line from the probe: {line[:200]!r}", file=sys.stderr)
        return None

    def _read(self):
        for line in self.proc.stdout:
            line = line.rstrip("\n")
            if line.startswith("HARNESS "):
                try:
                    self.frame_seen = int(json.loads(line[8:])["f"])
                except Exception:
                    pass
            self.lines.append((self.frame_seen, line))

    def step(self, inputs, advance_ms):
        frames = max(1, round(advance_ms * self.fps / 1000))
        ins = [[min(frames - 1, max(0, round(off * self.fps / 1000))), code, bool(down)] for off, code, down in inputs]
        self.n += 1
        cmd = {"frames": frames, "inputs": ins, "shot": str(self.work / f"step-{self.n + 1:03d}.jpg")}
        self.conn.sendall((json.dumps(cmd) + "\n").encode())
        reply = self._read_json()
        if reply is None:
            return {"t": None, "shot": None, "player": None, "events": [], "errors": ["game exited"], "ended": True}
        return self._observe(reply)

    def _observe(self, obs):
        target = int(obs["f"]) - 1
        deadline = time.time() + 2
        while self.frame_seen < target and time.time() < deadline:
            time.sleep(0.005)
        new = self.lines[self.tel_cursor:]
        self.tel_cursor = len(self.lines)
        events = [{**e, "t_ms": round((f - self.start_frame) * 1000.0 / self.fps, 1)}
                  for f, e in ((f, _tel(l[10:])) for f, l in new if l.startswith("TELEMETRY ")) if e]
        errors = [l for _, l in new if l.startswith(("SCRIPT ERROR", "ERROR:", "USER ERROR"))]
        shot = obs.get("shot") or None
        if shot:
            _shrink(Path(shot), self.shot_width)
        return {
            "t": round((int(obs["f"]) - self.start_frame) * 1000.0 / self.fps, 1),
            "shot": shot,
            "player": {"x": obs["x"], "y": obs["y"]} if "x" in obs else None,
            "events": events,
            "errors": errors,
        }

    def close(self):
        try:
            self.conn.sendall(b'{"quit": true}\n')
        except Exception:
            pass
        try:
            self.proc.wait(timeout=10)
        except Exception:
            self.proc.kill()


def _shrink(path: Path, width):
    from PIL import Image

    try:
        with Image.open(path) as im:
            if im.width > width:
                im = im.convert("RGB").resize((width, round(im.height * width / im.width)), Image.BILINEAR)
                im.save(path, quality=72)
    except Exception:
        pass


def open_stepper(engine, build, brief, seed, work_dir):
    """build: a folder, a URL, or a fetch spec (see buildref)."""
    ref = buildref.resolve(build)
    if ref["kind"] == "url" or engine in ("browser", "web"):
        return BrowserStepper(ref, brief, seed, work_dir)
    if engine == "godot":
        return GodotStepper(ref["path"], brief, seed, work_dir)
    raise SystemExit(f"no stepper for engine {engine}")
