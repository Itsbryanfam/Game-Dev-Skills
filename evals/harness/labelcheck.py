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

import hashlib
import json
import shutil
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

from .strips import make_label_set
from .util import EVALS_ROOT, read_json, write_json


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
        from .sealed import NO_QUESTIONS

        (tree / "TASK.md").write_text(Path(question_path).read_text().replace("{n}", str(n)).rstrip() + "\n\n" + NO_QUESTIONS + "\n")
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


HOOK_CAPTURE = ("events.jsonl", "compiled_plan.json")


def _sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def hook_answer(check, metrics, answers, probe=None):
    """The hooks' answer on one build, in the question's words: the first of
    `answers` when the check, or its one probe, shows the failure, the second
    when it doesn't, None when it can't tell."""
    from .analysis import failed

    v = failed(metrics, {**(check["probes"][probe] if probe else check), "missing_counts_as_failure": False})
    return None if v is None else answers[0] if v == 1.0 else answers[1]


def _hook_metrics(play_dir, brief, root):
    from . import metrics
    from .briefs import load_brief

    return metrics.compute(play_dir, load_brief(brief, root), read_json(Path(play_dir) / "compiled_plan.json"))


def hook_strip(play_dir, brief, job, check, answers, probe=None, root=EVALS_ROOT):
    """A strip's entry in the labels of a check the hooks measure: the build it
    came from, with the hashes of the capture files its answer is computed
    from, and the hooks' answer on it. `brief` is the build's request folder,
    relative to `root`; `probe`, when the strip shows one probe's moment."""
    play_dir, root = Path(play_dir).resolve(), Path(root).resolve()
    capture = play_dir.relative_to(root) if play_dir.is_relative_to(root) else play_dir
    rec = {"build": {"job": job, "brief": str(brief), "capture": str(capture),
                     "sha256": {f: _sha256(play_dir / f) for f in HOOK_CAPTURE}},
           "check": hook_answer(check, _hook_metrics(play_dir, brief, root), answers, probe)}
    if probe:
        rec["probe"] = probe
    return rec


def hook_answer_problems(path, check, root=EVALS_ROOT):
    """The registered labels of a check the hooks measure hold the hooks'
    answer on each build. At verdict time each answer is recomputed from that
    build's stored capture with the code the verdict runs, so a probe changed
    after validation can't lean on answers from its old code. A strip with no
    build, a capture that is missing or changed, or a different answer refuses
    the check."""
    d = read_json(path)
    answers = tuple(d.get("answers") or MOMENT_ANSWERS)
    out, cache = [], {}
    for sid, s in sorted(d["strips"].items()):
        b = s.get("build")
        if not b:
            out.append(f"strip {sid} doesn't say which build it came from")
            continue
        play = Path(root) / b["capture"]
        gone = [f for f in HOOK_CAPTURE if not (play / f).exists()]
        if gone:
            out.append(f"strip {sid}: the capture of build {b['job']} has no {', '.join(gone)}")
            continue
        changed = [f for f in HOOK_CAPTURE if _sha256(play / f) != (b.get("sha256") or {}).get(f)]
        if changed:
            out.append(f"strip {sid}: the capture of build {b['job']} changed since validation ({', '.join(changed)})")
            continue
        if b["capture"] not in cache:
            cache[b["capture"]] = _hook_metrics(play, b["brief"], root)
        now = hook_answer(check, cache[b["capture"]], answers, s.get("probe"))
        if now != s.get("check"):
            out.append(f"strip {sid}: the hooks now answer {now!r} on build {b['job']}, not the registered {s.get('check')!r}")
    return out


def recompute(path, unaided_arms=("none", "none_twin"), labellers_min=0.80):
    """A label check's agreement, recomputed from its registered per-strip
    labels rather than read from the number written beside them. For a check
    measured by the game's hooks, "check" holds the hooks' answer for each
    build (hook_strip); the file's "answers" names the two answers its
    question offers, the one that means the failure shows first. A build the
    hooks leave unmeasured is reported and left out of every agreement, and
    the minimums apply to the builds that remain."""
    d = read_json(path)
    allowed = tuple(d.get("answers") or MOMENT_ANSWERS)
    strips = d["strips"]
    names = [n for n in d["labellers"] if n != "check"]
    refs = {n: {sid: {"answer": s.get(n)} for sid, s in strips.items()} for n in names}
    check = {sid: {"answer": s.get("check")} for sid, s in strips.items()}
    unmeasured = _hook_unmeasured(strips)
    unaided = [sid for sid, s in strips.items() if s.get("arm") in unaided_arms and sid not in unmeasured]
    groups = {"unaided": unaided, "aided": [sid for sid in strips if sid not in unaided and sid not in unmeasured]}
    res = validate(check, refs, groups, allowed)
    cu = res["check_vs_majority"]["unaided"]
    per = {}
    for a in allowed:
        sel = [s for s in unaided if res["majority"].get(s) == a]
        per[a] = {"n": len(sel), "agree": sum(answer(check, s, allowed) == a for s in sel)}
    return {"agreement": (cu["agree"] / cu["n"]) if cu["n"] else None, "n_unaided": cu["n"], "per_answer": per,
            "aided": res["check_vs_majority"]["aided"], "labellers_vs_majority": res["labellers_vs_majority"],
            "labellers_meeting_min": sum(1 for v in res["labellers_vs_majority"].values() if v >= labellers_min),
            "unmeasured_by_hooks": unmeasured}


def _hook_unmeasured(strips):
    """Strips of a check the hooks measure where the hooks give no answer (the
    build was unmeasured). They stay out of the agreement and are reported; a
    label check's missing answer still counts against it."""
    return sorted(sid for sid, s in strips.items() if s.get("build") and s.get("check") is None)


def arm_agreement(path, arms):
    """A check the hooks measure, at verdict time: on blind-labelled builds of
    every arm of the batch, how often the hooks' answer matches the
    labellers' majority, arm by arm."""
    d = read_json(path)
    allowed = tuple(d.get("answers") or MOMENT_ANSWERS)
    strips = d["strips"]
    names = [n for n in d["labellers"] if n != "check"]
    refs = {n: {sid: {"answer": s.get(n)} for sid, s in strips.items()} for n in names}
    check = {sid: {"answer": s.get("check")} for sid, s in strips.items()}
    unmeasured = set(_hook_unmeasured(strips))
    groups = {a: [sid for sid, s in strips.items() if s.get("arm") == a and sid not in unmeasured] for a in arms}
    res = validate(check, refs, groups, allowed)
    return {a: {"n": v["n"], "agreement": v["agree"] / v["n"] if v["n"] else None,
                "unmeasured_by_hooks": sorted(s for s in unmeasured if strips[s].get("arm") == a)}
            for a, v in res["check_vs_majority"].items()}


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
