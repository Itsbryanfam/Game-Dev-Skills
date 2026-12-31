import json
from types import SimpleNamespace

import numpy as np
from PIL import Image

from harness.metrics import compute, launch_check


def capture(d, n=20, moves=True, blank=False, play=None, events=None):
    """A capture folder: n frames 200 ms apart, a key press at 1 s, and a square
    that moves after it (or doesn't)."""
    (d / "frames").mkdir(parents=True)
    meta = []
    for i in range(n):
        t = i * 200.0
        img = np.zeros((540, 960, 3), dtype=np.uint8)
        if not blank:
            img[:, :, 2] = np.linspace(40, 200, 960, dtype=np.uint8)
            x = 100 + (int((t - 1000) / 2) if moves and t > 1000 else 0)
            img[400:460, x:x + 60] = 255
        Image.fromarray(img).save(d / "frames" / f"{i + 1:06d}.jpg", quality=85)
        meta.append({"i": i + 1, "t": t, "file": f"{i + 1:06d}.jpg"})
    (d / "frames.jsonl").write_text("".join(json.dumps(m) + "\n" for m in meta))
    evs = [{"k": "input", "t": 1000.0, "code": "ArrowRight", "down": True}] + (events or [])
    (d / "events.jsonl").write_text("".join(json.dumps(e) + "\n" for e in evs))
    (d / "play.json").write_text(json.dumps({"adapter": "browser", "load_ok": True, **(play or {})}))
    return d


def test_a_game_that_responds_launches(tmp_path):
    assert launch_check(capture(tmp_path)) == (True, "")


def test_a_blank_screen_fails(tmp_path):
    ok, why = launch_check(capture(tmp_path, blank=True))
    assert not ok and why == "the screen is blank"


def test_a_screen_that_never_responds_fails_and_names_the_page_error(tmp_path):
    ok, why = launch_check(capture(tmp_path, moves=False, events=[{"k": "error", "t": 400.0, "text": "Uncaught TypeError: x is undefined"}]))
    assert not ok and "never changes after the first key press" in why and "Uncaught TypeError" in why


def test_without_the_response_test_a_still_screen_passes_and_the_rest_still_fails(tmp_path):
    assert launch_check(capture(tmp_path / "still", moves=False), respond=False) == (True, "")
    assert not launch_check(capture(tmp_path / "blank", blank=True), respond=False)[0]
    assert "still loading" in launch_check(capture(tmp_path / "loader", moves=False, play={"page_text": "Loading 42%"}), respond=False)[1]
    assert "WebGPU" in launch_check(capture(tmp_path / "gpu", play={"webgpu": True}), respond=False)[1]


def test_an_error_page_fails_even_when_something_moves(tmp_path):
    ok, why = launch_check(capture(tmp_path, play={"page_text": "Uncaught ReferenceError: THREE is not defined"}))
    assert not ok and why.startswith("the page shows an error")


def test_a_cant_draw_notice_fails(tmp_path):
    ok, why = launch_check(capture(tmp_path, play={"page_text": "Sorry, this game cannot render: WebGL is not available."}))
    assert not ok and "shows an error" in why


def test_a_loader_that_never_finishes_fails(tmp_path):
    ok, why = launch_check(capture(tmp_path, moves=False, play={"page_text": ["Loading...", "Loading 42%"]}))
    assert not ok and "still loading" in why and "never changes" in why


def test_ordinary_page_text_is_fine(tmp_path):
    assert launch_check(capture(tmp_path, play={"page_text": ["Loading...", "Rock Dodge\nPoints 120\nPress R to restart"]}))[0]


def test_a_webgpu_game_fails(tmp_path):
    ok, why = launch_check(capture(tmp_path, play={"webgpu": True}))
    assert not ok and "WebGPU" in why


def test_a_page_that_did_not_load_fails(tmp_path):
    ok, why = launch_check(capture(tmp_path, play={"load_ok": False}))
    assert not ok and "did not load" in why


def test_too_few_frames_fails(tmp_path):
    ok, why = launch_check(capture(tmp_path, n=5))
    assert not ok and "5 frames captured" in why


def test_a_capture_with_no_brief_or_input_plan_can_be_checked(tmp_path):
    moving, still = capture(tmp_path / "moving"), capture(tmp_path / "still", moves=False)
    for d in (moving, still):
        (d / "events.jsonl").unlink()
        (d / "play.json").write_text(json.dumps({"page_text": "Rock Dodge"}))
    assert launch_check(moving) == (True, "")
    assert launch_check(still) == (False, "the screen never changes")


def test_a_capture_with_no_play_record_fails(tmp_path):
    assert launch_check(tmp_path) == (False, "no play record")


def test_a_build_that_did_not_validate_fails(tmp_path):
    (tmp_path / "play.json").write_text(json.dumps({"launch_ok": False, "launch_error": "no index.html"}))
    assert launch_check(tmp_path) == (False, "the build did not validate: no index.html")


def test_compute_takes_launch_ok_from_the_check(tmp_path):
    m = compute(capture(tmp_path, play={"webgpu": True}), SimpleNamespace(metrics={}, viewport=(960, 540)),
                {"duration_ms": 4000, "events": []})
    assert m["launch_ok"] == 0.0 and "WebGPU" in m["_launch_why"]
