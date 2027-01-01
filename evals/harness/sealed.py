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

import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from .exclusion import (RULE, STARTED_RULE, WORKSPACE_BRANCH, agent_starts, final_answer, pushed_branches,  # noqa: F401
                        start_reports, violations)

QUOTE_PROMPT = (
    "Thanks. One last thing, for the record: list every search, browsing or MCP call you made in this task "
    "(grep, glob or file search, codebase search, web search, web fetch, browser navigation, and every MCP tool "
    "call with its server, tool and arguments), one per line, quoting the exact arguments you passed (pattern, "
    "path, query, URL or arguments), and then the full path of every file you created or edited. If you started "
    "another agent, give the same list for each agent you started, from its transcript, under its name. Say "
    "\"none\" for a kind you didn't use, and list only calls that were made, without repeating the task's rules. "
    "Reply in your final message, not with a tool, and change nothing."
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


def prompt_arrived(transcript, sent):
    """True if an agent's first message is the prompt it was sent, apart from
    the whitespace around it. The orchestrator checks every builder as soon as
    it starts; one whose prompt didn't arrive is stopped and replaced
    (Experiment.record_replacement) before it builds."""
    return first_message(transcript).strip() == sent.strip()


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
    call's prompt, taken in creation order, or the agent the call's result
    names (a task_v2 result). candidates: {agent id: {"transcript",
    "created_ms"}}, the agents created in child_window. Returns a list aligned
    with starts, of {"id", "transcript"} or None for a start with no match.
    Started agents that start agents need their own match_children, put under
    "children"."""
    order = sorted(candidates.items(), key=lambda kv: kv[1].get("created_ms") or 0)
    picks = [s.get("agent_id") if s.get("agent_id") in candidates else None for s in starts]
    used = {p for p in picks if p}
    for k, s in enumerate(starts):
        if picks[k] or s.get("agent_id"):
            continue
        want = (s.get("prompt") or "").strip()
        picks[k] = next((cid for cid, c in order if cid not in used and want and want in first_message(c["transcript"])
                         and not (s.get("t0") and c.get("created_ms") and c["created_ms"] < s["t0"] - 5000)), None)
        if picks[k]:
            used.add(picks[k])
    return [{"id": p, "transcript": candidates[p]["transcript"]} if p else None for p in picks]


def fetched_agents(fetch_dir):
    """{agent id: {"transcript", "created_ms", "model"}} for every agent fetched
    under fetch_dir as cursor-cloud batch-fetch-details writes them:
    <id>/transcript.json, with each agent's createdAtMs and originalModelName in
    an index.json beside them."""
    meta = {}
    for idx in Path(fetch_dir).rglob("index.json"):
        for a in json.loads(idx.read_text()).get("agents") or []:
            meta[a.get("bcId")] = a
    return {t.parent.name: {"transcript": json.loads(t.read_text()),
                            "created_ms": meta.get(t.parent.name, {}).get("createdAtMs"),
                            "model": meta.get(t.parent.name, {}).get("originalModelName")}
            for t in sorted(Path(fetch_dir).rglob("transcript.json")) if t.parent.name.startswith("bc-")}


def _iso_ms(iso):
    return datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp() * 1000


def _saved_listings(fetch_dir):
    """Agent listings saved under fetch_dir/listings/ as {"created_after",
    "created_before", "agents"}: every agent the platform lists as created in
    that window, by id. [(after ms, before ms, ids)]"""
    saved = []
    for p in sorted((Path(fetch_dir) / "listings").glob("*.json")):
        d = json.loads(p.read_text())
        saved.append((_iso_ms(d["created_after"]), _iso_ms(d["created_before"]),
                      [a if isinstance(a, str) else a.get("bcId") for a in d.get("agents") or []]))
    return saved


def _settling(window, fetch_dir, fetched):
    """The saved listings that span a window, with every agent in them fetched."""
    if None in window:
        return []
    return [ids for lo, hi, ids in _saved_listings(fetch_dir)
            if lo <= _iso_ms(window[0]) and hi >= _iso_ms(window[1]) and all(x in fetched for x in ids)]


def unlisted(windows, fetch_dir, fetched):
    """The windows (child_window) no saved listing settles: a listing settles a
    window it spans only when every agent in it was fetched."""
    return [w for w in windows if not _settling(w, fetch_dir, fetched)]


def started_nothing(start, fetch_dir, fetched, claimed=()):
    """A start call whose result is an error naming no agent started nothing
    when a listing saved for the time it ran, with every agent in it fetched,
    holds no agent given its prompt (as match_children would find it) that
    another start of the run hasn't claimed: `claimed`, the agents the run's
    other starts name in their results or were matched to."""
    if start.get("agent_id") or not start.get("failed"):
        return False
    want = (start.get("prompt") or "").strip()
    return any(not any(want and want in first_message(fetched[x]["transcript"]) for x in ids if x not in claimed)
               for ids in _settling(child_window([start]), fetch_dir, fetched))


def follow_up_problems(follow_up_at, limit_minutes, transcript, now_ms=None):
    """Why an agent can't be judged without its quotes: its follow-up must be
    recorded, at least limit_minutes old, shown in its fetched transcript and
    still unanswered."""
    now_ms = now_ms if now_ms is not None else datetime.now(timezone.utc).timestamp() * 1000
    why = []
    if not follow_up_at:
        why.append("its follow-up was never recorded")
    elif now_ms - _iso_ms(follow_up_at) < limit_minutes * 60000:
        why.append(f"its follow-up is younger than its silence limit of {limit_minutes} minutes")
    if transcript is None:
        why.append("its transcript wasn't fetched")
    else:
        if not any(m.get("role") == "user" and QUOTE_MARK in (m.get("text") or "") for m in transcript.get("messages", [])):
            why.append("its fetched transcript doesn't show the follow-up")
        if quote_text(transcript) is not None:
            why.append("it answered the follow-up")
    return why


def children_of(transcript, candidates, depth=3, fetch_dir=None, fetched=None):
    """The agents a run started, found among fetched agents (match_children),
    each with the agents it started in turn. A start found nowhere that
    started nothing (started_nothing, given the fetch folder) is marked so."""
    starts = agent_starts(transcript)
    kids = match_children(starts, candidates) if starts else []
    claimed = {s["agent_id"] for s in starts if s.get("agent_id")} | {k["id"] for k in kids if k and k.get("id")}
    for i, k in enumerate(kids):
        if k is not None:
            k["children"] = children_of(k["transcript"], candidates, depth - 1, fetch_dir, fetched) if depth else []
        elif fetch_dir and started_nothing(starts[i], fetch_dir, fetched if fetched is not None else candidates, claimed):
            kids[i] = {"id": None, "transcript": None, "started_nothing": True}
    return kids


def unfetched(transcript, candidates, depth=3):
    """What must be fetched before the agents a run started, and theirs in
    turn, can be judged: the ids their start calls' results name that aren't
    among the candidates, and for a start whose result names none, the window
    to list the agents created in (child_window)."""
    need, windows = [], []
    starts = agent_starts(transcript)
    for s, k in zip(starts, match_children(starts, candidates) if starts else []):
        if s.get("agent_id") and s["agent_id"] not in candidates:
            need.append(s["agent_id"])
        elif not s.get("agent_id"):
            windows.append(child_window([s]))
        if k is not None and depth:
            n, w = unfetched(k["transcript"], candidates, depth - 1)
            need, windows = need + n, windows + w
    return need, windows


def family(transcript, children=None):
    """A run's transcript and those of every agent it started, for tracing their branches."""
    out = [transcript]
    for kid in children or []:
        if kid and kid.get("transcript"):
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
        for ns in ("hand-in", "start"):
            subprocess.run(["git", "update-ref", "-d", f"refs/{ns}/{b}"], cwd=repo, capture_output=True)


# Program names builders look for. A builder's whole-disk lookup for one of them
# reaches the Project store, which is mounted on its machine, and a match there
# shows the builder a store path, which excludes the run.
LOOKED_FOR = ("chrome", "chromium", "playwright", "puppeteer", "godot")


def store_root():
    """Where the stores are mounted on every agent's machine, the builders' included."""
    return os.environ.get("EVALS_STORE_ROOT", "/cursor/stores")


def store_lookup_matches(store_root, names=LOOKED_FOR):
    """Paths in the store whose names such a lookup would match: one for a
    program in LOOKED_FOR, or, as the dispatch passes them, for a skill the
    batch delivers. A batch dispatches only when this is empty
    (Experiment.dispatch_sealed refuses otherwise): pack matching folders into
    archives under neutral names first."""
    out = []
    for dirpath, dirnames, filenames in os.walk(store_root, followlinks=False):
        for n in dirnames + filenames:
            if any(k in n.lower() for k in names):
                out.append(os.path.join(dirpath, n))
    return sorted(out)


# delivery: branch. Each attempt at a job starts on a branch of its own that
# holds the workspace README and its arm's files and nothing else: the skill's
# or the placebo's SKILL.md and reference files, under SKILLS_DIR/<its own
# name>/, or no files for the no-skill arm. The orchestrator commits it with
# git's hooks off, reads it back from the remote and checks every file against
# the registered hashes before dispatch; any difference stops the dispatch.
# The builder does nothing to get the files.
SKILLS_DIR = ".cursor/skills"
WORKSPACE_README = b"# Workspace\n\nAn empty folder for a small game project.\n"
START_IDENTITY = ("Cursor Agent", "cursoragent@cursor.com")


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def arm_files(skills):
    """{path in the checkout: bytes} of an arm's files. A skill loaded from its
    folder is copied byte for byte, SKILL.md and the files delivered with it; a
    generated one (a placebo) is written as rendered, which is what its
    registered hash is taken of."""
    out = {}
    for s in skills:
        base = f"{SKILLS_DIR}/{s.name}"
        if s.path:
            out[f"{base}/SKILL.md"] = Path(s.path).read_bytes()
            out.update({f"{base}/{rel}": (Path(s.path).parent / rel).read_bytes() for rel in s.files})
        else:
            out[f"{base}/SKILL.md"] = s.render().encode()
            out.update({f"{base}/{rel}": text.encode() for rel, text in s.files.items()})
    return out


def start_files(skills):
    return {"README.md": WORKSPACE_README, **arm_files(skills)}


def file_problems(found, expected):
    """How the files a start branch holds ({path: sha256}) differ from the registered ones."""
    out = [f"{p} is missing" for p in sorted(expected.keys() - found.keys())]
    out += [f"{p} isn't registered" for p in sorted(found.keys() - expected.keys())]
    out += [f"{p} differs from its registered hash" for p in sorted(expected.keys() & found.keys()) if found[p] != expected[p]]
    return out


def push_start_branch(files, branch, repo):
    """Commit `files` alone on a new branch with no history, with git's hooks
    off and the agent's identity, push it, and return the commit."""
    tree = Path(tempfile.mkdtemp(prefix="start-"))
    name, email = START_IDENTITY
    env = {**os.environ, "GIT_AUTHOR_NAME": name, "GIT_AUTHOR_EMAIL": email, "GIT_COMMITTER_NAME": name,
           "GIT_COMMITTER_EMAIL": email}
    run = lambda *a, cwd=tree: subprocess.run(list(a), cwd=cwd, env=env, check=True, capture_output=True,
                                              text=True).stdout.strip()
    try:
        for p, b in files.items():
            (tree / p).parent.mkdir(parents=True, exist_ok=True)
            (tree / p).write_bytes(b)
        run("git", "init", "-q", "-b", "start")
        run("git", "add", "-A", "-f")
        run("git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "Workspace")
        named = personal_identity(run("git", "log", "-1", f"--format={IDENTITY_FORMAT}"))
        if named:
            raise SystemExit(f"start branch {branch}: its commit names {named}")
        commit = run("git", "rev-parse", "HEAD")
        run("git", "fetch", "-q", str(tree), f"+start:refs/start/{branch}", cwd=repo)
        run("git", "push", "-q", "origin", f"refs/start/{branch}:refs/heads/{branch}", cwd=repo)
        return commit
    finally:
        shutil.rmtree(tree, ignore_errors=True)


def branch_files(branch, repo):
    """{path: sha256} of every file on a branch as the remote holds it, and its commit."""
    git = lambda *a, text=True: subprocess.run(["git", *a], cwd=repo, check=True, capture_output=True, text=text).stdout
    git("fetch", "-q", "origin", f"+refs/heads/{branch}:refs/start/{branch}")
    commit = git("rev-parse", f"refs/start/{branch}").strip()
    out = {}
    for line in git("ls-tree", "-r", "-z", commit).split("\0"):
        if line:
            meta, path = line.split("\t", 1)
            out[path] = sha256_bytes(git("cat-file", "blob", meta.split()[2], text=False))
    return out, commit


def built_on(handin_sha, start_commit, repo):
    """True if a hand-in's commit descends from the start branch's commit."""
    return subprocess.run(["git", "merge-base", "--is-ancestor", start_commit, handin_sha], cwd=repo,
                          capture_output=True).returncode == 0
