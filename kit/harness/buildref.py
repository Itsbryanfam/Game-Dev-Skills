"""Build references: where a build to play comes from.

  "path/to/build"                         a local folder (relative to a base folder)
  "https://example.com/game/"             a playable web page, played in place
  {"url": "https://...", "click": [x, y]} the same, with a click that gives the game focus
  {"fetch": "https://.../game.zip", "sha256": "...", "entry": "index.html"}
                                          an archive downloaded at run time, checked
                                          against its hash, unpacked into a local cache

Calibration games mostly cannot be copied into our store, so they arrive as
links or as files fetched when the panel runs.
"""

import hashlib
import shutil
import tarfile
import urllib.request
import zipfile
from pathlib import Path

CACHE = Path.home() / ".cache" / "game-skill-harness" / "fetch"


def is_url(ref) -> bool:
    return isinstance(ref, str) and ref.startswith(("http://", "https://"))


def resolve(ref, base=None):
    """Returns {"kind": "local"|"url", "path" or "url", "click"}."""
    if isinstance(ref, dict) and "fetch" in ref:
        return {"kind": "local", "path": str(fetch(ref["fetch"], ref.get("sha256"), ref.get("entry")))}
    if isinstance(ref, dict) and "url" in ref:
        return {"kind": "url", "url": ref["url"], "click": ref.get("click")}
    if is_url(ref):
        return {"kind": "url", "url": ref, "click": None}
    p = Path(ref)
    if base is not None and not p.is_absolute():
        p = Path(base) / p
    return {"kind": "local", "path": str(p.resolve())}


def fetch(url, sha256=None, entry=None):
    key = sha256 or hashlib.sha256(url.encode()).hexdigest()
    dest = CACHE / key[:16]
    marker = dest / ".fetched"
    if marker.exists():
        return _entry_dir(dest, entry)
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    raw = dest / "download"
    with urllib.request.urlopen(url, timeout=120) as r, open(raw, "wb") as f:
        shutil.copyfileobj(r, f)
    if sha256:
        got = hashlib.sha256(raw.read_bytes()).hexdigest()
        if got != sha256:
            shutil.rmtree(dest)
            raise SystemExit(f"fetched build {url} has sha256 {got}, expected {sha256}")
    if zipfile.is_zipfile(raw):
        with zipfile.ZipFile(raw) as z:
            _safe_extract_zip(z, dest / "build")
    elif tarfile.is_tarfile(raw):
        with tarfile.open(raw) as t:
            t.extractall(dest / "build", filter="data")
    else:
        (dest / "build").mkdir()
        name = Path(url.split("?")[0]).name or "index.html"
        shutil.move(raw, dest / "build" / name)
    raw.unlink(missing_ok=True)
    marker.write_text(url)
    return _entry_dir(dest, entry)


def _safe_extract_zip(z, dest):
    dest = Path(dest).resolve()
    for m in z.infolist():
        target = (dest / m.filename).resolve()
        if not str(target).startswith(str(dest)):
            raise SystemExit(f"refusing archive member outside the folder: {m.filename}")
    z.extractall(dest)


def _entry_dir(dest, entry):
    build = dest / "build"
    names = [entry] if entry else ["index.html", "project.godot"]
    for name in names:
        hits = sorted(build.rglob(name), key=lambda p: len(p.parts))
        if hits:
            return hits[0].parent
    return build
