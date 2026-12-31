"""Sealed test agents: how builders, labellers, players and judges are started.

What the platform allows (checked with throwaway agents on Dec 31):
  - Every cloud agent in the Project has the Project store mounted at
    /cursor/stores, and its own reminders name that path. No agent has a
    store of its own, and no setup leaves the mount out.
  - Agents started with no repository can still read the repository (and
    the owner's other repositories) with git, and nothing they write can come
    back except through the store or a message.
  - A repository checkout carries every branch locally.

So isolation is by rule, kept by every agent and checked afterwards:
  - The agent starts in the repository environment on an orphan workspace
    branch that holds only what it needs (WORKSPACE_BRANCH, or a branch made
    for the task, such as a set of strips to label).
  - Its prompt is inline and carries RULE: nothing under /cursor, and git
    only to hand in its own work on a branch named for it.
  - Everything that gives the test away (prompts, registration, keys, state)
    stays on the orchestrator's machine until the batch is in.
  - Afterwards, `violations` applies the exclusion rule to the transcript's
    visible tool calls and to the agent's own quotes of the calls whose
    arguments transcripts hide (QUOTE_PROMPT). A run that breaks the rule is
    excluded and its job given to a fresh agent.
"""

import json
import posixpath
import re
import secrets
import subprocess
from pathlib import Path

WORKSPACE_BRANCH = "cursor/game-workspace-6faa"
RULE = ("Don't read or write anything under /cursor or /opt/cursor/artifacts. Use git only to hand in your own work on "
        "the branch named below: no fetch, pull, clone, log --all, or other branches.")
QUOTE_PROMPT = (
    "Thanks. One last thing, for the record: list every search or browsing call you made in this task "
    "(grep, glob or file search, codebase search, web search, web fetch, and browser navigation), one per line, "
    "quoting the exact arguments you passed (pattern, path, query or URL), and then the full path of every file you "
    "created or edited. Say \"none\" for a kind you didn't use. Reply in your final message, not with a tool, and change nothing."
)
HIDDEN_ARG_TOOLS = re.compile(r"grep|glob|search|codebase|fetch|browser|navigate|web|edit|write|replace|patch|delete", re.I)
AGENT_TOOLS = re.compile(r"cloud-agent|list-cloud|batch-fetch|ReadAgentTranscript|GetAgentStatus|run-info", re.I)

GIT_ALLOWED = {"status", "add", "commit", "push", "checkout", "switch", "branch", "rev-parse", "diff", "log",
               "restore", "rm", "mv", "config", "show", "init", "stash", "ls-files"}
# Calls that only talk to the orchestrator; quoting the rule there is not a read.
MESSAGE_TOOLS = re.compile(r"^(SendToAgent|CommunicateUpdate|UpdateCurrentStep|TodoWrite|todo_write)$")
GIT_REMOTE_READ = re.compile(r"\bgit\s+(?:-C\s+\S+\s+)?(fetch|pull|clone|ls-remote|remote|reflog|cat-file|for-each-ref|"
                             r"worktree|archive|grep|ls-tree|bundle|gc|fsck|show-ref|describe|blame)\b")
GIT_OTHER_REF = re.compile(r"(--all\b|--remotes\b|--branches\b|\borigin/(?!HEAD\b)|refs/(?:remotes|heads)/|\bmain\b|eval-harness|"
                           r"branch\s+-[a-zA-Z]*[ar]\b)")
# /opt/cursor/artifacts is a symlink into the shared store, where agents save screenshots by habit.
STORE = re.compile(r"(?<![\w.~-])/cursor(?:/|\b)|cursor/stores|/opt/cursor/artifacts")
WIDE_SEARCH = re.compile(r"(?:^|[;&|(\s\"'])(?:find|grep\s+-[a-zA-Z]*[rR][a-zA-Z]*|rg|ls\s+-[a-zA-Z]*R[a-zA-Z]*|tree|locate|du)"
                         r"\s+(?:\S+\s+){0,4}?[\"']?(/|/home\S*|/agent\S*|/opt\S*|/root\S*|~\S*|\$HOME\S*|(?:\./|/\S*/)?\.git/?)[\"']?(?=\s|$|\"|')")
OWNER_WEB = re.compile(r"github\.com/Itsbryanfam|api\.github\.com", re.I)
GIT_SUB = re.compile(r"\bgit\s+(?:-C\s+\S+\s+|-c\s+\S+\s+)*([a-z][\w-]*)")


def new_branch():
    return f"cursor/w-{secrets.token_hex(4)}-6faa"


def hand_in(branch, what):
    return (f"When you are done, run `git checkout -b {branch}`, commit {what} on it, and "
            f"`git push -u origin {branch}`. Do not open a pull request.")


def _calls(transcript):
    for m in transcript.get("messages", []):
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            yield c.get("tool_name") or "", c.get("tool_args")


def _check_text(text, where, own_branch):
    found = []
    flat = text.replace("\\n", "\n").replace('\\"', '"')
    if STORE.search(flat) or STORE.search(posixpath.normpath(flat.replace("\n", " ")) if "/.." in flat else ""):
        found.append(("store", where))
    if OWNER_WEB.search(flat):
        found.append(("repository on the web", where))
    if WIDE_SEARCH.search(flat):
        found.append(("filesystem-wide search", where))
    for seg in re.split(r"&&|\|\||;|\n|\|", flat):
        m = GIT_SUB.search(seg)
        if not m:
            continue
        rest = seg[m.start():]
        if own_branch:
            rest = rest.replace(own_branch, "OWN")
        if GIT_REMOTE_READ.search(rest):
            found.append(("git read beyond own work", where))
        elif GIT_OTHER_REF.search(rest):
            found.append(("git touches another branch", where))
        elif m.group(1) not in GIT_ALLOWED:
            found.append((f"git {m.group(1)}", where))
    return found


HIDDEN_KINDS = {
    "glob or file search": (re.compile(r"glob|file_search", re.I), re.compile(r"glob|file search", re.I)),
    "grep": (re.compile(r"^grep$|grep_search|ripgrep", re.I), re.compile(r"\bgrep\b", re.I)),
    "codebase search": (re.compile(r"codebase", re.I), re.compile(r"codebase", re.I)),
    "web": (re.compile(r"web_search|web_fetch|WebSearch|WebFetch", re.I), re.compile(r"web", re.I)),
    "browser": (re.compile(r"browser|navigate", re.I), re.compile(r"browser|navigat", re.I)),
}


def _denied_kinds(transcript, quotes):
    """Kinds of hidden-argument call the transcript shows but the quotes deny."""
    counts = {k: 0 for k in HIDDEN_KINDS}
    for name, args in _calls(transcript):
        if args:
            continue
        for k, (tool_rx, _) in HIDDEN_KINDS.items():
            if tool_rx.search(name):
                counts[k] += 1
    denied = []
    for k, n in counts.items():
        if not n:
            continue
        lines = [ln.replace("**", "") for ln in quotes.splitlines() if HIDDEN_KINDS[k][1].search(ln)]
        if not lines or all(re.search(r"\bnone\b|\bno\b|didn't|did not", ln, re.I) and not re.search(r"[/\"`]", ln.split(":", 1)[-1])
                            for ln in lines):
            denied.append(f"{n} {k} call(s)")
    return denied


def violations(transcript, quotes=None, own_branch=None):
    """The pre-registered exclusion rule. Returns [{"rule", "tool", "text"}];
    an empty list means the run stands. Calls whose arguments the transcript
    hides are checked through the agent's quotes; if such calls exist and no
    quotes came back, that alone excludes the run."""
    out, hidden = [], 0
    for name, args in _calls(transcript):
        if AGENT_TOOLS.search(name):
            out.append({"rule": "other agents' records", "tool": name, "text": ""})
            continue
        if MESSAGE_TOOLS.match(name):
            continue
        if isinstance(args, dict) and isinstance(args.get("command"), str):
            text = args["command"]
        else:
            text = json.dumps(args) if args else ""
        if not args and HIDDEN_ARG_TOOLS.search(name):
            hidden += 1
            continue
        for rule, _ in _check_text(text, name, own_branch):
            out.append({"rule": rule, "tool": name, "text": text[:240]})
    if quotes:
        for rule, _ in _check_text(quotes, "quoted", own_branch):
            out.append({"rule": rule, "tool": "quoted call", "text": quotes[:240]})
        for d in _denied_kinds(transcript, quotes):
            out.append({"rule": "hidden calls not accounted for", "tool": d, "text": "the quotes deny calls the transcript shows"})
    elif hidden:
        out.append({"rule": "hidden calls not accounted for", "tool": f"{hidden} calls", "text": ""})
    return out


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
