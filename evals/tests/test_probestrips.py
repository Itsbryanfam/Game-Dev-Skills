"""The probes' label strips are cut and marked from the input plan alone."""

import json

import pytest
from PIL import Image

from harness import probestrips
from harness.briefs import load_brief
from harness.inputplan import compile_plan
from harness.util import EVALS_ROOT, read_json

PROBES = {"honey-dash": ["while_away", "stuck_key"], "crypt-steps": ["while_away", "stuck_key", "repeats_wait", "repeats_walk"],
          "slide-tiles": ["while_away", "stuck_key"], "comet-guard": ["while_away", "stuck_key", "end_screen", "hotkey"]}
HOOKS = [{"k": "state", "t": 9000, "v": {"screen": "game_over", "hp": 0}}, {"k": "pos", "t": 9000, "x": 5, "y": 5},
         {"k": "tel", "t": 9000, "raw": json.dumps({"e": "game_over"})}]


def plan(brief):
    return compile_plan(load_brief(EVALS_ROOT / "briefs" / brief).input_plan, seed="t")


def clicks(compiled):
    return [{"k": "click", "t": a["t"], "label": "[1] Speed x1"} for a in compiled["actions"] if "click" in a]


@pytest.mark.parametrize("brief,probe", [(b, p) for b, ps in PROBES.items() for p in ps])
def test_strips_come_from_the_plan_not_the_hooks(brief, probe):
    c = plan(brief)
    title, marks = probestrips.frames(probe, c, clicks(c))
    assert marks == sorted(marks) and len(marks) >= 6
    assert probestrips.frames(probe, c, clicks(c) + HOOKS) == (title, marks), "nothing the hooks report moves a mark"
    assert all(t <= c["duration_ms"] for t, _ in marks)


def test_each_probes_moment_is_named_by_its_keys():
    c = plan("comet-guard")
    title, marks = probestrips.frames("stuck_key", c, clicks(c))
    assert title.startswith("Left arrow went down 0.3 s before the player left")
    assert [m for _, m in marks if m.startswith("0.3 s after")] == ["0.3 s after Esc", "0.3 s after P",
                                                                    "0.3 s after a click on [1] Speed x1", "0.3 s after Enter"]
    title, end = probestrips.frames("end_screen", c)
    r = [e["t"] for e in c["events"] if e.get("src") == "restart" and e["down"]][0]
    assert end[-1][0] < r, "the end-screen strip stops before the plan's own restart key"
    assert "in bursts with pauses" in title
    marks = [m for _, m in end]
    assert any(m.endswith("· Space") for m in marks) and any(m.endswith("· no key") for m in marks)
    title, held = probestrips.frames("repeats_wait", plan("crypt-steps"))
    assert title == "Space held from 0 s to 4.0 s" and held[0][1] == "before the key"
    assert probestrips.frames("hotkey", c, [{"k": "click", "t": a["t"], "missed": True} for a in c["actions"] if "click" in a]) is None


def test_a_label_set_is_written_with_a_key_kept_apart(tmp_path):
    c = plan("honey-dash")
    play = tmp_path / "plays" / "j1"
    (play / "frames").mkdir(parents=True)
    (play / "compiled_plan.json").write_text(json.dumps(c))
    (play / "events.jsonl").write_text("")
    rows = []
    for i, t in enumerate(range(0, int(c["duration_ms"]) + 1, 500)):
        Image.new("RGB", (96, 54), (i % 255, 0, 0)).save(play / "frames" / f"{i:06d}.jpg")
        rows.append(json.dumps({"i": i, "t": t, "file": f"{i:06d}.jpg"}))
    (play / "frames.jsonl").write_text("\n".join(rows) + "\n")
    short = tmp_path / "plays" / "j2"
    (short / "frames").mkdir(parents=True)
    (short / "compiled_plan.json").write_text(json.dumps(c))
    (short / "events.jsonl").write_text("")
    Image.new("RGB", (96, 54)).save(short / "frames" / "000000.jpg")
    (short / "frames.jsonl").write_text(json.dumps({"i": 0, "t": 0, "file": "000000.jpg"}) + "\n")
    still = tmp_path / "plays" / "j3"
    (still / "frames").mkdir(parents=True)
    (still / "compiled_plan.json").write_text(json.dumps(c))
    Image.new("RGB", (96, 54)).save(still / "frames" / "000000.jpg")
    (still / "frames.jsonl").write_text(json.dumps({"i": 0, "t": 0, "file": "000000.jpg"}) + "\n")
    (still / "events.jsonl").write_text(json.dumps({"k": "frame", "t": c["duration_ms"]}) + "\n")
    items = [{"job": "j1", "play_dir": play}, {"job": "j2", "play_dir": short}, {"job": "j3", "play_dir": still}]
    key, unmeasured = probestrips.make_label_set(items, "stuck_key", tmp_path / "set", tmp_path / "key.json", seed=1)
    assert unmeasured == ["j2"], "a capture that ends early gets no strip; a still picture that ran to the end does"
    assert sorted(r["job"] for r in key.values()) == ["j1", "j3"] and all(r["probe"] == "stuck_key" for r in key.values())
    assert all((tmp_path / "set" / "strips" / f"{sid}.jpg").exists() for sid in key)
    assert read_json(tmp_path / "key.json")["strips"] == key and not (tmp_path / "set" / "key.json").exists()
