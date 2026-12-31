import json
import subprocess
from pathlib import Path

from harness import sealed, verdict
from harness.util import EVALS_ROOT, read_yaml

RULE = read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")


def validation(path, models):
    strips = {f"u{i}": {"arm": "none", "check": "cut", "ref-a": "cut", "ref-b": "cut", "ref-c": "cut"} for i in range(24)}
    path.write_text(json.dumps({"labellers": {k: ({"model": m} if m else {}) for k, m in models.items()},
                                "strips": strips}))
    return path


def label_check(path, model="gemini-4-neon"):
    return {"check": {"metric": "m", "method": "label", "labeller": {"model": model}},
            "validation": {"labels": str(path)}}


def test_references_from_other_families_pass(tmp_path):
    p = validation(tmp_path / "v.json", {"check": "gemini-4-neon", "ref-a": "claude-sonnet-5-6",
                                         "ref-b": "grok-4.7", "ref-c": "muse-wonder-1.0"})
    assert verdict._validation_problems(label_check(p), RULE["target_check"]) == []


def test_a_reference_from_the_checks_own_family_fails(tmp_path):
    p = validation(tmp_path / "v.json", {"check": "gemini-4-neon", "ref-a": "gemini-4-flash",
                                         "ref-b": "grok-4.7", "ref-c": "muse-wonder-1.0"})
    problems = verdict._validation_problems(label_check(p), RULE["target_check"])
    assert problems == ["reference labels come from the check labeller's own model family (google): ref-a (gemini-4-flash)"]


def test_unrecorded_models_are_named(tmp_path):
    p = validation(tmp_path / "v.json", {"check": "gemini-4-neon", "ref-a": None, "ref-b": "grok-4.7", "ref-c": "muse-wonder-1.0"})
    assert verdict._validation_problems(label_check(p), RULE["target_check"]) == [
        "the models of reference labellers ref-a are not recorded"]


def test_moment_cut_was_validated_against_its_own_family():
    """The controls' check predates the rule: controls are judged without
    _validation_problems, and a skill could not reuse it as validated."""
    tf = {"check": {"metric": "moment_cut", "method": "label", "labeller": {"model": "gemini-4-neon"}},
          "validation": {"labels": "checks/moment-cut/validation.json"}}
    assert verdict._validation_problems(tf, RULE["target_check"]) == [
        "reference labels come from the check labeller's own model family (google): ref-a (gemini-4-neon)"]


def test_a_relative_destination_is_taken_from_the_callers_directory(tmp_path, monkeypatch):
    remote, repo = tmp_path / "remote.git", tmp_path / "repo"
    run = lambda *a, cwd=tmp_path: subprocess.run(list(a), cwd=cwd, check=True, capture_output=True)
    run("git", "init", "-q", "--bare", "-b", "main", str(remote))
    run("git", "clone", "-q", str(remote), str(repo))
    (repo / "labels.json").write_text('{"s1": {"answer": "cut"}}\n')
    run("git", "checkout", "-q", "-b", "cursor/w-0000aaaa-6faa", cwd=repo)
    run("git", "add", "labels.json", cwd=repo)
    run("git", "-c", "user.name=t", "-c", "user.email=t@localhost", "commit", "-q", "-m", "labels", cwd=repo)
    run("git", "push", "-q", "origin", "cursor/w-0000aaaa-6faa", cwd=repo)
    run("git", "checkout", "-q", "--detach", cwd=repo)
    caller = tmp_path / "caller"
    caller.mkdir()
    monkeypatch.chdir(caller)
    files, ok = sealed.collect_and_delete("cursor/w-0000aaaa-6faa", ["labels.json"], "landing", repo)
    assert ok and files == ["labels.json"]
    assert json.loads((caller / "landing" / "labels.json").read_text()) == {"s1": {"answer": "cut"}}
    assert not Path(repo / "landing").exists()
