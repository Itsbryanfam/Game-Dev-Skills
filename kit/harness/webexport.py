"""Godot builds as web pages, so agent players play every build in the one
browser driver (harness/stepper.py) that the calibration games use.

The export uses Godot's single-threaded web template, which needs no
cross-origin isolation. The engine files it writes (index.js, index.wasm and
the audio worklets) are the same for every build of one Godot version; only
index.html, index.pck and the icon belong to the build.
"""

import shutil
import subprocess
import tempfile
from pathlib import Path

from .adapters.godot import GODOT, find_project_root

ENGINE_FILES = ("index.js", "index.wasm", "index.audio.worklet.js", "index.audio.position.worklet.js")
PRESET = """[preset.0]

name="Web"
platform="Web"
runnable=true
export_filter="all_resources"
include_filter=""
exclude_filter=""
export_path=""

[preset.0.options]

custom_template/debug=""
custom_template/release=""
variant/extensions_support=false
variant/thread_support=false
vram_texture_compression/for_desktop=true
vram_texture_compression/for_mobile=false
html/export_icon=false
html/custom_html_shell=""
html/head_include=""
html/canvas_resize_policy=2
html/focus_canvas_on_start=true
html/experimental_virtual_keyboard=false
progressive_web_app/enabled=false
"""


def is_godot(build_dir):
    return Path(build_dir).is_dir() and find_project_root(Path(build_dir)) is not None


def godot_version():
    out = subprocess.run([GODOT, "--version"], capture_output=True, text=True, timeout=60).stdout.strip()
    parts = out.split(".")
    return ".".join(parts[:3]) if len(parts) >= 3 else out


def templates_dir():
    return Path.home() / ".local/share/godot/export_templates" / godot_version()


def ensure_templates():
    """The web templates come inside Godot's 1.3 GB export-template archive;
    only the web ones are kept."""
    dest = templates_dir()
    if (dest / "web_nothreads_release.zip").exists():
        return dest
    ver = godot_version()                     # e.g. 4.8.stable
    num, flavour = ver.rsplit(".", 1)
    url = f"https://github.com/godotengine/godot/releases/download/{num}-{flavour}/Godot_v{num}-{flavour}_export_templates.tpz"
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tpz = Path(tmp) / "templates.tpz"
        subprocess.run(["curl", "-sSL", "-o", str(tpz), url], check=True)
        subprocess.run(["unzip", "-q", "-o", "-j", str(tpz), "templates/web_*", "templates/version.txt", "-d", str(dest)], check=True)
    return dest


def export(build_dir, out_dir, timeout=600):
    """Exports a Godot project to out_dir/index.html (and its engine files)."""
    ensure_templates()
    root = find_project_root(Path(build_dir))
    if root is None:
        raise RuntimeError(f"no project.godot under {build_dir}")
    out = Path(out_dir).resolve()
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="webexport-") as tmp:
        proj = Path(tmp) / "project"
        shutil.copytree(root, proj, ignore=shutil.ignore_patterns(".godot", "export_presets.cfg"), copy_function=shutil.copyfile)
        (proj / "export_presets.cfg").write_text(PRESET)
        subprocess.run([GODOT, "--headless", "--path", str(proj), "--import"], capture_output=True, timeout=timeout)
        r = subprocess.run([GODOT, "--headless", "--path", str(proj), "--export-release", "Web", str(out / "index.html")],
                           capture_output=True, text=True, timeout=timeout)
    if not (out / "index.html").exists() or not (out / "index.pck").exists():
        raise RuntimeError(f"Godot web export failed: {(r.stderr or r.stdout)[-400:]}")
    return out
