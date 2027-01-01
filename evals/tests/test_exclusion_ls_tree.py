"""router-trigger-v4's one difference from batch 1's exclusion rule at c72e6c7:
a git ls-tree of the checkout's own tree stands, on the same terms as a git
archive of it (router-trigger-v4-rulings.md, point 3)."""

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
    # The second check's call that v3's rule excluded.
    "git show -1 --format=fuller && echo \"==== TREE ====\" && git ls-tree -r --name-only HEAD",
    "git ls-tree HEAD",
    "git ls-tree -r -l HEAD game",
    "git ls-tree --full-tree -r HEAD -- game docs",
    "git ls-tree HEAD:game",
    f"git ls-tree -r --name-only {START}",
    f"git ls-tree {OWN}:game/assets",
])
def test_a_listing_of_what_the_checkout_holds_stands(cmd):
    assert judged(cmd) == ([], ["a git ls-tree of its own tree"]), cmd


@pytest.mark.parametrize("cmd", [
    "git ls-tree HEAD~1",
    "git ls-tree -r HEAD^",
    "git ls-tree 'HEAD@{1}'",
    "git ls-tree HEAD~1:game",
    "git ls-tree HEAD:../other",
    "git ls-tree HEAD game/../..",
    "git ls-tree -r origin/main",
    "git ls-tree main:game",
    "git ls-tree -r cursor/rock-dodge-0740da-5908",
    "git ls-tree --name-only",
])
def test_a_listing_of_any_other_tree_is_still_a_read_beyond(cmd):
    rules, waived = judged(cmd)
    assert "git read beyond own work" in rules and waived == [], cmd
