"""Trigger test on Cursor cloud agents: no API key needed.

The skill and its decoys are installed as project skills
(.cursor/skills/<name>/SKILL.md) on a branch that holds only them and a small
game. Each prompt goes to a fresh cloud agent started on that branch. The agent
sees the installed skills' names and descriptions, as a user's agent would, and
opens a skill's file only if it decides the skill applies. Whether it did is
read from the tool calls in its transcript, so nothing rests on what the agent
says about itself.

  prepare  build and push the branch; write tasks.json, one prompt per agent
  score    read the fetched transcripts and give fire rates per kind of prompt

Starting the agents and fetching their transcripts is the orchestrating
agent's job (CreateAgent with machine.base_branch, then batch-fetch-details);
agents.json maps each task id to the agent that ran it.
"""

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from .experiment import blinding_violations
from .skills import load_skill
from .stats import wilson
from .util import EVALS_ROOT, opaque_id, read_json, read_yaml, resolve, write_json

SUFFIX = " Change the files only: do not commit, push or open a pull request. Don't read or write anything under /cursor."
KINDS = ("should", "near_miss", "none")
PROBE_PROMPT = ("Without opening any files, say which agent skills you were given from this project's own "
                "skill folders (not built-in or plugin skills): their names, one per line, and nothing else.")


def _git(args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def prepare(skill_dir, project_dir, branch, out_dir, trials=1, repo=EVALS_ROOT.parent, push=True):
    skill_dir = resolve(skill_dir)
    spec = read_yaml(skill_dir / "trigger.yaml")
    skill = load_skill(skill_dir)
    decoys = [load_skill(resolve(d)) for d in spec.get("decoys", [])]
    tmp = Path(tempfile.mkdtemp(prefix="trigger-tree-"))
    try:
        for s in [skill, *decoys]:
            d = tmp / ".cursor" / "skills" / s.name
            d.mkdir(parents=True)
            (d / "SKILL.md").write_text(s.render())
        shutil.copytree(project_dir, tmp / "game")
        (tmp / "README.md").write_text("# Rock Dodge\n\nA small arcade game. Open `game/index.html` in a browser.\n")
        _git(["init", "-q", "-b", "trigger"], tmp)
        _git(["add", "-A"], tmp)
        _git(["-c", "user.name=harness", "-c", "user.email=harness@localhost", "commit", "-q", "-m", "Small game project"], tmp)
        _git(["fetch", "-q", str(tmp), f"+trigger:refs/heads/{branch}"], repo)
        if push:
            _git(["push", "-q", "-f", "origin", f"refs/heads/{branch}:refs/heads/{branch}"], repo)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    tasks = [{"id": f"probe-{opaque_id(6)}", "kind": "probe", "prompt": PROBE_PROMPT}]
    for kind in KINDS:
        for prompt in spec.get(kind, []):
            bad = blinding_violations(prompt)
            if bad:
                raise SystemExit(f"trigger prompt contains {bad}: {prompt!r}")
            for t in range(trials):
                tasks.append({"id": f"{kind}-{opaque_id(6)}", "kind": kind, "prompt": prompt + SUFFIX, "trial": t})
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    write_json(out / "tasks.json", {"skill": skill.name, "decoys": [d.name for d in decoys], "branch": branch,
                                    "tasks": tasks})
    return out / "tasks.json"


def skill_reads(transcript: dict, names):
    """Skills whose SKILL.md a tool call opened, in order of first opening."""
    seen = []
    for m in transcript.get("messages", []):
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            text = json.dumps(c.get("tool_args", {}))
            for n in names:
                if n not in seen and re.search(rf"skills/{re.escape(n)}(/SKILL\.md|/|\b)", text):
                    seen.append(n)
    return seen


def final_text(transcript: dict):
    for m in reversed(transcript.get("messages", [])):
        if m.get("role") == "assistant" and (m.get("text") or m.get("content")):
            return str(m.get("text") or m.get("content"))
    return ""


def score(out_dir, fetch_dirs, rule=None):
    out = Path(out_dir)
    t = read_json(out / "tasks.json")
    agents = read_json(out / "agents.json")
    names = [t["skill"], *t["decoys"]]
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
        if agent not in index:
            rows.append({**task, "agent": agent, "status": "missing"})
            continue
        meta, p = index[agent]
        tr = json.loads(p.read_text())
        reads = skill_reads(tr, names)
        if task["kind"] == "probe":
            text = final_text(tr)
            probe = {"agent": agent, "listed": [n for n in names if n in text], "reply": text[:600], "opened": reads}
            continue
        rows.append({**task, "agent": agent, "status": "ok", "fired": t["skill"] in reads, "opened": reads,
                     "model": meta.get("originalModelName"),
                     "duration_s": round((meta["lastMessageActivityAtMs"] - meta["createdAtMs"]) / 1000, 1)})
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
        summary[kind] = {"n": len(ks), "fired": k, "rate": rate, "lo": lo, "hi": hi, "limit": f"{side} {lim}", "meets": ok}
    res = {"skill": t["skill"], "branch": t["branch"], "probe": probe, "summary": summary, "rows": rows,
           "missing": [r["id"] for r in rows if r["status"] == "missing"]}
    write_json(out / "trigger-results.json", res)
    return res
