import json
import subprocess
from pathlib import Path

import pytest

from harness import labelcheck, sealed, verdict
from harness.util import EVALS_ROOT, read_yaml

RULE = read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")


def validation(path, models, answers=lambda i: "cut" if i % 2 else "shown"):
    strips = {f"u{i}": {"arm": "none", **dict.fromkeys(("check", "ref-a", "ref-b", "ref-c"), answers(i))} for i in range(24)}
    path.write_text(json.dumps({"labellers": {k: ({"model": m} if m else {}) for k, m in models.items()},
                                "strips": strips}))
    return path


FAMILIES = {"check": "gemini-4-neon", "ref-a": "claude-sonnet-5-6", "ref-b": "grok-4.7", "ref-c": "muse-wonder-1.0"}


def test_a_check_that_says_one_thing_every_time_needs_both_answers_in_its_set(tmp_path):
    lopsided = validation(tmp_path / "v.json", FAMILIES, answers=lambda i: "cut" if i < 21 else "shown")
    assert verdict._validation_problems(label_check(lopsided), RULE["target_check"]) == [
        "validated on 3 no-skill builds the labellers call 'shown', fewer than 10"]
    p = tmp_path / "w.json"
    d = json.loads(validation(p, FAMILIES).read_text())
    for i in (1, 3, 5):
        d["strips"][f"u{i}"]["check"] = "shown"
    p.write_text(json.dumps(d))
    assert verdict._validation_problems(label_check(p), RULE["target_check"]) == [
        "the check agrees with the labellers on 9 of the 12 builds they call 'cut', below 0.8"]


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
    assert "reference labels come from the check labeller's own model family (google): ref-a (gemini-4-neon)" in \
        verdict._validation_problems(tf, RULE["target_check"])


HOOKS_SEE = {}


@pytest.fixture(autouse=True)
def stored_captures(monkeypatch):
    monkeypatch.setattr(labelcheck, "_hook_metrics", lambda play, brief, root: dict(HOOKS_SEE[str(play)]))


def probe_validation(path, unaided=24, wrong=0, builds=True):
    """Blind labels for a check the game's hooks measure: "check" is the hooks'
    answer on the build each strip came from, whose stored capture gives it again."""
    strips = {}
    for i in range(unaided):
        truth = "fails" if i % 2 else "passes"
        hooks = ("passes" if truth == "fails" else "fails") if i < wrong else truth
        strips[f"u{i}"] = {"arm": "none", "check": hooks, "ref-a": truth, "ref-b": truth, "ref-c": truth}
        if builds:
            d = path.parent / f"{path.stem}-plays" / f"u{i}"
            d.mkdir(parents=True, exist_ok=True)
            for f in labelcheck.HOOK_CAPTURE:
                (d / f).write_text(f"{f} of u{i}\n")
            HOOKS_SEE[str(d)] = {"moved_while_away": 1.0 if hooks == "fails" else 0.0}
            strips[f"u{i}"]["build"] = {"job": f"u{i}", "brief": "briefs/snake", "capture": str(d),
                                        "sha256": {f: labelcheck._sha256(d / f) for f in labelcheck.HOOK_CAPTURE}}
    path.write_text(json.dumps({"answers": ["fails", "passes"], "strips": strips,
                                "labellers": {"check": {}, "ref-a": {"model": "claude-sonnet-5-6"},
                                              "ref-b": {"model": "grok-4.7"}, "ref-c": {"model": "gemini-4-neon"}}}))
    return path


PROBES = {"metric": "kept_running", "probes": {"away": {"metric": "moved_while_away", "fails_when": [">=", 1]}}}


@pytest.mark.parametrize("check", [{"metric": "m"}, {"metric": "m", "method": "magic"}, {"metric": "hp", "fails_when": [">", 0]}])
def test_a_check_with_no_known_method_has_no_validation(check):
    problems = verdict._validation_problems({"check": check, "validation": {"agreement": 1.0}}, RULE["target_check"])
    assert len(problems) == 1 and "has no validation" in problems[0]


@pytest.mark.parametrize("check", [PROBES, {"metric": "moved_while_away", "method": "state"},
                                   {"metric": "m", "method": "probes", "probes": PROBES["probes"]}])
def test_a_check_the_hooks_measure_needs_registered_blind_labels(check):
    tf = {"check": check, "validation": {"approved_by": "someone", "agreement": 1.0}}
    assert verdict._validation_problems(tf, RULE["target_check"]) == ["the target check has no registered blind labels"]


def test_a_check_the_hooks_measure_is_validated_like_a_label_check(tmp_path):
    ok = {"check": PROBES, "validation": {"labels": str(probe_validation(tmp_path / "ok.json"))}}
    assert verdict._validation_problems(ok, RULE["target_check"]) == []
    few = {"check": PROBES, "validation": {"labels": str(probe_validation(tmp_path / "few.json", unaided=20))}}
    assert verdict._validation_problems(few, RULE["target_check"]) == ["validated on 20 no-skill builds, fewer than 24"]
    off = {"check": PROBES, "validation": {"labels": str(probe_validation(tmp_path / "off.json", wrong=6))}}
    assert verdict._validation_problems(off, RULE["target_check"]) == [
        "the check agrees with the blind labels on 0.75 of no-skill builds, below 0.85",
        "the check agrees with the labellers on 9 of the 12 builds they call 'fails', below 0.8",
        "the check agrees with the labellers on 9 of the 12 builds they call 'passes', below 0.8"]
    unbuilt = {"check": PROBES, "validation": {"labels": str(probe_validation(tmp_path / "unbuilt.json", builds=False))}}
    problems = verdict._validation_problems(unbuilt, RULE["target_check"])
    assert len(problems) == 24 and problems[0] == "strip u0 doesn't say which build it came from"


def test_the_video_validates_only_the_position_hook():
    tf = {"check": {"metric": "hp_lost_while_away", "method": "hook"}, "validation": {"hook_validation": "x.json"}}
    problems = verdict._validation_problems(tf, RULE["target_check"])
    assert len(problems) == 1 and problems[0].startswith("the video validates only the position hook")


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
    sha = subprocess.run(["git", "rev-parse", "HEAD"], cwd=repo, check=True, capture_output=True, text=True).stdout.strip()
    assert json.loads((caller / "landing" / "hand-in.json").read_text()) == {"sha": sha, "personal_identity": True}, \
        "this test's commit is by t <t@localhost>, not the agent's own identity"


AGENT = "Cursor Agent <cursoragent@cursor.com>"


def test_a_pushed_commit_that_names_a_person_is_flagged():
    ok = f"{AGENT}\n{AGENT}\nAdd the game\n"
    assert sealed.personal_identity(ok) == []
    assert sealed.personal_identity(f"{AGENT}\n{AGENT}\nAdd\n\nCo-authored-by: Acct <123+Acct@users.noreply.github.com>\n") == []
    assert sealed.personal_identity(f"{AGENT}\n{AGENT}\nAdd\n\nCo-authored-by: Someone <someone@example.com>\n") == [
        "Co-authored-by: Someone <someone@example.com>"]
    assert sealed.personal_identity(f"Someone <someone@example.com>\n{AGENT}\nAdd\n") == ["Someone <someone@example.com>"]
    assert sealed.personal_identity(f"{AGENT}\nSomeone <someone@cursor.com>\nAdd\n") == ["Someone <someone@cursor.com>"]
    text = sealed.hand_in("cursor/w-1-6faa", "the `game/` folder")
    assert "git -c core.hooksPath=/dev/null commit" in text and sealed.IDENTITY_FORMAT in text and "Co-authored-by" in text
