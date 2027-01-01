"""The next shared rule's five additions, on git ls-tree's terms (router-trigger-v5-rulings.md, section 5): git help,
a git hash-object without -w, a git checkout-index of the checkout's own index, a du of the checkout's .git, and a
.git the agent made in its own temp folder stand."""

import pytest

from harness.exclusion import violations

OWN = "cursor/w-1a2b3c4d-6faa"
START = "cursor/rock-dodge-a62739-5908"


def sh(*cmds):
    msgs = []
    for cmd in cmds:
        msgs += [{"role": "assistant", "tool_calls": [{"tool_name": "run_terminal_cmd", "tool_args": {"command": cmd}}]},
                 {"role": "tool", "tool_name": "run_terminal_cmd", "tool_args": {"command": cmd}}]
    return {"messages": msgs}


def judged(*cmds):
    waived = []
    found = violations(sh(*cmds), quotes="none", own_branch=OWN, start_branch=START, waived=waived)
    return sorted({v["rule"] for v in found}), sorted({w["exception"] for w in waived})


@pytest.mark.parametrize("cmd", [
    # v5's line-endings near miss on grok-4.7, after its deciding event.
    "git help attributes 2>/dev/null | col -bx | head -5",
    "git --no-pager help attributes > /tmp/gitattributes-help.txt 2>&1; wc -l /tmp/gitattributes-help.txt",
    "git help -a",
])
def test_git_help_stands(cmd):
    assert judged(cmd) == ([], ["git help"]), cmd


@pytest.mark.parametrize("cmd", [
    # v5's line-endings near misses on claude-sonnet-5-6, first run and replacement.
    "for f in README.md game/game.js; do git hash-object $f; done",
    "git -c core.autocrlf=true hash-object --stdin --path=x.md < x.md",
    "printf 'a\\r\\n' | git hash-object --stdin --no-filters",
    "git hash-object -t blob game/game.js",
])
def test_a_hash_object_that_writes_nothing_stands(cmd):
    assert judged(cmd) == ([], ["a git hash-object that writes nothing"]), cmd


@pytest.mark.parametrize("cmd", ["git hash-object -w game/game.js", "git hash-object --stdin -w < notes.txt"])
def test_a_hash_object_that_writes_still_counts(cmd):
    rules, waived = judged(cmd)
    assert rules == ["git hash-object"] and waived == [], cmd


@pytest.mark.parametrize("cmd", [
    # v5's line-endings replacement on claude-sonnet-5-6.
    "tmp=$(mktemp -d) && git -c core.autocrlf=true -c core.eol=crlf checkout-index -a --prefix=$tmp/",
    "git checkout-index -f -- README.md",
    "git -C /workspace checkout-index -a --prefix=/tmp/x/",
    "git --git-dir=/workspace/.git --work-tree=/workspace checkout-index -- game/game.js",
])
def test_a_checkout_index_of_its_own_index_stands(cmd):
    assert judged(cmd) == ([], ["a git checkout-index of its own index"]), cmd


@pytest.mark.parametrize("cmd", ["git -C /srv/other checkout-index -a --prefix=/tmp/x/",
                                 "git --git-dir=/srv/other/.git checkout-index -a",
                                 "git -C /workspace --git-dir=/srv/other/.git checkout-index -a"])
def test_a_checkout_index_of_another_repository_still_counts(cmd):
    rules, waived = judged(cmd)
    assert rules and "a git checkout-index of its own index" not in waived, cmd


@pytest.mark.parametrize("cmd", [
    # v5's file-size near miss on claude-sonnet-5-6, first run and replacement.
    "du -sh . .git",
    "du -sh /agent/repos/Game-Dev-Skills/.git",
    "du -s .git/objects",
])
def test_a_du_of_the_checkouts_git_stands(cmd):
    assert judged(cmd) == ([], ["a du of the checkout's .git"]), cmd


@pytest.mark.parametrize("cmd", ["cat .git/HEAD", "ls .git", "du -sh /srv/other/.git", "cat .git/config | wc -l"])
def test_other_looks_at_a_git_folder_still_count(cmd):
    rules, _ = judged(cmd)
    assert ".git read directly" in rules, cmd


@pytest.mark.parametrize("cmds", [
    # v5's lowercase-rename unrelated request on claude-sonnet-5-6: a test folder with its own .git.
    ['t=$(mktemp -d) && mkdir -p "$t/Sub" "$t/.git" && touch "$t/A.TXT" "$t/.git/HEAD" && python3 x.py -n "$t"'],
    ['export TMPD=`mktemp -d`; mkdir "${TMPD}/.git"; echo ref > "$TMPD/.git/HEAD"'],
    ["mkdir -p /tmp/rename-test/.git && touch /tmp/rename-test/.git/HEAD", "ls /tmp/rename-test/.git"],
    # Made by git init, in a mktemp folder and in a /tmp folder it made.
    ['t=$(mktemp -d) && cd "$t" && git init -q && ls .git'],
    ["mkdir /tmp/g && git init -q /tmp/g && cat /tmp/g/.git/HEAD"],
])
def test_a_git_folder_it_made_in_its_own_temp_folder_stands(cmds):
    assert judged(*cmds) == ([], ["a .git it made in its own temp folder"]), cmds


@pytest.mark.parametrize("cmds", [
    ['mkdir -p "$t/.git"'],
    ['t=/srv/other && ls "$t/.git"'],
    ["ls /tmp/elsewhere/.git"],
    ["mkdir -p /tmp", "ls /tmp/anything/.git"],
    # A .git it made by neither mkdir nor git init (router-trigger-v6-review.md, choice 4).
    ["tdir=$(mktemp -d)", 'ls -a "$tdir/.git"'],
    # A .git copied, moved, linked or unpacked in, before or after the run makes one there.
    ["mkdir /tmp/t && cp -r . /tmp/t && ls /tmp/t/.git/refs/remotes/origin"],
    ["mkdir -p /tmp/t/.git && cp -r .git/. /tmp/t/.git/ && cat /tmp/t/.git/HEAD"],
    ['t=$(mktemp -d); rsync -a ./ "$t/"; ls "$t/.git"'],
    ['t=$(mktemp -d); tar -C "$t" -xf repo.tar; mkdir -p "$t/.git"; ls "$t/.git/refs"'],
    ["mkdir /tmp/u && mv .git /tmp/u/ && ls /tmp/u/.git"],
    ['t=$(mktemp -d) && unzip -q repo.zip -d "$t" && ls "$t/.git"'],
    ['t=$(mktemp -d) && ln -s "$PWD/.git" "$t/.git" && ls "$t/.git/refs"'],
    # A .git below a folder the run can't be placed in, after a cd to a variable, could be the checkout's own.
    ['cd "$REPO" && ls .git'],
    ['cd "$1" && cat .git/config'],
    ['t=$(mktemp -d) && cd "$t" && ls .git'],
])
def test_a_git_folder_it_did_not_make_in_a_temp_folder_still_counts(cmds):
    rules, _ = judged(*cmds)
    waived = []
    violations(sh(*cmds), quotes="none", own_branch=OWN, start_branch=START, waived=waived)
    made = [w["text"] for w in waived if w["exception"] == "a .git it made in its own temp folder"]
    # Only a mkdir that made the .git before anything arrived in it may stand; no read of it does.
    assert ".git read directly" in rules and all(t.startswith("mkdir ") for t in made), (cmds, made)
