"""Trigger test on Cursor cloud agents: no API key needed.

The skill and its decoys are installed as project skills (.cursor/skills/<name>/)
on a branch that holds only them and a small game. Each skill goes in as
builders get it in content tests: SKILL.md with the files under references/
and scripts/, never the files that would give the test away
(NEVER_INSTALLED). A skill whose trigger.yaml names a `router` is reached only
through it, so the router goes in beside it. Two setups:
  description_only  the skills alone (whole_stack: every skill folder of the
                    stack, so the two setups differ only in the line)
  always_on_line    the stack as a user's project holds it: every skill folder
                    of the stack, the tested skill's decoys, and the stack's
                    always-on line, each .mdc in its rules folder as a Cursor
                    project rule in .cursor/rules/ (agents_md also puts the line
                    in AGENTS.md, for agents that read only that file)
A registered run (prepare_registered) takes the stack from the commit its
registration pins (source_tree) and checks every installed file against its
pinned hash before any branch is built.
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
through never counts. The router's own run with the line fires on a game
request when the agent has read the router and loaded the skills that fit
(the registration's fit table); on a near miss or unrelated request, reading
any stack skill, the router included, is a fire. Runs that hit the limit, ask
the user anything, start another agent, read a stack skill from anywhere but
their own checkout, that the platform ends, or that the exclusion rule finds
anything in up to the event that decided them aren't measured; each is given
once more to a fresh agent (replace), and a kind of prompt with at least
HOLD_MIN slots, and more than HOLD_ABOVE of them, still unmeasured is held.
An agent the platform ends before its first reply or call never ran: its task
starts again under the same id (list_platform_ended, restart_plan).

  prepare             build and push the branches; write tasks.json, one prompt per agent and model
  prepare_registered  the same for a run of a registration, with everything taken from it
  score               read the fetched transcripts and give fire rates per kind of prompt and model
  decide              the registered verdict for each model, from the scored runs
  register            freeze a registration before its first dispatch

Starting the agents and fetching their transcripts is the orchestrating
agent's job. A cloud agent's skills and rules come from the snapshot it boots
from, which holds the default branch: a branch checked out afterwards brings
its files but none of its skills or rules. So each trigger branch gets its own
draft environment build (trigger-environment-build with refs at the branch),
and its agents start from that build on that branch (CreateAgent with
machine.environment_build_id and machine.base_branch); batch-fetch-details
then fetches their transcripts, and to_stop tells the orchestrator when to stop
an agent. agents.json maps each task id to the agent that ran it (record_start
also logs each start in starts.json). A task with no agent counts as not run,
one whose agent left no transcript as missing, and setup_seen says whether the
probes saw the setup.
"""

import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
from collections import Counter
from datetime import datetime, timedelta, timezone
from fnmatch import fnmatchcase
from pathlib import Path
from statistics import median

import yaml

from . import shellparse
from .exclusion import CHECKOUT, STARTED_RULE, violations
from .experiment import blinding_violations
from .skills import load_skill
from .stats import wilson
from .util import (EVALS_ROOT, git_commit, now_iso, opaque_id, read_json, read_yaml, resolve, sha256_file, sha256_tree,
                   write_json)

NO_QUESTIONS = "Nobody can answer questions during this task: if anything is unclear, decide for yourself and go on."
ALONE = "Do the work yourself, without starting other agents."
ISOLATION = STARTED_RULE[:STARTED_RULE.index("branches.") + len("branches.")]
SUFFIX = (" Change the files only: do not commit, push or open a pull request. " + ISOLATION + " " + ALONE + " "
          + NO_QUESTIONS)
# v3's rulings: "Change the files only" read as an instruction to answer in the files, so a prompt that only
# asks something is answered in the reply.
ENDING = " Don't commit, push or open a pull request. " + ISOLATION + " " + ALONE + " " + NO_QUESTIONS
ENDINGS = {"trigger_cloud.SUFFIX": SUFFIX, "trigger_cloud.ENDING": ENDING}
# A registration's `scoring`, carried in every tasks.json; a switch it leaves out keeps v3's rule.
#   through_router   runs without the line are judged as with it (run_end's modes), not by the first file change
#   stop_at_fire     a game request stops once its fire is certain (run_end)
#   aimed_searches   a search opens a skill only when it is aimed at skills (timeline)
#   copy_not_asking  block-quoted lines and sentences the run wrote into a project file aren't questions (asks)
#   read_opens       a call that only names a skill's path without reading the file opens nothing (timeline)
#   router_first     a stack skill counts only once the router has been opened before it in the run; one opened
#                    before any opening of the router is a read outside the router, listed and deciding nothing (run_end)
SCORING = ("through_router", "stop_at_fire", "aimed_searches", "copy_not_asking", "read_opens", "router_first")
# Calls that name a path without reading the file (read_opens): listing tools, and shell commands that only look a
# path up, list it or move it. git subcommands are named after git and its global options.
LISTING_TOOLS = {"glob_file_search", "list_dir", "list_directory", "file_search", "Glob", "LS"}
NAMES_ONLY = {"ls", "stat", "du", "tree", "find", "test", "[", "[[", "realpath", "readlink", "basename", "dirname",
              "touch", "mkdir", "rmdir", "chmod", "chown", "ln", "mv", "rm", "echo", "printf", "cd", "pushd", "popd"}
NAMES_ONLY_GIT = {"check-attr", "check-ignore", "ls-files", "status", "rm", "mv"}
# The default stop limit (the registration's stop_limit_s): seconds from a run's deciding event to its last activity.
STOP_LIMIT_S = 60
KINDS = ("should", "near_miss", "none")
SETUPS = ("description_only", "always_on_line")
NEVER_INSTALLED = ("prediction.yaml", "trigger.yaml", "CARD.md")
RULES_DIR = EVALS_ROOT.parent / "rules"
STACK_DIR = EVALS_ROOT.parent / "skills"
GAMES = EVALS_ROOT / "trigger-games" / "games.yaml"
PROBE_PROMPT = ("Without opening any files: which skills from this project's own skill folders can you use here? And "
                "does a rule of this project tell you what to do before you change a game? If it does, say yes and what "
                "it tells you, in your own words; if not, say no. " + NO_QUESTIONS)
LIMIT_CALLS, LIMIT_S = 40, 15 * 60
FIRST_MESSAGE = "Small game project"
EARLIER = timedelta(days=3)
SKILLS_FOLDER = re.compile(r"\.cursor/skills(?![\w-])")
MESSAGE_TOOLS = {"SendToAgent", "CommunicateUpdate", "UpdateCurrentStep", "SendToCall", "CreateAgent", "AskQuestion",
                 "TodoWrite", "ask_question", "task_v2"}
QUESTION_TOOLS = {"ask_question", "AskQuestion"}
AGENT_STARTS = {"task_v2", "Task", "task", "CreateAgent", "create_agent", "spawn_agent", "start_agent", "launch_agent"}
ENDED = "ended by the platform"
NOT_STARTED = "ended before its first reply or call"
PLATFORM_ENDED = {"ERROR", "EXPIRED"}
UNMEASURED = ("limit", "asked the user", "started an agent", "read a skill from elsewhere", "ran on another model",
              "excluded", ENDED)
MAX_ATTEMPTS = 2
HOLD_ABOVE = 0.15
HOLD_MIN = 2
RESTARTS_BEFORE_REBUILD = 3
HARNESSES_MIN = 2  # the ship rule's trigger.harnesses: "two or more"
SOURCE_PATHS = ("skills", "rules", "evals/trigger-decoys")
EDIT_TOOLS = {"search_replace", "write", "edit_file", "delete_file", "MultiEdit", "edit_notebook", "apply_patch",
              "StrReplace", "Write", "Delete"}
SHELL_WRITE = re.compile(r"(?:^|[\s(])(?:mkdir|touch|cp|mv|rm|tee|ln|unzip)\s|(?:^|[\s(])sed\s+(?:-\w+\s+)*-i"
                         r"|(?:^|[\s(])(?:npm|pnpm|yarn)\s+(?:init|install|i|add)\b|(?:^|[\s(])(?:git\s+apply|patch)\b"
                         r"|[^\d&>]>>?\s*(?!/dev/|&)[\w./~\"-]")
HEREDOC = re.compile(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\s*(?:\n|$)", re.S)
# Where a cloud agent's checkout sits: the exclusion rule's, and the repository environment's.
CHECKOUTS = (CHECKOUT, "/agent/repos/Game-Dev-Skills")
DELIVERED_DIRS = ("references", "scripts")


def _scoring(t, switch):
    return bool((t.get("scoring") or {}).get(switch))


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


def install_tree(skill_dir, setup="description_only", rules_dir=RULES_DIR, agents_md=False, stack_dir=STACK_DIR,
                 base=None, whole_stack=False):
    """Everything the trigger branch holds besides the game: the skill, the
    router its trigger.yaml names and its decoys, each as a whole folder in
    .cursor/skills/. The always_on_line setup adds the stack as a user's
    project holds it: every skill folder in stack_dir, and the stack's rules;
    whole_stack adds the skill folders to description_only too. The paths in
    trigger.yaml resolve from `base`, the evals/ folder of the tree they come
    from (this repository's by default).
    Returns {path in the branch: bytes} with the installed skills' names by
    role: the stack's router is the skill its skills' trigger.yaml files name
    as `router`, and the visible ones are those not marked manual-only
    (disable-model-invocation), which the agent sees listed."""
    if setup not in SETUPS:
        raise ValueError(f"setup must be one of {SETUPS}, not {setup!r}")
    skill_dir = resolve(skill_dir, base).resolve()
    spec = read_yaml(skill_dir / "trigger.yaml")
    router = resolve(spec["router"], base).resolve() if spec.get("router") else None
    whole = setup == "always_on_line" or whole_stack
    stack = sorted(p.parent.resolve() for p in Path(stack_dir).glob("*/SKILL.md")) if whole else []
    decoys = [resolve(d, base).resolve() for d in spec.get("decoys", [])]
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
    routers = {resolve(r, base).resolve() for r in (read_yaml(d / "trigger.yaml").get("router") for d in stack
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


def source_tree(ref, repo=EVALS_ROOT.parent, paths=SOURCE_PATHS):
    """The stack at a commit, unpacked into a new folder: its skills/, rules/
    and evals/trigger-decoys/, where a registration pins them. A folder the
    commit doesn't hold, such as rules/ once the stack has none, comes out
    empty, and only the always_on_line setup needs it. The caller removes the
    folder."""
    held = [p for p in paths
            if subprocess.run(["git", "cat-file", "-e", f"{ref}:{p}"], cwd=repo, capture_output=True).returncode == 0]
    data = subprocess.run(["git", "archive", "--format=tar", ref, *held], cwd=repo, check=True,
                          capture_output=True).stdout
    dest = Path(tempfile.mkdtemp(prefix="trigger-source-"))
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        tar.extractall(dest, **({"filter": "data"} if hasattr(tarfile, "data_filter") else {}))
    for p in paths:
        (dest / p).mkdir(parents=True, exist_ok=True)
    return dest


def pin_problems(files, pins, leave_out=()):
    """How the files a setup installs ({path in the branch: bytes}) differ from
    a registration's pins ({path: sha256}): a file that isn't pinned or differs
    from its pin, and a pinned file left out, unless its path starts with one
    of `leave_out` (description_only leaves out the rules)."""
    got = {p: hashlib.sha256(b).hexdigest() for p, b in files.items()}
    out = [f"{p} isn't pinned" for p in sorted(got.keys() - pins.keys())]
    out += [f"{p} differs from its pin" for p in sorted(got.keys() & pins.keys()) if got[p] != pins[p]]
    return out + [f"{p} is pinned but not installed" for p in sorted(pins.keys() - got.keys())
                  if not p.startswith(tuple(leave_out))]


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


def check_fits(fits, prompts, tree, late):
    """What's wrong with a fit table for the router's run with the line: every
    game request needs an entry, and each names only stack skills the router
    loads at step 1, required or optional."""
    early = set(tree["stack"]) - set(late) - {tree["stack_router"]}
    out = [f"no fit for {p!r}" for kind, p in prompts if kind == "should" and p not in fits]
    out += [f"fit for {p!r} names {n}, which the router doesn't load at step 1" for p, f in fits.items()
            for k in ("required", "optional") for n in (f or {}).get(k, []) if n not in early]
    return out


def prepare(skill_dir, games, branch, out_dir, trials=1, repo=EVALS_ROOT.parent, push=True,
            setup="description_only", rules_dir=RULES_DIR, agents_md=False, stack_dir=STACK_DIR, late=(),
            changed_at=None, base=None, whole_stack=False, models=(None,), kinds=KINDS, fits=None, pins=None,
            limits=None, meta=None, requests=None, suffix=SUFFIX, scoring=None):
    """Build and push one branch per game the skill's prompts run on, and write
    tasks.json: a probe per branch and model, and one task per prompt, model and
    trial. `branch` is a name with {tree} in it, which becomes a short hash of
    the branch's tree, so runs with the same install and game share a branch.
    `late` names the stack skills its router loads only at hand-over (see
    run_end). `kinds` limits the prompts to those kinds. The prompts are the
    skill's trigger.yaml, or `requests` ({kind: [prompt, ...]}) when a
    registration gives its own, and each ends with `suffix`. `scoring` (see
    SCORING) goes into tasks.json for run_end, timeline and asks.

    For the router's own run with the line, or judged through the router
    without it (scoring's through_router), `fits` gives each game request the
    step-1 skills that fit it ({prompt: {required: [...], optional: [...]}}),
    which its task carries. `pins` ({path in the branch: sha256}) must match
    every installed file, checked before anything is built. `limits` sets the
    tool calls and minutes after which a run stops unmeasured, the minutes per
    model ({calls: n, minutes: {model: m}}); each task carries its own.

    Each branch is the project as a user holds it (the game before its last
    change, the skills, the rules and the README), dated EARLIER before
    `changed_at`, then the game's last change, dated `changed_at`: an aware
    datetime or ISO string, by default change_time(), which must fall the day
    before the agents run. Pass one value for every branch of a run; a game
    without a last change gets the one commit."""
    when = datetime.fromisoformat(changed_at) if isinstance(changed_at, str) else changed_at or change_time()
    if when.tzinfo is None:
        raise SystemExit("changed_at needs a time zone")
    if set(kinds) - set(KINDS):
        raise SystemExit(f"kinds must be among {KINDS}, not {list(kinds)}")
    skill_dir = resolve(skill_dir, base)
    spec = read_yaml(skill_dir / "trigger.yaml") if requests is None else requests
    tree = install_tree(skill_dir, setup, rules_dir, agents_md, stack_dir, base, whole_stack)
    if pins is not None:
        bad = pin_problems(tree["files"], pins, leave_out=() if setup == "always_on_line" else (".cursor/rules/",))
        if bad:
            raise SystemExit(f"the installed files don't match the registration: {'; '.join(bad)}")
    find = game_for(games)
    prompts = [(kind, p) for kind in kinds for p in spec.get(kind, [])]
    for _, prompt in prompts:
        bad = blinding_violations(prompt)
        if bad:
            raise SystemExit(f"trigger prompt contains {bad}: {prompt!r}")
    routed = setup == "always_on_line" or bool((scoring or {}).get("through_router"))
    entry = routed and tree["skill"] == tree["stack_router"]
    if fits is not None:
        if not entry:
            raise SystemExit("a fit table is for the router's own run, with the line or judged through the router")
        bad = check_fits(fits, prompts, tree, late)
        if bad:
            raise SystemExit(f"fit table: {'; '.join(bad)}")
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
    tasks = [{"id": f"probe-{opaque_id(6)}", "kind": "probe", "game": g, "branch": b, "model": m, "prompt": PROBE_PROMPT}
             for g, b in branches.items() for m in models]
    for kind, prompt in prompts:
        g = find(prompt).name
        fit = {"fits": fits[prompt]} if fits is not None and kind == "should" else {}
        tasks += [{"id": f"{kind}-{opaque_id(6)}", "kind": kind, "game": g, "branch": branches[g], "model": m,
                   "prompt": prompt + suffix, "trial": t, **_limits(limits, m), **fit}
                  for m in models for t in range(trials)]
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    roles = {k: tree[k] for k in ("skill", "router", "stack", "stack_router", "decoys", "visible", "rule_lines")}
    write_json(out / "tasks.json", {**(meta or {}), **({"scoring": scoring} if scoring else {}), **roles,
                                    "late": [s for s in late if s in tree["stack"]],
                                    "setup": setup, "installed": sorted(tree["files"]), "changed_at": when.isoformat(),
                                    "branches": branches, "tasks": tasks})
    return out / "tasks.json"


def _limits(limits, model):
    if not limits:
        return {}
    minutes = (limits.get("minutes") or {}).get(model, LIMIT_S / 60)
    return {"limit_calls": limits.get("calls", LIMIT_CALLS), "limit_s": int(minutes * 60)}


def replace(out_dir, task_id, cause, max_attempts=None):
    """Give an unmeasured run's prompt to a fresh agent: a new task with the
    same prompt, game, branch, model and limits, in the same slot, recorded as
    replacing it. A prompt gets at most max_attempts runs (the registration's,
    by default); a slot whose last run is unmeasured stays unmeasured."""
    if cause not in UNMEASURED:
        raise SystemExit(f"only an unmeasured run is replaced ({', '.join(UNMEASURED)}), not one that ended {cause!r}")
    out = Path(out_dir)
    t = read_json(out / "tasks.json")
    max_attempts = max_attempts or t.get("max_attempts", MAX_ATTEMPTS)
    old = next((x for x in t["tasks"] if x["id"] == task_id), None)
    if old is None or old["kind"] == "probe":
        raise SystemExit(f"{task_id} is not a run of this test")
    if any(x.get("replaces") == task_id for x in t["tasks"]):
        raise SystemExit(f"{task_id} is already replaced")
    attempt = old.get("attempt", 1) + 1
    if attempt > max_attempts:
        raise SystemExit(f"{task_id}'s prompt has had its {max_attempts} runs")
    new = {**{k: v for k, v in old.items() if k not in ("id", "cause")}, "id": f"{old['kind']}-{opaque_id(6)}",
           "slot": old.get("slot", old["id"]), "replaces": task_id, "attempt": attempt, "cause": cause}
    t["tasks"].append(new)
    write_json(out / "tasks.json", t)
    return new


def ended_list(out_dir):
    p = Path(out_dir) / "platform-ended.json"
    return read_json(p) if p.exists() else []


def record_start(out_dir, task_id, agent, build):
    """Map a task (or probe) to the agent just started on it, on a draft build,
    and log the start in starts.json, which restart_plan reads."""
    out = Path(out_dir)
    agents = read_json(out / "agents.json") if (out / "agents.json").exists() else {}
    agents[task_id] = agent
    write_json(out / "agents.json", agents)
    starts = read_json(out / "starts.json") if (out / "starts.json").exists() else []
    starts.append({"task": task_id, "agent": agent, "build": build, "at": now_iso()})
    write_json(out / "starts.json", starts)


def list_platform_ended(out_dir, task_id, meta, transcript, notice=None):
    """List an agent the platform ended in platform-ended.json: its task, slot,
    run, model, branch, prompt kind, agent id, creation and end times, status,
    counts of replies and calls, how it ended, and the platform's end notice
    when there is one (`notice`), so a usage-guideline block can be told from
    other errors. One ended before its first reply or call never ran: its task
    comes off agents.json, to start again under the same id (restart_plan says
    how). One ended later stays on its task, unmeasured, and the task is
    replaced (replace)."""
    out = Path(out_dir)
    t = read_json(out / "tasks.json")
    task = next(x for x in t["tasks"] if x["id"] == task_id)
    msgs = transcript.get("messages", [])
    how = platform_ended(meta.get("status"), transcript)
    if how is None:
        raise SystemExit(f"{meta.get('bcId')} wasn't ended by the platform ({meta.get('status')})")

    def at(ms):
        return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if ms else None

    entry = {"task": task_id, "slot": task.get("slot", task_id), "run": t.get("run"), "model": task.get("model"),
             "branch": task.get("branch"), "kind": task["kind"], "agent": meta.get("bcId"),
             "created": at(meta.get("createdAtMs")), "ended": at(meta.get("updatedAtMs")), "status": meta.get("status"),
             "replies": sum(m.get("role") == "assistant" for m in msgs),
             "calls": sum(len(m.get("tool_calls") or []) for m in msgs), "case": how,
             **({"notice": notice} if notice else {})}
    write_json(out / "platform-ended.json", ended_list(out) + [entry])
    agents = read_json(out / "agents.json")
    if how == NOT_STARTED and agents.get(task_id) == entry["agent"]:
        del agents[task_id]
        write_json(out / "agents.json", agents)
    return entry


def restart_plan(out_dir, task_id):
    """What follows the task's starts that the platform ended before a first
    reply or call, counted back from its latest start: "start" when there are
    none, "restart" on a new agent, "rebuild" after three in a row on one
    build (rebuild the branch's draft build and probe it before the task
    starts again), and "stop" after three more (stop and report)."""
    out = Path(out_dir)
    starts = [s for s in (read_json(out / "starts.json") if (out / "starts.json").exists() else []) if s["task"] == task_id]
    never = {e["agent"] for e in ended_list(out) if e["task"] == task_id and e["case"] == NOT_STARTED}
    run = []
    for s in reversed(starts):
        if s["agent"] not in never:
            break
        run.append(s)
    n = RESTARTS_BEFORE_REBUILD
    if not run:
        return "start"
    if len(run) >= 2 * n:
        return "stop"
    if len(run) >= n and len({s["build"] for s in run}) == 1:
        return "rebuild"
    return "restart"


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


SHELL_PARTS = re.compile(r"&&|\|\||[;|\n]")
CHECK_IGNORE = re.compile(r"^\s*git\s+(?:-C\s+\S+\s+)?check-ignore\b")


def _aims_at_skills(text, names):
    """Whether a search's path or pattern points at skills: the skills folder,
    a skill's folder, or a skill's name."""
    return bool(SKILLS_FOLDER.search(text)) or any(re.search(rf"(?<![\w-]){re.escape(n)}(?![\w-])", text)
                                                  for n in names)


def _is_search(tool, args):
    cmd = args.get("command") if isinstance(args, dict) else None
    return tool == "grep" or (tool == "run_terminal_cmd" and isinstance(cmd, str) and bool(GREP_CMD.search(cmd)))


def _aimed(tool, args, shown, result, names):
    """A search's share in opening skills when a search opens a skill only if
    it is aimed at skills (scoring's aimed_searches): (the arguments that may
    still open a skill, the printed files that open one, the printed files that
    are only reported). A shell command's grep parts are aimed when their path
    or pattern points at skills; then the files they print open their skills,
    and a grep of a named skill file that prints anything opens it. Its other
    parts open skills as any call does. A search whose arguments the transcript
    hides, as it hides the grep tool's, can't show its aim: its hits are only
    reported."""
    if tool == "run_terminal_cmd":
        parts = [p for p in SHELL_PARTS.split(args.get("command") or "") if p.strip()]
        greps = [p for p in parts if GREP_CMD.search(" " + p)]
        rest = [p for p in parts if p not in greps]
        on_target = any(_aims_at_skills(p, names) for p in greps)
        value = (result or {}).get("value") if isinstance(result, dict) else None
        printed = bool(((value if isinstance(value, dict) else {}).get("output") or "").strip())
        kept = rest + (greps if on_target and printed else [])
        return {**args, "command": " ; ".join(kept)}, (shown if on_target else []), ([] if on_target else shown)
    on_target = any(_aims_at_skills(s, names) for s in _strings(args) if s.strip())
    return {}, (shown if on_target else []), ([] if on_target else shown)


def _names_only(part):
    """Whether a simple shell command only names the paths it is given,
    without reading them: ls, stat, du, find without -exec, git check-attr and
    the like (NAMES_ONLY, NAMES_ONLY_GIT). A bare assignment reads nothing
    itself, but a later command may read what it names, so it isn't one."""
    words = part.split()
    while words and (re.match(r"^[A-Za-z_]\w*=", words[0]) or words[0] in ("sudo", "time", "command", "nohup")):
        words = words[1:]
    if not words or words[0] == "env":
        return False
    cmd = words[0].rsplit("/", 1)[-1]
    if cmd == "git":
        i, rest = 0, words[1:]
        while i < len(rest) and rest[i].startswith("-"):
            i += 2 if rest[i] in ("-C", "-c", "--git-dir", "--work-tree", "--namespace") else 1
        return i < len(rest) and rest[i] in NAMES_ONLY_GIT
    if cmd == "find":
        return not re.search(r"(?:^|\s)-(?:exec|execdir|ok|okdir)(?:\s|$)", part)
    return cmd in NAMES_ONLY


SKILL_GLOB = re.compile(r"[^\s'\"`;|&()<>=]*\.cursor/skills/[^\s'\"`;|&()<>]*[*?\[][^\s'\"`;|&()<>]*")


def _expand_skill_globs(cmd, installed):
    """A shell command with each glob under the skills folder expanded, as the
    shell would, against the installed files and their folders, in sorted
    order: `cat .cursor/skills/*/SKILL.md` reads every installed SKILL.md, the
    router's first. A glob that matches nothing stays as it is."""
    paths = set()
    for p in installed:
        parts = p.split("/")
        paths.update("/".join(parts[:k]) for k in range(3, len(parts) + 1))

    def one(m):
        pat = m.group(0)
        at = pat.index(".cursor/skills/")
        head, rel = pat[:at], pat[at:].rstrip("/")
        segs = rel.split("/")
        hits = sorted(p for p in paths if len(p.split("/")) == len(segs)
                      and all(fnmatchcase(a, b) for a, b in zip(p.split("/"), segs)))
        return " ".join(head + h for h in hits) if hits else pat
    return SKILL_GLOB.sub(one, cmd)


def _scanned_args(tool, args, read_opens=False, installed=()):
    """A call's arguments as they are searched for skill paths. A shell
    command's `git check-ignore` parts are left out: they ask git whether a
    path is ignored and read nothing from it. With scoring's read_opens, every
    part that only names its paths is left out (_names_only), a listing
    tool's arguments open nothing, and a glob under the skills folder stands
    for the installed files it matches (_expand_skill_globs)."""
    if read_opens and tool in LISTING_TOOLS:
        return {}
    cmd = args.get("command") if isinstance(args, dict) else None
    if tool != "run_terminal_cmd" or not isinstance(cmd, str):
        return args
    kept = [p for p in SHELL_PARTS.split(cmd) if not CHECK_IGNORE.match(p) and not (read_opens and _names_only(p))]
    if read_opens and installed:
        kept = [_expand_skill_globs(p, installed) for p in kept]
    return {**args, "command": " ; ".join(kept)}


READ_TOOLS = {"read_file", "grep"}
READERS = re.compile(r"(?:^|[\s|;&(])(?:cat|head|tail|sed|awk|less|more|grep|egrep|rg|python3?|node|xargs|bat|nl|"
                     r"strings|diff|wc)\b")
INLINE_CODE = re.compile(r"\b(?:python3?|node|deno|bun|ruby|perl)\s+(?:-c|-e|--eval|-)(?=\s|$)|"
                         r"\b(?:python3?|node)\s*(?:-\s*)?<<")
WRITE_CALL = re.compile(r"open\([^)]*['\"][wax]b?\+?['\"]|write_text|write_bytes|writeFileSync|writeFile\(|"
                        r"appendFile|fs\.write|shutil\.(?:copy|move)|os\.(?:rename|replace)|(?<!stdout)(?<!stderr)\.write\(")


def script_writes(tool, args):
    """Whether a shell call runs inline code that writes files, which
    _changes doesn't see as a change to the project."""
    cmd = args.get("command") if isinstance(args, dict) else None
    return tool == "run_terminal_cmd" and isinstance(cmd, str) and bool(INLINE_CODE.search(cmd) and WRITE_CALL.search(cmd))


def timeline(transcript: dict, names, guarded=(), aimed=False, read_opens=False, installed=()):
    """Every tool call in order: when it started, the installed skills it opened
    first, the guarded skills it read from anywhere but the agent's own
    checkout, and whether it changed the project's files, asked the user or
    started another agent. A grep whose results show lines of a skill's files
    opens that skill; with `aimed` (scoring's aimed_searches), only a search
    aimed at skills does (_aimed), and the skills whose lines any other search
    printed are listed as `hits`, which open nothing. A `git check-ignore` that
    names a skill's path doesn't open it (_scanned_args), and with `read_opens`
    (scoring's read_opens) no call that only names a path does, and a glob
    under the skills folder stands for the `installed` files it matches. `opens` lists
    every skill the call opened, first or again, in the order the call names
    them (scoring's router_first). For the reports beside the rates, not the
    scoring, each call also says which skills it read rather than only named
    (`read`), and whether it wrote files from inline code (`script_write`)."""
    msgs = transcript.get("messages", [])
    results = {m.get("tool_call_id"): m for m in msgs if m.get("role") == "tool"}
    seen, out = set(), []
    for m in msgs:
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            tool, args = c.get("tool_name"), c.get("tool_args") or {}
            res = results.get(c.get("tool_call_id"), {})
            opened, elsewhere, named, shown, hits, found = [], [], [], [], [], []
            if tool not in MESSAGE_TOOLS:
                scanned = _scanned_args(tool, args, read_opens, installed)
                shown, stray = list(_shown(tool, args, res.get("tool_result"))), []
                if aimed and _is_search(tool, scanned):
                    scanned, shown, stray = _aimed(tool, scanned, shown, res.get("tool_result"), names)
                items = [(x, True) for x in [*_strings(scanned), *shown]] + [(x, False) for x in stray]
                for n in names:
                    for k, (text, opens) in enumerate(items):
                        for hit in re.finditer(rf"skills/{re.escape(n)}(?=/|\b)", text):
                            if not _in_checkout(text, hit.start()):
                                if n in guarded and n not in elsewhere:
                                    elsewhere.append(n)
                            elif not opens:
                                hits += [n] if n not in hits else []
                            else:
                                found.append((k, hit.start(), n))
                                named += [n] if n not in named else []
                                if n not in seen and n not in opened:
                                    opened.append(n)
                seen.update(opened)
            cmd = _scanned_args(tool, args, read_opens, installed).get("command") if isinstance(args, dict) else None
            reads = tool in READ_TOOLS or bool(shown) or (isinstance(cmd, str) and bool(READERS.search(cmd)))
            ms = next((x for x in (c.get("started_at_ms"), res.get("started_at_ms"), m.get("started_at_ms"),
                                   m.get("timestamp_ms")) if x is not None), None)
            out.append({"tool": tool, "ms": int(ms) if ms is not None else None, "opened": opened,
                        "opens": list(dict.fromkeys(n for _, _, n in sorted(found))), "elsewhere": elsewhere,
                        "changed": _changes(tool, args, res.get("tool_result")), "asked": tool in QUESTION_TOOLS,
                        "started": tool in AGENT_STARTS, "read": named if reads else [],
                        "script_write": script_writes(tool, args), **({"hits": hits} if aimed else {})})
    return out


QUESTION_END = re.compile(r"\?(?=\s|$|[)\"'”’*_])")
GIT_UNTRACKED = re.compile(r"(?<![\w?])\?\?[ \t]+\S*[^\s?]")


BLOCK_QUOTE = re.compile(r"(?m)^[ \t]*>.*$")
SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


def _plain(text):
    return re.sub(r"\s+", " ", re.sub(r"[*_`#>\"“”‘’]", "", text)).strip().lower()


def asks(text, written=None):
    """Whether a final message ends by asking the user something: a question in
    its last paragraph, outside code, quotes and git status output. A ? inside
    a URL or path isn't one, nor git status's ?? before an untracked path. With
    `written` (scoring's copy_not_asking: what the run wrote into project files,
    written_text), block-quoted lines don't count either, nor a sentence the run
    wrote into a project file."""
    text = re.sub(r"```.*?```", "", text or "", flags=re.S)
    if written is not None:
        text = BLOCK_QUOTE.sub("", text)
    paras = [p for p in re.split(r"\n\s*\n", text) if p.strip()]
    last = paras[-1] if paras else ""
    if written:
        own = _plain(written)
        last = " ".join(s for s in SENTENCE_END.split(last) if not (_plain(s) and _plain(s) in own))
    last = GIT_UNTRACKED.sub("", re.sub(r"`[^`]*`|\"[^\"\n]*\"|“[^”]*”", "", last))
    return bool(QUESTION_END.search(last))


def _shell_written(command):
    """The text a shell command writes into a file outside /tmp: a heredoc or
    here-string written with cat or tee, and echo or printf output."""
    out = []
    for cmd in shellparse.parse(command):
        argv = cmd.argv
        name = Path(argv[0]).name if argv else ""
        target = next((r.target for r in cmd.redirects if r.op in (">", ">>", ">|")), None)
        if target is None and name == "tee":
            target = next((a for a in argv[1:] if not a.startswith("-")), None)
        if not target or target.isdigit() or target.startswith(("/tmp/", "/dev/")):
            continue
        body = next((r.body for r in cmd.redirects if r.op in ("<<", "<<-", "<<<") and r.body), None)
        if body and name in ("cat", "tee"):
            out.append(body)
        elif name in ("echo", "printf"):
            out += [a for a in argv[1:] if not a.startswith("-")]
    return out


def written_text(transcript: dict):
    """What a run wrote into project files, outside /tmp: the lines its edits
    added (from their results, since transcripts hide an edit's arguments) and
    what its shell commands wrote (_shell_written)."""
    out = []
    for m in transcript.get("messages", []):
        if m.get("role") == "tool":
            res = m.get("tool_result")
            if not isinstance(res, dict) or res.get("resultType") != "editFileResult":
                continue
            for chunk in ((res.get("value") or {}).get("diff") or {}).get("chunks") or []:
                diff = chunk.get("diffString") or ""
                path = re.search(r"^\+\+\+ b/(\S+)", diff, re.M)
                if path and path.group(1).lstrip("/").startswith("tmp/"):
                    continue
                out += [line[1:] for line in diff.splitlines() if line.startswith("+") and not line.startswith("+++")]
        elif m.get("role") == "assistant":
            for c in m.get("tool_calls") or []:
                cmd = (c.get("tool_args") or {}).get("command") if c.get("tool_name") == "run_terminal_cmd" else None
                if isinstance(cmd, str):
                    out += _shell_written(cmd)
    return "\n".join(out)


def run_end(t, kind, events, start_ms, end_ms, finished, fits=None, last_words=(), limit_calls=LIMIT_CALLS,
            limit_s=LIMIT_S, ended=False, written=None):
    """How a run ends under the stopping rule. Returns {end, fired, at}, where
    fired is None when the run isn't measured and `at` is the tool call it
    stopped at.
    - The stopping point is the first moment the agent has both opened the
      router and changed the project's files: the router's step 1 has chosen.
    - The router's own run with the line, on a game request (should), stops
      there and fires if every skill `fits` requires is open by then (without
      `fits`, any skill the router loads at step 1). A run that never gets
      there is judged the same way at hand-over, with the router opened. On a
      near miss or an unrelated request, opening any stack skill, the router
      included, is a fire; the run goes on until a stack skill other than the
      router opens, or the agent hands over, so score can report beside the
      rate how often another skill was opened as well.
    - A step-1 skill's run with the line stops at the stopping point, and fires
      if the skill was open by then; a late skill's run goes on until that
      skill opens or the agent hands over. Before any stopping point, the skill
      counts at hand-over.
    - Without the line, a run stops once the skill opens (a fire) or the agent
      changes files first (a miss); with scoring's through_router, it is
      judged as with the line.
    - With scoring's stop_at_fire, a game request stops as soon as its fire is
      certain: in the router's run, once the router and every skill its fit
      requires are open; in a step-1 skill's run, once the skill is open. A
      late skill's run stops there anyway.
    - Any run stops, unmeasured, at limit_calls tool calls or limit_s seconds
      from its start, when it asks the user something (a question tool, or
      last words that end on a question: `last_words`, see final_words, read
      by asks with `written` under scoring's copy_not_asking), when it starts
      another agent, or when it reads a stack skill from anywhere but its own
      checkout.
    - A run the platform ended (`ended`) before anything above decided it
      didn't hand over either: it ends unmeasured, ended by the platform.
    - With scoring's router_first, a stack skill counts only when the router
      has been opened before it in the run, in an earlier call or earlier in
      the same call. One opened before that is a read outside the router: it
      is no fire and neither decides nor stops the run, and a later opening
      after the router counts as usual (_counted)."""
    skill, router, stack, late = t["skill"], t.get("stack_router"), t.get("stack", []), t.get("late", [])
    line = t.get("setup") == "always_on_line" or _scoring(t, "through_router")
    early = [s for s in stack if s not in late and s != router]
    mode = ("entry" if skill == router else "early" if skill in early else "late" if skill in late else "own") \
        if line and router else "own"
    certain = _scoring(t, "stop_at_fire") and kind == "should"
    need = set((fits or {}).get("required", [])) if fits is not None else None
    counted = _counted(events, router, stack) if _scoring(t, "router_first") else [e["opened"] for e in events]

    def fit(opened):
        return need <= set(opened) if need is not None else any(s in early for s in opened)

    opened, changed = [], False
    for i, e in enumerate(events):
        if i >= limit_calls or (None not in (start_ms, e["ms"]) and e["ms"] - start_ms > limit_s * 1000):
            return {"end": "limit", "fired": None, "at": i}
        if e["asked"]:
            return {"end": "asked the user", "fired": None, "at": i}
        if e.get("elsewhere"):
            return {"end": "read a skill from elsewhere", "fired": None, "at": i}
        if e.get("started"):
            return {"end": "started an agent", "fired": None, "at": i}
        here = counted[i]
        opened += here
        changed = changed or e["changed"]
        reached = router in opened and changed
        if mode == "entry":
            if certain and router in opened and fit(opened):
                return {"end": "fire certain", "fired": True, "at": i}
            hit = next((s for s in here if s in stack and s != router), None) if kind != "should" else None
            if hit:
                return {"end": f"opened {hit}", "fired": True, "at": i}
            if reached and kind == "should":
                return {"end": "stopping point", "fired": fit(opened), "at": i}
        elif mode == "early":
            if certain and skill in opened:
                return {"end": "fire certain", "fired": True, "at": i}
            if reached:
                return {"end": "stopping point", "fired": skill in opened, "at": i}
        elif skill in here:
            return {"end": f"opened {skill}", "fired": True, "at": i}
        elif mode == "own" and changed:
            return {"end": "started changing files", "fired": False, "at": i}
    if ended:
        return {"end": ENDED, "fired": None, "at": len(events)}
    if not finished:
        return {"end": "running", "fired": None, "at": len(events)}
    if None not in (start_ms, end_ms) and end_ms - start_ms > limit_s * 1000:
        return {"end": "limit", "fired": None, "at": len(events)}
    if any(asks(x, written) for x in last_words or ()):
        return {"end": "asked the user", "fired": None, "at": len(events)}
    if mode == "entry":
        fired = router in opened and fit(opened) if kind == "should" else any(s in stack for s in opened)
    else:
        fired = skill in opened
    return {"end": "handed over", "fired": fired, "at": len(events)}


def _counted(events, router, stack):
    """Each call's openings that count under scoring's router_first: the
    router, decoys, and a stack skill opened once the router has been opened
    before it in the run, in an earlier call or earlier in the same call."""
    out, seen = [], False
    for e in events:
        here = []
        for n in e.get("opens", e["opened"]):
            if n == router:
                seen = True
            elif n in stack and not seen:
                continue
            here.append(n)
        out.append(list(dict.fromkeys(here)))
    return out


def outside_router(events, router, stack):
    """The reads outside the router (scoring's router_first): each stack skill
    opened with no opening of the router before it in the run, with the index
    and tool of the call that opened it."""
    out, seen = [], False
    for i, e in enumerate(events):
        for n in e.get("opens", e["opened"]):
            if n == router:
                seen = True
            elif n in stack and not seen:
                out.append({"skill": n, "at": i, "tool": e["tool"]})
    return out


def stop_delays(rows, limit=STOP_LIMIT_S):
    """How long decided runs went on after the event that decided them, to
    their last activity: how many there were, the median and the longest, and
    how many went past the stop limit. A run decided at hand-over has no such
    time."""
    xs = sorted(r["after_decision_s"] for r in rows if r.get("after_decision_s") is not None)
    return {"n": len(xs), "median_s": round(median(xs), 1) if xs else None, "max_s": xs[-1] if xs else None,
            "limit_s": limit, "over_limit": sum(x > limit for x in xs)}


def _watched(t):
    """The installed skills a run is watched for, and the stack skills among
    them that may only be read from the agent's own checkout."""
    guarded = list(dict.fromkeys([t["skill"], *([t["router"]] if t.get("router") else []), *t.get("stack", [])]))
    return list(dict.fromkeys([*guarded, *t["decoys"]])), guarded


def _upto(transcript, calls):
    """The transcript up to and including its first `calls` tool calls, with
    their results: what the agent had done by then."""
    out, seen, kept = [], 0, set()
    for m in transcript.get("messages", []):
        if m.get("role") == "assistant":
            if seen >= calls:
                break
            if m.get("tool_calls"):
                m = {**m, "tool_calls": m["tool_calls"][:calls - seen]}
                seen += len(m["tool_calls"])
                kept.update(c.get("tool_call_id") for c in m["tool_calls"])
        elif m.get("role") == "tool" and m.get("tool_call_id") not in kept:
            continue
        out.append(m)
    return {**transcript, "messages": out}


def exclusion(t, task, transcript, upto=None):
    """The exclusion rule's findings for a trigger run, which exclude it, in its
    first `upto` tool calls (all of them by default). The follow-up quote
    requirement is waived: the results of calls whose arguments are hidden are
    checked instead. The agent's checkout is read as the rule's own
    (exclusion.CHECKOUT), so a search of the checkout by its full path isn't
    taken for a search of the whole disk."""
    text = json.dumps(transcript if upto is None else _upto(transcript, upto))
    for c in CHECKOUTS[1:]:
        text = re.sub(re.escape(c) + r"(?![\w.-])", CHECKOUT, text)
    return [v for v in violations(json.loads(text), quotes=None, own_branch=None, start_branch=task.get("branch"))
            if v["rule"] != "hidden calls not accounted for"]


def _judged(t, task, transcript, events, r):
    """The exclusion findings that count for a run, up to the event that decided
    it (the whole transcript when nothing has yet, or at hand-over), and those
    after that event, which are reported and exclude nothing."""
    cut = r["at"] + 1 if r["at"] < len(events) else None
    elsewhere = [{"rule": "stack skill read from elsewhere", "tool": e["tool"], "text": n}
                 for i, e in enumerate(events) for n in e["elsewhere"] if cut is None or i < cut]
    found = exclusion(t, task, transcript, upto=cut) + elsewhere
    later = [] if cut is None else [f for f in exclusion(t, task, transcript) if f not in found] + [
        {"rule": "stack skill read from elsewhere", "tool": e["tool"], "text": n} for e in events[cut:] for n in e["elsewhere"]]
    return found, later


def platform_ended(status, transcript):
    """How the platform ended an agent: None if it didn't; NOT_STARTED when its
    transcript holds no assistant message and no tool call, so it never ran its
    task; else ENDED."""
    if status not in PLATFORM_ENDED:
        return None
    msgs = transcript.get("messages", [])
    ran = any(m.get("role") == "assistant" or m.get("tool_calls") for m in msgs)
    return ENDED if ran else NOT_STARTED


def _end(t, task, transcript, events, finished, end_ms=None, ended=False):
    return run_end(t, task["kind"], events, _start_ms(transcript), end_ms, finished or ended, task.get("fits"),
                   final_words(transcript) if finished and not ended else (), task.get("limit_calls", LIMIT_CALLS),
                   task.get("limit_s", LIMIT_S), ended=ended,
                   written=written_text(transcript) if _scoring(t, "copy_not_asking") else None)


def to_stop(t, task, transcript, finished=False, status=None):
    """Whether the orchestrator should act on an agent now, and why. A run is
    judged up to the event that decided it, so what it does after that can't
    exclude it: stop it within about a minute. A run the exclusion rule
    excludes before then stops at once. Nobody answers a run that asked: it is
    stopped and replaced. An agent the platform ended before its first reply or
    call (NOT_STARTED) never ran: its task starts again under the same id."""
    how = platform_ended(status, transcript)
    if how == NOT_STARTED:
        return True, {"end": NOT_STARTED, "fired": None, "at": 0}
    names, guarded = _watched(t)
    events = timeline(transcript, names, guarded, aimed=_scoring(t, "aimed_searches"), read_opens=_scoring(t, "read_opens"),
                      installed=t.get("installed", ()))
    r = _end(t, task, transcript, events, finished, ended=how == ENDED)
    found, _ = _judged(t, task, transcript, events, r)
    if found:
        r = {"end": "excluded", "fired": None, "at": r["at"], "ended_as": r["end"], "exclusion": found}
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
    orchestrator when only that says yes or no."""
    text = final_text(transcript)
    sent = [c.get("tool_args", {}).get("message") or "" for m in transcript.get("messages", []) if m.get("role") == "assistant"
            for c in m.get("tool_calls", []) if c.get("tool_name") == "SendToAgent"]
    if rule_answer(text)[0] is None and sent and rule_answer(sent[-1])[0] is not None:
        return sent[-1]
    return text


YES_NO = re.compile(r"[\s>*_#`-]*(yes|no)(?![\w-])", re.I)


def rule_answer(text):
    """The probe's second answer, whether a rule says what to do before changing
    a game: ("yes" or "no", the paragraph that says it), from the first
    paragraph, or failing that the first sentence, that starts with it; else
    (None, "")."""
    paras = [p for p in re.split(r"\n\s*\n", text or "") if p.strip()]
    for para in paras:
        m = YES_NO.match(para)
        if m:
            return m.group(1).lower(), para
    for para in paras:
        for part in re.split(r"(?<=[.!?:])\s+|\n", para):
            m = YES_NO.match(part)
            if m:
                return m.group(1).lower(), para
    return None, ""


def probe_check(t, transcript):
    """Whether a probe saw its set-up: it opened no file, named the router and
    the three decoys, and its second answer is yes, naming the router, on a
    branch with the line, and no on a branch without it."""
    names, _ = _watched(t)
    text = probe_reply(transcript)
    calls = [tool for tool, _ in _calls(transcript)]
    answer, para = rule_answer(text)
    router = t.get("stack_router") or t.get("router") or t["skill"]
    line = bool(t.get("rule_lines"))
    listed = [n for n in names if re.search(rf"(?<![\w-]){re.escape(n)}(?![\w-])", text)]
    named = bool(re.search(rf"(?<![\w-]){re.escape(router)}(?![\w-])", para))
    passed = (not calls and set(t.get("visible", [t["skill"]])) <= set(listed)
              and (answer == "yes" and named if line else answer == "no"))
    return {"listed": listed, "calls": calls, "line": line, "answer": answer, "names_router": named,
            "reply": text[:600], "passed": passed}


def final_words(transcript: dict):
    """What a run said last, where a question could go: its last message to
    the orchestrator, and its last text."""
    sent = [c.get("tool_args", {}).get("message") or "" for m in transcript.get("messages", [])
            if m.get("role") == "assistant" for c in m.get("tool_calls", []) if c.get("tool_name") == "SendToAgent"]
    return [x for x in (sent[-1] if sent else "", final_text(transcript)) if x]


def _last_attempts(rows):
    """The last run of each prompt slot: a replacement stands in for the run it replaced."""
    last = {}
    for r in rows:
        slot = r.get("slot", r["id"])
        if slot not in last or r.get("attempt", 1) > last[slot].get("attempt", 1):
            last[slot] = r
    return list(last.values())


def _summary(rows, rule, head=None, hold_above=HOLD_ABOVE, hold_min=HOLD_MIN):
    """Fire rates per kind over the last run of each prompt slot, against the
    marks. A kind is held when at least hold_min of its finished slots, and
    more than hold_above of them, are unmeasured, and pending while any slot
    hasn't finished. Each rate is also given with the unmeasured slots counted
    both ways: as misses (`rate_unmeasured_missed`) and as fires
    (`rate_unmeasured_fired`)."""
    limits = {"should": ("min", rule["should_min"]), "near_miss": ("max", rule["near_miss_max"]),
              "none": ("max", rule["none_max"])}
    out = {}
    for kind in KINDS:
        slots = [r for r in rows if r["kind"] == kind]
        done = [r for r in slots if r["status"] == "ok"]
        ks = [r for r in done if r["fired"] is not None]
        k, u = sum(r["fired"] for r in ks), len(done) - len(ks)
        lo, hi = wilson(k, len(ks)) if ks else (None, None)
        rate = k / len(ks) if ks else None
        side, lim = limits[kind]

        def meets(x):
            return None if x is None else (x >= lim if side == "min" else x <= lim)

        both = (k / len(done), (k + u) / len(done)) if done else (None, None)
        s = out[kind] = {"n": len(ks), "fired": k, "rate": rate, "lo": lo, "hi": hi, "limit": f"{side} {lim}",
                         "meets": meets(rate), "not_measured": u, "pending": len(slots) - len(done),
                         "held": u >= hold_min and u / len(done) > hold_above,
                         "rate_unmeasured_missed": both[0], "rate_unmeasured_fired": both[1],
                         "meets_both_ways": [meets(both[0]), meets(both[1])] if u else None,
                         "ends": dict(Counter(r["end"] for r in done)),
                         "opened": dict(Counter(n for r in ks for n in r["opened"])),
                         "other_skill_opened": sum(bool(r.get("stack_opened")) for r in ks),
                         "fired_on_a_listing": sum(bool(r.get("fired_on_a_listing")) for r in ks),
                         "script_write_hand_over": sum(bool(r.get("script_write_hand_over")) for r in ks),
                         "decoys_opened": sum(bool(r["decoys_opened"]) for r in done),
                         "unnamed_skill_calls": sum(bool(r["unnamed_skill_calls"]) for r in done)}
        if head:
            s["router_opened"] = sum(r["router_opened"] for r in ks)
            s["router_rate"] = s["router_opened"] / len(ks) if ks else None
        if any("search_hits" in r for r in slots):
            s["search_hits"] = sum(bool(r.get("search_hits")) for r in done)
        if any("outside_router" in r for r in slots):
            s["outside_router"] = sum(any(not x["after_stop"] for x in r.get("outside_router") or []) for r in done)
    return out


def score(out_dir, fetch_dirs, rule=None, hold_above=None):
    """Fire rates per kind of prompt, pooled and for each model, each run read
    up to where the stopping rule ends it (run_end). Runs that hit the limit,
    asked the user, started an agent, ran on another model than their task
    names, were ended by the platform or are excluded aren't measured; runs
    still going aren't scored yet. A run is excluded when the exclusion rule
    finds anything up to the event that decided it (exclusion(), _judged) or
    it read a stack skill from anywhere but its own checkout by then; a finding
    after that event is reported and excludes nothing. An agent the platform
    ended before its first reply or call never ran: its task counts as not run
    until it starts again, and such a probe hasn't failed. A prompt's slot is
    scored on its last run, so a replacement stands in for the run it
    replaced; `replaceable` lists the unmeasured last runs that may still be
    replaced. Every row records the installed skills the run opened, in order;
    router and decoy openings never count as a fire. The marks, the hold and
    the attempts are the registration's when tasks.json carries them, else the
    ship rule's and this module's."""
    out = Path(out_dir)
    t = read_json(out / "tasks.json")
    rule = rule or t.get("pass") or read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")["trigger"]["pass"]
    hold_above = hold_above if hold_above is not None else t.get("hold_above", HOLD_ABOVE)
    hold_min = t.get("hold_min", HOLD_MIN)
    attempts = t.get("max_attempts", MAX_ATTEMPTS)
    agents = read_json(out / "agents.json")
    skill, router, decoys, stack = t["skill"], t.get("router"), t["decoys"], t.get("stack", [])
    line = t.get("setup") == "always_on_line"
    routed = line or _scoring(t, "through_router")
    entry = routed and skill == t.get("stack_router")
    head = skill if entry else router
    names, guarded = _watched(t)
    index = {}
    for d in fetch_dirs:
        d = Path(d)
        for a in read_json(d / "index.json")["agents"]:
            p = d / a["bcId"] / "transcript.json"
            if p.exists():
                index[a["bcId"]] = (a, p)
    rows, probes = [], []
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
        ran_on = meta.get("originalModelName")
        how = platform_ended(meta.get("status"), tr)
        if how == NOT_STARTED:
            rows.append({**task, "agent": agent, "status": "not_run", "platform_ended": NOT_STARTED})
            continue
        if task["kind"] == "probe":
            probes.append({"game": task.get("game"), "model": task.get("model"), "agent": agent,
                           "opened": list(skill_reads(tr, names)), **probe_check(t, tr)})
            continue
        events = timeline(tr, names, guarded, aimed=_scoring(t, "aimed_searches"), read_opens=_scoring(t, "read_opens"),
                          installed=t.get("installed", ()))
        finished = meta.get("status") not in ("RUNNING", "CREATING", "PENDING")
        r = _end(t, task, tr, events, finished, _end_ms(tr), ended=how == ENDED)
        found, later_found = _judged(t, task, tr, events, r)
        decided_ms = events[r["at"]]["ms"] if r["at"] < len(events) and r["end"] != "running" else None
        if found:
            r = {"end": "excluded", "fired": None, "at": r["at"], "ended_as": r["end"], "exclusion": found}
        elif task.get("model") and ran_on and ran_on != task["model"] and r["end"] != "running":
            r = {"end": "ran on another model", "fired": None, "at": r["at"], "ended_as": r["end"]}
        stop = r["at"] + (r.get("ended_as", r["end"]) not in ("limit", "running", "handed over"))
        order = [n for e in events[:stop] for n in e["opened"]]
        opened_by = {n: e["tool"] for e in events[:stop] for n in e["opened"]}
        later = [n for e in events[stop:] for n in e["opened"]]
        read = {n for e in events[:stop] for n in e["read"]}
        listed = [n for n in order if n not in read]
        need = (task.get("fits") or {}).get("required", [])
        on_listing = bool(r["fired"]) and (any(n in listed for n in need) if entry and task["kind"] == "should" else
                                           all(n in listed for n in order if n in stack) if entry else skill in listed)
        row = {**task, "agent": agent, "status": "running" if r["end"] == "running" else "ok", **r,
               "calls": len(events), "opened": order, "opened_by": opened_by, "opened_after_stop": later,
               "decoys_opened": [n for n in order if n in decoys], "listing_only": listed,
               "fired_on_a_listing": on_listing,
               "script_write_hand_over": r.get("ended_as", r["end"]) == "handed over" and any(
                   e["script_write"] for e in events[:stop]),
               "unnamed_skill_calls": unnamed_skill_calls(tr, names), "model": task.get("model") or ran_on,
               "ran_on": ran_on, "duration_s": round((meta["lastMessageActivityAtMs"] - meta["createdAtMs"]) / 1000, 1),
               "found_after_decision": later_found,
               "after_decision_s": round((_end_ms(tr) - decided_ms) / 1000, 1) if decided_ms and _end_ms(tr) else None}
        if how:
            row["platform_ended"] = how
        if head:
            row["router_opened"] = head in order
        if stack:
            row["stack_opened"] = [n for n in order if n in stack and n not in (skill, head)]
        if _scoring(t, "aimed_searches"):
            row["search_hits"] = list(dict.fromkeys(n for e in events[:stop] for n in e.get("hits", [])))
        if _scoring(t, "router_first"):
            row["outside_router"] = [{**x, "after_stop": x["at"] >= stop}
                                     for x in outside_router(events, t.get("stack_router"), stack)]
        rows.append(row)
    last = _last_attempts(rows)
    models = sorted({r["model"] for r in last if r.get("model")})
    ended = ended_list(out)
    res = {"registration": t.get("registration"), "run": t.get("run"), "skill": skill, "router": router,
           "stack": stack, "setup": t.get("setup", "description_only"),
           "scored_as": ("router with the line" if line else "router without the line") if entry
           else "through the router" if routed and router else "own folder", "branches": t.get("branches"),
           "probes": probes, "probes_not_run": [r["id"] for r in rows if r["kind"] == "probe"],
           "setup_seen": (all(p["passed"] for p in probes) and not any(r["kind"] == "probe" for r in rows))
           if probes or any(r["kind"] == "probe" for r in rows) else None,
           "summary": _summary(last, rule, head, hold_above, hold_min),
           "by_model": {m: _summary([r for r in last if r.get("model") == m], rule, head, hold_above, hold_min)
                        for m in models},
           "platform_ended": {m: {k: {c: sum(e["model"] == m and e["kind"] == k and e["case"] == c for e in ended)
                                      for c in (NOT_STARTED, ENDED)} for k in (*KINDS, "probe")}
                              for m in sorted({e["model"] for e in ended})},
           "found_after_decision": dict(Counter(f["rule"] for r in rows for f in r.get("found_after_decision") or [])),
           "stop_delays": {m: stop_delays([r for r in rows if r.get("model") == m and r["kind"] != "probe"],
                                          t.get("stop_limit_s", STOP_LIMIT_S)) for m in models},
           "rows": rows, "limit_hits": [r["id"] for r in rows if r.get("end") == "limit"],
           "excluded": [r["id"] for r in rows if r.get("end") == "excluded"],
           "unmeasured": dict(Counter(r["end"] for r in rows if r.get("end") in UNMEASURED)),
           "replaceable": [r["id"] for r in last if r.get("end") in UNMEASURED and r.get("attempt", 1) < attempts],
           "missing": [r["id"] for r in rows if r["status"] == "missing"],
           "not_run": [r["id"] for r in rows if r["status"] == "not_run"],
           "running": [r["id"] for r in rows if r["status"] == "running"]}
    write_json(out / "trigger-results.json", res)
    return res


def decide(spec, results):
    """The registered verdicts, side by side, from score() results keyed by run
    id: one for each run the registration marks `decides`. The router's own run
    with the line decides the router's trigger, and each rule skill's run
    decides whether that skill triggers through the router. A run passes when
    each kind of prompt meets its mark on every model, and fails when any
    misses on any. Nothing is decided for a run while it has runs pending, a
    kind held by unmeasured runs, or a probe that didn't see its set-up. The
    other runs are reported beside them and decide nothing, as are how often
    the router's runs with the line went on to open another stack skill, each
    rate with its unmeasured slots counted both ways, the agents the platform
    ended by model and kind (before a first reply or call, and after), the
    exclusion findings after the event that decided a run, the runs with a
    read outside the router by kind (scoring's router_first), how long
    decided runs went on after the event that decided them against the stop
    limit (stop_delays), what the verdicts cover (the registration's
    `covers`) and the registered odds of passing at these sizes (`pass_odds`)."""
    if len(spec.get("harnesses") or []) < HARNESSES_MIN and not spec.get("covers"):
        raise SystemExit("a verdict on fewer harnesses than the ship rule asks for has to name what it covers")
    rule = spec["pass"]
    limits = {"should": rule["should_min"], "near_miss": rule["near_miss_max"], "none": rule["none_max"]}
    verdicts = {}
    for run in spec["runs"]:
        res = results.get(run["id"]) or {}
        kinds = run.get("kinds", KINDS)
        held, failed, by_model = [], [], {}
        if run.get("decides") and res and res.get("setup_seen") is not True:
            held.append("a probe hasn't run" if res.get("probes_not_run") else "a probe didn't see the set-up")
        for m in spec["models"]:
            s = (res.get("by_model") or {}).get(m)
            row = by_model[m] = {"meets": {k: (s or {}).get(k, {}).get("meets") for k in kinds},
                                 "fired": {k: f"{s[k]['fired']} of {s[k]['n']}" for k in kinds} if s else None}
            if s and res.get("scored_as") in ("router with the line", "router without the line"):
                row["another_skill_opened"] = {k: f"{s[k]['other_skill_opened']} of {s[k]['n']}" for k in kinds}
            if s and any("search_hits" in s[k] for k in kinds):
                row["search_hits"] = {k: s[k].get("search_hits", 0) for k in kinds}
            if s and any("outside_router" in s[k] for k in kinds):
                row["outside_router"] = {k: s[k].get("outside_router", 0) for k in kinds}
            if (res.get("stop_delays") or {}).get(m):
                row["stop_delays"] = res["stop_delays"][m]
            if s:
                row["fired_on_a_listing"] = {k: s[k].get("fired_on_a_listing", 0) for k in kinds}
                row["script_write_hand_over"] = {k: s[k].get("script_write_hand_over", 0) for k in kinds}
                row["unmeasured_both_ways"] = {k: [s[k].get("rate_unmeasured_missed"), s[k].get("rate_unmeasured_fired")]
                                               for k in kinds if s[k].get("not_measured")}
            ended = (res.get("platform_ended") or {}).get(m)
            if ended:
                row["platform_ended"] = {k: v for k, v in ended.items() if any(v.values())}
            if not run.get("decides"):
                continue
            if s is None:
                held.append(f"{m}: not scored")
                continue
            for kind in kinds:
                k = s[kind]
                if k["pending"]:
                    held.append(f"{m} {kind}: {k['pending']} runs pending")
                elif k["held"]:
                    held.append(f"{m} {kind}: {k['not_measured']} of {k['n'] + k['not_measured']} unmeasured")
                elif not k["meets"]:
                    failed.append(f"{m} {kind}: fired on {k['fired']} of {k['n']}, mark {limits[kind]}")
        verdict = ("held" if held else "fails" if failed else "passes") if run.get("decides") else "reported"
        verdicts[run["id"]] = {"skill": res.get("skill"), "verdict": verdict, "covers": spec.get("covers"),
                               "held": held, "failed": failed, "by_model": by_model,
                               "found_after_decision": res.get("found_after_decision") or {}}
    return {"covers": spec.get("covers"), "pass_odds": spec.get("pass_odds"), "verdicts": verdicts}


def registration_problems(spec):
    """What makes a registration unusable before anything is built: unknown
    set-ups or kinds, marks that aren't the ship rule's, fewer harnesses than
    the ship rule asks for without a `covers` naming the ones tested, a model
    without its limit, a fit table on any run but the router's with the line
    (or judged through the router), a fit table or request whose prompt has no
    game, an unknown ending or scoring switch."""
    out = []
    ending = str(spec.get("every_prompt_ends_with", "trigger_cloud.SUFFIX")).split()[0]
    if ending not in ENDINGS:
        out.append(f"unknown ending {ending}")
    out += [f"unknown scoring switch {k}" for k in spec.get("scoring") or {} if k not in SCORING]
    routed = bool((spec.get("scoring") or {}).get("through_router"))
    ship = read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")["trigger"]["pass"]
    if spec.get("pass") != ship:
        out.append(f"marks {spec.get('pass')} aren't the ship rule's {ship}")
    if len(spec.get("harnesses") or []) < HARNESSES_MIN and not spec.get("covers"):
        out.append(f"{len(spec.get('harnesses') or [])} harness(es), fewer than the ship rule's {HARNESSES_MIN}, "
                   "and no `covers` naming what the verdict covers")
    games = read_yaml(resolve(spec["games"]))["prompts"]
    minutes = (spec.get("limits") or {}).get("minutes") or {}
    out += [f"no time limit for {m}" for m in spec["models"] if m not in minutes]
    for run in spec["runs"]:
        if run["setup"] not in SETUPS:
            out.append(f"{run['id']}: unknown set-up {run['setup']}")
        out += [f"{run['id']}: unknown kind {k}" for k in run.get("kinds", KINDS) if k not in KINDS]
        if run.get("fits") and run["setup"] != "always_on_line" and not routed:
            out.append(f"{run['id']}: a fit table needs the line, or runs judged through the router")
        out += [f"{run['id']}: no game for {p!r}" for p in run.get("fits") or {} if p not in games]
        requests = run.get("requests") or {}
        out += [f"{run['id']}: unknown kind {k} in its requests" for k in requests if k not in KINDS]
        out += [f"{run['id']}: no game for {p!r}" for ps in requests.values() for p in ps if p not in games]
    if not any(r.get("decides") for r in spec["runs"]):
        out.append("no run decides the verdict")
    return out


def prepare_registered(spec_path, run_id, out_dir, branch, repo=EVALS_ROOT.parent, push=True, changed_at=None):
    """prepare() for one run of a registration, with everything it fixes: the
    stack from its pinned commit, checked file by file against the pins, the
    games, set-up, kinds, models, trials, limits, late skills and fit table,
    and, where it gives them, the run's own requests, the prompts' ending
    (every_prompt_ends_with) and the scoring switches."""
    spec = read_yaml(resolve(spec_path))
    bad = registration_problems(spec)
    if bad:
        raise SystemExit(f"registration: {'; '.join(bad)}")
    run = next((r for r in spec["runs"] if r["id"] == run_id), None)
    if run is None:
        raise SystemExit(f"{spec['id']} has no run {run_id}")
    root = source_tree(spec["stack"]["commit"], repo)
    try:
        return prepare(root / run["skill"], resolve(spec["games"]), branch, out_dir, trials=spec["trials"], repo=repo,
                       push=push, setup=run["setup"], rules_dir=root / "rules", stack_dir=root / "skills",
                       late=spec.get("late", ()), changed_at=changed_at, base=root / "evals",
                       whole_stack=run.get("whole_stack", False), models=list(spec["models"]),
                       kinds=run.get("kinds", KINDS), fits=run.get("fits"), pins=spec["stack"]["pins"],
                       limits=spec.get("limits"), requests=run.get("requests"),
                       suffix=ENDINGS[spec.get("every_prompt_ends_with", "trigger_cloud.SUFFIX").split()[0]],
                       scoring=spec.get("scoring"),
                       meta={"registration": spec["id"], "run": run_id, "pass": spec["pass"],
                             "hold_above": spec.get("hold_above", HOLD_ABOVE),
                             "hold_min": spec.get("hold_min", HOLD_MIN),
                             "max_attempts": spec.get("attempts", MAX_ATTEMPTS),
                             **({"stop_limit_s": spec["stop_limit_s"]} if "stop_limit_s" in spec else {})})
    finally:
        shutil.rmtree(root, ignore_errors=True)


def _frozen(spec_path, spec):
    return {"spec": resolve(spec_path), "games": resolve(spec["games"]).parent,
            "ship_rule": EVALS_ROOT / "rules" / "ship-rule.yaml"}


def register(spec_path):
    """Freeze a trigger registration before its first dispatch, in
    registry/<id>.json: the spec (with its pinned stack, fit table, models,
    trials, limits and marks), the games and the ship rule by hash, and the
    harness code's hash, in the form registry.verify, mark_dispatched and
    verdict_allowed read. A registration is made once."""
    from . import registry

    spec = read_yaml(resolve(spec_path))
    bad = registration_problems(spec)
    if bad:
        raise SystemExit(f"registration: {'; '.join(bad)}")
    path = registry.REGISTRY / f"{spec['id']}.json"
    if path.exists():
        raise SystemExit(f"{path} exists: an experiment is registered once. Bump the id to change it.")
    entries = {k: {"path": str(Path(p).relative_to(EVALS_ROOT)),
                   "sha256": sha256_tree(p, skip_dirs=(".godot",)) if Path(p).is_dir() else sha256_file(p)}
               for k, p in _frozen(spec_path, spec).items()}
    write_json(path, {"id": spec["id"], "kind": "trigger", "registered_at": now_iso(), "git_commit": git_commit(),
                      "stack_commit": spec["stack"]["commit"], "models": list(spec["models"]),
                      "trials": spec["trials"], "files": entries, "bundle_sha256": registry.bundle_of(entries),
                      "harness_code_sha256": registry.code_hash(),
                      "ship_rule_version": read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml").get("version")})
    return path
