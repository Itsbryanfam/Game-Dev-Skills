"""A skill's reference files go to builders with its SKILL.md; its prediction,
trigger prompts and card never do."""

from harness import registry
from harness.arms import build_arms
from harness.placebo import make_placebo
from harness.prompt import guidance_block
from harness.skills import load_skill
from harness.util import EVALS_ROOT, read_yaml

SKILL = "---\nname: field-notes\ndescription: Use when checking a game at its edges.\n---\n\n# Field notes\n\n- Check the edges.\n"


def skill_dir(tmp_path, with_files=True):
    d = tmp_path / "field-notes"
    (d / "references").mkdir(parents=True)
    (d / "SKILL.md").write_text(SKILL)
    for name, text in {"prediction.yaml": "kind: fix\n", "trigger.yaml": "should: [x]\n", "CARD.md": "# card\n"}.items():
        (d / name).write_text(text)
    if with_files:
        (d / "references" / "browser.md").write_text("# Browser\n\nDrive it with real key events in a real window.\n" * 20)
        (d / "references" / "godot.md").write_text("# Godot\n\nMove focus with xdotool.\n" * 20)
    return d


def test_reference_files_are_delivered_and_the_rest_never_is(tmp_path):
    s = load_skill(skill_dir(tmp_path))
    assert sorted(s.files) == ["references/browser.md", "references/godot.md"]
    block = guidance_block([s])
    assert "# Field notes" in block and '<file path="references/godot.md">' in block and "Move focus with xdotool" in block
    assert "kind: fix" not in block and "should: [x]" not in block and "# card" not in block


def test_a_skill_without_reference_files_is_delivered_as_before(tmp_path):
    s = load_skill(skill_dir(tmp_path, with_files=False))
    assert s.files == {} and s.delivered() == s.render()
    assert guidance_block([s]).endswith(f"<skill>\n{s.render().strip()}\n</skill>\n\n")


def test_the_placebo_matches_the_whole_delivered_text(tmp_path):
    short = make_placebo(load_skill(skill_dir(tmp_path / "a", with_files=False)))[1]
    long = make_placebo(load_skill(skill_dir(tmp_path / "b")))[1]
    assert long["skill_render_tokens"] > short["skill_render_tokens"] and long["placebo_tokens"] > short["placebo_tokens"]


def test_the_approved_placebo_is_unchanged():
    arms = build_arms(read_yaml(EVALS_ROOT / "experiments/controls-v4.yaml"), EVALS_ROOT)
    assert arms["placebo"].info["text_sha256"] == "188798112d01d0b5cc17028868c124edfe6c51dca141499f2705623748f48d2c"


def test_reference_files_are_frozen_at_registration(tmp_path, monkeypatch):
    d = skill_dir(tmp_path)
    spec = tmp_path / "spec.yaml"
    spec.write_text(f"id: t\ncells: []\narms:\n  - {{id: none}}\n  - {{id: skill, skill: {d}}}\n  - {{id: stack, stack: [{d}]}}\n")
    files = registry.frozen_files(spec)
    assert files[f"skill:{d}:references/godot.md"] == d / "references" / "godot.md"
    assert files[f"stack:{d}:references/browser.md"] == d / "references" / "browser.md"
    assert not any(k.endswith(("trigger.yaml", "CARD.md")) for k in files)
