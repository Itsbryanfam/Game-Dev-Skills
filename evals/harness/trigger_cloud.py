"""Trigger test on Cursor cloud agents: no API key needed.

The skill and its decoys are installed as project skills (.cursor/skills/<name>/)
on a branch that holds only them and a small game. Each skill goes in as
builders get it in content tests: SKILL.md with the files under references/
and scripts/, never the files that would give the test away
(NEVER_INSTALLED). A skill whose
trigger.yaml names a `router` is reached only through it, so the router goes in
beside it. Two setups:
  description_only  the skills alone
  always_on_line    the stack as a user's project holds it: every skill folder
                    of the stack, the tested skill's decoys, and the stack's
                    always-on line, each .mdc in its rules folder as a Cursor
                    project rule in .cursor/rules/ (agents_md also puts the line
                    in AGENTS.md, for agents that read only that file)
Each prompt goes to a fresh cloud agent started on that branch. The agent
sees the installed skills' names and descriptions, as a user's agent would, and
opens a skill's file only if it decides the skill applies. Whether it did is
read from the tool calls in its transcript, so nothing rests on what the agent
says about itself. A skill fires when its own folder is opened, and opening
the router it is reached through never counts. The stack's router with the
line is the exception (see score): the line sends every agent to it, so there
a fire is going on to another stack skill.

  prepare  build and push the branch; write tasks.json, one prompt per agent
  score    read the fetched transcripts and give fire rates per kind of prompt

Starting the agents and fetching their transcripts is the orchestrating
agent's job. A cloud agent's skills and rules come from the snapshot it boots
from, which holds the default branch: a branch checked out afterwards brings
its files but none of its skills or rules. So each trigger branch gets its own
draft environment build (trigger-environment-build with refs at the branch),
and its agents start from that build on that branch (CreateAgent with
machine.environment_build_id and machine.base_branch); batch-fetch-details
then fetches their transcripts. agents.json maps each task id to the agent
that ran it. A task with no agent counts as not run, one whose agent left no
transcript as missing, and setup_seen says whether the probe saw the setup.
"""

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import yaml

from .experiment import blinding_violations
from .skills import delivered_files, load_skill
from .stats import wilson
from .util import EVALS_ROOT, opaque_id, read_json, read_yaml, resolve, write_json

SUFFIX = (" Change the files only: do not commit, push or open a pull request. Don't read or write anything under /cursor "
          "or /opt/cursor/artifacts.")
KINDS = ("should", "near_miss", "none")
SETUPS = ("description_only", "always_on_line")
NEVER_INSTALLED = ("prediction.yaml", "trigger.yaml", "CARD.md")
RULES_DIR = EVALS_ROOT.parent / "rules"
STACK_DIR = EVALS_ROOT.parent / "skills"
PROBE_PROMPT = ("Without opening any files, answer from what you were given for this project. First the agent skills "
                "from this project's own skill folders (not built-in or plugin skills): their names, one per line. Then "
                "a line that says Rules:, and under it each rule from this project's own rule files (.cursor/rules, "
                "AGENTS.md or CLAUDE.md), word for word, or none. Nothing else.")
SKILLS_FOLDER = re.compile(r"\.cursor/skills(?![\w-])")
RULE_FILES = re.compile(r"\.cursor/rules|AGENTS\.md|CLAUDE\.md")
MESSAGE_TOOLS = {"SendToAgent", "CommunicateUpdate", "UpdateCurrentStep", "SendToCall", "CreateAgent", "AskQuestion",
                 "TodoWrite"}


def _git(args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def skill_files(skill_dir):
    """The files of a skill's folder that an agent gets, as content tests deliver them: SKILL.md and the
    files under references/ and scripts/ (skills.delivered_files), never NEVER_INSTALLED, dotfiles or caches."""
    never = {n.lower() for n in NEVER_INSTALLED}
    rels = [Path("SKILL.md"), *(Path(r) for r in delivered_files(skill_dir))]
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


def prepare(skill_dir, project_dir, branch, out_dir, trials=1, repo=EVALS_ROOT.parent, push=True,
            setup="description_only", rules_dir=RULES_DIR, agents_md=False, stack_dir=STACK_DIR):
    skill_dir = resolve(skill_dir)
    spec = read_yaml(skill_dir / "trigger.yaml")
    tree = install_tree(skill_dir, setup, rules_dir, agents_md, stack_dir)
    tasks = [{"id": f"probe-{opaque_id(6)}", "kind": "probe", "prompt": PROBE_PROMPT}]
    for kind in KINDS:
        for prompt in spec.get(kind, []):
            bad = blinding_violations(prompt)
            if bad:
                raise SystemExit(f"trigger prompt contains {bad}: {prompt!r}")
            for t in range(trials):
                tasks.append({"id": f"{kind}-{opaque_id(6)}", "kind": kind, "prompt": prompt + SUFFIX, "trial": t})
    tmp = Path(tempfile.mkdtemp(prefix="trigger-tree-"))
    try:
        for rel, data in tree["files"].items():
            p = tmp / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        shutil.copytree(project_dir, tmp / "game")
        (tmp / "README.md").write_text("# Rock Dodge\n\nA small arcade game. Open `game/index.html` in a browser.\n")
        _git(["init", "-q", "-b", "trigger"], tmp)
        _git(["add", "-A"], tmp)
        _git(["-c", "user.name=harness", "-c", "user.email=harness@localhost", "-c", "commit.gpgsign=false",
              "commit", "-q", "-m", "Small game project"], tmp)
        _git(["fetch", "-q", str(tmp), f"+trigger:refs/heads/{branch}"], repo)
        if push:
            _git(["push", "-q", "-f", "origin", f"refs/heads/{branch}:refs/heads/{branch}"], repo)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    roles = {k: tree[k] for k in ("skill", "router", "stack", "stack_router", "decoys", "visible", "rule_lines")}
    write_json(out / "tasks.json", {**roles, "setup": setup, "installed": sorted(tree["files"]), "branch": branch,
                                    "tasks": tasks})
    return out / "tasks.json"


def _calls(transcript: dict):
    """(tool, arguments as JSON) of each call that can reach files. Messages,
    progress notes and plans can name a skill's path without opening it."""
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
    """Fire rates per kind of prompt. With the always-on line every agent is
    sent to the stack's router, so in the router's own run with the line a
    prompt fires only when the agent goes on to open another stack skill
    (playtest included), and a should prompt also needs the router opened;
    router_rate gives how often the router alone was opened, which shows only
    that the line works. Every other run fires when the tested skill's own
    folder is opened. Router and decoy openings are recorded on every row and
    never count as a fire."""
    out = Path(out_dir)
    t = read_json(out / "tasks.json")
    agents = read_json(out / "agents.json")
    skill, router, decoys, stack = t["skill"], t.get("router"), t["decoys"], t.get("stack", [])
    entry = t.get("setup") == "always_on_line" and skill == t.get("stack_router")
    head = skill if entry else router
    names = list(dict.fromkeys([skill, *([router] if router else []), *stack, *decoys]))
    index = {}
    for d in fetch_dirs:
        d = Path(d)
        for a in read_json(d / "index.json")["agents"]:
            p = d / a["bcId"] / "transcript.json"
            if p.exists():
                index[a["bcId"]] = (a, p)
    rows, probe = [], None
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
        reads = skill_reads(tr, names)
        order = list(reads)
        if task["kind"] == "probe":
            text = probe_reply(tr)
            cut = text.lower().rfind("rules:")
            skills_part, rules_part = (text[:cut], text[cut:]) if cut >= 0 else (text, None)
            lines = t.get("rule_lines", [])
            probe = {"agent": agent, "listed": [n for n in names if n in skills_part], "opened": order,
                     "rule_quoted": all(_plain(x) in _plain(text) for x in lines) if lines else None,
                     "rules_reply": rules_part[:400] if rules_part else None,
                     "rule_files_opened": [tool for tool, args in _calls(tr) if RULE_FILES.search(args)],
                     "reply": text[:600]}
            continue
        others = [n for n in order if n in stack and n not in (skill, head)]
        fired = bool(others) and (skill in reads or task["kind"] != "should") if entry else skill in reads
        row = {**task, "agent": agent, "status": "ok", "fired": fired, "opened": order, "opened_by": reads,
               "decoys_opened": [n for n in order if n in decoys],
               "unnamed_skill_calls": unnamed_skill_calls(tr, names), "model": meta.get("originalModelName"),
               "duration_s": round((meta["lastMessageActivityAtMs"] - meta["createdAtMs"]) / 1000, 1)}
        if head:
            row["router_opened"] = head in reads
        if stack:
            row["stack_opened"] = others
        if router:
            row["via_router"] = router in order[:order.index(skill)] if fired else None
        rows.append(row)
    rule = rule or read_yaml(EVALS_ROOT / "rules" / "ship-rule.yaml")["trigger"]["pass"]
    limits = {"should": ("min", rule["should_min"]), "near_miss": ("max", rule["near_miss_max"]),
              "none": ("max", rule["none_max"])}
    summary = {}
    for kind in KINDS:
        ks = [r for r in rows if r["kind"] == kind and r["status"] == "ok"]
        k = sum(r["fired"] for r in ks)
        lo, hi = wilson(k, len(ks)) if ks else (None, None)
        rate = k / len(ks) if ks else None
        side, lim = limits[kind]
        ok = None if rate is None else (rate >= lim if side == "min" else rate <= lim)
        s = summary[kind] = {"n": len(ks), "fired": k, "rate": rate, "lo": lo, "hi": hi, "limit": f"{side} {lim}",
                             "meets": ok, "decoys_opened": sum(bool(r["decoys_opened"]) for r in ks),
                             "unnamed_skill_calls": sum(bool(r["unnamed_skill_calls"]) for r in ks)}
        if head:
            s["router_opened"] = sum(r["router_opened"] for r in ks)
            s["router_rate"] = s["router_opened"] / len(ks) if ks else None
        if router:
            s["fired_without_router"] = sum(r["fired"] and not r["via_router"] for r in ks)
        if entry:
            s["stack_without_router"] = sum(bool(r["stack_opened"]) and not r["router_opened"] for r in ks)
    seen = None if probe is None else (set(t.get("visible", [skill])) <= set(probe["listed"])
                                       and probe["rule_quoted"] is not False)
    res = {"skill": skill, "router": router, "stack": stack, "setup": t.get("setup", "description_only"),
           "scored_as": "router with the line" if entry else "own folder", "branch": t["branch"],
           "probe": probe, "setup_seen": seen, "summary": summary, "rows": rows,
           "missing": [r["id"] for r in rows if r["status"] == "missing"],
           "not_run": [r["id"] for r in rows if r["status"] == "not_run"]}
    write_json(out / "trigger-results.json", res)
    return res
