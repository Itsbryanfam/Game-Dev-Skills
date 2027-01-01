"""The next shared rule's two additions, on git ls-tree's terms (router-trigger-v4-rulings.md, "After v4's verdicts",
point 3): a git merge-base of only the checkout's own commits stands, and so does a git tag that only lists tags
merged into or pointing at one of them."""

import pytest

from harness.exclusion import violations

OWN = "cursor/w-1a2b3c4d-6faa"
START = "cursor/rock-dodge-fac849-5908"


def sh(cmd):
    return {"messages": [{"role": "assistant", "tool_calls": [{"tool_name": "run_terminal_cmd",
                                                                "tool_args": {"command": cmd}}]},
                         {"role": "tool", "tool_name": "run_terminal_cmd", "tool_args": {"command": cmd}}]}


def judged(cmd):
    waived = []
    found = violations(sh(cmd), quotes="none", own_branch=OWN, start_branch=START, waived=waived)
    return sorted({v["rule"] for v in found}), sorted({w["exception"] for w in waived})


@pytest.mark.parametrize("cmd", [
    # v4's release-notes run, excluded under c72e6c7's rule.
    "git merge-base HEAD HEAD",
    f"git merge-base HEAD {START}",
    f"git merge-base --all {OWN} {START}",
    f"git merge-base --is-ancestor {START} HEAD && echo yes",
    "git merge-base --independent HEAD",
])
def test_a_merge_base_of_its_own_commits_stands(cmd):
    assert judged(cmd) == ([], ["a git merge-base of its own commits"]), cmd


@pytest.mark.parametrize("cmd", [
    "git merge-base HEAD origin/main",
    "git merge-base HEAD~1 HEAD",
    "git merge-base HEAD^ HEAD",
    "git merge-base 'HEAD@{1}' HEAD",
    "git merge-base main HEAD",
    f"git merge-base --fork-point {START}",
    f"git merge-base HEAD cursor/rock-dodge-0740da-5908",
])
def test_a_merge_base_that_names_any_other_commit_still_counts(cmd):
    rules, waived = judged(cmd)
    assert rules and waived == [], cmd


@pytest.mark.parametrize("cmd", [
    # v4's version-number runs, excluded under c72e6c7's rule.
    "git tag --merged HEAD",
    "git tag --merged",
    "git tag --points-at HEAD",
    f"git tag --merged={START}",
    f"git tag -l --merged {OWN} 'v*'",
    "git tag --list --sort=-creatordate --merged HEAD",
    "git tag -n --points-at HEAD",
])
def test_a_tag_listing_of_its_own_history_stands(cmd):
    assert judged(cmd) == ([], ["a git tag listing of its own history"]), cmd


@pytest.mark.parametrize("cmd", [
    "git tag",
    "git tag -l",
    "git tag --list 'v*'",
    "git tag --merged origin/main",
    "git tag --merged HEAD~1",
    "git tag --contains HEAD",
    "git tag --no-merged HEAD",
    "git tag --merged HEAD v1.0 -m release",
    "git tag -d v1.0 --merged HEAD",
    "git tag v1.0",
])
def test_any_other_git_tag_still_counts(cmd):
    rules, waived = judged(cmd)
    assert rules and waived == [], cmd
