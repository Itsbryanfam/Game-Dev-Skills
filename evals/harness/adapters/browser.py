"""Browser adapter: static server + headless Chrome via Playwright.

Input is dispatched with Playwright's keyboard (real DOM key events). Frames come
from the Chrome DevTools screencast, timestamped by the browser. The injected
probe (browser_probe.js) records frame timing, the game's frame cost, key events,
player position (window.getPlayer) and TELEMETRY console lines.
"""

import base64
import functools
import http.server
import os
import shutil
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

from ..util import append_jsonl, write_json
from .base import Adapter, events_text

PROBE_JS = (Path(__file__).parent / "browser_probe.js").read_text()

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


class BrowserAdapter(Adapter):
    name = "browser"

    def hooks_text(self, brief) -> str:
        w, h = brief.viewport
        return f"""## Telemetry hooks (required)

Our replay and analytics tools read these hooks. Players never see them, and they must not change how the game plays.

1. The game is a web page: `index.html` at the top of the folder. Everything loads from files in the folder: no CDNs or other network requests. Plain JavaScript or TypeScript compiled to JavaScript; if you use a build step, put the built files in the folder.
2. The game fits a {w}x{h} browser window and listens for keys on `window` or `document`.
3. Define `window.getPlayer = () => ({{ x, y }})`, returning the player's current position in pixels.
4. Log each of these events with `console.log("TELEMETRY " + JSON.stringify({{ e: "<name>", ...fields }}))`:
{events_text(brief)}"""

    def validate_build(self, build_dir: Path):
        if not (Path(build_dir) / "index.html").exists():
            return False, "index.html missing at build root"
        return True, "ok"

    def play(self, build_dir: Path, brief, compiled_plan: dict, out_dir: Path, seed: int | None = None, settle_ms=1200) -> dict:
        from playwright.sync_api import sync_playwright

        out_dir = Path(out_dir).resolve()
        build_dir = Path(build_dir).resolve()
        frames_dir = out_dir / "frames"
        if out_dir.exists():
            shutil.rmtree(out_dir)
        frames_dir.mkdir(parents=True)
        w, h = brief.viewport
        chrome = find_chrome()
        summary = {"adapter": self.name, "viewport": [w, h], "settle_ms": settle_ms, "seed": seed}
        ok, msg = self.validate_build(build_dir)
        if not ok:
            summary.update({"launch_ok": False, "launch_error": msg})
            write_json(out_dir / "play.json", summary)
            return summary

        console_lines, page_errors, blocked = [], [], []
        shots = []
        with StaticServer(build_dir) as server, sync_playwright() as p:
            launch_args = dict(
                headless=True,
                args=[
                    # Software compositing: about a tenth of the CPU of composing
                    # through SwiftShader, with identical frames; WebGL still
                    # renders through SwiftShader.
                    "--disable-gpu-compositing",
                    "--enable-unsafe-swiftshader",
                    "--use-angle=swiftshader",
                    "--autoplay-policy=no-user-gesture-required",
                    "--mute-audio",
                ],
            )
            if chrome:
                launch_args["executable_path"] = chrome
            browser = p.chromium.launch(**launch_args)
            ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1)
            if seed is not None:
                ctx.add_init_script(f"window.__HARNESS_SEED = {int(seed) % 4294967296};")
            ctx.add_init_script(PROBE_JS)
            page = ctx.new_page()

            def on_route(route):
                host = urlparse(route.request.url).hostname
                if host in ("127.0.0.1", "localhost") or route.request.url.startswith("data:"):
                    route.continue_()
                else:
                    blocked.append(route.request.url)
                    route.abort()

            page.route("**/*", on_route)
            page.on("console", lambda m: console_lines.append([time.time(), m.type, m.text[:500]]))
            page.on("pageerror", lambda e: page_errors.append([time.time(), str(e)[:500]]))
            cdp = ctx.new_cdp_session(page)

            def on_frame(params):
                shots.append((params["metadata"]["timestamp"], params["data"]))
                try:
                    cdp.send("Page.screencastFrameAck", {"sessionId": params["sessionId"]})
                except Exception:
                    pass

            cdp.on("Page.screencastFrame", on_frame)
            cdp.send(
                "Page.startScreencast",
                {"format": "jpeg", "quality": 75, "maxWidth": w, "maxHeight": h, "everyNthFrame": 2},
            )
            t_load0 = time.monotonic()
            try:
                page.goto(server.url + "/index.html", wait_until="load", timeout=30000)
                load_ok = True
            except Exception as e:
                load_ok = False
                page_errors.append([time.time(), f"load failed: {e}"[:500]])
            summary["load_ms"] = round((time.monotonic() - t_load0) * 1000)
            page.wait_for_timeout(settle_ms)
            try:
                time_origin, origin = page.evaluate(
                    "() => { window.__harness.origin = performance.now(); return [performance.timeOrigin, window.__harness.origin]; }"
                )
            except Exception:
                time_origin, origin = time.time() * 1000, 0.0
            t0 = time.monotonic()
            for ev in compiled_plan["events"]:
                delay = ev["t"] / 1000.0 - (time.monotonic() - t0)
                if delay > 0.001:
                    page.wait_for_timeout(delay * 1000)
                try:
                    if ev["down"]:
                        page.keyboard.down(ev["code"])
                    else:
                        page.keyboard.up(ev["code"])
                except Exception as e:
                    page_errors.append([time.time(), f"input dispatch failed: {e}"[:300]])
            rest = compiled_plan["duration_ms"] / 1000.0 - (time.monotonic() - t0)
            if rest > 0:
                page.wait_for_timeout(rest * 1000)
            try:
                H = page.evaluate("window.__harness")
            except Exception:
                H = {"frames": [], "cost": [], "pos": [], "keys": [], "tel": [], "errors": []}
            try:
                cdp.send("Page.stopScreencast")
            except Exception:
                pass
            page.wait_for_timeout(100)
            ctx.close()
            browser.close()

        def rel(t_page_ms):
            return round(t_page_ms - origin, 2)

        def rel_epoch(t_epoch_s):
            return round(t_epoch_s * 1000 - time_origin - origin, 2)

        ev_path = out_dir / "events.jsonl"
        recs = []
        for ts in H.get("frames", []):
            recs.append({"k": "frame", "t": rel(ts)})
        for ts, c in H.get("cost", []):
            recs.append({"k": "cost", "t": rel(ts), "ms": round(c, 3)})
        for ts, x, y in H.get("pos", []):
            recs.append({"k": "pos", "t": rel(ts), "x": x, "y": y})
        for ts, code, down in H.get("keys", []):
            recs.append({"k": "input", "t": rel(ts), "code": code, "down": bool(down)})
        for ts, line in H.get("tel", []):
            recs.append({"k": "tel", "t": rel(ts), "raw": line})
        for ts, msg in H.get("errors", []):
            recs.append({"k": "error", "t": rel(ts), "text": msg})
        for ts, msg in page_errors:
            recs.append({"k": "error", "t": rel_epoch(ts), "text": msg})
        for ts, typ, text in console_lines:
            if typ in ("error",) and not text.startswith("TELEMETRY"):
                recs.append({"k": "error", "t": rel_epoch(ts), "text": text})
        recs.sort(key=lambda r: r["t"])
        for r in recs:
            append_jsonl(ev_path, r)

        meta_path = out_dir / "frames.jsonl"
        n = 0
        for ts, data in sorted(shots, key=lambda s: s[0]):
            t = rel_epoch(ts)
            if t < -settle_ms or t > compiled_plan["duration_ms"] + 500:
                continue
            n += 1
            fname = f"{n:06d}.jpg"
            (frames_dir / fname).write_bytes(base64.b64decode(data))
            append_jsonl(meta_path, {"i": n, "t": t, "file": fname})

        summary.update(
            {
                "load_ok": load_ok,
                "frames_captured": n,
                "raf_frames": len(H.get("frames", [])),
                "external_requests_blocked": len(blocked),
                "blocked_sample": blocked[:5],
                "duration_ms": compiled_plan["duration_ms"],
            }
        )
        write_json(out_dir / "play.json", summary)
        return summary

    def export_for_human(self, build_dir: Path, out_dir: Path):
        out_dir = Path(out_dir)
        if out_dir.exists():
            shutil.rmtree(out_dir)
        shutil.copytree(build_dir, out_dir)
        return out_dir / "index.html"
