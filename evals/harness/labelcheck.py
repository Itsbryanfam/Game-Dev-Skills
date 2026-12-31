"""Label-based target checks: a vision labeller answers one fixed question
about a blind strip of frames around the event (harness/strips.py).

Validation (ship rule v4, target_check): the check's labels must agree with a
reference label on at least 0.85 of 24 to 40 builds made without the skill.
The reference is the majority of three labellers from model families other
than the skill author's and the check labeller's own, fixed before their
labels are seen; at least two of them must agree with that majority on at
least 0.80 of builds.

In a batch: every played build gets a strip with a fresh id; the strips and
the question go on a branch of their own; the check labeller labels them as a
sealed agent; `apply_labels` writes labels/<job>.json, which analysis merges
into the build's metrics. A build without a strip (no qualifying event, no
frames) gets no label and so counts as showing the failure.
"""

import json
import shutil
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

from .strips import make_label_set
from .util import read_json, write_json


def make_batch_strips(exp, events_by_brief, key_path, seed):
    items = [{"job": j["id"], "play_dir": str(exp.out / "plays" / j["id"]), "events": events_by_brief[j["brief"]]}
             for j in exp.jobs()]
    out = Path(tempfile.mkdtemp(prefix="strips-"))
    key, unmeasured = make_label_set(items, out, key_path, seed)
    return out, key, unmeasured


def push_label_set(strips_dir, question_path, branch, repo):
    """A branch that holds only the strips and the question."""
    tree = Path(tempfile.mkdtemp(prefix="label-set-"))
    try:
        shutil.copytree(Path(strips_dir) / "strips", tree / "strips")
        n = len(list((tree / "strips").glob("*.jpg")))
        (tree / "TASK.md").write_text(Path(question_path).read_text().replace("{n}", str(n)))
        run = lambda *a, cwd=tree: subprocess.run(list(a), cwd=cwd, check=True, capture_output=True)
        run("git", "init", "-q", "-b", "set")
        run("git", "add", "-A")
        run("git", "-c", "user.name=workspace", "-c", "user.email=workspace@localhost", "commit", "-q", "-m", "Images")
        run("git", "fetch", "-q", str(tree), f"+set:refs/heads/{branch}", cwd=repo)
        run("git", "push", "-q", "origin", f"refs/heads/{branch}:refs/heads/{branch}", cwd=repo)
        run("git", "branch", "-D", "-q", branch, cwd=repo)
    finally:
        shutil.rmtree(tree, ignore_errors=True)


def collect_labels(handin_branch, dest, repo):
    """Copy a labeller's labels.json, verify it and delete its hand-in branch."""
    from .sealed import collect_and_delete

    files, ok = collect_and_delete(handin_branch, ["labels.json"], dest, repo)
    if not ok:
        raise SystemExit(f"labels on {handin_branch} could not be verified; the branch is kept")
    return json.loads((Path(dest) / "labels.json").read_text())


def close_label_set(label_set_branch, repo):
    """Delete the branch holding the strips and the question once every label is in."""
    from .sealed import delete_branches

    delete_branches([label_set_branch], repo)


MOMENT_ANSWERS = ("cut", "shown")


def answer(labels, sid, allowed=MOMENT_ANSWERS):
    v = labels.get(sid)
    a = v.get("answer") if isinstance(v, dict) else v
    return a if a in allowed else None


def apply_labels(exp, labels, key, metric):
    """labels: strip id -> {"answer": "cut"|"shown"}; key: strip id -> {"job": ...}."""
    out = exp.out / "labels"
    out.mkdir(parents=True, exist_ok=True)
    by_job = {v["job"]: sid for sid, v in key.items()}
    for j in exp.jobs():
        sid = by_job.get(j["id"])
        a = answer(labels, sid) if sid else None
        write_json(out / f"{j['id']}.json", {metric: None if a is None else (1.0 if a == "cut" else 0.0),
                                             "_strip": sid})


def recompute(path, unaided_arms=("none", "none_twin"), labellers_min=0.80):
    """A label check's agreement, recomputed from its registered per-strip
    labels rather than read from the number written beside them. For a check
    measured by the game's hooks, "check" holds the hooks' answer for each
    build; the file's "answers" names the two answers its question offers."""
    d = read_json(path)
    allowed = tuple(d.get("answers") or MOMENT_ANSWERS)
    strips = d["strips"]
    names = [n for n in d["labellers"] if n != "check"]
    refs = {n: {sid: {"answer": s.get(n)} for sid, s in strips.items()} for n in names}
    check = {sid: {"answer": s.get("check")} for sid, s in strips.items()}
    unaided = [sid for sid, s in strips.items() if s.get("arm") in unaided_arms]
    groups = {"unaided": unaided, "aided": [sid for sid in strips if sid not in unaided]}
    res = validate(check, refs, groups, allowed)
    cu = res["check_vs_majority"]["unaided"]
    return {"agreement": (cu["agree"] / cu["n"]) if cu["n"] else None, "n_unaided": cu["n"],
            "aided": res["check_vs_majority"]["aided"], "labellers_vs_majority": res["labellers_vs_majority"],
            "labellers_meeting_min": sum(1 for v in res["labellers_vs_majority"].values() if v >= labellers_min)}


def validate(check, refs, groups, allowed=MOMENT_ANSWERS):
    """check: labels of the candidate check; refs: {name: labels} of the three
    reference labellers; groups: {name: [strip ids]}; allowed: the answers
    the question offers. Returns agreements."""
    ids = sorted({s for g in groups.values() for s in g})
    majority = {}
    for s in ids:
        votes = Counter(answer(r, s, allowed) for r in refs.values())
        votes.pop(None, None)
        top = votes.most_common(2)
        majority[s] = top[0][0] if top and (len(top) == 1 or top[0][1] > top[1][1]) else None
    res = {"labellers_vs_majority": {}, "check_vs_majority": {}, "majority_counts": {}}
    for name, r in refs.items():
        sel = [s for s in ids if majority[s]]
        res["labellers_vs_majority"][name] = sum(answer(r, s, allowed) == majority[s] for s in sel) / max(1, len(sel))
    for g, sel in groups.items():
        sel = [s for s in sel if majority[s]]
        res["check_vs_majority"][g] = {"agree": sum(answer(check, s, allowed) == majority[s] for s in sel), "n": len(sel)}
        res["majority_counts"][g] = dict(Counter(majority[s] for s in sel))
    res["majority"] = majority
    return res
