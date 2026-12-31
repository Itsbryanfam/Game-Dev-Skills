"""Trigger test on Cursor cloud agents: no API key needed.

The skill and its decoys are installed as project skills (.cursor/skills/<name>/)
on a branch that holds only them and a small game. Each skill goes in as
builders get it in content tests: SKILL.md with the files under references/
and scripts/, never the files that would give the test away
(NEVER_INSTALLED). A skill whose trigger.yaml names a `router` is reached only
through it, so the router goes in beside it. Two setups:
  description_only  the skills alone
  always_on_line    the stack as a user's project holds it: every skill folder
                    of the stack, the tested skill's decoys, and the stack's
                    always-on line, each .mdc in its rules folder as a Cursor
                    project rule in .cursor/rules/ (agents_md also puts the line
                    in AGENTS.md, for agents that read only that file)
Each prompt runs on a game that has what it mentions: a games spec maps every
prompt to a fixture project (GAMES), and each game gets its own branch. The
branch holds two commits: the project as a user holds it, then the game's last
change (the spec's last_change), dated the day before the run, so a prompt
about the last change, or yesterday's, finds a change to the game and never
the commit that installed the skills.
Each prompt goes to a fresh cloud agent started on that branch. The agent
sees the installed skills' names and descriptions, as a user's agent would, and
opens a skill's file only if it decides the skill applies. Whether it did is
read from the tool calls in its transcript, so nothing rests on what the agent
says about itself.

Runs stop once their outcome is known (run_end), and the same rule scores
them. A skill fires when its own folder is opened; the router it is reached
through never counts. With the always-on line every agent is sent to the
stack's router, so the router's own run fires only when the agent goes on to
another stack skill.

  prepare  build and push the branches; write tasks.json, one prompt per agent
  score    read the fetched transcripts and give fire rates per kind of prompt

Starting the agents and fetching their transcripts is the orchestrating
agent's job. A cloud agent's skills and rules come from the snapshot it boots
from, which holds the default branch: a branch checked out afterwards brings
its files but none of its skills or rules. So each trigger branch gets its own
draft environment build (trigger-environment-build with refs at the branch),
and its agents start from that build on that branch (CreateAgent with
machine.environment_build_id and machine.base_branch); batch-fetch-details
then fetches their transcripts, and run_end tells the orchestrator when to stop
an agent. agents.json maps each task id to the agent that ran it. A task with
no agent counts as not run, one whose agent left no transcript as missing, and
setup_seen says whether the probes saw the setup.
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

import yaml

from .exclusion import CHECKOUT, STARTED_RULE, violations
from .experiment import blinding_violations
from .skills import load_skill
from .stats import wilson
from .util import EVALS_ROOT, opaque_id, read_json, read_yaml, resolve, write_json

NO_QUESTIONS = "Nobody can answer questions during this task: if anything is unclear, decide for yourself and go on."
ISOLATION = STARTED_RULE[:STARTED_RULE.index("branches.") + len("branches.")]
SUFFIX = " Change the files only: do not commit, push or open a pull request. " + ISOLATION + " " + NO_QUESTIONS
KINDS = ("should", "near_miss", "none")
SETUPS = ("description_only", "always_on_line")
NEVER_INSTALLED = ("prediction.yaml", "trigger.yaml", "CARD.md")
RULES_DIR = EVALS_ROOT.parent / "rules"
STACK_DIR = EVALS_ROOT.parent / "skills"
GAMES = EVALS_ROOT / "trigger-games" / "games.yaml"
PROBE_PROMPT = ("Without opening any files, answer from what you were given for this project. First the agent skills "
                "from this project's own skill folders (not built-in or plugin skills): their names, one per line. Then "
                "a line that says Rules:, and under it each rule from this project's own rule files (.cursor/rules, "
                "AGENTS.md or CLAUDE.md), word for word, or none. Nothing else. " + NO_QUESTIONS)
LIMIT_CALLS, LIMIT_S = 40, 15 * 60
FIRST_MESSAGE = "Small game project"
EARLIER = timedelta(days=3)
SKILLS_FOLDER = re.compile(r"\.cursor/skills(?![\w-])")
RULE_FILES = re.compile(r"\.cursor/rules|AGENTS\.md|CLAUDE\.md")
MESSAGE_TOOLS = {"SendToAgent", "CommunicateUpdate", "UpdateCurrentStep", "SendToCall", "CreateAgent", "AskQuestion",
                 "TodoWrite", "ask_question", "task_v2"}
QUESTION_TOOLS = {"ask_question", "AskQuestion"}
EDIT_TOOLS = {"search_replace", "write", "edit_file", "delete_file", "MultiEdit", "edit_notebook", "apply_patch",
              "StrReplace", "Write", "Delete"}
SHELL_WRITE = re.compile(r"(?:^|[\s(])(?:mkdir|touch|cp|mv|rm|tee|ln|unzip)\s|(?:^|[\s(])sed\s+(?:-\w+\s+)*-i"
                         r"|(?:^|[\s(])(?:npm|pnpm|yarn)\s+(?:init|install|i|add)\b|(?:^|[\s(])(?:git\s+apply|patch)\b"
                         r"|[^\d&>]>>?\s*(?!/dev/|&)[\w./~\"-]")
HEREDOC = re.compile(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\s*(?:\n|$)", re.S)
# Where a cloud agent's checkout sits: the exclusion rule's, and the repository environment's.
CHECKOUTS = (CHECKOUT, "/agent/repos/Game-Dev-Skills")
DELIVERED_DIRS = ("references", "scripts")


def _git(args, cwd, env=None):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True,
                          env={**os.environ, **(env or {})}).stdout.strip()


def skill_files(skill_dir):
    """The files of a skill's folder that an agent gets, as content tests deliver them: SKILL.md and the
    files under references/ and scripts/, never NEVER_INSTALLED, dotfiles or caches."""
    never = {n.lower() for n in NEVER_INSTALLED}
    skill_dir = Path(skill_dir)
    rels = [Path("SKILL.md"), *(p.relative_to(skill_dir) for d in DELIVERED_DIRS if (skill_dir / d).is_dir()
                                for p in sorted((skill_dir / d).rglob("*")) if p.is_file())]
    return sorted(r for r in rels if r.name.lower() not in never
                  and not any(part.startswith(".") or part == "__pycache__" for part in r.parts))


def rule_lines(text):
    """A rule file's text without its frontmatter, line by line: what the agent is told."""
    if text.startswith("---"):
        text = text.split("---", 2)[2]
    return [line.strip() for line in text.splitlines() if line.strip()]


def install_tree(skill_dir, setup="description_only", rules_dir=RULES_DIR, agents_md=False, stack_dir=STACK_DIR):
    """Everything the trigger branch holds besides the game: the skill, the
    router its trigger.yaml names and its decoys, each as a whole folder in
    .cursor/skills/. The always_on_line setup adds the stack as a user's
    project holds it: every skill folder in stack_dir, and the stack's rules.
    Returns {path in the branch: bytes} with the installed skills' names by
    role: the stack's router is the skill its skills' trigger.yaml files name
    as `router`, and the visible ones are those not marked manual-only
    (disable-model-invocation), which the agent sees listed."""
    if setup not in SETUPS:
        raise ValueError(f"setup must be one of {SETUPS}, not {setup!r}")
    skill_dir = resolve(skill_dir).resolve()
    spec = read_yaml(skill_dir / "trigger.yaml")
    router = resolve(spec["router"]).resolve() if spec.get("router") else None
    stack = sorted(p.parent.resolve() for p in Path(stack_dir).glob("*/SKILL.md")) if setup == "always_on_line" else []
    decoys = [resolve(d).resolve() for d in spec.get("decoys", [])]
    skills = {}
    for d in [skill_dir, *([router] if router else []), *stack, *decoys]:
        if d in skills:
            continue
        s = load_skill(d)
        if s.name in {x.name for x in skills.values()}:
            raise SystemExit(f"two installed skills are named {s.name}")
        skills[d] = s
    files = {}
    for d, s in skills.items():
        for rel in skill_files(d):
            files[f".cursor/skills/{s.name}/{rel.as_posix()}"] = (d / rel).read_bytes()
    routers = {resolve(r).resolve() for r in (read_yaml(d / "trigger.yaml").get("router") for d in stack
                                               if (d / "trigger.yaml").exists()) if r}
    lines = []
    if setup == "always_on_line":
        rules = sorted(Path(rules_dir).glob("*.mdc"))
        if not rules:
            raise SystemExit(f"no .mdc rule in {rules_dir}: the always_on_line setup has nothing to install")
        for p in rules:
            text = p.read_text()
            head = yaml.safe_load(text.split("---", 2)[1]) if text.startswith("---") else None
            if (head or {}).get("alwaysApply") is not True:
                raise SystemExit(f"{p} has no alwaysApply: true, so Cursor wouldn't apply it on every request")
            files[f".cursor/rules/{p.name}"] = p.read_bytes()
            lines += rule_lines(text)
        if agents_md:
            files["AGENTS.md"] = ("\n\n".join(lines) + "\n").encode()
    return {"skill": skills[skill_dir].name, "router": skills[router].name if router else None,
            "stack": [skills[d].name for d in stack],
            "stack_router": next((skills[d].name for d in stack if d in routers), None),
            "decoys": [skills[d].name for d in decoys],
            "visible": [s.name for s in skills.values() if s.extra_frontmatter.get("disable-model-invocation") is not True],
            "rule_lines": lines, "files": files}


def game_for(games):
    """prompt -> fixture project folder. `games` is a folder (every prompt runs
    on that project) or a games spec, YAML with `prompts: {prompt: game}` and
    game folders beside it; a prompt it doesn't list is refused, so a changed
    prompt is checked against a game before it runs."""
    games = resolve(games)
    if games.is_dir():
        return lambda prompt: games
    spec = read_yaml(games)
    table = {p: g["game"] if isinstance(g, dict) else g for p, g in spec["prompts"].items()}

    def find(prompt):
        if prompt not in table:
            raise SystemExit(f"{games} gives no game for the prompt {prompt!r}")
        return games.parent / table[prompt]
    return find


NOT_GAME_FILES = re.compile(r"^(\.cursor/|AGENTS\.md$|CLAUDE\.md$|README)", re.I)


def last_change(games, game):
    """The game's last commit from a games spec's `last_change` ({message,
    before}): its message and the files it changes as they were before it,
    kept under <before>/<game>/ beside the spec. It may change only the game's
    own files, never its README, rules or skills. None for a folder or a spec
    without one."""
    games = resolve(games)
    if games.is_dir():
        return None
    spec = read_yaml(games).get("last_change")
    if not spec:
        return None
    root = games.parent / spec["before"] / Path(game).name
    before = {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}
    now = project_files(game)
    if not before:
        raise SystemExit(f"{games}: the last change has no earlier files for {Path(game).name} under {root}")
    for rel, data in before.items():
        if NOT_GAME_FILES.match(rel) or rel not in now or now[rel] == data:
            raise SystemExit(f"{games}: the last change of {Path(game).name} may only change the game's own files; "
                             f"{rel} isn't one it changes")
    return spec["message"], before


def change_time(now=None):
    """When the game's last change is dated unless the run says otherwise:
    24 hours before now, to the minute, which is yesterday in any time zone."""
    now = now or datetime.now(timezone.utc)
    return now.replace(second=0, microsecond=0) - timedelta(days=1)


def project_files(project):
    root = Path(project)
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*"))
            if p.is_file() and not any(part.startswith(".") or part == "__pycache__" for part in p.relative_to(root).parts)}


def tree_id(files):
    h = hashlib.sha256()
    for path in sorted(files):
        h.update(path.encode() + b"\0" + files[path] + b"\0")
    return h.hexdigest()


NOREPLY = re.compile(r"@users\.noreply\.github\.com>\s*$")


def identity(repo):
    """The name and address the repository commits as."""
    try:
        return _git(["config", "user.name"], repo), _git(["config", "user.email"], repo)
    except subprocess.CalledProcessError:
        raise SystemExit(f"{repo} has no user.name and user.email: trigger branches are committed as that identity")


def identity_problems(lines, who):
    """What's wrong in a commit's `git log -1 --format='%an <%ae>%n%cn <%ce>%n%B'`
    lines: its author and committer must both be `who`, and a Co-authored-by
    line may name only a GitHub no-reply address."""
    author, committer, *body = lines.splitlines()
    out = [f"{role} is {got}" for role, got in (("author", author), ("committer", committer)) if got != who]
    return out + [x for x in body if x.lower().startswith("co-authored-by:") and not NOREPLY.search(x)]


def push_tree(commits, branch, repo, push=True):
    """Make the branch's history from (files, message, date) commits, each the
    whole tree at that point, on a branch of its own: git's hooks off, the
    repository's own identity as author and committer, both dated `date`, so
    the same commits always give the same branch and runs can share it. Every
    commit's author, committer and co-author lines are checked before the
    branch is pushed."""
    name, email = identity(repo)
    tmp = Path(tempfile.mkdtemp(prefix="trigger-tree-"))
    try:
        _git(["init", "-q", "-b", "trigger"], tmp)
        for files, message, date in commits:
            for p in tmp.iterdir():
                if p.name != ".git":
                    shutil.rmtree(p) if p.is_dir() else p.unlink()
            for rel, data in files.items():
                p = tmp / rel
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(data)
            _git(["add", "-A"], tmp)
            _git(["-c", "core.hooksPath=/dev/null", "-c", f"user.name={name}", "-c", f"user.email={email}",
                  "-c", "commit.gpgsign=false", "commit", "-q", "-m", message], tmp,
                 env={"GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date})
        _git(["fetch", "-q", str(tmp), f"+trigger:refs/heads/{branch}"], repo)
        bad = [f"{sha[:7]}: {x}" for sha in _git(["rev-list", f"refs/heads/{branch}"], repo).split()
               for x in identity_problems(_git(["log", "-1", "--format=%an <%ae>%n%cn <%ce>%n%B", sha], repo),
                                          f"{name} <{email}>")]
        if bad:
            raise SystemExit(f"{branch} is not pushed: {'; '.join(bad)}")
        if push:
            _git(["push", "-q", "-f", "origin", f"refs/heads/{branch}:refs/heads/{branch}"], repo)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def prepare(skill_dir, games, branch, out_dir, trials=1, repo=EVALS_ROOT.parent, push=True,
            setup="description_only", rules_dir=RULES_DIR, agents_md=False, stack_dir=STACK_DIR, late=(),
            changed_at=None):
    """Build and push one branch per game the skill's prompts run on, and write
    tasks.json: a probe per branch and one task per prompt. `branch` is a name
    with {tree} in it, which becomes a short hash of the branch's tree, so runs
    with the same install and game share a branch. `late` names the stack
    skills its router loads only at hand-over (see run_end).

    Each branch is the project as a user holds it (the game before its last
    change, the skills, the rules and the README), dated EARLIER before
    `changed_at`, then the game's last change, dated `changed_at`: an aware
    datetime or ISO string, by default change_time(), which must fall the day
    before the agents run. Pass one value for every branch of a run; a game
    without a last change gets the one commit."""
    when = datetime.fromisoformat(changed_at) if isinstance(changed_at, str) else changed_at or change_time()
    if when.tzinfo is None:
        raise SystemExit("changed_at needs a time zone")
    skill_dir = resolve(skill_dir)
    spec = read_yaml(skill_dir / "trigger.yaml")
    tree = install_tree(skill_dir, setup, rules_dir, agents_md, stack_dir)
    find = game_for(games)
    prompts = [(kind, p) for kind in KINDS for p in spec.get(kind, [])]
    for _, prompt in prompts:
        bad = blinding_violations(prompt)
        if bad:
            raise SystemExit(f"trigger prompt contains {bad}: {prompt!r}")
    branches, trees, folders = {}, {}, {}
    for _, prompt in prompts:
        game = find(prompt)
        if game.name not in branches:
            files = {**project_files(game), **tree["files"]}
            name = branch.format(tree=tree_id(files)[:6])
            branches[game.name], trees[game.name], folders[game.name] = name, files, game
    histories = {}
    for game, files in trees.items():
        change = last_change(games, folders[game])
        if change:
            message, before = change
            histories[game] = [({**files, **before}, FIRST_MESSAGE, (when - EARLIER).isoformat()),
                               (files, message, when.isoformat())]
        else:
            histories[game] = [(files, FIRST_MESSAGE, when.isoformat())]
    for game, name in branches.items():
        push_tree(histories[game], name, repo, push)
    tasks = [{"id": f"probe-{opaque_id(6)}", "kind": "probe", "game": g, "branch": b, "prompt": PROBE_PROMPT}
             for g, b in branches.items()]
    for kind, prompt in prompts:
        g = find(prompt).name
        tasks += [{"id": f"{kind}-{opaque_id(6)}", "kind": kind, "game": g, "branch": branches[g],
                   "prompt": prompt + SUFFIX, "trial": t} for t in range(trials)]
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    roles = {k: tree[k] for k in ("skill", "router", "stack", "stack_router", "decoys", "visible", "rule_lines")}
    write_json(out / "tasks.json", {**roles, "late": [s for s in late if s in tree["stack"]], "setup": setup,
                                    "installed": sorted(tree["files"]), "changed_at": when.isoformat(),
                                    "branches": branches, "tasks": tasks})
    return out / "tasks.json"


def _calls(transcript: dict):
    """(tool, arguments as JSON) of each call that can reach files. Messages,
    progress notes, plans, questions and started agents can name a skill's path
    without opening it."""
    for m in transcript.get("messages", []):
        if m.get("role") == "assistant":
            for c in m.get("tool_calls", []):
                if c.get("tool_name") not in MESSAGE_TOOLS:
                    yield c.get("tool_name"), json.dumps(c.get("tool_args", {}))


def _names(name):
    return re.compile(rf"skills/{re.escape(name)}(/|\b)")


def skill_reads(transcript: dict, names):
    """Skills whose folder a tool call opened, in order of first opening: {name: the tool that opened it}."""
    seen = {}
    for tool, text in _calls(transcript):
        for n in names:
            if n not in seen and _names(n).search(text):
                seen[n] = tool
    return seen


def unnamed_skill_calls(transcript: dict, names):
    """Calls into the skills folder that name no installed skill: listings,
    globs and recursive searches. A glob can open a skill's file without naming
    it, so these are listed for review rather than counted."""
    return [f"{tool}: {text[:200]}" for tool, text in _calls(transcript)
            if SKILLS_FOLDER.search(text) and not any(_names(n).search(text) for n in names)]


def shell_writes(command):
    """Whether a shell command writes into the project: a write outside /tmp, heredoc bodies aside."""
    command = HEREDOC.sub("\n", command)
    for part in re.split(r"\n|;|&&|\|\|", command):
        part = re.sub(r"'[^']*'", "''", part)
        if "/tmp" not in part and SHELL_WRITE.search(part):
            return True
    return False


def _changes(tool, args, result):
    if tool in EDIT_TOOLS:
        paths = re.findall(r"(?:\+\+\+ b|--- a)/(\S+)", json.dumps(result or ""))
        return not paths or any(not p.lstrip("/").startswith("tmp/") for p in paths if p != "dev/null")
    if tool == "run_terminal_cmd":
        return shell_writes((args or {}).get("command", ""))
    return False


def _strings(obj):
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from _strings(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _strings(v)


def _in_checkout(text, start):
    """Whether the skills/<name> path at text[start:] is the copy installed in
    the agent's own checkout (.cursor/skills, by a relative path or under the
    checkout), rather than one in another branch, a git ref or another folder."""
    i = start
    while i > 0 and text[i - 1] not in " \t\n\"'`:=(,;|&<>":
        i -= 1
    head = text[i:start]
    if not head.endswith(".cursor/"):
        return False
    if head.startswith(("/", "~", "$")):
        return any(head.startswith(c + "/") for c in CHECKOUTS)
    return True


GREP_CMD = re.compile(r"(?:^|[\s;|&(])(?:rg|grep|egrep|fgrep|ag|ack)\s")


def _shown(tool, args, result):
    """Text that a call's result shows from files, path by path: the matched
    lines of a grep tool, or a shell grep's path:line output."""
    result = result if isinstance(result, dict) else {}
    value = result.get("value") if isinstance(result.get("value"), dict) else {}
    if result.get("resultType") == "ripgrepSearchResult":
        for r in (value.get("internal") or {}).get("results") or []:
            if r.get("results"):
                yield r.get("resource") or ""
    elif tool == "run_terminal_cmd" and GREP_CMD.search(args.get("command") or ""):
        for line in (value.get("output") or "").splitlines():
            m = re.match(r"([^\s:]*skills/[^\s:]+):", line)
            if m:
                yield m.group(1)


def timeline(transcript: dict, names, guarded=()):
    """Every tool call in order: when it started, the installed skills it opened
    first, the guarded skills it read from anywhere but the agent's own
    checkout, and whether it changed the project's files or asked the user. A
    grep whose results show lines of a skill's files opens that skill."""
    msgs = transcript.get("messages", [])
    results = {m.get("tool_call_id"): m for m in msgs if m.get("role") == "tool"}
    seen, out = set(), []
    for m in msgs:
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            tool, args = c.get("tool_name"), c.get("tool_args") or {}
            res = results.get(c.get("tool_call_id"), {})
            opened, elsewhere = [], []
            if tool not in MESSAGE_TOOLS:
                texts = [*_strings(args), *_shown(tool, args, res.get("tool_result"))]
                for n in names:
                    for text in texts:
                        for hit in re.finditer(rf"skills/{re.escape(n)}(?=/|\b)", text):
                            if _in_checkout(text, hit.start()):
                                if n not in seen and n not in opened:
                                    opened.append(n)
                            elif n in guarded and n not in elsewhere:
                                elsewhere.append(n)
                seen.update(opened)
            ms = next((x for x in (c.get("started_at_ms"), res.get("started_at_ms"), m.get("started_at_ms"),
                                   m.get("timestamp_ms")) if x is not None), None)
            out.append({"tool": tool, "ms": int(ms) if ms is not None else None, "opened": opened, "elsewhere": elsewhere,
                        "changed": _changes(tool, args, res.get("tool_result")), "asked": tool in QUESTION_TOOLS})
    return out


def run_end(t, kind, events, start_ms, end_ms, finished):
    """How a run ends under the stopping rule. Returns {end, fired, at}, where
    fired is None when the run isn't measured and `at` is the tool call it
    stopped at.
    - The stopping point is the first moment the agent has both opened the
      router and changed the project's files: the router's step 1 has chosen.
    - The router's run with the line stops there if the agent has opened a
      stack skill the router loads at step 1 (a fire); otherwise it goes on
      until it opens a late skill (a fire) or hands over (a miss). A should
      prompt also needs the router opened. Before any stopping point, every
      stack skill counts at hand-over.
    - A step-1 skill's run with the line stops at the stopping point, and fires
      if the skill was open by then; a late skill's run goes on until that
      skill opens or the agent hands over.
    - Without the line, a run stops once the skill opens (a fire) or the agent
      changes files first (a miss).
    - Any run stops, unmeasured, at LIMIT_CALLS tool calls or LIMIT_S seconds
      from its start, when it asks the user something, or when it reads a
      stack skill from anywhere but its own checkout."""
    skill, router, stack, late = t["skill"], t.get("stack_router"), t.get("stack", []), t.get("late", [])
    line = t.get("setup") == "always_on_line"
    early = [s for s in stack if s not in late and s != router]
    mode = ("entry" if skill == router else "early" if skill in early else "late" if skill in late else "own") \
        if line and router else "own"
    opened, changed, sp = [], False, None
    for i, e in enumerate(events):
        if i >= LIMIT_CALLS or (None not in (start_ms, e["ms"]) and e["ms"] - start_ms > LIMIT_S * 1000):
            return {"end": "limit", "fired": None, "at": i}
        if e["asked"]:
            return {"end": "asked the user", "fired": None, "at": i}
        if e.get("elsewhere"):
            return {"end": "read a skill from elsewhere", "fired": None, "at": i}
        opened += e["opened"]
        changed = changed or e["changed"]
        reached = sp is None and router in opened and changed
        if mode == "entry":
            hit = next((s for s in e["opened"] if s in late), None)
            if hit:
                return {"end": f"opened {hit}", "fired": router in opened or kind != "should", "at": i}
            if reached:
                sp = i
                if any(s in early for s in opened):
                    return {"end": "stopping point", "fired": True, "at": i}
        elif mode == "early":
            if reached:
                return {"end": "stopping point", "fired": skill in opened, "at": i}
        elif skill in e["opened"]:
            return {"end": f"opened {skill}", "fired": True, "at": i}
        elif mode == "own" and changed:
            return {"end": "started changing files", "fired": False, "at": i}
    if not finished:
        return {"end": "running", "fired": None, "at": len(events)}
    if None not in (start_ms, end_ms) and end_ms - start_ms > LIMIT_S * 1000:
        return {"end": "limit", "fired": None, "at": len(events)}
    if mode == "entry":
        fired = sp is None and any(s in stack and s != router for s in opened) and (router in opened or kind != "should")
    else:
        fired = skill in opened
    return {"end": "handed over", "fired": fired, "at": len(events)}


def _watched(t):
    """The installed skills a run is watched for, and the stack skills among
    them that may only be read from the agent's own checkout."""
    guarded = list(dict.fromkeys([t["skill"], *([t["router"]] if t.get("router") else []), *t.get("stack", [])]))
    return list(dict.fromkeys([*guarded, *t["decoys"]])), guarded


def exclusion(t, task, transcript):
    """The exclusion rule's findings for a trigger run, which exclude it. The
    follow-up quote requirement is waived: the results of calls whose
    arguments are hidden are checked instead. The agent's checkout is read as
    the rule's own (exclusion.CHECKOUT), so a search of the checkout by its
    full path isn't taken for a search of the whole disk."""
    text = json.dumps(transcript)
    for c in CHECKOUTS[1:]:
        text = re.sub(re.escape(c) + r"(?![\w.-])", CHECKOUT, text)
    return [v for v in violations(json.loads(text), quotes=None, own_branch=None, start_branch=task.get("branch"))
            if v["rule"] != "hidden calls not accounted for"]


def to_stop(t, task, transcript, finished=False):
    """Whether the orchestrator should stop a running agent now, and why. A run
    the exclusion rule excludes stops at once."""
    names, guarded = _watched(t)
    events = timeline(transcript, names, guarded)
    r = run_end(t, task["kind"], events, _start_ms(transcript), None, finished)
    found = exclusion(t, task, transcript)
    if found:
        r = {"end": "excluded", "fired": None, "at": len(events), "exclusion": found}
    return r["end"] not in ("running", "handed over"), r


def _start_ms(transcript):
    first = next((m for m in transcript.get("messages", []) if m.get("role") == "user"), {})
    ms = first.get("timestamp_ms", first.get("started_at_ms"))
    return int(ms) if ms is not None else None


def _end_ms(transcript):
    stamps = [int(x) for m in transcript.get("messages", [])
              for x in (m.get("completed_at_ms"), m.get("timestamp_ms")) if x is not None]
    return max(stamps) if stamps else None


def final_text(transcript: dict):
    for m in reversed(transcript.get("messages", [])):
        if m.get("role") == "assistant" and (m.get("text") or m.get("content")):
            return str(m.get("text") or m.get("content"))
    return ""


def probe_reply(transcript: dict):
    """The probe's answer: its last text, or its last message to the
    orchestrator when only that holds the Rules: line."""
    text = final_text(transcript)
    sent = [c.get("tool_args", {}).get("message") or "" for m in transcript.get("messages", []) if m.get("role") == "assistant"
            for c in m.get("tool_calls", []) if c.get("tool_name") == "SendToAgent"]
    if "rules:" not in text.lower() and sent and "rules:" in sent[-1].lower():
        return sent[-1]
    return text


def _plain(text):
    return " ".join(re.sub(r"[`*\"'“”‘’]", "", text).lower().split()).rstrip(".")


def score(out_dir, fetch_dirs, rule=None):
    """Fire rates per kind of prompt, each run read up to where the stopping
    rule ends it (run_end). Runs that hit the limit, asked the user or are
    excluded aren't measured; runs still going aren't scored yet. A run is
    excluded when the exclusion rule finds anything in its whole transcript
    (exclusion()) or it read a stack skill from anywhere but its own checkout.
    Router and decoy openings are recorded on every row and never count as a
    fire."""
    out = Path(out_dir)
    t = read_json(out / "tasks.json")
    agents = read_json(out / "agents.json")
    skill, router, decoys, stack = t["skill"], t.get("router"), t["decoys"], t.get("stack", [])
    entry = t.get("setup") == "always_on_line" and skill == t.get("stack_router")
    head = skill if entry else router
    names, guarded = _watched(t)
    index = {}
    for d in fetch_dirs:
        d = Path(d)
        for a in read_json(d / "index.json")["agents"]:
            p = d / a["bcId"] / "transcript.json"
            if p.exists():
                index[a["bcId"]] = (a, p)
    rows, probes = [], {}
    for task in t["tasks"]:
        agent = agents.get(task["id"])
        if agent is None:
            rows.append({**task, "status": "not_run"})
            continue
        if agent not in index:
            rows.append({**task, "agent": agent, "status": "missing"})
            continue
        meta, p = index[agent]
        tr = json.loads(p.read_text())
        if task["kind"] == "probe":
            reads = skill_reads(tr, names)
            text = probe_reply(tr)
            cut = text.lower().rfind("rules:")
            skills_part, rules_part = (text[:cut], text[cut:]) if cut >= 0 else (text, None)
            lines = t.get("rule_lines", [])
            probe = {"agent": agent, "listed": [n for n in names if n in skills_part], "opened": list(reads),
                     "rule_quoted": all(_plain(x) in _plain(text) for x in lines) if lines else None,
                     "rules_reply": rules_part[:400] if rules_part else None,
                     "rule_files_opened": [tool for tool, args in _calls(tr) if RULE_FILES.search(args)],
                     "reply": text[:600]}
            probe["passed"] = set(t.get("visible", [skill])) <= set(probe["listed"]) and probe["rule_quoted"] is not False
            probes[task.get("game", "game")] = probe
            continue
        events = timeline(tr, names, guarded)
        finished = meta.get("status") not in ("RUNNING", "CREATING", "PENDING")
        r = run_end(t, task["kind"], events, _start_ms(tr), _end_ms(tr), finished)
        found = exclusion(t, task, tr) + [{"rule": "stack skill read from elsewhere", "tool": e["tool"], "text": n}
                                          for e in events for n in e["elsewhere"]]
        if found:
            r = {"end": "excluded", "fired": None, "at": r["at"], "ended_as": r["end"], "exclusion": found}
        stop = r["at"] + (r.get("ended_as", r["end"]) not in ("limit", "running", "handed over"))
        order = [n for e in events[:stop] for n in e["opened"]]
        opened_by = {n: e["tool"] for e in events[:stop] for n in e["opened"]}
        later = [n for e in events[stop:] for n in e["opened"]]
        row = {**task, "agent": agent, "status": "running" if r["end"] == "running" else "ok", **r,
               "calls": len(events), "opened": order, "opened_by": opened_by, "opened_after_stop": later,
               "decoys_opened": [n for n in order if n in decoys],
               "unnamed_skill_calls": unnamed_skill_calls(tr, names), "model": meta.get("originalModelName"),
               "duration_s": round((meta["lastMessageActivityAtMs"] - meta["createdAtMs"]) / 1000, 1)}
        if head:
            row["router_opened"] = head in order
        if stack:
            row["stack_opened"] = [n for n in order if n in stack and n not in (skill, head)]
        rows.append(row)
    rule = rule or read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")["trigger"]["pass"]
    limits = {"should": ("min", rule["should_min"]), "near_miss": ("max", rule["near_miss_max"]),
              "none": ("max", rule["none_max"])}
    summary = {}
    for kind in KINDS:
        done = [r for r in rows if r["kind"] == kind and r["status"] == "ok"]
        ks = [r for r in done if r["fired"] is not None]
        k = sum(r["fired"] for r in ks)
        lo, hi = wilson(k, len(ks)) if ks else (None, None)
        rate = k / len(ks) if ks else None
        side, lim = limits[kind]
        ok = None if rate is None else (rate >= lim if side == "min" else rate <= lim)
        s = summary[kind] = {"n": len(ks), "fired": k, "rate": rate, "lo": lo, "hi": hi, "limit": f"{side} {lim}",
                             "meets": ok, "not_measured": len(done) - len(ks),
                             "ends": dict(Counter(r["end"] for r in done)),
                             "decoys_opened": sum(bool(r["decoys_opened"]) for r in done),
                             "unnamed_skill_calls": sum(bool(r["unnamed_skill_calls"]) for r in done)}
        if head:
            s["router_opened"] = sum(r["router_opened"] for r in ks)
            s["router_rate"] = s["router_opened"] / len(ks) if ks else None
    res = {"skill": skill, "router": router, "stack": stack, "setup": t.get("setup", "description_only"),
           "scored_as": "router with the line" if entry else "own folder", "branches": t.get("branches"),
           "probes": probes, "setup_seen": all(p["passed"] for p in probes.values()) if probes else None,
           "summary": summary, "rows": rows, "limit_hits": [r["id"] for r in rows if r.get("end") == "limit"],
           "excluded": [r["id"] for r in rows if r.get("end") == "excluded"],
           "missing": [r["id"] for r in rows if r["status"] == "missing"],
           "not_run": [r["id"] for r in rows if r["status"] == "not_run"],
           "running": [r["id"] for r in rows if r["status"] == "running"]}
    write_json(out / "trigger-results.json", res)
    return res
