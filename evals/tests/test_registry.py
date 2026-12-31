import json
import shutil

import pytest

from harness import registry
from harness.util import EVALS_ROOT

SPEC = """id: sealed-demo
publish: hash_until_done
cells:
  - {brief: briefs/rock-dodge, engine: browser}
replicates: 2
builder: {runner: sealed, model: m}
arms:
  - {id: none}
  - {id: helpful, skill: controls/clear-feedback}
"""


@pytest.fixture
def reg(tmp_path, monkeypatch):
    monkeypatch.setattr(registry, "REGISTRY", tmp_path / "registry")
    spec = EVALS_ROOT / "experiments" / "_sealed_demo_test.yaml"
    spec.write_text(SPEC)
    yield spec
    spec.unlink()


def test_a_sealed_registration_publishes_hashes_only(reg, tmp_path):
    public = registry.register(reg)
    rec = json.loads(public.read_text())
    assert sorted(rec) == sorted(registry.PUBLIC_WHILE_SEALED)
    assert "clear-feedback" not in public.read_text() and "brief" not in public.read_text()
    full = json.loads((tmp_path / "registry" / "sealed" / "sealed-demo.json").read_text())
    assert full["files"] and full["sealed"] is True
    v = registry.verify(reg)
    assert v["registered"] and v["changed"] == [] and not v["void"]
    registry.mark_dispatched(reg)
    registry.amend(reg, "changed after dispatch")
    assert registry.verify(reg)["void"]
    shutil.copy(tmp_path / "registry" / "sealed" / "sealed-demo.json", tmp_path / "full-backup.json")
    published = json.loads(registry.publish_sealed(reg).read_text())
    assert published["files"] and "sealed" not in published and published["void"]


FIXTURE_SPEC = """id: fixture-demo
cells:
  - {brief: briefs/rock-dodge, engine: browser, fixture: fixtures/_fixture_test}
replicates: 1
builder: {runner: scripted}
arms:
  - {id: base, fixture_config: {}}
"""


def test_fixture_files_are_frozen(tmp_path, monkeypatch):
    """Scripted builds copy the fixture into every arm, so a fixture file added
    or edited after registration changes the games."""
    monkeypatch.setattr(registry, "REGISTRY", tmp_path / "registry")
    fx = EVALS_ROOT / "fixtures" / "_fixture_test"
    spec = EVALS_ROOT / "experiments" / "_fixture_demo_test.yaml"
    try:
        shutil.copytree(EVALS_ROOT / "fixtures" / "rock-dodge-browser", fx)
        spec.write_text(FIXTURE_SPEC)
        registry.register(spec)
        assert registry.verify(spec)["changed"] == []
        (fx / ".godot").mkdir()
        (fx / ".godot" / "cache.bin").write_bytes(b"import cache the runner never copies")
        assert registry.verify(spec)["changed"] == []
        (fx / "extra.js").write_text("// a new file\n")
        assert registry.verify(spec)["changed"] == ["fixture:fixtures/_fixture_test"]
        (fx / "extra.js").unlink()
        (fx / "game.js").write_text((fx / "game.js").read_text() + "\n// edited\n")
        assert registry.verify(spec)["changed"] == ["fixture:fixtures/_fixture_test"]
    finally:
        shutil.rmtree(fx, ignore_errors=True)
        spec.unlink(missing_ok=True)


def test_publishing_refuses_a_record_that_does_not_match(reg, tmp_path):
    registry.register(reg)
    p = tmp_path / "registry" / "sealed" / "sealed-demo.json"
    full = json.loads(p.read_text())
    full["files"]["spec"]["sha256"] = "0" * 64
    p.write_text(json.dumps(full))
    with pytest.raises(SystemExit):
        registry.publish_sealed(reg)
