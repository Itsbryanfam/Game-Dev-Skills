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
from .util import EVALS_ROOT, now_iso, read_json, read_yaml, resolve, write_json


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


# -- verdict-time labels on every arm (ship rule v6 target_check.arm_builds) ---------------

ARM_LABEL_SEED = "verdict-time labels on every arm"
LABELLER_TASK = "Your working folder is the repository checkout. Do the task described in TASK.md there."


def verdict_checks(spec):
    """{check folder: its validation labels} for every skill verdict whose check has registered labels."""
    out = {}
    for v in (spec.get("verdicts") or {}).values():
        if isinstance(v, dict) and v.get("check") and (v.get("validation") or {}).get("labels"):
            out.setdefault(v["check"], v["validation"]["labels"])
    return out


def pick_arm_builds(exp, metric, per_arm, seed=ARM_LABEL_SEED):
    """Each arm's builds for its verdict-time labels: counted builds (played,
    their last attempt not excluded) that the hooks measured (`metric` is 0 or
    1), shuffled with a seed fixed before the batch and taken in turn from
    each request and engine, so an arm's set spreads as its builds do."""
    import random

    by_arm = {}
    for j in exp.jobs():
        last = (j.get("attempts") or [{}])[-1]
        m = Path(exp.out) / "plays" / j["id"] / "metrics.json"
        if j["status"] != "played" or last.get("excluded") or not m.exists() or read_json(m).get(metric) not in (0, 1):
            continue
        cell = exp.cell(j)
        by_arm.setdefault(j["arm"], []).append(((cell["brief"], cell["engine"]), j["id"]))
    rng = random.Random(f"{seed}|{exp.spec['id']}")
    out = {}
    for arm in sorted(by_arm):
        rows = sorted(by_arm[arm], key=lambda r: r[1])
        rng.shuffle(rows)
        groups = {}
        for g, job in rows:
            groups.setdefault(g, []).append(job)
        picked = []
        while len(picked) < per_arm and any(groups.values()):
            for g in sorted(groups):
                if groups[g] and len(picked) < per_arm:
                    picked.append(groups[g].pop(0))
        out[arm] = picked
    return out


def labeller_prompt(handin_branch):
    """A reference labeller's prompt: the sealed rule, the task on its label
    set's branch (TASK.md: the check's question), its hand-in and the
    no-questions line, as the validation's labellers had them."""
    from .sealed import NO_QUESTIONS, RULE, hand_in

    return "\n\n".join([RULE, LABELLER_TASK, hand_in(handin_branch, "`labels.json`"), NO_QUESTIONS])


def labeller_row(model, label_set, replaces=None):
    """One reference labeller to start: its model alone, as in the validation,
    on the label set's branch, with a hand-in branch of its own."""
    from .sealed import new_branch

    handin = new_branch()
    return {"model": model, "base_branch": label_set, "handin": handin, "prompt": labeller_prompt(handin),
            **({"replaces": replaces} if replaces else {})}


def _arm_state(exp, check_dir):
    check = read_yaml(resolve(check_dir) / "check.yaml")
    return check, Path(exp.out) / "arm-labels" / f"{check['metric']}-set"


def arm_label_set(exp, check_dir, labels_path, repo, per_arm, seed=ARM_LABEL_SEED):
    """Verdict-time labels on every arm, for a check made of one probe. Picks
    each arm's builds (pick_arm_builds), cuts their strips from the input plan
    alone (probestrips.make_label_set), copies each build's hook capture
    beside the labels so the verdict can recompute its answer, and pushes the
    label set: a branch with only the strips and the check's question. Writes
    the draft labels and a row for each of the validation's reference
    labellers (labeller_row) under <out>/arm-labels/<metric>-set/."""
    from . import probestrips, sealed

    check, state = _arm_state(exp, check_dir)
    if len(check.get("probes") or {}) != 1:
        raise SystemExit(f"{check_dir}: verdict-time labels cut strips for a check made of one probe")
    if (state / "draft.json").exists():
        raise SystemExit(f"{state} exists: an arm label set is made once")
    (probe, pspec), = check["probes"].items()
    val = read_json(resolve(labels_path))
    picks = pick_arm_builds(exp, pspec["metric"], per_arm, seed)
    arm_of = {job: arm for arm, jobs in picks.items() for job in jobs}
    plays = Path(exp.out) / "plays"
    items = [{"job": job, "play_dir": str(plays / job)} for job in sorted(arm_of)]
    key, unmeasured = probestrips.make_label_set(items, probe, state / "set", state / "key.json",
                                                 f"{seed}|{exp.spec['id']}")
    jobs = {j["id"]: j for j in exp.jobs()}
    strips = {}
    for sid, k in key.items():
        cap = state.parent / f"{check['metric']}-captures" / k["job"]
        cap.mkdir(parents=True, exist_ok=True)
        for f in HOOK_CAPTURE:
            shutil.copyfile(plays / k["job"] / f, cap / f)
        rec = hook_strip(cap, exp.cell(jobs[k["job"]])["brief"], k["job"], check, val["answers"], probe=probe)
        strips[sid] = {**rec, "arm": arm_of[k["job"]]}
    branch = sealed.new_branch()
    push_label_set(state / "set", resolve(val["question"]), branch, repo)
    write_json(state / "draft.json", {"check": Path(check_dir).name, "probe": probe, "answers": val["answers"],
                                      "question": val["question"], "labellers": [], "labelled_by": {},
                                      "strips": strips, "label_set": branch, "unmeasured": unmeasured,
                                      "seed": seed, "per_arm": per_arm,
                                      "builds": f"verdict-time labels: up to {per_arm} measured builds of every arm"})
    rows = [labeller_row(m, branch) for m in val["labellers"]]
    write_json(state / "labellers.json", rows)
    return {"label_set": branch, "strips": len(strips), "unmeasured": unmeasured, "labellers": rows,
            "per_arm": {a: sum(1 for x in strips.values() if x["arm"] == a) for a in sorted(picks)}}


def arm_label_agents(exp, check_dir, mapping):
    """Record which agent each current reference labeller is ({model: agent id})."""
    _, state = _arm_state(exp, check_dir)
    rows = read_json(state / "labellers.json")
    for r in rows:
        if "replaced" not in r and r["model"] in mapping:
            r["agent"] = mapping[r["model"]]
    write_json(state / "labellers.json", rows)
    return rows


def record_labeller_follow_up(exp, check_dir, model):
    """When a current reference labeller was sent its quotes follow-up."""
    _, state = _arm_state(exp, check_dir)
    rows = read_json(state / "labellers.json")
    cur = next(r for r in rows if r["model"] == model and "replaced" not in r)
    cur["follow_up_at"] = now_iso()
    write_json(state / "labellers.json", rows)
    return cur["follow_up_at"]


def replace_labeller(exp, check_dir, model, reason):
    """A labeller collect_arm_labels found excluded under the exclusion rule,
    whose prompt didn't arrive word for word, or that ran on another model,
    gets a fresh agent with a new hand-in branch; its labels are never
    collected. Refuses a labeller with none of those recorded."""
    _, state = _arm_state(exp, check_dir)
    rows = read_json(state / "labellers.json")
    cur = next(r for r in rows if r["model"] == model and "replaced" not in r)
    if not (cur.get("violations") or cur.get("not_arrived") or cur.get("wrong_model")):
        raise SystemExit(f"labeller {model} has no recorded exclusion, missed prompt or other model to replace it for")
    cur["replaced"] = reason
    rows.append(labeller_row(model, cur["base_branch"], replaces=reason))
    write_json(state / "labellers.json", rows)
    return rows[-1]


def _same_model(seen, model):
    return seen == model or seen.startswith(model + "-")


def collect_arm_labels(exp, check_dir, repo, fetch_dir, final=()):
    """Holds every current reference labeller to what a builder is held to,
    from the agents fetched under fetch_dir: its first message must be its
    prompt word for word, its model the one asked for where the fetched index
    names it, and it must stand under the exclusion rule, with its quotes and
    the agents it started (as Experiment.check_exclusions). Every finding is
    recorded in labellers.json, a standing included. A labeller is judged
    without its quotes only when its model is in `final` and
    sealed.follow_up_problems finds nothing (record_labeller_follow_up, the
    plan's silence limit); any other model in `final` refuses the call. Only
    when every one stands are their labels copied, verified and their hand-in
    branches deleted, and <out>/arm-labels/<metric>.json written, the file the
    verdict reads; the label set's branch goes last. Returns {"written": path}
    or what stopped it, after which a labeller with a recorded finding is
    replaced (replace_labeller) and collection runs again."""
    from . import exclusion, sealed

    check, state = _arm_state(exp, check_dir)
    every = read_json(state / "labellers.json")
    rows = [r for r in every if "replaced" not in r]
    final = {x for x in final if x}
    agents = sealed.fetched_agents(fetch_dir)
    limit = (exp.spec.get("dispatch") or {}).get("silence_minutes", 60)
    refused = {m: ["no current labeller"] for m in final if m not in {r["model"] for r in rows}}
    for r in rows:
        if r["model"] in final:
            why = sealed.follow_up_problems(r.get("follow_up_at"), limit, agents.get(r.get("agent"), {}).get("transcript"))
            if why:
                refused[r["model"]] = why
    if refused:
        raise SystemExit(f"--final refuses {json.dumps(refused)}")
    candidates = {k: v for k, v in agents.items() if k not in {r.get("agent") for r in every}}
    stopped = {"waiting": {}, "not_arrived": [], "wrong_model": {}, "excluded": {}}
    for r in rows:
        if r.get("agent") not in agents:
            stopped["waiting"][r["model"]] = "no agent recorded or fetched"
            continue
        ag = agents[r["agent"]]
        t = ag["transcript"]
        if not sealed.first_message(t):
            stopped["waiting"][r["model"]] = "its first message isn't fetched yet"
            continue
        if not sealed.prompt_arrived(t, r["prompt"]):
            r["not_arrived"] = True
            stopped["not_arrived"].append(r["model"])
            continue
        if ag.get("model") and not _same_model(ag["model"], r["model"]):
            r["wrong_model"] = ag["model"]
            stopped["wrong_model"][r["model"]] = ag["model"]
            continue
        quotes = sealed.quote_text(t)
        need, windows = sealed.unfetched(t, candidates)
        windows = sealed.unlisted(windows, fetch_dir, agents)
        if (quotes is None and r["model"] not in final) or need or windows:
            stopped["waiting"][r["model"]] = {"quotes": quotes is not None, "fetch": need, "list_created_between": windows}
            continue
        kids = sealed.children_of(t, candidates, fetch_dir=fetch_dir, fetched=agents)
        r["violations"] = exclusion.violations(t, quotes=quotes, own_branch=r["handin"], start_branch=r["base_branch"],
                                               children=kids)
        r["reported"] = exclusion.start_reports(t, kids) + exclusion.call_reports(t, quotes, kids)
        r["model_seen"] = ag.get("model")
        if r["violations"]:
            stopped["excluded"][r["model"]] = r["violations"]
    write_json(state / "labellers.json", every)
    if any(stopped.values()):
        return stopped
    d = read_json(state / "draft.json")
    for r in rows:
        labels = collect_labels(r["handin"], state / "hand-ins" / r["model"], repo)
        for sid, x in d["strips"].items():
            got = labels.get(sid) or {}
            x[r["model"]] = got.get("answer") if got.get("answer") in d["answers"] else None
            x.setdefault("notes", {})[r["model"]] = got.get("away")
        d["labellers"].append(r["model"])
        d["labelled_by"][r["model"]] = {"agent": r["agent"], "handin": r["handin"], "arrived": True,
                                        "model_seen": r.get("model_seen"), "violations": r["violations"],
                                        **({"replaces": r["replaces"]} if r.get("replaces") else {})}
    out = state.parent / f"{check['metric']}.json"
    write_json(out, d)
    close_label_set(d["label_set"], repo)
    return {"written": str(out)}
