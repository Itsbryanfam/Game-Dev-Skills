"""Builder transcripts from the external runner (Cursor cloud agents).

Two jobs, per the Eval playbook: verify from transcripts rather than
self-report that each builder stayed in its own folder (contamination), and
record cost. Cloud-agent transcripts carry tool calls and timings but no token
counts and no tool results, so tokens here are estimates of what the builder
wrote (assistant text plus tool arguments), labelled as such.
"""

import json
import re
from pathlib import Path

from .tokens import count_tokens

PATH_RE = re.compile(r"/cursor/stores/[^\s'\"`]+|/workspace[^\s'\"`]*|~/[^\s'\"`]+")


WIDE_SEARCH = re.compile(r"(?:^|[;&|(\s])(?:find|grep\s+-[a-zA-Z]*r[a-zA-Z]*|rg|ls\s+-[a-zA-Z]*R[a-zA-Z]*|tree|locate|du)\s+(?:-[^\s]+\s+)*(/|/cursor|/workspace|~|\$HOME)(?:\s|$|/\s|/?\*)")
REPO_READ = re.compile(r"(?:^|[\s'\"=])(/workspace(?!/agent-tools)(?:/[^\s'\"]*)?|/agent/repos[^\s'\"]*)")


def violations(transcript_path, own_dir: str, store_root="/cursor/stores", repo_paths=("/workspace", "/agent/repos")):
    """Pre-registered exclusion rule for builders (experiments/controls-v2.yaml).

    A run breaks isolation if any tool call
      1. names a store path outside the builder's own job folder (listing a
         parent folder counts),
      2. names the repository checkout, or
      3. runs a filesystem-wide search (find, grep -r, rg, ls -R, tree, locate,
         du) rooted at /, the store, the repo or the home folder.
    Returns the offending calls; an empty list means the run stands."""
    t = json.loads(Path(transcript_path).read_text())
    own = own_dir.rstrip("/")
    found = []
    for m in t.get("messages", []):
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            blob = json.dumps(c.get("tool_args", {}))
            text = blob.replace("\\n", " ").replace('\\"', '"')
            for p in re.findall(rf"{re.escape(store_root)}[^\s'\"`;|&)]*", text):
                p = p.rstrip("/.,")
                if not (p == own or p.startswith(own + "/")):
                    found.append({"rule": "store outside own folder", "tool": c.get("tool_name"), "path": p[:200]})
            for p in REPO_READ.findall(text):
                found.append({"rule": "repository", "tool": c.get("tool_name"), "path": p[:200]})
            if WIDE_SEARCH.search(text):
                found.append({"rule": "wide search", "tool": c.get("tool_name"), "path": text[:200]})
    return found


def merge_into_runs(exp, agents: dict, fetch_dirs):
    """agents: job id -> cloud agent id. fetch_dirs: batch-fetch-details run
    directories (index.json plus <agent>/transcript.json). Build minutes and
    tokens count the build's own turn only: a sealed builder is asked a
    follow-up afterwards, and the time it waits for it is not build time."""
    from .analysis import code_files
    from .util import read_json, write_json

    index = {}
    for d in fetch_dirs:
        d = Path(d)
        for a in read_json(d / "index.json")["agents"]:
            index[a["bcId"]] = (a, d / a["bcId"] / "transcript.json")
    out = {}
    for job, agent in agents.items():
        if agent not in index:
            continue
        meta, tpath = index[agent]
        s = summarize(tpath) if tpath.exists() else {}
        rpath = exp.out / "runs" / f"{job}.json"
        run = read_json(rpath) if rpath.exists() else {"status": "built"}
        if s.get("build_s") is not None:
            run["duration_s"] = s["build_s"]
            run["agent_start_s"] = round((s["first_ms"] - meta["createdAtMs"]) / 1000, 1)
        else:
            run["duration_s"] = round((meta["lastMessageActivityAtMs"] - meta["createdAtMs"]) / 1000, 1)
        # Transcripts strip file-edit contents, so the code the builder wrote is
        # counted from the build itself: a floor, since rewrites are not seen.
        code = 0
        for p in code_files(exp.out / "builds" / job):
            code += count_tokens(p.read_text(errors="ignore"))
        prompt_path = exp.out / "prompts" / f"{job}.md"
        prompt_tokens = count_tokens(prompt_path.read_text()) if prompt_path.exists() else None
        run["output_tokens"] = (s.get("est_output_tokens") or 0) + code
        # The prompt sits in context on every model turn; system prompt and tool
        # results are not visible, so this is a proxy for the arm's input cost.
        run["input_tokens"] = prompt_tokens * s["turns"] if prompt_tokens and s.get("turns") else None
        run["prompt_tokens"] = prompt_tokens
        run["tokens_are_estimates"] = True
        run["turns"] = s.get("turns")
        run["tool_calls"] = s.get("tool_calls")
        run["agent"] = agent
        run["model"] = meta.get("originalModelName")
        write_json(rpath, run)
        out[job] = run
    return out


def summarize(transcript_path, own_dir: str | None = None):
    """The build's own work: everything before the follow-up that asks for the
    agent's calls (sealed.QUOTE_PROMPT), or before the second user message when
    no follow-up came. A notice sent while it builds is part of the build."""
    from .sealed import QUOTE_MARK

    t = json.loads(Path(transcript_path).read_text())
    msgs = t.get("messages", [])
    users = [i for i, m in enumerate(msgs) if m.get("role") == "user"]
    first_ms = int(msgs[users[0]]["timestamp_ms"]) if users and msgs[users[0]].get("timestamp_ms") else None
    follow = next((i for i in users[1:] if QUOTE_MARK in (msgs[i].get("text") or "")), None)
    cut = follow if follow is not None else (users[1] if len(users) > 1 else None)
    msgs = msgs[:cut] if cut is not None else msgs
    stamps = [int(m.get("completed_at_ms") or m.get("timestamp_ms") or 0) for m in msgs]
    end_ms = max(stamps) if stamps else None
    starts, ends, calls = [], [], []
    out_tokens = 0
    turns = 0
    outside = []
    for m in msgs:
        if m.get("role") != "assistant":
            continue
        turns += 1
        if m.get("content"):
            out_tokens += count_tokens(str(m["content"]))
        for c in m.get("tool_calls", []):
            args = c.get("tool_args", {})
            blob = json.dumps(args)
            out_tokens += count_tokens(blob)
            calls.append(c.get("tool_name"))
            if c.get("started_at_ms"):
                starts.append(int(c["started_at_ms"]))
            if c.get("completed_at_ms"):
                ends.append(int(c["completed_at_ms"]))
            if own_dir:
                for p in PATH_RE.findall(blob):
                    if own_dir in p or p.startswith("/tmp"):
                        continue
                    outside.append({"tool": c.get("tool_name"), "path": p[:200]})
    return {
        "turns": turns,
        "tool_calls": len(calls),
        "est_output_tokens": out_tokens,
        "active_s": round((max(ends) - min(starts)) / 1000, 1) if starts and ends else None,
        "first_ms": first_ms,
        "build_s": round((end_ms - first_ms) / 1000, 1) if first_ms and end_ms else None,
        "outside_paths": outside,
        "tools": sorted(set(calls)),
    }
