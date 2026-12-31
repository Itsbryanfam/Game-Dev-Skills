"""Virtual-time stepping: the one driver behind agent play, replays and the load check.

    s = BrowserStepper(build, work_dir, seed)
    obs = s.start()                                  # loads on the real clock, then takes over
    obs = s.step([(0, ("down", "Enter")), (60, ("up", "Enter"))], 500)
    s.close()

The page loads on the real clock: its timers, frames, Date and performance
timing are real until the network is idle and the page has settled. The
harness then takes over the clock at a fixed time (TAKEOVER_QUANTUM_MS grid,
or the time a replayed session recorded), reseeds Math.random, and from then
on the game advances one frame at a time, only while a command runs. Inputs are
real keyboard and mouse events, dispatched between frames. Network requests
still in flight after a frame finish before the next one, as if the network
were instant, so a replay sees each response at the same game time.

Every build is played in a browser, Godot builds as web exports
(harness/webexport.py), so calibration games and harness builds share this
driver exactly. The driver has its own probe (player_probe.js), server and
browser lookup, apart from the stage-1 adapter's: a calibration holds only for
the driver it was measured on, and the set-up id covers these files.
"""

import functools
import http.server
import json
import os
import signal
import threading
import time
from pathlib import Path

from . import buildref

PROBE_JS = (Path(__file__).parent / "player_probe.js").read_text()
CHROME_CANDIDATES = [
    os.environ.get("HARNESS_CHROME", ""),
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
]


def find_chrome():
    for c in CHROME_CANDIDATES:
        if c and Path(c).exists():
            return c
    return None


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        # Allows Godot web exports (SharedArrayBuffer) to run from the same server.
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class StaticServer:
    def __init__(self, root):
        handler = functools.partial(_QuietHandler, directory=str(root))
        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    @property
    def url(self):
        return f"http://127.0.0.1:{self.port}"

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.httpd.shutdown()
        self.httpd.server_close()

FRAME_MS = 1000.0 / 60
TAKEOVER_QUANTUM_MS = 5000.0
TAKEOVER_LEAD_MS = 250.0     # take over this long before the fixed time, so the clock only ever steps forward
NETWORK_IDLE_TIMEOUT_MS = 15000
SETTLE_MS = 1000
REQUEST_GIVE_UP_MS = 15000   # a request open this long (a stream, a beacon) no longer holds frames
STALL_S = 60.0               # a single frame running this long means the game can't run with its clock paused
EPOCH_MS = 1767225600000     # 2026-01-01T00:00:00Z: the calendar date every session sees
CHROME_ARGS = ["--disable-gpu-compositing", "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--mute-audio",
               "--autoplay-policy=no-user-gesture-required"]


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
    "(c) => { const h = window.__harness; if (!h) return null; return {t: h.now ? h.now() : null, tel: h.tel.slice(c.tel), "
    "pos: h.pos.slice(-1), nt: h.tel.length, np: h.pos.length, errors: h.errors.slice(c.errors), ne: h.errors.length, "
    "api: h.api.slice(c.api), na: h.api.length}; }"
)


class Stalled(RuntimeError):
    """The game stopped responding while its clock was paused (seen with
    engines whose worker threads keep real time)."""


def _renderers(browser_pid):
    """Renderer processes under one Chrome instance, from /proc."""
    kids, out = {}, []
    for d in os.listdir("/proc"):
        if not d.isdigit():
            continue
        try:
            with open(f"/proc/{d}/stat") as f:
                ppid = int(f.read().rsplit(")", 1)[1].split()[1])
            kids.setdefault(ppid, []).append(int(d))
        except (OSError, ValueError, IndexError):
            pass
    todo = [browser_pid]
    while todo:
        p = todo.pop()
        for c in kids.get(p, []):
            todo.append(c)
            try:
                with open(f"/proc/{c}/cmdline", "rb") as f:
                    if b"--type=renderer" in f.read():
                        out.append(c)
            except OSError:
                pass
    return out


class _Watchdog:
    """Kills the page's renderer when one call into the page runs past STALL_S;
    the blocked call then fails instead of waiting for ever."""

    def __init__(self, browser_pid):
        self.pid, self.since, self.fired = browser_pid, None, False
        self._stop = threading.Event()
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        while not self._stop.wait(1.0):
            s = self.since
            if s is not None and time.monotonic() - s > STALL_S and self.pid:
                self.fired = True
                for r in _renderers(self.pid):
                    try:
                        os.kill(r, signal.SIGKILL)
                    except OSError:
                        pass
                self.since = None

    def stop(self):
        self._stop.set()


def takeover_time(real_ms):
    """The fixed game time a session's clock takes over at: two grid steps past
    the moment the page settled, so a replay that loads a little slower still
    reaches it before the takeover."""
    return TAKEOVER_QUANTUM_MS * (int(real_ms // TAKEOVER_QUANTUM_MS) + 2)


class BrowserStepper:
    """Plays a local build (served from 127.0.0.1, other hosts blocked) or a web
    page by URL (network allowed) on virtual time."""

    def __init__(self, build, work_dir, seed, viewport=None, takeover_ms=None):
        self.ref = build if isinstance(build, dict) and "kind" in build else buildref.resolve(build)
        self.seed = int(seed) % 4294967296
        self.work = Path(work_dir).resolve()
        self.work.mkdir(parents=True, exist_ok=True)
        self.viewport = tuple(viewport or self.ref.get("viewport") or (960, 540))
        self.wanted_takeover = takeover_ms
        self.info = {}
        self.cursors = {}
        self._server = None
        self._inflight = {}
        self.n = 0

    # ---------- start ----------
    def start(self):
        from playwright.sync_api import sync_playwright

        self._pw = sync_playwright().start()
        args = dict(headless=True, args=CHROME_ARGS)
        chrome = find_chrome()
        if chrome:
            args["executable_path"] = chrome
        self._browser = self._pw.chromium.launch(**args)
        try:
            procs = self._browser.new_browser_cdp_session().send("SystemInfo.getProcessInfo")["processInfo"]
            pid = next((p["id"] for p in procs if p.get("type") == "browser"), None)
        except Exception:
            pid = None
        self._dog = _Watchdog(pid)
        w, h = self.viewport
        self._ctx = self._browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1)
        self._ctx.add_init_script(f"window.__HARNESS_VIRTUAL = true; window.__HARNESS_SEED = {self.seed}; window.__HARNESS_EPOCH = {EPOCH_MS};")
        self._ctx.add_init_script(PROBE_JS)
        self.page = self._ctx.new_page()
        self.page_errors = []
        self.page.on("pageerror", lambda e: self.page_errors.append(str(e)[:300]))
        self.page.on("console", lambda m: self.page_errors.append(("console: " + m.text)[:300]) if m.type == "error" else None)
        self.page.on("request", self._req_start)
        self.page.on("requestfinished", self._req_end)
        self.page.on("requestfailed", self._req_end)
        if self.ref["kind"] == "url":
            url = self.ref["url"]
        else:
            self._server = StaticServer(Path(self.ref["path"])).__enter__()
            self.page.route("**/*", lambda r: r.continue_() if r.request.url.startswith((self._server.url, "data:", "blob:")) else r.abort())
            url = self._server.url + "/" + self.ref.get("entry", "index.html")
        t0 = time.monotonic()
        load_ok, load_error = True, None
        try:
            self.page.goto(url, wait_until="load", timeout=60000)
        except Exception as e:
            load_ok, load_error = False, str(e)[:300]
        try:
            self.page.wait_for_load_state("networkidle", timeout=NETWORK_IDLE_TIMEOUT_MS)
            idle = True
        except Exception:
            idle = False
        self.page.wait_for_timeout(SETTLE_MS)
        self.info.update({"load_ok": load_ok, "load_error": load_error, "network_idle": idle,
                          "load_s": round(time.monotonic() - t0, 2), "chrome": self._browser.version,
                          "viewport": list(self.viewport)})
        self._take_over()
        if self.ref.get("click"):
            x, y = self.ref["click"]
            self.step([(0, ("move", x, y)), (0, ("mdown",)), (50, ("mup",))], 100)
        return self.observe()

    def _req_start(self, req):
        if not req.url.startswith(("data:", "blob:")):
            self._inflight[id(req)] = time.monotonic()

    def _req_end(self, req):
        self._inflight.pop(id(req), None)

    def _guarded(self, fn):
        """A call into the page, timed by the watchdog."""
        self._dog.since = time.monotonic()
        try:
            return fn()
        except Exception as e:
            if self._dog.fired:
                raise Stalled(f"the game stopped responding: one frame ran for more than {STALL_S:.0f} s with its clock paused") from e
            raise
        finally:
            self._dog.since = None

    def _docs(self):
        out = []
        for f in self.page.frames:
            try:
                if self._guarded(lambda: f.evaluate("() => !!(window.__harness && window.__harness.virtual)")):
                    out.append(f)
            except Stalled:
                raise
            except Exception:
                pass
        return out

    def _take_over(self):
        """Hand the clock over at a fixed game time: the session's recorded
        time on a replay, otherwise the next grid point. The page keeps running
        on the real clock until then."""
        main = self.page.main_frame
        try:
            real = main.evaluate("() => window.__harness.realNow()")
            origin_main = main.evaluate("() => performance.timeOrigin")
        except Exception as e:
            self.info.update({"takeover_ms": None, "takeover_error": str(e)[:200]})
            self.docs = []
            return
        target = float(self.wanted_takeover) if self.wanted_takeover is not None else takeover_time(real)
        if real < target - TAKEOVER_LEAD_MS:
            self.page.wait_for_timeout(target - TAKEOVER_LEAD_MS - real)
        self.docs = self._docs()
        got = None
        for f in self.docs:
            try:
                shift = 0.0 if f == main else f.evaluate("() => performance.timeOrigin") - origin_main
                o = self._guarded(lambda: f.evaluate("([o, s]) => window.__harness.takeover(o, s)", [target - shift, self.seed]))
                if f == main:
                    got = o
            except Stalled:
                raise
            except Exception:
                pass
        # A page that loaded slower than the session it replays takes over late,
        # at a time of its own; its replay is then unlikely to match.
        self.info.update({"takeover_ms": got if got is not None else target, "takeover_late": got is not None and got != target,
                          "real_at_takeover_ms": round(real, 1)})
        self.cursors = {}

    # ---------- stepping ----------
    def _frame(self, draw=True):
        new = [f for f in self.page.frames if f not in self.docs]
        if new:
            for f in new:
                try:
                    if self._guarded(lambda: f.evaluate("() => !!(window.__harness && window.__harness.virtual && !window.__harness.takenOver())")):
                        self._guarded(lambda: f.evaluate("() => window.__harness.takeover()"))
                        self.docs.append(f)
                except Stalled:
                    raise
                except Exception:
                    pass
        for f in list(self.docs):
            try:
                self._guarded(lambda: f.evaluate("(d) => window.__harness.frame(undefined, d)", draw))
            except Stalled:
                raise
            except Exception:
                self.docs.remove(f)
        self._settle_network()

    def _settle_network(self):
        if not self._inflight:
            return
        t0 = time.monotonic()
        while self._inflight:
            now = time.monotonic()
            if all((now - s) * 1000 > REQUEST_GIVE_UP_MS for s in self._inflight.values()):
                return
            if (now - t0) * 1000 > REQUEST_GIVE_UP_MS:
                return
            self.page.wait_for_timeout(5)

    def _do(self, action):
        kind = action[0]
        kb, mouse = self.page.keyboard, self.page.mouse
        calls = {"down": lambda: kb.down(action[1]), "up": lambda: kb.up(action[1]), "move": lambda: mouse.move(action[1], action[2]),
                 "mdown": lambda: mouse.down(), "mup": lambda: mouse.up(), "type": lambda: kb.type(action[1])}
        if kind not in calls:
            raise ValueError(f"unknown action {kind}")
        self._guarded(calls[kind])

    def step(self, timeline, total_ms, shots_at=(), draw_at=()):
        """timeline: [(offset_ms, action)], actions applied between frames at
        their offset rounded down to a frame. Returns the observation at the end;
        shots_at lists offsets for extra screenshots within the step. WebGL
        draws only on the last frame and the frames ending at shots_at or
        draw_at (a replay passes the marks its session took screenshots at)."""
        frames = max(0, round(total_ms / FRAME_MS))
        todo = sorted(timeline, key=lambda x: x[0])
        shots, want = [], sorted(shots_at)
        marks = sorted(set(shots_at) | set(draw_at))
        i = 0
        for k in range(frames):
            t = k * FRAME_MS
            while i < len(todo) and todo[i][0] <= t + 1e-6:
                self._do(todo[i][1])
                i += 1
            end = (k + 1) * FRAME_MS
            draw = k == frames - 1
            while marks and end >= marks[0] - 1e-6:
                marks.pop(0)
                draw = True
            self._frame(draw)
            if want and end >= want[0] - 1e-6:
                want.pop(0)
                shots.append((end, self.screenshot()))
        while i < len(todo):
            self._do(todo[i][1])
            i += 1
        obs = self.observe()
        obs["shots"] = shots
        return obs

    # ---------- observing ----------
    def screenshot(self, name=None):
        self.n += 1
        path = self.work / (name or f"shot-{self.n:05d}.jpg")
        self._guarded(lambda: self.page.screenshot(path=str(path), type="jpeg", quality=80, scale="css", timeout=int(STALL_S * 1000)))
        return str(path)

    def observe(self, shot=True):
        t, pos, tel, errors, api = None, None, [], [], []
        for f in self.page.frames:
            key = id(f)
            try:
                H = self._guarded(lambda: f.evaluate(OBSERVE_JS, self.cursors.get(key, {"tel": 0, "pos": 0, "errors": 0, "api": 0})))
            except Stalled:
                raise
            except Exception:
                continue
            if H is None:
                continue
            self.cursors[key] = {"tel": H["nt"], "pos": H["np"], "errors": H["ne"], "api": H["na"]}
            if t is None or f == self.page.main_frame:
                t = H["t"]
            if H["pos"]:
                pos = H["pos"][-1]
            tel += H["tel"]
            errors += H["errors"]
            api += H["api"]
        errors = [msg for _, msg in errors] + self.page_errors
        self.page_errors = []
        game_t = None if t is None or self.info.get("takeover_ms") is None else round(t - self.info["takeover_ms"], 1)
        return {
            "t": game_t,
            "shot": self.screenshot() if shot else None,
            "player": {"x": pos[1], "y": pos[2]} if pos else None,
            "events": [{**e, "t_ms": round(tt - (self.info.get("takeover_ms") or 0), 1)} for tt, e in ((tt, _tel(raw)) for tt, raw in tel) if e],
            "errors": errors,
            "api": [{"t_ms": round(a[0] - (self.info.get("takeover_ms") or 0), 1), "name": a[1], "detail": a[2]} for a in api],
        }

    def page_text(self, limit=600):
        try:
            return (self.page.evaluate("() => document.body ? document.body.innerText : ''") or "")[:limit]
        except Exception:
            return ""

    def close(self):
        server_exit = (lambda: self._server.__exit__(None, None, None)) if self._server else (lambda: None)
        dog = getattr(self, "_dog", None)
        for fn in (lambda: dog and dog.stop(), lambda: self._ctx.close(), lambda: self._browser.close(), lambda: self._pw.stop(), server_exit):
            try:
                fn()
            except Exception:
                pass


def open_stepper(build, work_dir, seed, viewport=None, takeover_ms=None):
    """build: a folder, a URL, or a fetch spec (see buildref), optionally with
    "viewport": [w, h] and "click": [x, y] (a click right after the takeover
    that gives a game inside a page the keyboard). Godot builds are played as
    web exports (harness/webexport.py)."""
    ref = buildref.resolve(build)
    if isinstance(build, dict):
        viewport = viewport or build.get("viewport")
        if build.get("click"):
            ref["click"] = build["click"]
        if build.get("entry") and ref["kind"] == "local":
            ref["entry"] = build["entry"]
    return BrowserStepper(ref, work_dir, seed, viewport=viewport, takeover_ms=takeover_ms)
