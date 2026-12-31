import hashlib
import io
import zipfile

import pytest

from harness import buildref
from harness.adapters.browser import StaticServer
from harness.util import EVALS_ROOT

FIXTURE = EVALS_ROOT / "fixtures/rock-dodge-browser"


def test_references_resolve():
    assert buildref.resolve("https://example.com/game/") == {"kind": "url", "url": "https://example.com/game/", "click": None}
    assert buildref.resolve({"url": "http://h/x", "click": [10, 20]})["click"] == [10, 20]
    local = buildref.resolve("builds/x", base="/tmp/set")
    assert local == {"kind": "local", "path": "/tmp/set/builds/x"}


def test_fetch_checks_the_hash_and_finds_the_entry(tmp_path, monkeypatch):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for p in FIXTURE.iterdir():
            z.write(p, f"release/web/{p.name}")
    (tmp_path / "site").mkdir()
    (tmp_path / "site" / "game.zip").write_bytes(buf.getvalue())
    sha = hashlib.sha256(buf.getvalue()).hexdigest()
    monkeypatch.setattr(buildref, "CACHE", tmp_path / "cache")
    with StaticServer(tmp_path / "site") as srv:
        url = srv.url + "/game.zip"
        with pytest.raises(SystemExit):
            buildref.fetch(url, sha256="0" * 64)
        ref = buildref.resolve({"fetch": url, "sha256": sha})
    assert ref["kind"] == "local" and (tmp_path / "cache").exists()
    assert sorted(p.name for p in __import__("pathlib").Path(ref["path"]).iterdir()) == sorted(p.name for p in FIXTURE.iterdir())
