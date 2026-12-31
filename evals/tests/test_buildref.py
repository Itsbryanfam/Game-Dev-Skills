import hashlib
import io
import shutil
import time
import zipfile

import pytest

from harness import buildref
from harness.adapters.browser import StaticServer
from harness.briefs import load_brief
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


@pytest.mark.e2e
@pytest.mark.skipif(not shutil.which("google-chrome") and not shutil.which("google-chrome-stable"), reason="needs Chrome")
def test_a_game_by_url_inside_an_iframe_plays_on_virtual_time(tmp_path):
    from harness.stepper import open_stepper

    site = tmp_path / "site"
    shutil.copytree(FIXTURE, site / "game")
    (site / "index.html").write_text(
        '<!doctype html><html><body style="margin:0;background:#222">'
        '<p style="color:#ccc;margin:4px">A page that embeds a game</p>'
        '<iframe src="game/index.html" width="960" height="540" style="border:0"></iframe></body></html>')
    with StaticServer(site) as srv:
        s = open_stepper("browser", {"url": srv.url + "/index.html", "click": [480, 300], "viewport": [980, 600]},
                         load_brief("briefs/rock-dodge"), 7, tmp_path / "shots")
        s.start()
        o = s.step([(0, "Enter", True), (80, "Enter", False)], 600)
        assert any(e["e"] == "start" for e in o["events"]), o["events"]
        assert o["player"] is not None
        x0, t0 = o["player"]["x"], o["t"]
        time.sleep(1.0)
        o = s.step([], 0.0)
        assert o["t"] == t0 and o["player"]["x"] == x0
        o = s.step([(0, "ArrowRight", True), (400, "ArrowRight", False)], 500)
        assert o["player"]["x"] > x0 + 50
        s.close()
