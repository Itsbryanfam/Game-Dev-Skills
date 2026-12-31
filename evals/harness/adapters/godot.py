"""Godot 4 adapter.

The build is copied, a probe autoload is added through `override.cfg` (the game's
own files are untouched), resources are imported headlessly, and the game runs
under Xvfb in movie-maker mode at a fixed frame rate. Movie-maker time is
frame-based, so input lands on exactly the same frames for every arm.
"""

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

from ..util import append_jsonl, write_json
from .base import Adapter, events_text, state_text

PROBE_DIR = Path(__file__).parent / "godot_probe"
GODOT = os.environ.get("HARNESS_GODOT", "godot")
ERROR_RE = re.compile(r"^(SCRIPT ERROR|ERROR|USER ERROR|USER SCRIPT ERROR):\s*(.*)")
FOCUS_TOOLS = ("xdotool", "xmessage")


def godot_version() -> str:
    try:
        out = subprocess.check_output([GODOT, "--version"], text=True, timeout=30).strip()
        return out.splitlines()[-1]
    except Exception:
        return "unknown"


def find_project_root(build_dir: Path) -> Path | None:
    build_dir = Path(build_dir)
    if (build_dir / "project.godot").exists():
        return build_dir
    found = sorted(build_dir.glob("*/project.godot")) + sorted(build_dir.glob("*/*/project.godot"))
    return found[0].parent if found else None


class GodotAdapter(Adapter):
    name = "godot"
    fps = 30
    start_frame = 20

    def hooks_text(self, brief) -> str:
        w, h = brief.viewport
        text = f"""## Telemetry hooks (required)

Our replay and analytics tools read these hooks. Players never see them, and they must not change how the game plays.

1. A Godot 4 project with `project.godot` at the top of the folder and its main scene set. It must run with the Compatibility renderer (`gl_compatibility`). Use only what ships with Godot: no add-ons, plugins or downloads.
2. The window is {w}x{h}.
3. Add the player's node to the group `player`.
4. Print each of these events with `print("TELEMETRY " + JSON.stringify({{"e": "<name>", ...}}))`:
{events_text(brief)}"""
        n = 5
        if brief.state or brief.buttons:
            text += f"""
{n}. Add one node to the group `game_state`."""
            n += 1
        if brief.state:
            text += f"""
{n}. Give that node a method `get_state()` returning the game's current state as a Dictionary of plain numbers, strings, booleans, Arrays and Dictionaries (no Vector2), with these keys:
{state_text(brief)}"""
            n += 1
        if brief.buttons:
            text += f"""
{n}. {brief.buttons} Make buttons from Godot's Button nodes where you can; for any button you draw yourself, give the `game_state` node a method `get_buttons()` returning an Array of Dictionaries `{{"label", "x", "y", "w", "h"}}`, one per button on screen, with its rectangle in viewport pixels."""
        return text

    def validate_build(self, build_dir: Path):
        root = find_project_root(build_dir)
        if root is None:
            return False, "project.godot not found"
        return True, str(root)

    def _prepare(self, build_dir: Path, work: Path, compiled_plan: dict, seed=None, focus=False) -> Path:
        root = find_project_root(build_dir)
        proj = work / "project"
        if proj.exists():
            shutil.rmtree(proj)
        shutil.copytree(root, proj, ignore=shutil.ignore_patterns(".godot", "*.import.tmp"))
        hdir = proj / "__harness__"
        hdir.mkdir(exist_ok=True)
        shutil.copy(PROBE_DIR / "harness_probe.gd", hdir / "harness_probe.gd")
        plan = {
            "events": compiled_plan["events"],
            "actions": compiled_plan.get("actions", []),
            "focus": focus,
            "duration_ms": compiled_plan["duration_ms"],
            "fps": self.fps,
            "start_frame": self.start_frame,
            "seed": int(seed) % 2147483647 if seed is not None else None,
        }
        (hdir / "plan.json").write_text(json.dumps(plan))
        override = proj / "override.cfg"
        existing = override.read_text() if override.exists() else ""
        entry = 'HarnessProbe="*res://__harness__/harness_probe.gd"'
        if "[autoload]" in existing:
            existing = existing.replace("[autoload]", "[autoload]\n\n" + entry, 1)
        else:
            existing = existing.rstrip() + ("\n\n" if existing.strip() else "") + "[autoload]\n\n" + entry + "\n"
        override.write_text(existing)
        return proj

    def play(self, build_dir: Path, brief, compiled_plan: dict, out_dir: Path, seed: int | None = None) -> dict:
        # Godot resolves a relative --write-movie path against the project, and
        # crashes when it cannot create the file, so every path is absolute.
        out_dir = Path(out_dir).resolve()
        build_dir = Path(build_dir).resolve()
        if out_dir.exists():
            shutil.rmtree(out_dir)
        (out_dir / "frames").mkdir(parents=True)
        summary = {"adapter": self.name, "fps": self.fps, "godot": godot_version(), "seed": seed}
        ok, msg = self.validate_build(build_dir)
        if not ok:
            summary.update({"launch_ok": False, "launch_error": msg})
            write_json(out_dir / "play.json", summary)
            return summary
        tools = all(shutil.which(t) for t in FOCUS_TOOLS)
        if not tools and any("focus" in a for a in compiled_plan.get("actions", [])):
            raise RuntimeError("this plan moves window focus, which needs xdotool and xmessage on the machine that plays")
        summary["focus_tools"] = tools
        work = out_dir / "_work"
        work.mkdir()
        proj = self._prepare(build_dir, work, compiled_plan, seed, focus=tools)

        imp = subprocess.run(
            [GODOT, "--headless", "--path", str(proj), "--import"],
            capture_output=True, text=True, timeout=300,
        )
        (out_dir / "import.log").write_text(imp.stdout + "\n--- stderr ---\n" + imp.stderr)

        movie = work / "movie.avi"
        total_frames = self.start_frame + int(compiled_plan["duration_ms"] * self.fps / 1000) + 30
        cmd = [
            "xvfb-run", "-a", "-s", "-screen 0 1920x1080x24",
            GODOT, "--path", str(proj),
            "--rendering-method", "gl_compatibility", "--rendering-driver", "opengl3",
            "--audio-driver", "Dummy",
            "--write-movie", str(movie), "--fixed-fps", str(self.fps),
            "--quit-after", str(total_frames),
        ]
        timeout = 120 + compiled_plan["duration_ms"] / 1000 * 4
        retries = 0
        while True:
            try:
                run = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
                stdout, stderr, code = run.stdout, run.stderr, run.returncode
            except subprocess.TimeoutExpired as e:
                stdout = (e.stdout or b"").decode() if isinstance(e.stdout, bytes) else (e.stdout or "")
                stderr = (e.stderr or b"").decode() if isinstance(e.stderr, bytes) else (e.stderr or "")
                code = "timeout"
            # Godot occasionally segfaults under Xvfb before the first frame even
            # for builds that run cleanly on retry; that is the harness's fault,
            # not the game's, so it is retried and counted.
            crashed_at_boot = "HARNESS " not in stdout and "handle_crash" in stdout
            if not crashed_at_boot or retries >= 2:
                break
            retries += 1
            if movie.exists():
                movie.unlink()
        summary["harness_retries"] = retries
        (out_dir / "stdout.log").write_text(stdout)
        (out_dir / "stderr.log").write_text(stderr)

        ev_path = out_dir / "events.jsonl"
        pending_tel = []
        last_t = None
        frame_t = {}
        n_harness = 0
        repeats = 0
        for line in stdout.splitlines():
            if line.startswith("HARNESS "):
                try:
                    rec = json.loads(line[8:])
                except json.JSONDecodeError:
                    continue
                n_harness += 1
                t = round(float(rec["t"]), 2)
                frame_t[int(rec["f"])] = t
                for raw in pending_tel:
                    append_jsonl(ev_path, {"k": "tel", "t": t, "raw": raw})
                pending_tel = []
                if rec["f"] >= self.start_frame:
                    # wall: real milliseconds, so paced movie-maker frames show real hitches
                    append_jsonl(ev_path, {"k": "frame", "t": t, "wall": rec.get("w")})
                    append_jsonl(ev_path, {"k": "cost", "t": t, "ms": round(float(rec.get("c", 0)), 3)})
                if "x" in rec:
                    append_jsonl(ev_path, {"k": "pos", "t": t, "x": rec["x"], "y": rec["y"]})
                for code_, down in rec.get("in", []):
                    append_jsonl(ev_path, {"k": "input", "t": t, "code": code_, "down": bool(down)})
                for code_, down in rec.get("lost", []):
                    append_jsonl(ev_path, {"k": "input_away", "t": t, "code": code_, "down": bool(down)})
                for note in rec.get("fo", []):
                    if note.startswith("set_"):
                        append_jsonl(ev_path, {"k": "focus_set", "t": t, "v": note[4:]})
                    else:
                        append_jsonl(ev_path, {"k": "focus", "t": t, "v": note})
                for click in rec.get("ck", []):
                    append_jsonl(ev_path, {"k": "click", "t": t, **click})
                if "s" in rec:
                    append_jsonl(ev_path, {"k": "state", "t": t, "v": rec["s"]})
                if "sf" in rec:
                    summary["focused_at_start"] = bool(rec["sf"].get("has_focus") and rec["sf"].get("app_focus_in"))
                repeats += int(rec.get("rp", 0))
                last_t = t
            elif line.startswith("TELEMETRY "):
                pending_tel.append(line[10:])
            else:
                m = ERROR_RE.match(line.strip())
                if m:
                    append_jsonl(ev_path, {"k": "error", "t": last_t, "text": line.strip()[:500]})
        for line in stderr.splitlines():
            m = ERROR_RE.match(line.strip())
            if m and "HarnessProbe" not in line:
                append_jsonl(ev_path, {"k": "error", "t": None, "text": line.strip()[:500]})

        n = 0
        if movie.exists():
            subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-i", str(movie), "-q:v", "4", str(out_dir / "frames" / "%06d.jpg")],
                check=False, timeout=600,
            )
            files = sorted((out_dir / "frames").glob("*.jpg"))
            for idx, fpath in enumerate(files):
                proc_frame = idx + 1
                t = frame_t.get(proc_frame, round((proc_frame - self.start_frame) * 1000.0 / self.fps, 2))
                if proc_frame < self.start_frame - self.fps:
                    fpath.unlink()
                    continue
                n += 1
                append_jsonl(out_dir / "frames.jsonl", {"i": proc_frame, "t": t, "file": fpath.name})
        summary.update(
            {
                "load_ok": n_harness > 0,
                "exit_code": code,
                "frames_captured": n,
                "harness_lines": n_harness,
                "import_exit_code": imp.returncode,
                "duration_ms": compiled_plan["duration_ms"],
                "key_repeats_sent": repeats,
            }
        )
        shutil.rmtree(work, ignore_errors=True)
        write_json(out_dir / "play.json", summary)
        return summary

    def export_for_human(self, build_dir: Path, out_dir: Path):
        """Web export for the human A/B page. Needs Godot's web export templates."""
        version = godot_version().split(".official")[0]
        tdir = Path.home() / ".local/share/godot/export_templates" / version
        if not (tdir / "web_nothreads_release.zip").exists():
            return None
        out_dir = Path(out_dir)
        work = out_dir.parent / (out_dir.name + "_work")
        if work.exists():
            shutil.rmtree(work)
        root = find_project_root(build_dir)
        if root is None:
            return None
        shutil.copytree(root, work, ignore=shutil.ignore_patterns(".godot"))
        (work / "export_presets.cfg").write_text(
            '[preset.0]\n\nname="Web"\nplatform="Web"\nrunnable=true\nexport_filter="all_resources"\n'
            'export_path=""\n\n[preset.0.options]\n\nvariant/extensions_support=false\n'
            "variant/thread_support=false\nhtml/export_icon=true\nhtml/canvas_resize_policy=2\n"
            "html/focus_canvas_on_start=true\nprogressive_web_app/enabled=false\n"
        )
        if out_dir.exists():
            shutil.rmtree(out_dir)
        out_dir.mkdir(parents=True)
        subprocess.run([GODOT, "--headless", "--path", str(work), "--import"], capture_output=True, timeout=300)
        r = subprocess.run(
            [GODOT, "--headless", "--path", str(work), "--export-release", "Web", str(out_dir / "index.html")],
            capture_output=True, text=True, timeout=600,
        )
        shutil.rmtree(work, ignore_errors=True)
        if r.returncode != 0 or not (out_dir / "index.html").exists():
            (out_dir / "export_error.log").write_text(r.stdout + r.stderr)
            return None
        return out_dir / "index.html"
