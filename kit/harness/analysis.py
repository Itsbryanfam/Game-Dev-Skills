"""Turn an experiment's outputs into effects, verdicts and a results table.

Intention to treat: every assigned job counts. A build that failed or never
arrived has launch_ok = 0 and no other metrics, and its blank recording is
still shown to judges.
"""

import re
import sys
from pathlib import Path

import numpy as np

from . import judge as judge_mod
from . import stats
from .skills import load_skill
from .util import read_json, read_yaml, resolve, write_json

CODE_EXT = {".js", ".mjs", ".ts", ".gd", ".html", ".css", ".cs", ".py", ".lua", ".tscn"}


def code_files(build_dir: Path):
    if not build_dir.exists():
        return []
    return [p for p in build_dir.rglob("*") if p.is_file() and p.suffix in CODE_EXT and "__harness__" not in p.parts and ".godot" not in p.parts and "node_modules" not in p.parts]


def code_lines(build_dir: Path):
    n = 0
    for p in code_files(build_dir):
        try:
            n += sum(1 for line in p.read_text(errors="ignore").splitlines() if line.strip())
        except OSError:
            pass
    return n


def artifact_hit(build_dir: Path, regexes):
    pats = [re.compile(r) for r in regexes]
    for p in code_files(build_dir):
        text = p.read_text(errors="ignore")
        if any(pt.search(text) for pt in pats):
            return 1.0
    return 0.0


REALTIME_CLOCKS = {
    "CSS animation or transition": re.compile(r"@keyframes|\banimation\s*:|\btransition\s*:"),
    "Web Animations API": re.compile(r"\.animate\s*\("),
    "Web Worker": re.compile(r"new\s+(?:Shared)?Worker\s*\("),
    "audio clock": re.compile(r"AudioContext|\.currentTime\b"),
}


def realtime_clocks(build_dir: Path):
    """Features that keep running in real time while an agent player thinks
    (virtual time covers performance.now, Date, rAF and timers only). Effects
    built on them are captured in stage 1 but missed in agent play."""
    found = set()
    for p in code_files(build_dir):
        text = p.read_text(errors="ignore")
        found.update(name for name, rx in REALTIME_CLOCKS.items() if rx.search(text))
    return sorted(found)


def load_outcomes(exp):
    jobs = exp.jobs()
    rows = {}
    for j in jobs:
        m_path = exp.out / "plays" / j["id"] / "metrics.json"
        m = read_json(m_path) if m_path.exists() else {"launch_ok": 0.0}
        r_path = exp.out / "runs" / f"{j['id']}.json"
        run = read_json(r_path) if r_path.exists() else {}
        b = exp.out / "builds" / j["id"]
        lab = exp.out / "labels" / f"{j['id']}.json"
        if lab.exists():
            m = {**m, **read_json(lab)}
        rows[j["id"]] = {
            "job": j,
            "metrics": m,
            "run": run,
            "loc": code_lines(b) if b.exists() else 0,
            "build_dir": b,
            "realtime_clocks": realtime_clocks(b) if b.exists() else [],
        }
    return rows


def instances_for(exp, comp):
    """Pair each replicate of arm x with the same replicate of arm y, per cell."""
    jobs = exp.jobs()
    index = {(j["cell"], j["replicate"], j["arm"]): j["id"] for j in jobs}
    out = []
    for (cell, rep, arm), jid in sorted(index.items()):
        if arm != comp["a"]:
            continue
        other = index.get((cell, rep, comp["b"]))
        if other:
            c = exp.cells[cell]
            out.append({
                "id": f"{comp['id']}|{c['brief_id']}|{c['engine']}|r{rep}",
                "comparison": comp["id"],
                "x": jid,
                "y": other,
                "stratum": f"{c['brief_id']}|{c['engine']}",
                "cell": cell,
                "replicate": rep,
                "role": c.get("role", "signal"),
            })
    return out


def _metric_names(rows):
    names = set()
    for r in rows.values():
        names.update(k for k, v in r["metrics"].items() if not k.startswith("_") and (v is None or isinstance(v, (int, float))))
    return sorted(names)


def compare(exp, comp, rows, judgments, human_by_instance=None, conf=0.90):
    inst = instances_for(exp, comp)
    strata = [i["stratum"] for i in inst]
    res = {"comparison": comp["id"], "x": comp["a"], "y": comp["b"], "pairs": len(inst), "metrics": {}, "judge": {}, "cost": {}}
    for name in _metric_names(rows):
        xs = [rows[i["x"]]["metrics"].get(name) for i in inst]
        ys = [rows[i["y"]]["metrics"].get(name) for i in inst]
        res["metrics"][name] = stats.paired_effect(xs, ys, strata, conf=conf)
    res["metrics"]["code_lines"] = stats.paired_effect([rows[i["x"]]["loc"] for i in inst], [rows[i["y"]]["loc"] for i in inst], strata, conf=conf)

    for key, label in (("duration_s", "build_minutes"), ("input_tokens", "input_tokens"), ("output_tokens", "output_tokens")):
        scale = 1 / 60 if key == "duration_s" else 1
        xs = [(rows[i["x"]]["run"].get(key) * scale if rows[i["x"]]["run"].get(key) is not None else None) for i in inst]
        ys = [(rows[i["y"]]["run"].get(key) * scale if rows[i["y"]]["run"].get(key) is not None else None) for i in inst]
        res["cost"][label] = stats.paired_effect(xs, ys, strata, conf=conf)

    comp_judg = [j for j in judgments if j["comparison"] in {i["id"] for i in inst}]
    if comp_judg:
        for dim in judge_mod.DIMENSIONS:
            sc = judge_mod.x_scores(comp_judg, dim)
            scores = [sc.get(i["id"]) for i in inst]
            res["judge"][dim] = {**stats.win_rate(scores, strata, conf=conf), "unscored": sum(s is None for s in scores)}
        unscored = {d: v["unscored"] for d, v in res["judge"].items() if v["unscored"]}
        if unscored:
            print(f"WARNING: {comp['id']}: pairs without a valid judge answer in both orders are left out: "
                  + ", ".join(f"{d} {n} of {len(inst)}" for d, n in unscored.items()), file=sys.stderr)
        overall = judge_mod.x_scores(comp_judg, "overall")
        d_loc = [rows[i["x"]]["loc"] - rows[i["y"]]["loc"] for i in inst if i["id"] in overall]
        w = [overall[i["id"]] for i in inst if i["id"] in overall]
        if len(w) > 2 and np.std(d_loc) > 0 and np.std(w) > 0:
            res["judge"]["length_bias_r"] = float(np.corrcoef(d_loc, w)[0, 1])
    if human_by_instance:
        hs = [human_by_instance[i["id"]] for i in inst if i["id"] in human_by_instance]
        if hs:
            k = sum(1.0 if h else 0.0 for h in hs)
            lo, hi = stats.wilson(int(k), len(hs), conf)
            res["human"] = {"n": len(hs), "rate": k / len(hs), "lo": lo, "hi": hi, "p_one_sided": stats.exact_p_greater(int(k), len(hs))}
    return res


def _probe_results(metrics, check):
    """The probes that apply to this build: those whose metric its brief declares."""
    return [failed(metrics, {**p, "missing_counts_as_failure": False}) for p in check["probes"].values() if p["metric"] in metrics]


def probe_applies(metrics, probe):
    return probe["metric"] in metrics


def unmeasured(metrics, check):
    """True if the check can't be measured on this build. A check made of
    probes can be measured once any probe fails, or once every probe that
    applies can; with no probe that applies, it can't."""
    if check.get("probes"):
        res = _probe_results(metrics, check)
        return 1.0 not in res and (None in res or not res)
    return metrics.get(check["metric"]) is None


def failed(metrics, check):
    """1 if the build shows the target failure, 0 if not. A build the check
    can't measure counts as a failure (ship rule v4); its share per arm is
    guarded separately (missing_rate). Only an explicit
    missing_counts_as_failure: false gives None.

    A check may be made of probes, {name: {metric, fails_when}}: the build
    fails it if it fails any probe that applies to it (its brief declares the
    probe's metric), and each probe's rate is also reported on its own, over
    the builds it applies to."""
    if check.get("probes"):
        res = _probe_results(metrics, check)
        if 1.0 in res:
            return 1.0
        if None in res or not res:
            return 1.0 if check.get("missing_counts_as_failure", True) else None
        return 0.0
    v = metrics.get(check["metric"])
    if v is None:
        return 1.0 if check.get("missing_counts_as_failure", True) else None
    if "fails_when" not in check:
        return 1.0 if v else 0.0
    op, thr = check["fails_when"]
    return 1.0 if (v > thr if op == ">" else v < thr if op == "<" else v >= thr if op == ">=" else v <= thr) else 0.0


def failure_effect(exp, comp, rows, check, conf=0.90):
    """Failure rate of the first arm minus the second, paired on the same brief,
    engine and seed, with a bootstrap interval and an exact McNemar test.
    comp["instances"], when given, limits it to those pairs."""
    inst = comp["instances"] if comp.get("instances") is not None else instances_for(exp, comp)
    xs = [failed(rows[i["x"]]["metrics"], check) for i in inst]
    ys = [failed(rows[i["y"]]["metrics"], check) for i in inst]
    pairs = [(a, b) for a, b in zip(xs, ys) if a is not None and b is not None]
    both = sum(1 for a, b in pairs if a == 1 and b == 1)
    only_x = sum(1 for a, b in pairs if a == 1 and b == 0)
    only_y = sum(1 for a, b in pairs if a == 0 and b == 1)
    eff = stats.newcombe_paired(both, only_x, only_y, len(pairs) - both - only_x - only_y, conf=conf)
    dropped = []
    for i, a, b in zip(inst, xs, ys):
        if a is None or b is None:
            which = [j for j, v in ((i["x"], a), (i["y"], b)) if v is None]
            dropped.append({"x": i["x"], "y": i["y"], "unobserved_in": which,
                            "launch_ok": {j: rows[j]["metrics"].get("launch_ok") for j in which}})
    eff["unobserved"] = len(dropped)
    eff["dropped"] = dropped
    eff["pairs_planned"] = len(inst)
    eff["missing_x"] = sum(1 for i in inst if unmeasured(rows[i["x"]]["metrics"], check))
    eff["missing_y"] = sum(1 for i in inst if unmeasured(rows[i["y"]]["metrics"], check))
    if check.get("probes"):
        eff["probes"] = {}
        for name, p in check["probes"].items():
            only = [i for i in inst if probe_applies(rows[i["x"]]["metrics"], p) or probe_applies(rows[i["y"]]["metrics"], p)]
            eff["probes"][name] = failure_effect(exp, {**comp, "instances": only}, rows, p, conf) if only else None
    if dropped:
        print(f"WARNING: {comp.get('id', comp)}: {len(dropped)} of {len(inst)} pairs left out of the {check['metric']} check "
              f"because it could not be computed for {', '.join(j for d in dropped for j in d['unobserved_in'])}",
              file=sys.stderr)
    if eff["missing_x"] or eff["missing_y"]:
        print(f"WARNING: {comp.get('id', comp)}: {check['metric']} could not be measured on {eff['missing_x']} + {eff['missing_y']} "
              f"of {len(inst)} + {len(inst)} builds; they count as failures", file=sys.stderr)
    return eff


def judged_direction(wr, direction):
    if not wr or wr.get("n", 0) == 0:
        return "no data"
    if direction == "win":
        return "pass" if wr["lo"] > 0.5 else ("wrong way" if wr["hi"] < 0.5 else "inconclusive")
    return "pass" if wr["hi"] < 0.5 else ("wrong way" if wr["lo"] > 0.5 else "inconclusive")


def metric_direction(eff, direction):
    if not eff or eff.get("n", 0) == 0:
        return "no data"
    if direction == "increase":
        return "pass" if eff["lo"] > 0 else ("wrong way" if eff["hi"] < 0 else "inconclusive")
    return "pass" if eff["hi"] < 0 else ("wrong way" if eff["lo"] > 0 else "inconclusive")


def artifact_effect(exp, comp, rows, regexes, conf=0.90):
    inst = instances_for(exp, comp)
    xs = [artifact_hit(rows[i["x"]]["build_dir"], regexes) for i in inst]
    ys = [artifact_hit(rows[i["y"]]["build_dir"], regexes) for i in inst]
    return stats.paired_effect(xs, ys, [i["stratum"] for i in inst], conf=conf)


def check_expectation(exp, comp, result, rows):
    """Pre-registered checks for one comparison. Returns a list of rows."""
    expect = comp.get("expect")
    out = []
    if expect == "prediction":
        arm = next(a for a in exp.spec["arms"] if a["id"] == comp["a"])
        pred = load_skill(resolve(arm["skill"])).prediction
        pj, pm = pred["primary"]["judge"], pred["primary"]["metric"]
        out.append({"check": f"judge {pj['dimension']} ({pj['direction']})", "result": judged_direction(result["judge"].get(pj["dimension"]), pj["direction"]), "primary": True})
        out.append({"check": f"metric {pm['name']} ({pm['direction']})", "result": metric_direction(result["metrics"].get(pm["name"]), pm["direction"]), "primary": True})
        for sj in pred.get("secondary", {}).get("judge", []):
            out.append({"check": f"judge {sj['dimension']} ({sj['direction']})", "result": judged_direction(result["judge"].get(sj["dimension"]), sj["direction"]), "primary": False})
        for sm in pred.get("secondary", {}).get("metrics", []):
            out.append({"check": f"metric {sm['name']} ({sm['direction']})", "result": metric_direction(result["metrics"].get(sm["name"]), sm["direction"]), "primary": False})
        for ac in pred.get("artifact_checks", []):
            eff = artifact_effect(exp, comp, rows, ac["any_regex"])
            result.setdefault("artifacts", {})[ac["id"]] = eff
            out.append({"check": f"work changed: {ac['description']}", "result": metric_direction(eff, ac["direction"]), "primary": False})
    elif isinstance(expect, dict):
        for dim, direction in expect.get("judge", {}).items():
            out.append({"check": f"judge {dim} ({direction})", "result": judged_direction(result["judge"].get(dim), direction), "primary": True})
        for name, direction in expect.get("metrics", {}).items():
            out.append({"check": f"metric {name} ({direction})", "result": metric_direction(result["metrics"].get(name), direction), "primary": False})
    elif expect == "null":
        nc = exp.spec.get("null_check", {})
        pvals = {}
        for dim in nc.get("judge", []):
            wr = result["judge"].get(dim, {})
            pvals[f"judge {dim}"] = wr.get("p")
        for name in nc.get("metrics", []):
            pvals[f"metric {name}"] = result["metrics"].get(name, {}).get("p")
        h = stats.holm(pvals, alpha=nc.get("family_alpha", 0.10))
        for k, v in pvals.items():
            hv = h.get(k)
            out.append({"check": f"no difference: {k}", "result": "no data" if hv is None else ("pass" if not hv["reject"] else "difference found"),
                        "p_holm": None if hv is None else hv["p_holm"], "primary": True})
    return out


def analyze(exp, human_session=None):
    rows = load_outcomes(exp)
    jdir = exp.out / "judge"
    judgments = read_json(jdir / "judgments.json") if (jdir / "judgments.json").exists() else []
    human_by_instance = {}
    if human_session:
        from . import human as human_mod

        for p in human_mod.results(exp, human_session):
            human_by_instance[p["instance"]] = p["x_won"]
    results = []
    for comp in exp.spec.get("comparisons", []):
        r = compare(exp, comp, rows, judgments, human_by_instance)
        r["checks"] = check_expectation(exp, comp, r, rows)
        r["expect"] = comp.get("expect")
        r["note"] = comp.get("note", "")
        results.append(r)
    bias, n_picks = judge_mod.position_bias(judgments)
    arms_cost = {}
    for jid, r in rows.items():
        a = r["job"]["arm"]
        arms_cost.setdefault(a, {"build_minutes": [], "input_tokens": [], "output_tokens": [], "launch_ok": [], "loc": []})
        if r["run"].get("duration_s") is not None:
            arms_cost[a]["build_minutes"].append(r["run"]["duration_s"] / 60)
        for t in ("input_tokens", "output_tokens"):
            if r["run"].get(t) is not None:
                arms_cost[a][t].append(r["run"][t])
        arms_cost[a]["launch_ok"].append(r["metrics"].get("launch_ok", 0.0))
        arms_cost[a]["loc"].append(r["loc"])
    per_arm = {}
    for a, d in arms_cost.items():
        per_arm[a] = {k: ({"n": len(v), "mean": float(np.mean(v)), "median": float(np.median(v)), "min": float(np.min(v)), "max": float(np.max(v))} if v else {"n": 0}) for k, v in d.items()}
    estimates = any(r["run"].get("tokens_are_estimates") for r in rows.values())
    out = {
        "tokens_are_estimates": estimates,
        "experiment": exp.spec["id"],
        "jobs": len(rows),
        "judgments": len(judgments),
        "position_bias_A": bias,
        "position_bias_n": n_picks,
        "per_arm": per_arm,
        "comparisons": results,
    }
    write_json(exp.out / "analysis" / "results.json", out)
    return out
