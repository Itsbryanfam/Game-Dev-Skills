"""Browser adapter: static server + headless Chrome via Playwright.

Keys are sent through the DevTools protocol as Playwright would send them
(browser_keys.py), so they arrive as real DOM key events, repeats included.
Frames come from the Chrome DevTools screencast, timestamped by the browser.
The injected probe (browser_probe.js) records frame timing, the game's frame
cost, key events, player position (window.getPlayer), the game's state
(window.getState), focus events and TELEMETRY console lines.

Focus is real: Playwright's focus emulation is off, play starts with the game's
page in front, and for the time away a second page comes to the front, so the
game gets blur and focus events and document.hasFocus() as a player's would.
Input made while away is recorded but never sent to the game's page.
"""

import base64
import functools
import http.server
import json
import os
import re
import shutil
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

from ..inputplan import timeline
from ..util import append_jsonl, write_json
from .base import Adapter, events_text, state_text
from .browser_keys import Keys

PROBE_JS = (Path(__file__).parent / "browser_probe.js").read_text()

CHROME_CANDIDATES = [
    os.environ.get("HARNESS_CHROME", ""),
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
]

WEBGPU_CODE = re.compile(r"navigator\.gpu\b|\brequestAdapter\s*\(|getContext\(\s*['\"]webgpu['\"]|\bWebGPURenderer\b")
DRAWING_CONTEXTS = ("2d", "webgl", "webgl2", "experimental-webgl", "bitmaprenderer")

FIND_BUTTON_JS = """(pattern) => {
  const rx = new RegExp(pattern, "i");
  const label = (el) => (el.getAttribute("aria-label") || el.innerText || el.value || el.title || "").trim();
  const shown = (el) => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" &&
      r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  };
  for (const el of document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"], a[href]')) {
    const l = label(el);
    if (shown(el) && rx.test(l)) {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: l, via: "page" };
    }
  }
  if (typeof window.getButtons === "function") {
    try {
      for (const b of window.getButtons() || []) {
        if (b && rx.test(String(b.label || "")) && [b.x, b.y, b.w, b.h].every((v) => Number.isFinite(+v)))
          return { x: +b.x + b.w / 2, y: +b.y + b.h / 2, label: String(b.label), via: "hook" };
      }
    } catch (e) {}
  }
  return null;
}"""

PAGE_TEXT_JS = "() => (document.body ? document.body.innerText : '').slice(0, 2000)"


def find_chrome():
    for c in CHROME_CANDIDATES:
        if c and Path(c).exists():
            return c
    return None


def mentions_webgpu(build_dir: Path) -> bool:
    for p in Path(build_dir).rglob("*"):
        if p.suffix.lower() in (".js", ".mjs", ".html", ".htm") and p.is_file() and "node_modules" not in p.parts:
            try:
                if WEBGPU_CODE.search(p.read_text(errors="ignore")):
                    return True
            except OSError:
                continue
    return False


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


def _operations(compiled_plan):
    """The timeline with each click split into a press and a release."""
    ops = []
    for kind, item in timeline(compiled_plan):
        if kind == "key":
            ops.append((item["t"], 1, "key", item))
        elif "focus" in item:
            ops.append((item["t"], 0, "focus", item))
        else:
            click = {"action": item}
            ops.append((item["t"], 2, "press", click))
            ops.append((item["t"] + item.get("hold", 60), 3, "release", click))
    return sorted(ops, key=lambda o: (o[0], o[1]))


class BrowserAdapter(Adapter):
    name = "browser"

    def hooks_text(self, brief) -> str:
        w, h = brief.viewport
        text = f"""## Telemetry hooks (required)

Our replay and analytics tools read these hooks. Players never see them, and they must not change how the game plays.

1. The game is a web page: `index.html` at the top of the folder. Everything loads from files in the folder: no CDNs or other network requests. Plain JavaScript or TypeScript compiled to JavaScript; if you use a build step, put the built files in the folder.
2. The game fits a {w}x{h} browser window and listens for keys on `window` or `document`.
3. Define `window.getPlayer = () => ({{ x, y }})`, returning the player's current position in pixels.
4. Log each of these events with `console.log("TELEMETRY " + JSON.stringify({{ e: "<name>", ...fields }}))`:
{events_text(brief)}"""
        n = 5
        if brief.state:
            text += f"""
{n}. Define `window.getState = () => ({{ ... }})`, returning the game's current state as plain numbers, strings, booleans, arrays and objects, with these fields:
{state_text(brief)}"""
            n += 1
        if brief.buttons:
            text += f"""
{n}. {brief.buttons} If you draw buttons yourself (on a canvas, say) rather than as HTML elements, define `window.getButtons = () => [{{ label, x, y, w, h }}]`, listing every button on screen with its label and its rectangle in page pixels."""
        return text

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

        ops = _operations(compiled_plan)
        goes_away = any(kind == "focus" for _, _, kind, _ in ops)
        console_lines, page_errors, blocked = [], [], []
        shots, done = [], []
        page_text = []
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
            elsewhere = ctx.new_page() if goes_away else None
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
            cdp.send("Emulation.setFocusEmulationEnabled", {"enabled": False})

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
            real_focus = lambda: cdp.send("Emulation.setFocusEmulationEnabled", {"enabled": False})
            page.wait_for_timeout(settle_ms)
            try:
                # Playwright turns its focus emulation back on for the document a
                # navigation creates, so it is turned off again once the game loads.
                real_focus()
                page.bring_to_front()
                summary["focused_at_start"] = page.evaluate("document.hasFocus()")
                page_text.append(page.evaluate(PAGE_TEXT_JS))
            except Exception:
                summary["focused_at_start"] = None
            try:
                time_origin, origin = page.evaluate(
                    "() => { window.__harness.origin = performance.now(); return [performance.timeOrigin, window.__harness.origin]; }"
                )
            except Exception:
                time_origin, origin = time.time() * 1000, 0.0
            keys = Keys()
            t0 = time.monotonic()
            for t, _, kind, item in ops:
                delay = t / 1000.0 - (time.monotonic() - t0)
                if delay > 0.001:
                    page.wait_for_timeout(delay * 1000)
                at = round((time.monotonic() - t0) * 1000, 2)
                try:
                    if kind == "focus":
                        real_focus()
                        (elsewhere if item["focus"] == "away" else page).bring_to_front()
                        done.append({"k": "focus_set", "t": at, "v": item["focus"]})
                    elif kind == "key" and item.get("away"):
                        done.append({"k": "input_away", "t": at, "code": item["code"], "down": item["down"],
                                     **({"repeat": True} if item.get("repeat") else {})})
                    elif kind == "key":
                        cdp.send("Input.dispatchKeyEvent", keys.message(item["code"], item["down"], item.get("repeat")))
                    elif kind == "press":
                        self._press(page, item, w, h, at, done)
                    elif kind == "release" and item.get("x") is not None:
                        page.mouse.up()
                except Exception as e:
                    page_errors.append([time.time(), f"input dispatch failed: {e}"[:300]])
            rest = compiled_plan["duration_ms"] / 1000.0 - (time.monotonic() - t0)
            if rest > 0:
                page.wait_for_timeout(rest * 1000)
            try:
                H = page.evaluate("window.__harness")
                page_text.append(page.evaluate(PAGE_TEXT_JS))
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
        recs = list(done)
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
        for ts, raw in H.get("state", []):
            recs.append({"k": "state", "t": rel(ts), "v": _json_or_raw(raw)})
        for ts, v in H.get("focus", []):
            recs.append({"k": "focus", "t": rel(ts), "v": v})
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

        contexts = H.get("contexts", {})
        drew = any(contexts.get(c) for c in DRAWING_CONTEXTS)
        webgpu_code = mentions_webgpu(build_dir)
        summary.update(
            {
                "load_ok": load_ok,
                "frames_captured": n,
                "raf_frames": len(H.get("frames", [])),
                "external_requests_blocked": len(blocked),
                "blocked_sample": blocked[:5],
                "duration_ms": compiled_plan["duration_ms"],
                "page_text": page_text,
                "page_errors": [m for _, m in page_errors][:20]
                + [t for _, typ, t in console_lines if typ == "error" and not t.startswith("TELEMETRY")][:20],
                "webgpu": webgpu_code and not drew,
                "drawing": {"contexts": contexts, "code_mentions_webgpu": webgpu_code},
                "key_repeats_seen": H.get("repeats", 0),
            }
        )
        write_json(out_dir / "play.json", summary)
        return summary

    def _press(self, page, click, w, h, at, done):
        action = click["action"]
        target = action["click"]
        rec = {"k": "click", "t": at, **({"button": target["button"]} if "button" in target else
                                         {"point": [target["x"], target["y"]]})}
        if action.get("away"):
            done.append({**rec, "away": True})
            return
        if "button" in target:
            found = page.evaluate(FIND_BUTTON_JS, target["button"])
            if not found:
                done.append({**rec, "missed": True})
                return
            x, y = found["x"], found["y"]
            rec.update(label=found["label"], via=found["via"])
        else:
            x, y = target["x"] * w, target["y"] * h
        page.mouse.move(x, y)
        page.mouse.down()
        click.update(x=x, y=y)
        done.append({**rec, "x": round(x, 1), "y": round(y, 1)})

    def export_for_human(self, build_dir: Path, out_dir: Path):
        out_dir = Path(out_dir)
        if out_dir.exists():
            shutil.rmtree(out_dir)
        shutil.copytree(build_dir, out_dir)
        return out_dir / "index.html"


def _json_or_raw(raw):
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return raw
