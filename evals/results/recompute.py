"""Recompute a published control batch from its raw data and compare it with the published result.

    python results/recompute.py results/controls-v4 [--exclusions] [--transcripts PATH]   (from evals/)

It rebuilds a run folder from data/ (jobs, each play's metrics, cost records and the builds),
derives every build's label from the labeller's own answers and the strip key, and runs the
registered analysis and verdict code. The verdict gate needs the harness code registered with
the batch: run it at the commit that published the batch. At a later commit it still recomputes
the table, as a pilot, and says why.

--exclusions reapplies the exclusion rule to every builder's and the labeller's transcript and
compares the findings with data/exclusion-checks.json. The transcripts are not published; they
are kept in the Project store at the path in data/transcripts.json, which also holds their
sha256. Without them it says so and reports the published findings.
"""
import argparse
import hashlib
import json
import shutil
import sys
import tarfile
import tempfile
from pathlib import Path

EVALS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EVALS))

from harness import analysis, labelcheck, registry, sealed, verdict  # noqa: E402
from harness.experiment import Experiment  # noqa: E402


def load(p):
    return json.loads(Path(p).read_text())


def rebuild(batch, spec, out):
    data = batch / "data"
    (out / "state").mkdir(parents=True)
    shutil.copy(data / "jobs.json", out / "state" / "jobs.json")
    metrics, runs = load(data / "metrics.json"), load(data / "runs.json")
    for job in load(data / "jobs.json"):
        jid = job["id"]
        (out / "plays" / jid).mkdir(parents=True)
        if jid in metrics:
            (out / "plays" / jid / "metrics.json").write_text(json.dumps(metrics[jid]))
        (out / "runs").mkdir(exist_ok=True)
        if jid in runs:
            (out / "runs" / f"{jid}.json").write_text(json.dumps(runs[jid]))
        (out / "builds").mkdir(exist_ok=True)
        if (data / "builds" / jid).exists():
            (out / "builds" / jid).symlink_to((data / "builds" / jid).resolve())
    exp = Experiment(spec, out)
    key = load(data / "strip-key.json")["strips"]
    labelcheck.apply_labels(exp, load(data / "labels.json"), key, exp.spec["label_check"]["metric"])
    published = load(data / "moment_cut.json")
    derived = {p.stem: load(p) for p in (out / "labels").glob("*.json")}
    return exp, derived == published


def summary(cv):
    rows = {}
    for c in cv["checks"]:
        e = c["effect"]
        rows[c["id"]] = {k: e.get(k) for k in ("n", "rate_x", "rate_y", "failing_x_only", "failing_y_only", "both_fail",
                                                 "neither_fail", "missing_x", "missing_y")}
        rows[c["id"]].update({"p": round(c["p"], 12), "result": c["result"]})
    return {"checks": rows, "aa_flagged": cv["aa_family"]["flagged"],
            "aa_p_holm": {k: round(v, 12) for k, v in cv["aa_family"]["p_holm"].items()},
            "controls": cv["controls"], "missing_holds": cv["missing_holds"], "batch": cv["batch"]}


def find_transcripts(batch, given):
    """The transcripts archive and where it came from, or (None, why not)."""
    meta = load(batch / "data" / "transcripts.json")
    candidates = [Path(given)] if given else [batch / "data" / "transcripts.tgz"]
    if not given:
        candidates += sorted(Path("/cursor/stores").glob(f"*/{meta['project_store_path']}"))
    for p in candidates:
        if p.exists():
            sha = hashlib.sha256(p.read_bytes()).hexdigest()
            if sha != meta["sha256"]:
                return None, f"{p} has sha256 {sha}, not the published {meta['sha256']}"
            return p, f"{p} (sha256 matches the published {meta['sha256'][:12]}…)"
    return None, (f"not here: they are kept in the Project store at {meta['project_store_path']} "
                  f"(sha256 {meta['sha256']}); pass --transcripts PATH")


def recheck_exclusions(batch, tmp, archive):
    data = batch / "data"
    with tarfile.open(archive) as tar:
        tar.extractall(tmp / "tx", filter="data")
    jobs = {j["id"]: j for j in load(data / "jobs.json")}
    agents = load(data / "agents.json")
    by_job = agents.get("rounds", {}).get("1") or agents.get("agents", {})
    published = {r["job"]: r["violations"] for r in load(data / "exclusion-checks.json").values() if r["attempt"] == 1}
    flagged, differ = [], []
    for jid, agent in by_job.items():
        t = load(tmp / "tx" / agent / "transcript.json")
        branch = jobs[jid]["attempts"][0]["branch"]
        found = sealed.violations(t, quotes=sealed.quote_text(t), own_branch=branch)
        if found:
            flagged.append((jid, jobs[jid]["arm"], found))
        if found != published.get(jid):
            differ.append(jid)
    lab = load(data / "labeller.json")
    t = load(tmp / "tx" / lab["agent"] / "transcript.json")
    lab_found = sealed.violations(t, quotes=sealed.quote_text(t), own_branch=lab["handin"],
                                  start_branch=lab["label_branch"])
    return len(by_job), flagged, differ, lab_found


def published_findings(batch):
    rows = load(batch / "data" / "exclusion-checks.json").values()
    return len(rows), [(r["job"], r["arm"], r["violations"]) for r in rows if r["violations"]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("batch")
    ap.add_argument("--exclusions", action="store_true")
    ap.add_argument("--transcripts", help="path to the batch's transcripts.tgz, if not in data/ or the Project store")
    a = ap.parse_args()
    batch = Path(a.batch).resolve()
    spec_id = load(batch / "data" / "experiment.json")["spec"]["id"]
    spec = EVALS / "experiments" / f"{spec_id}.yaml"
    allowed, why = registry.verdict_allowed(spec)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        exp, labels_match = rebuild(batch, spec, tmp / "run")
        analysis.analyze(exp)
        cv = verdict.control_verdicts(exp, pilot=not allowed)
        mine, theirs = summary(cv), summary(load(batch / "controls.json"))
        print(f"{spec_id}: {'verdict' if allowed else 'pilot: ' + '; '.join(why)}")
        print(f"labels derived from the labeller's answers match the published labels: {labels_match}")
        for cid, r in mine["checks"].items():
            print(f"  {cid}: {r['rate_x']:.0%} vs {r['rate_y']:.0%} fail over {r['n']} pairs, p = {r['p']:.3g}, {r['result']}")
        print(f"  A/A family flagged: {mine['aa_flagged'] or 'nothing'}; controls: {mine['controls']}; batch: {mine['batch']}")
        same = mine == theirs
        print(f"recomputed result matches the published controls.json: {same}")
        if not same:
            for k in mine:
                if mine[k] != theirs[k]:
                    print(f"  differs in {k}: recomputed {mine[k]} | published {theirs[k]}")
        findings_match = True
        if a.exclusions:
            archive, where = find_transcripts(batch, a.transcripts)
            print(f"transcripts: {where}")
            if archive:
                checked, flagged, differ, lab = recheck_exclusions(batch, tmp, archive)
                findings_match = not differ
                print(f"exclusion rule on {checked} builder transcripts: {len(flagged)} flagged {flagged or ''}")
                print(f"exclusion rule on the labeller's transcript: {lab or 'nothing flagged'}")
                print(f"recomputed findings match data/exclusion-checks.json: {findings_match}"
                      + (f" (differ: {differ})" if differ else ""))
            else:
                n, flagged = published_findings(batch)
                print(f"published findings (not recomputed): {len(flagged)} of {n} runs flagged {flagged or ''}")
    sys.exit(0 if same and labels_match and findings_match else 1)


if __name__ == "__main__":
    main()
