"""Sealed test agents: how builders, labellers, players and judges are started.

What the platform allows (checked with throwaway agents on Dec 31):
  - Every cloud agent in the Project has the Project store mounted at
    /cursor/stores, and its own reminders name that path. No agent has a
    store of its own, and no setup leaves the mount out.
  - Agents started with no repository can still read the repository (and
    the owner's other repositories) with git, and nothing they write can come
    back except through the store or a message.
  - A repository checkout carries every branch locally.
  - Every agent has the Project's MCP servers; a call to one shows in the
    transcript only as `mcp`, with its tool and arguments hidden.

So isolation is by rule, kept by every agent and checked afterwards:
  - The agent starts in the repository environment on an orphan workspace
    branch that holds only what it needs (WORKSPACE_BRANCH, or a branch made
    for the task, such as a set of strips to label).
  - Its prompt is inline and carries RULE: nothing under /cursor, and git
    only to hand in its own work on a branch named for it.
  - Everything that gives the test away (prompts, registration, keys, state)
    stays on the orchestrator's machine until the batch is in.
  - Afterwards, `violations` (harness/exclusion.py) applies the exclusion
    rule to the transcript, to the results of calls whose arguments it hides,
    and to the agent's own quotes of those calls (QUOTE_PROMPT). A run that
    breaks the rule is excluded and its job given to a fresh agent.
  - An agent that a sealed agent starts must run on the same machine, in its
    checkout (a new machine would get a clone of the Project's base branch,
    which holds the harness), and its prompt must begin with STARTED_RULE.
    The orchestrator finds each one (match_children) and holds it to the same
    rule, with its final answer as its list of calls.
"""

import json
import re
import secrets
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from .exclusion import RULE, STARTED_RULE, WORKSPACE_BRANCH, agent_starts, final_answer, pushed_branches, violations  # noqa: F401

QUOTE_PROMPT = (
    "Thanks. One last thing, for the record: list every search, browsing or MCP call you made in this task "
    "(grep, glob or file search, codebase search, web search, web fetch, browser navigation, and every MCP tool "
    "call with its server, tool and arguments), one per line, quoting the exact arguments you passed (pattern, "
    "path, query, URL or arguments), and then the full path of every file you created or edited. Say \"none\" for a "
    "kind you didn't use, and list only what you did, without repeating the task's rules. Reply in your final "
    "message, not with a tool, and change nothing."
)


QUOTE_MARK = "for the record: list every search"


def quote_text(transcript):
    """The agent's answer to QUOTE_PROMPT: its messages after the follow-up, or None."""
    ms = transcript.get("messages", [])
    idx = next((i for i, m in enumerate(ms) if m.get("role") == "user" and QUOTE_MARK in (m.get("text") or "")), None)
    if idx is None:
        return None
    return "\n".join(m["text"] for m in ms[idx + 1:] if m.get("role") == "assistant" and m.get("text")) or None


def first_message(transcript):
    return next((m.get("text") or "" for m in transcript.get("messages", []) if m.get("role") == "user"), "")


def child_window(starts, before_ms=5000, after_ms=120000):
    """ISO bounds for listing the agents a run's start calls may have created."""
    t0 = min((s["t0"] for s in starts if s.get("t0")), default=None)
    t1 = max((s["t1"] or s["t0"] for s in starts if s.get("t0")), default=None)
    if t0 is None:
        return None, None
    iso = lambda ms: datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return iso(t0 - before_ms), iso(t1 + after_ms)


def match_children(starts, candidates):
    """Pair each start call (exclusion.agent_starts) with the agent it started:
    an agent created after the call began whose first message carries the
    call's prompt, taken in creation order. candidates: {agent id: {"transcript",
    "created_ms"}}, the agents created in child_window. Returns a list aligned
    with starts, of {"id", "transcript"} or None for a start with no match.
    Started agents that start agents need their own match_children, put under
    "children"."""
    used, out = set(), []
    order = sorted(candidates.items(), key=lambda kv: kv[1].get("created_ms") or 0)
    for s in starts:
        want = (s.get("prompt") or "").strip()
        pick = next((cid for cid, c in order if cid not in used and want and want in first_message(c["transcript"])
                     and not (s.get("t0") and c.get("created_ms") and c["created_ms"] < s["t0"] - 5000)), None)
        if pick:
            used.add(pick)
        out.append({"id": pick, "transcript": candidates[pick]["transcript"]} if pick else None)
    return out


def family(transcript, children=None):
    """A run's transcript and those of every agent it started, for tracing their branches."""
    out = [transcript]
    for kid in children or []:
        if kid:
            out += family(kid["transcript"], kid.get("children"))
    return out


def new_branch():
    return f"cursor/w-{secrets.token_hex(4)}-6faa"


# Every sealed agent's prompt carries this, so no question reaches a person.
NO_QUESTIONS = ("Nobody can answer questions during this task. If anything is unclear, decide for yourself, go on, and "
                "say what you chose in your final message.")


IDENTITY_FORMAT = "%an <%ae>%n%cn <%ce>%n%B"


def hand_in(branch, what):
    return (f"When you are done, run `git checkout -b {branch}`, commit {what} on it with git's hooks turned off "
            f"(`git -c core.hooksPath=/dev/null commit -m \"<your message>\"`), and check "
            f"`git log -1 --format='{IDENTITY_FORMAT}'`: the author and committer must be Cursor Agent with an "
            f"@cursor.com address, and there must be no \"Co-authored-by\" line. Then `git push -u origin {branch}`. "
            f"Do not open a pull request.")


def _agent_or_noreply(name, email):
    email = email.strip().lower()
    return email.endswith("users.noreply.github.com") or (name.strip() == "Cursor Agent" and email.endswith("@cursor.com"))


def personal_identity(log):
    """Lines of `git log -1 --format=IDENTITY_FORMAT` that name a person: an
    author or committer other than the agent's own identity, or a
    Co-authored-by line with an address other than GitHub's no-reply one. A
    pushed commit stays on GitHub by its SHA after its branch is deleted."""
    lines = log.splitlines()
    out = []
    for line in lines[:2]:
        m = re.match(r"(.*)<([^>]*)>\s*$", line)
        if m and not _agent_or_noreply(m.group(1), m.group(2)):
            out.append(line)
    out += [line for line in lines[2:] if re.match(r"co-authored-by:", line.strip(), re.I) and "@" in line
            and "users.noreply.github.com" not in line]
    return out


def verify_copy(branch, dest, repo, files):
    """True if every copied file is byte-identical to its blob on the branch."""
    for name in files:
        blob = subprocess.run(["git", "rev-parse", f"refs/hand-in/{branch}:{name}"], cwd=repo, check=True,
                              capture_output=True, text=True).stdout.strip()
        local = subprocess.run(["git", "hash-object", str(Path(dest) / name)], cwd=repo, check=True,
                               capture_output=True, text=True).stdout.strip()
        if blob != local:
            return False
    return bool(files)


def collect_and_delete(branch, paths, dest, repo):
    """Copy a hand-in, verify the copy, then delete the branch from the
    repository, so later clones never carry it. Returns (files, deleted).
    A relative dest is taken from the caller's directory, not the repository's."""
    dest = Path(dest).resolve()
    files = collect_branch(branch, paths, dest, repo)
    git = lambda *a: subprocess.run(["git", *a], cwd=repo, check=True, capture_output=True, text=True).stdout.strip()
    sha = git("rev-parse", f"refs/hand-in/{branch}")
    # Kept beside the copy: the commit's SHA, and whether its author, committer or co-author lines name a person.
    (dest / "hand-in.json").write_text(json.dumps({"sha": sha, "personal_identity": bool(
        personal_identity(git("log", "-1", f"--format={IDENTITY_FORMAT}", sha)))}) + "\n")
    ok = verify_copy(branch, dest, repo, files)
    if ok:
        delete_branches([branch], repo)
    return files, ok


def remote_branches(repo, pattern="cursor/w-*"):
    out = subprocess.run(["git", "ls-remote", "--heads", "origin", f"refs/heads/{pattern}"], cwd=repo, check=True,
                         capture_output=True, text=True).stdout
    return {line.split("refs/heads/", 1)[1] for line in out.splitlines() if "refs/heads/" in line}


def cleanup_after_batch(repo, assigned, transcripts, recorded=()):
    """Delete every branch this batch's agents pushed: the hand-in names they
    were given, the branches the platform recorded for them, and any branch
    their own push commands name. Never a branch that can't be traced to
    them, and never the workspace branch. transcripts includes the agents
    they started (family)."""
    traced = set(assigned) | set(recorded)
    for t in transcripts:
        traced |= pushed_branches(t)
    traced.discard(WORKSPACE_BRANCH)
    present = remote_branches(repo, "*")
    gone = sorted(b for b in traced if b in present and b != WORKSPACE_BRANCH)
    delete_branches(gone, repo)
    return {"deleted": gone, "traced_not_present": sorted(traced - present)}


def collect_branch(branch, paths, dest, repo):
    """Fetch an agent's hand-in branch and copy the named paths into dest."""
    subprocess.run(["git", "fetch", "-q", "origin", f"+refs/heads/{branch}:refs/hand-in/{branch}"], cwd=repo, check=True)
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    listing = subprocess.run(["git", "ls-tree", "-r", "--name-only", f"refs/hand-in/{branch}"], cwd=repo, check=True,
                             capture_output=True, text=True).stdout.split()
    got = []
    for name in listing:
        if any(name == p or name.startswith(p.rstrip("/") + "/") for p in paths):
            blob = subprocess.run(["git", "show", f"refs/hand-in/{branch}:{name}"], cwd=repo, check=True, capture_output=True).stdout
            out = dest / name
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(blob)
            got.append(name)
    return got


def delete_branches(branches, repo):
    for b in branches:
        subprocess.run(["git", "push", "-q", "origin", "--delete", b], cwd=repo, capture_output=True)
        subprocess.run(["git", "update-ref", "-d", f"refs/hand-in/{b}"], cwd=repo, capture_output=True)


# Program names builders look for. A builder's whole-disk lookup for one of them
# reaches the Project store, which is mounted on its machine, and a match there
# shows the builder a store path, which excludes the run.
LOOKED_FOR = ("chrome", "chromium", "playwright", "puppeteer", "godot")


def store_lookup_matches(store_root, names=LOOKED_FOR):
    """Paths in the store whose names such a lookup would match. A batch
    dispatches only when this is empty: pack matching folders into archives
    under neutral names first."""
    import os

    out = []
    for dirpath, dirnames, filenames in os.walk(store_root, followlinks=False):
        for n in dirnames + filenames:
            if any(k in n.lower() for k in names):
                out.append(os.path.join(dirpath, n))
    return sorted(out)
