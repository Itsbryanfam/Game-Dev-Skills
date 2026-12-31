"""Verdicts. control_verdicts_v3 reproduces harness-validation-v1 under ship rule v3;
control_verdicts and skill_verdict apply ship rule v4 (see the end of this file).

Ship rule v3, as run on the first batch:

Order of evidence, cheapest first:
  1. It fixes its failure: the skill's scripted target-failure check, failure
     rate against no skill and against the placebo (exact McNemar test on the
     paired builds, Newcombe interval). This is the main result.
  2. Agents that play prefer the result: the panel's pick from blind agent
     play records, shown with its calibration score. Not counted until the
     panel has earned its vote (panel.calibration_status).
  3. Side effects: guardrails and any other metric that moved.
  4. Cost: builder minutes and tokens per arm and the paired difference.
  5. What was not tested.
"""

from pathlib import Path

from . import analysis, panel as panel_mod, stats
from .util import read_json, read_yaml, EVALS_ROOT

RULE = EVALS_ROOT / "rules" / "ship-rule.yaml"
GUARDRAILS = ["launch_ok", "runtime_errors", "frame_time_p99_ms", "time_beyond_50ms_ms"]
SIDE_EFFECT_METRICS = ["input_latency_ms", "input_response_rate", "feedback_motion", "colorfulness", "survival_s",
                       "progress_screens", "deaths", "restart_ok", "frame_cost_p99_ms", "code_lines"]


def one_sided(eff, expect):
    """Exact McNemar, one-sided in the expected direction."""
    if not eff or eff.get("n", 0) == 0 or eff.get("mcnemar_p") is None:
        return None
    right_way = eff["diff"] < 0 if expect == "fewer" else eff["diff"] > 0
    return eff["mcnemar_p"] / 2 if right_way else 1 - eff["mcnemar_p"] / 2


def failure_verdict(exp, rows, x_arm, y_arm, check, expect, alpha=0.05):
    comp = {"id": f"{x_arm}_vs_{y_arm}", "a": x_arm, "b": y_arm}
    eff = analysis.failure_effect(exp, comp, rows, check)
    p = one_sided(eff, expect)
    if p is None:
        result = "no data" if eff.get("n", 0) == 0 else ("no difference" if eff["failing_x_only"] + eff["failing_y_only"] == 0 else "inconclusive")
    elif p < alpha:
        result = "pass"
    elif (eff["diff"] > 0 if expect == "fewer" else eff["diff"] < 0) and 1 - p < alpha:
        result = "wrong way"
    else:
        result = "inconclusive"
    return {"comparison": comp["id"], "effect": eff, "p_one_sided": p, "result": result}


def null_failure_verdict(exp, rows, x_arm, y_arm, check, alpha=0.10):
    comp = {"id": f"{x_arm}_vs_{y_arm}", "a": x_arm, "b": y_arm}
    eff = analysis.failure_effect(exp, comp, rows, check)
    p = eff.get("mcnemar_p")
    return {"comparison": comp["id"], "effect": eff, "p_two_sided": p,
            "result": "no difference" if (p is None or p >= alpha) else "difference found"}


def panel_preference(rows_panel, instance_ids, question="prefer"):
    sc = panel_mod.x_scores(rows_panel, question)
    scores = [sc.get(i) for i in instance_ids]
    return stats.win_rate(scores)


def side_effects(exp, rows, x_arm, y_arm, alpha=0.10):
    """Every side-effect metric, flagged as moved only if an exact Wilcoxon
    signed-rank test survives Holm correction across the whole family."""
    comp = {"id": f"{x_arm}_vs_{y_arm}", "a": x_arm, "b": y_arm}
    res = analysis.compare(exp, comp, rows, [], None)
    inst = analysis.instances_for(exp, comp)
    out, pvals = {}, {}
    for m in GUARDRAILS + SIDE_EFFECT_METRICS:
        e = res["metrics"].get(m)
        if not e or not e.get("n"):
            continue
        if m == "code_lines":
            diffs = [rows[i["x"]]["loc"] - rows[i["y"]]["loc"] for i in inst]
        else:
            diffs = [None if rows[i["x"]]["metrics"].get(m) is None or rows[i["y"]]["metrics"].get(m) is None
                     else rows[i["x"]]["metrics"][m] - rows[i["y"]]["metrics"][m] for i in inst]
        pvals[m] = stats.wilcoxon_signed_rank(diffs)
        out[m] = {**e, "p_wilcoxon": pvals[m], "guardrail": m in GUARDRAILS}
    adj = stats.holm(pvals, alpha)
    for m in out:
        out[m]["p_holm"] = adj.get(m, {}).get("p_holm")
        out[m]["moved"] = bool(adj.get(m, {}).get("reject"))
    return out, res["cost"]


def control_verdicts_v3(exp, panel_dir=None, panel_models=None, players=None):
    """The three controls under ship rule v3, as reported for harness-validation-v1."""
    from .skills import load_skill

    rows = analysis.load_outcomes(exp)
    fb = load_skill(EVALS_ROOT / "controls/clear-feedback").prediction["target_failure"]
    lat = load_skill(EVALS_ROOT / "controls/weighty-controls").prediction["target_failure"]
    panel_rows = []
    if panel_dir and (panel_dir / "panel-verdicts.json").exists():
        panel_rows = read_json(panel_dir / "panel-verdicts.json")
    cfg = panel_mod.panel_config(panel_models or [], players or [])
    cal = panel_mod.calibration_status(cfg)
    out = []

    def panel_for(cid, x, y):
        inst = [i["id"] for i in analysis.instances_for(exp, {"id": cid, "a": x, "b": y})]
        have = [i for i in inst if any(r["instance"] == i for r in panel_rows)]
        if not have:
            return None
        return {"prefer": panel_preference(panel_rows, have, "prefer"), "failures": panel_preference(panel_rows, have, "failures")}

    aa_checks = [null_failure_verdict(exp, rows, "none_twin", "none", c["check"]) for c in (fb, lat)]
    side, cost = side_effects(exp, rows, "none_twin", "none")
    out.append({"control": "A/A", "comparison": "none_twin vs none", "expect": "no difference",
                "checks": [{"check": c["description"], **v} for c, v in zip((fb, lat), aa_checks)],
                "pass": all(v["result"] == "no difference" for v in aa_checks),
                "panel": panel_for("aa", "none_twin", "none"), "side": side, "cost": cost})
    hv = [failure_verdict(exp, rows, "helpful", y, fb["check"], "fewer") for y in ("none", "placebo")]
    side, cost = side_effects(exp, rows, "helpful", "none")
    out.append({"control": "helpful", "comparison": "clear-feedback vs none and vs placebo", "expect": "target failure fewer",
                "checks": [{"check": fb["description"], **v} for v in hv],
                "pass": all(v["result"] == "pass" for v in hv),
                "panel": panel_for("helpful_vs_none", "helpful", "none"), "side": side, "cost": cost})
    xv = [failure_verdict(exp, rows, "harmful", "none", lat["check"], "more")]
    side, cost = side_effects(exp, rows, "harmful", "none")
    out.append({"control": "harmful", "comparison": "weighty-controls vs none", "expect": "target failure more",
                "checks": [{"check": lat["description"], **v} for v in xv],
                "pass": all(v["result"] == "pass" for v in xv),
                "panel": panel_for("harmful_vs_none", "harmful", "none"), "side": side, "cost": cost})
    return {"controls": out, "panel_calibration": cal}


def render_controls_v3(res):
    def pct(v):
        return "–" if v is None else f"{v * 100:.0f}%"

    lines = ["## Controls under ship rule v3", "",
             "| Control | Expect | Main check: target failure (paired builds) | Result | Panel prefers the first arm | Panel: fewer game-caused problems |",
             "|---|---|---|---|---|---|"]
    for c in res["controls"]:
        checks = []
        for k in c["checks"]:
            e = k["effect"]
            p = k.get("p_one_sided", k.get("p_two_sided"))
            checks.append(f"{k['comparison']}: {pct(e.get('rate_x'))} vs {pct(e.get('rate_y'))} fail, diff {e.get('diff', 0):+.2f} [{e.get('lo', 0):+.2f}, {e.get('hi', 0):+.2f}], "
                          f"discordant {e.get('failing_x_only')}:{e.get('failing_y_only')}, p {('–' if p is None else f'{p:.3f}')} ({k['result']})")
        pan = c.get("panel")
        pr = f"{pan['prefer']['rate']:.2f} [{pan['prefer']['lo']:.2f}, {pan['prefer']['hi']:.2f}] (n={pan['prefer']['n']})" if pan and pan["prefer"].get("n") else "not run"
        pf = f"{pan['failures']['rate']:.2f} [{pan['failures']['lo']:.2f}, {pan['failures']['hi']:.2f}]" if pan and pan["failures"].get("n") else "–"
        lines.append(f"| {c['control']} ({c['comparison']}) | {c['expect']} | {'<br>'.join(checks)} | {'PASS' if c['pass'] else 'NOT PASSED'} | {pr} | {pf} |")
    cal = res["panel_calibration"]
    lines += ["", f"Panel calibration: {'counted' if cal['counted'] else 'not counted'}: {cal.get('why', 'calibration score present')}."]
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- ship rule v4

def _rule():
    return read_yaml(RULE)


def _pairs(exp, x, y, role=None, max_rep=None):
    inst = analysis.instances_for(exp, {"id": f"{x}_vs_{y}", "a": x, "b": y})
    if role:
        inst = [i for i in inst if i["role"] == role]
    if max_rep is not None:
        inst = [i for i in inst if i["replicate"] < max_rep]
    return inst


def _failure_on(rows, inst, check):
    xs = [analysis.failed(rows[i["x"]]["metrics"], check) for i in inst]
    ys = [analysis.failed(rows[i["y"]]["metrics"], check) for i in inst]
    both = sum(1 for a, b in zip(xs, ys) if a == 1 and b == 1)
    x_only = sum(1 for a, b in zip(xs, ys) if a == 1 and b == 0)
    y_only = sum(1 for a, b in zip(xs, ys) if a == 0 and b == 1)
    neither = sum(1 for a, b in zip(xs, ys) if a == 0 and b == 0)
    eff = stats.newcombe_paired(both, x_only, y_only, neither)
    eff["missing_x"] = sum(1 for i in inst if analysis.unmeasured(rows[i["x"]]["metrics"], check))
    eff["missing_y"] = sum(1 for i in inst if analysis.unmeasured(rows[i["y"]]["metrics"], check))
    eff["pairs"] = len(inst)
    if check.get("probes"):
        eff["probes"] = {}
        for name, p in check["probes"].items():
            only = [i for i in inst if analysis.probe_applies(rows[i["x"]]["metrics"], p)
                    or analysis.probe_applies(rows[i["y"]]["metrics"], p)]
            eff["probes"][name] = _failure_on(rows, only, p) if only else None
    return eff


def _p_fewer(eff):
    """One-sided exact McNemar p that x fails less often than y."""
    return stats.mcnemar_one_sided(eff.get("failing_y_only", 0), eff.get("failing_x_only", 0))


def _p_more(eff):
    return stats.mcnemar_one_sided(eff.get("failing_x_only", 0), eff.get("failing_y_only", 0))


def _diffs(rows, inst, m):
    if m == "code_lines":
        return [rows[i["x"]]["loc"] - rows[i["y"]]["loc"] for i in inst]
    return [None if rows[i["x"]]["metrics"].get(m) is None or rows[i["y"]]["metrics"].get(m) is None
            else rows[i["x"]]["metrics"][m] - rows[i["y"]]["metrics"][m] for i in inst]


def guardrails(rows, inst, rule=None):
    """Blocks only on a significant increase against the comparison arm, with
    Holm across the guardrail family, so that together the tests wrongly block
    at most family_alpha of skills that harm nothing; caps are reported beside
    the test."""
    rule = rule or _rule()
    caps = rule["guardrails"]["caps"]
    out = {}
    for m in rule["guardrails"]["metrics"]:
        if m == "launch_ok":
            xf = [1 - (rows[i["x"]]["metrics"].get("launch_ok") or 0.0) for i in inst]
            yf = [1 - (rows[i["y"]]["metrics"].get("launch_ok") or 0.0) for i in inst]
            x_only = sum(1 for a, b in zip(xf, yf) if a and not b)
            y_only = sum(1 for a, b in zip(xf, yf) if b and not a)
            p = stats.mcnemar_one_sided(x_only, y_only)
            level = sum(xf) / len(xf) if xf else None
            cap = caps["launch_failure_rate"]
        else:
            p = stats.wilcoxon_signed_rank(_diffs(rows, inst, m), alternative="greater")
            vals = [rows[i["x"]]["metrics"].get(m) for i in inst if rows[i["x"]]["metrics"].get(m) is not None]
            level = sum(vals) / len(vals) if vals else None
            cap = {"runtime_errors": caps["runtime_errors_mean"], "frame_time_p99_ms": caps["frame_time_p99_ms"],
                   "time_beyond_50ms_ms": caps["time_beyond_50ms_ms_mean"]}[m]
        p = 1.0 if p is None else p
        out[m] = {"p_increase": p, "level": level, "cap": cap, "above_cap": level is not None and level > cap}
    adj = stats.holm({m: v["p_increase"] for m, v in out.items()}, rule["guardrails"]["family_alpha"], none_as_one=True)
    for m, v in out.items():
        v["p_holm"], v["blocks"] = adj[m]["p_holm"], adj[m]["reject"]
    return out


def guardrail_power(pairs, rule=None, base=0.05):
    """What the guardrails can catch at a verdict's number of pairs, shown
    beside it: how often the launch guardrail, at Holm's first step across the
    guardrails, flags a skill that raises launch failures from `base` by about
    half the builds and by a quarter (exact, with outcomes in a pair taken as
    independent)."""
    rule = rule or _rule()
    alpha = rule["guardrails"]["family_alpha"] / len(rule["guardrails"]["metrics"])
    half = stats.mcnemar_power(pairs, base + 0.45, base, alpha) if pairs else 0.0
    quarter = stats.mcnemar_power(pairs, base + 0.25, base, alpha) if pairs else 0.0
    lead = f"With {pairs} pairs, the guardrails catch a harm that breaks about half the builds"
    if half < 0.80:
        text = f"{lead} only {half:.0%} of the time, and one that breaks a quarter {quarter:.0%} of the time."
    elif quarter < 0.80:
        text = f"{lead} ({half:.0%} of the time), but not one that breaks a quarter ({quarter:.0%})."
    else:
        text = f"{lead} ({half:.0%} of the time), and one that breaks a quarter ({quarter:.0%})."
    return {"pairs": pairs, "launch_failures_from": base, "caught_half": round(half, 2),
            "caught_quarter": round(quarter, 2), "text": text}


ORDINARY_PLAY = ["launch_ok", "input_response_rate", "input_latency_ms", "survival_s", "progress", "restart_ok"]


def ordinary_play(rows, inst, rule=None, alpha=0.10):
    """Ship rule v6, agent play's condition 3: on the signal pairs, against
    none, no guardrail rises, and launch, input response, input latency,
    survival, progress and restart don't move (two-sided exact tests: McNemar
    for yes-or-no reads, Wilcoxon signed-rank for amounts; Holm at alpha
    across the six). The requests read the five besides launch before focus
    first leaves. A read a request can't measure (on fewer than half of that
    request's pairs) counts against the exception: the condition fails and
    agent play runs, rather than the read being dropped."""
    rule = rule or _rule()
    g = guardrails(rows, inst, rule)
    tests = {}
    for m in ORDINARY_PLAY:
        pairs = [(rows[i["x"]]["metrics"].get(m), rows[i["y"]]["metrics"].get(m)) for i in inst]
        pairs = [(a, b) for a, b in pairs if a is not None and b is not None]
        if pairs and all(v in (0.0, 1.0) for p in pairs for v in p):
            x_only = sum(1 for a, b in pairs if a > b)
            y_only = sum(1 for a, b in pairs if b > a)
            p = min(1.0, 2 * min(stats.mcnemar_one_sided(x_only, y_only), stats.mcnemar_one_sided(y_only, x_only)))
        else:
            p = stats.wilcoxon_signed_rank([a - b for a, b in pairs], alternative="two-sided") if pairs else None
        tests[m] = {"n": len(pairs), "p": p}
    adj = stats.holm({m: t["p"] for m, t in tests.items()}, alpha, none_as_one=True)
    for m, t in tests.items():
        t["p_holm"], t["moved"] = adj[m]["p_holm"], adj[m]["reject"]
    by_request = {}
    for i in inst:
        by_request.setdefault(i["stratum"].split("|")[0], []).append(i)
    unshown = []
    for m in ORDINARY_PLAY:
        for request, pairs in sorted(by_request.items()):
            seen = sum(1 for i in pairs if rows[i["x"]]["metrics"].get(m) is not None
                       and rows[i["y"]]["metrics"].get(m) is not None)
            if seen < max(1, len(pairs) / 2):
                unshown.append(f"{m} on {request}")
    moved = [m for m, t in tests.items() if t["moved"]]
    rose = [m for m, v in g.items() if v["blocks"]]
    return {"unchanged": not (unshown or moved or rose), "moved": moved, "not_shown": unshown,
            "guardrails_rose": rose, "pairs": len(inst), "tests": tests}


def missing_check(rows, check, arms=None, base="none", role=None, rule=None):
    """Builds the check can't measure, judged as exclusions are: per arm
    against the no-skill arm (one-sided Fisher exact) and over every build the
    check reads in the batch. A cap per arm held healthy batches whenever an
    arm was small (2 of 8 is already 25%)."""
    rule = rule or _rule()
    mr = rule["fixes_its_failure"]["missing_rate"]
    by = {}
    for r in rows.values():
        j = r["job"]
        if (arms is not None and j["arm"] not in arms) or (role and j.get("role", "signal") != role):
            continue
        d = by.setdefault(j["arm"], {"builds": 0, "missing": 0})
        d["builds"] += 1
        d["missing"] += int(analysis.unmeasured(r["metrics"], check))
    b = by.get(base, {"builds": 0, "missing": 0})
    out, holds = {}, []
    for arm, d in sorted(by.items()):
        p = None if arm == base else stats.fisher_one_sided(d["missing"], d["builds"], b["missing"], b["builds"])
        out[arm] = {**d, "rate": d["missing"] / d["builds"] if d["builds"] else 0.0, "p_above_none": p}
        if p is not None and p < mr["alpha"]:
            holds.append(f"{arm}: {check['metric']} can't be measured significantly more often than with {base} (p {p:.3f})")
    n = sum(d["builds"] for d in by.values())
    k = sum(d["missing"] for d in by.values())
    if n and k / n > mr["hold_if_batch_above"]:
        holds.append(f"{check['metric']} can't be measured on {k} of {n} builds ({k / n:.0%}), above {mr['hold_if_batch_above']:.0%}")
    return {"by_arm": out, "batch": {"builds": n, "missing": k, "rate": k / n if n else 0.0}, "holds": holds}


def missing_rate(rows, inst, check):
    xm = [analysis.unmeasured(rows[i["x"]]["metrics"], check) for i in inst]
    ym = [analysis.unmeasured(rows[i["y"]]["metrics"], check) for i in inst]
    x_only = sum(1 for a, b in zip(xm, ym) if a and not b)
    y_only = sum(1 for a, b in zip(xm, ym) if b and not a)
    n = len(inst) or 1
    return {"rate_x": sum(xm) / n, "rate_y": sum(ym) / n, "p_increase": stats.mcnemar_one_sided(x_only, y_only)}


def exclusion_check(by_arm, base="none", rule=None):
    """Runs excluded under the isolation rule, reported per arm. Holds the
    batch if an arm's rate is significantly above the no-skill arm's
    (one-sided Fisher exact, p < alpha), because exclusions that track an arm
    would bias it, or if more than the cap of all runs in the batch were
    excluded, because then the isolation itself is failing."""
    rule = rule or _rule()
    cap = rule["isolation"]["exclusions"]["hold_if_batch_above"]
    alpha = rule["isolation"]["exclusions"]["alpha"]
    out, holds = {}, []
    b = by_arm.get(base, {"runs": 0, "excluded": 0})
    for arm, r in sorted(by_arm.items()):
        rate = r["excluded"] / r["runs"] if r["runs"] else 0.0
        p = None if arm == base else stats.fisher_one_sided(r["excluded"], r["runs"], b["excluded"], b["runs"])
        out[arm] = {**r, "rate": rate, "p_above_none": p}
        if p is not None and p < alpha:
            holds.append(f"{arm}: excluded significantly more often than {base} (p {p:.3f})")
    runs = sum(r["runs"] for r in by_arm.values())
    excluded = sum(r["excluded"] for r in by_arm.values())
    batch_rate = excluded / runs if runs else 0.0
    if batch_rate > cap:
        holds.append(f"{excluded} of {runs} runs in the batch excluded ({batch_rate:.0%}), above {cap:.0%}")
    return {"by_arm": out, "batch": {"runs": runs, "excluded": excluded, "rate": batch_rate}, "holds": holds}


def exclusions_detail(exp, role=None):
    """Runs the exclusion rule removed and runs replaced for any other cause
    (Experiment.record_replacement), per arm and by cause (each rule a run
    broke, or the cause it was replaced for), and what was reported without
    excluding a run (exclusion.start_reports), over the cells of one role when
    given."""
    out = {}
    for j in exp.jobs():
        if role and (exp.cells[j["cell"]].get("role") or "signal") != role:
            continue
        for a in j.get("attempts") or []:
            if "excluded" not in a and not a.get("replaced_for"):
                continue
            r = out.setdefault(j["arm"], {"runs": 0, "excluded": 0, "replaced": 0, "by_cause": {}, "reported": {}})
            r["runs"] += 1
            for cause in sorted({x.get("rule") for x in a.get("reported") or []}):
                r["reported"][cause] = r["reported"].get(cause, 0) + 1
            if a.get("replaced_for"):
                r["replaced"] += 1
                r["by_cause"][a["replaced_for"]] = r["by_cause"].get(a["replaced_for"], 0) + 1
            elif a["excluded"]:
                r["excluded"] += 1
                for cause in sorted({x.get("rule") for x in a.get("exclusion_reasons") or []}):
                    r["by_cause"][cause] = r["by_cause"].get(cause, 0) + 1
    return out


def delivery_problems(exp):
    """delivery: branch. Every build the verdict counts was made on a start
    branch that held exactly its arm's registered files, by the hashes kept in
    the build's record, from a prompt the first-message check saw arrive word
    for word (Experiment.check_arrivals). Names each build that wasn't; any
    refuses the verdict."""
    from . import sealed

    if (getattr(exp, "spec", None) or {}).get("delivery") != "branch":
        return []
    out, want = [], {}
    for j in exp.jobs():
        if j["status"] not in ("built", "played"):
            continue
        a = j["attempts"][-1]
        if j["arm"] not in want:
            want[j["arm"]] = exp.registered_arm_files(j["arm"])
        if want[j["arm"]] is None:
            out.append(f"build {j['id']} ({j['arm']}): its arm's files have no registered hashes")
            continue
        bad = sealed.file_problems(a.get("files") or {}, want[j["arm"]])
        bad += [] if a.get("built_on_start") else ["not built on its start branch"]
        bad += [] if a.get("arrived") else ["the first-message check never saw its prompt arrive"]
        if bad:
            out.append(f"build {j['id']} ({j['arm']}): " + "; ".join(bad))
    return out


def exclusion_decision_problems(exp):
    """Sealed builders. Every build the verdict counts was held to the
    exclusion rule (Experiment.check_exclusions): its last attempt carries
    the rule's decision. Names each build that wasn't; any refuses the
    verdict."""
    if (((getattr(exp, "spec", None) or {}).get("builder") or {}).get("runner")) != "sealed":
        return []
    return [f"build {j['id']} ({j['arm']}): the exclusion rule never judged it" for j in exp.jobs()
            if j["status"] in ("built", "played") and "excluded" not in (j.get("attempts") or [{}])[-1]]


def exclusion_bound(main, sig_excl, skill_arm):
    """Ship rule v6, isolation: if the skill arm lost k more builds than the
    arm it is compared with, to exclusion or to replacement for any other
    cause, its main test against that arm must still pass with k more
    discordant pairs counted for that arm."""
    lost = lambda arm: sig_excl.get(arm, {}).get("excluded", 0) + sig_excl.get(arm, {}).get("replaced", 0)
    out = {}
    for other, m in main.items():
        k = lost(skill_arm) - lost(other)
        if k <= 0 or not m.get("effect", {}).get("n"):
            continue
        eff = m["effect"]
        p = _p_fewer({**eff, "failing_x_only": eff.get("failing_x_only", 0) + k})
        out[other] = {"k": k, "p_one_sided": p, "pass": p < 0.05}
    return out


def side_effects_v4(rows, inst, family, alpha=0.10):
    pvals = {m: stats.wilcoxon_signed_rank(_diffs(rows, inst, m)) for m in family}
    adj = stats.holm(pvals, alpha, none_as_one=True)
    return {m: {"p": pvals[m], "p_holm": adj[m]["p_holm"], "moved": adj[m]["reject"]} for m in family}


def _reference_family_problems(labels_path, check_model=None):
    """The reference labels must come from model families other than the
    check labeller's own, so the check is not validated against itself."""
    from .judge import model_family

    labellers = read_json(labels_path).get("labellers") or {}
    check_model = check_model or (labellers.get("check") or {}).get("model")
    if not check_model:
        return ["the check labeller's model is not recorded, so its reference labellers' families can't be checked"]
    own = model_family(check_model)
    refs = {name: (l or {}).get("model") for name, l in labellers.items() if name != "check"}
    unknown = sorted(name for name, m in refs.items() if not m)
    same = sorted(f"{name} ({m})" for name, m in refs.items() if m and model_family(m) == own)
    out = []
    if unknown:
        out.append(f"the models of reference labellers {', '.join(unknown)} are not recorded")
    if same:
        out.append(f"reference labels come from the check labeller's own model family ({own}): {', '.join(same)}")
    return out


POSITION_HOOK_METRICS = ("input_latency_ms", "input_ramp_ms")
LABELLED_METHODS = ("label", "probes", "state")


def _hook_check(chk):
    return bool(chk.get("probes")) or chk.get("method") in ("probes", "state")


def _arm_label_problems(exp, chk, tc, validation=None):
    """A check the hooks measure decides a batch only if the hooks agree with
    blind labels on 10 to 12 builds of every arm of that batch, labelled the
    way its validation set was; the answers are recomputed from each build's
    capture. Builds are chosen among those the hooks measured (12 an arm in
    batch 1): an unmeasured one drops out of the count, and an arm left with
    fewer than 10 refuses the verdict. Where the labels come from is checked
    too: the labelled builds must be labelcheck.pick_arm_builds' seeded pick,
    recomputed here with the registered seed and per-arm number; the labellers
    the validation's, each with a recorded standing under the exclusion rule;
    and each copied capture the play's own under plays/<job>/."""
    from .labelcheck import ARM_LABEL_SEED, HOOK_CAPTURE, _sha256, arm_agreement, hook_answer_problems, pick_arm_builds

    path = Path(exp.out) / "arm-labels" / f"{chk['metric']}.json"
    if not path.exists():
        return [f"no blind labels on builds from every arm of the batch (arm-labels/{path.name})"]
    lo, per_arm = tc["arm_builds"][0], tc["arm_builds"][1]
    out = []
    for arm, r in arm_agreement(path, list(exp.arms)).items():
        if r["n"] < lo:
            out.append(f"arm {arm}: {r['n']} builds blind-labelled, fewer than {lo}")
        elif r["agreement"] < tc["agreement_min"]:
            out.append(f"arm {arm}: the hooks agree with the blind labels on {r['agreement']:.2f} of its builds, "
                       f"below {tc['agreement_min']}")
    d = read_json(path)
    if d.get("seed") != ARM_LABEL_SEED or d.get("per_arm") != per_arm:
        out.append("the arm labels weren't picked with the registered seed and per-arm number")
    else:
        metric = next(iter(chk["probes"].values()))["metric"] if chk.get("probes") else chk["metric"]
        picked = {job for jobs in pick_arm_builds(exp, metric, per_arm, ARM_LABEL_SEED).values() for job in jobs}
        labelled = {s["build"]["job"] for s in d["strips"].values()} | set(d.get("unmeasured") or [])
        if picked != labelled:
            out.append(f"the labelled builds aren't the seeded pick: {len(labelled - picked)} labelled that weren't "
                       f"picked, {len(picked - labelled)} picked that weren't labelled")
    names = sorted(n for n in d.get("labellers") or [] if n != "check")
    want = (sorted(n for n in read_json(EVALS_ROOT / validation["labels"]).get("labellers") or [] if n != "check")
            if (validation or {}).get("labels") else None)
    if names != want:
        out.append(f"the arm labels' labellers {names} aren't the validation's {want}")
    for n in names:
        if ((d.get("labelled_by") or {}).get(n) or {}).get("violations") != []:
            out.append(f"labeller {n} has no recorded standing under the exclusion rule")
    for sid, s in sorted(d["strips"].items()):
        play = Path(exp.out) / "plays" / s["build"]["job"]
        if any(not (play / f).exists() or _sha256(play / f) != (s["build"].get("sha256") or {}).get(f) for f in HOOK_CAPTURE):
            out.append(f"strip {sid}: its capture isn't build {s['build']['job']}'s play under plays/")
    return out + hook_answer_problems(path, chk)


def _validation_problems(tf, tc):
    """Recompute the check's agreement from its registered labels; the number
    written in prediction.yaml is not trusted. A label check, and a check the
    game's hooks measure (one made of probes, or read from the state hook),
    needs registered blind labels on at least 24 no-skill builds, with about
    10 of each answer and agreement within each, so a check that says the same
    thing every time can't pass. Only the position hook is validated against
    the video instead, and a check with no known method has no validation at
    all. A hook check's answers are also recomputed from each validation
    build's stored capture."""
    from .labelcheck import hook_answer_problems, recompute

    chk, val = tf["check"], tf.get("validation") or {}
    method = chk.get("method")
    if chk.get("probes") or method in LABELLED_METHODS:
        if not val.get("labels"):
            return ["the target check has no registered blind labels"]
        r = recompute(EVALS_ROOT / val["labels"])
        out = []
        if r["agreement"] is None or r["agreement"] < tc["agreement_min"]:
            out.append(f"the check agrees with the blind labels on {r['agreement']} of no-skill builds, below {tc['agreement_min']}")
        if r["labellers_meeting_min"] < 2:
            out.append("fewer than two labellers agree with the shared label often enough; the question is unclear")
        if r["n_unaided"] < 24:
            out.append(f"validated on {r['n_unaided']} no-skill builds, fewer than 24")
        pa = tc["per_answer"]
        for a, v in r["per_answer"].items():
            if v["n"] < pa["builds_min"]:
                out.append(f"validated on {v['n']} no-skill builds the labellers call {a!r}, fewer than {pa['builds_min']}")
            elif v["agree"] / v["n"] < pa["agreement_min"]:
                out.append(f"the check agrees with the labellers on {v['agree']} of the {v['n']} builds they call {a!r}, "
                           f"below {pa['agreement_min']}")
        if method == "label":
            out += _reference_family_problems(EVALS_ROOT / val["labels"], (chk.get("labeller") or {}).get("model"))
        else:
            out += hook_answer_problems(EVALS_ROOT / val["labels"], chk)
        return out
    if chk.get("metric") in POSITION_HOOK_METRICS or method == "hook":
        if chk.get("metric") not in POSITION_HOOK_METRICS:
            return [f"the video validates only the position hook; a check on {chk.get('metric')} needs registered blind "
                    "labels (method probes or state)"]
        hv = val.get("hook_validation")
        if not hv:
            return ["the position hook has not been validated against the video for this check"]
        from .hookcheck import summarize
        s = summarize(EVALS_ROOT / hv)
        if s["agreement"] is None or s["agreement"] < tc["agreement_min"]:
            return [f"the position hook agrees with the video on {s['agreement']} of builds, below {tc['agreement_min']}"]
        return []
    return [f"the check's method {method!r} has no validation; it must be one of label, probes, state or hook"]


def _check_of(skill_dir):
    from .skills import load_skill

    tf = load_skill(EVALS_ROOT / skill_dir).prediction["target_failure"]
    return tf, tf["check"]


def control_verdicts(exp, pilot=False):
    """Controls under the ship rule, from the spec's checks. The A/A puts every
    one of its checks and the whole null_check metric family into one Holm
    family at family alpha 0.10. Refuses unless the registration is untouched;
    a pilot runs anyway and says it is not a verdict."""
    from . import registry

    ok, why = registry.verdict_allowed(exp.spec_path)
    why = list(why) + exclusion_decision_problems(exp)
    if why and not pilot:
        return {"status": "refused", "reasons": why, "checks": [], "controls": {}, "missing_holds": [], "batch": "refused"}
    rows = analysis.load_outcomes(exp)
    spec = exp.spec
    out, aa_p, aa_rows = [], {}, []
    missing_hold, by_metric = [], {}
    for c in spec["checks"]:
        _, chk = _check_of(c["failure"])
        arms, _ = by_metric.setdefault(chk["metric"], (set(), chk))
        arms |= {c["x"], c["y"]}
    missing = {m: missing_check(rows, chk, arms=arms) for m, (arms, chk) in by_metric.items()}
    for m in missing.values():
        missing_hold += m["holds"]
    for c in spec["checks"]:
        tf, chk = _check_of(c["failure"])
        inst = _pairs(exp, c["x"], c["y"])
        eff = _failure_on(rows, inst, chk)
        miss = missing_rate(rows, inst, chk)
        row = {"id": c["id"], "x": c["x"], "y": c["y"], "expect": c["expect"], "failure": tf["description"], "effect": eff,
               "missing": miss}
        if c["expect"] == "same":
            row["p"] = eff.get("mcnemar_p") if eff.get("mcnemar_p") is not None else 1.0
            aa_p[c["id"]] = row["p"]
            aa_rows.append(row)
        else:
            row["p"] = _p_fewer(eff) if c["expect"] == "fewer" else _p_more(eff)
            row["result"] = "pass" if row["p"] < 0.05 else "not passed"
        out.append(row)
    nc = spec.get("null_check", {})
    if aa_rows:
        x, y = aa_rows[0]["x"], aa_rows[0]["y"]
        inst = _pairs(exp, x, y)
        for m in nc.get("metrics", []):
            aa_p[f"metric:{m}"] = stats.wilcoxon_signed_rank(_diffs(rows, inst, m))
    adj = stats.holm(aa_p, nc.get("family_alpha", 0.10), none_as_one=True)
    aa = {"family": sorted(aa_p), "p": aa_p, "p_holm": {k: v["p_holm"] for k, v in adj.items()},
          "flagged": sorted(k for k, v in adj.items() if v["reject"])}
    aa["result"] = "pass" if not aa["flagged"] else "difference found"
    for row in aa_rows:
        row["p_holm"] = adj[row["id"]]["p_holm"]
        row["result"] = "pass" if not adj[row["id"]]["reject"] else "difference found"
    controls = {
        "aa": aa["result"] == "pass",
        "helpful": all(r["result"] == "pass" for r in out if r["expect"] == "fewer"),
        "harmful": all(r["result"] == "pass" for r in out if r["expect"] == "more"),
    }
    excl = exclusion_check(exp.exclusions_by_arm()) if hasattr(exp, "exclusions_by_arm") else {"by_arm": {}, "holds": []}
    held = (not all(controls.values())) or bool(missing_hold) or bool(excl["holds"])
    batch = ("held: a control missed its expectation, a check could not measure its builds, or exclusions track an arm"
             if held else "controls pass")
    return {"status": "pilot" if pilot else "verdict", "registration": why, "checks": out, "aa_family": aa,
            "controls": controls, "missing": missing, "missing_holds": missing_hold, "exclusions": excl, "batch": batch}


def render_controls(res):
    def pct(v):
        return "–" if v is None else f"{v * 100:.0f}%"

    if res.get("status") == "refused":
        return "## Controls\n\nRefused: " + "; ".join(res["reasons"]) + ".\n"
    title = "## Controls: pilot, not a verdict" if res.get("status") == "pilot" else "## Controls"
    lines = [title, "",
             "| Check | Pairs | First arm fails | Second arm fails | Difference [90% CI] | Discordant | Unmeasurable (counted as failing) | p | Result |",
             "|---|---|---|---|---|---|---|---|---|"]
    for r in res["checks"]:
        e = r["effect"]
        p = f"{r['p']:.3f}" + (f" (Holm {r['p_holm']:.3f})" if "p_holm" in r else "")
        lines.append(f"| {r['id']}: {r['x']} vs {r['y']}, expect {r['expect']} | {e.get('pairs')} | {pct(e.get('rate_x'))} | "
                     f"{pct(e.get('rate_y'))} | {e.get('diff', 0):+.2f} [{e.get('lo', 0):+.2f}, {e.get('hi', 0):+.2f}] | "
                     f"{e.get('failing_x_only')}:{e.get('failing_y_only')} | {e.get('missing_x')} / {e.get('missing_y')} | {p} | {r['result']} |")
    aa = res["aa_family"]
    lines += ["", f"A/A family ({len(aa['family'])} checks, Holm at family alpha 0.10): "
              + ("nothing flagged." if not aa["flagged"] else "flagged " + ", ".join(aa["flagged"]) + "."),
              "", "Controls: " + ", ".join(f"{k} {'pass' if v else 'NOT PASSED'}" for k, v in res["controls"].items())
              + f". Batch: {res['batch']}."]
    for h in res["missing_holds"]:
        lines.append(f"- Held: {h}")
    for metric, mc in res.get("missing", {}).items():
        lines.append(f"- Unmeasurable by {metric}: " + "; ".join(
            f"{arm} {r['missing']}/{r['builds']}" + ("" if r["p_above_none"] is None else f" (p above none {r['p_above_none']:.3f})")
            for arm, r in mc["by_arm"].items()) + f"; batch {mc['batch']['missing']}/{mc['batch']['builds']}.")
    if res.get("status") == "pilot" and res.get("registration"):
        lines.append("- Registration: " + "; ".join(res["registration"]) + ".")
    ex = res.get("exclusions", {})
    if ex.get("by_arm") and not any(r.get("decided", 1) for r in ex["by_arm"].values()):
        lines += ["", "Exclusions: no exclusion decision is recorded for any run of this batch."]
    elif ex.get("by_arm"):
        lines += ["", "Runs excluded under the isolation rule: " + "; ".join(
            f"{arm} {r['excluded']}/{r['runs']}" + ("" if r["p_above_none"] is None else f" (p above none {r['p_above_none']:.3f})")
            for arm, r in ex["by_arm"].items()) + "."]
    for h in ex.get("holds", []):
        lines.append(f"- Held: {h}")
    return "\n".join(lines) + "\n"


def render_skill_verdict(v):
    """A skill verdict in words, with what ship rule v6 shows beside it: the
    effect against none and placebo, the guardrails' power at its size,
    ordinary play where agent play was left out, and the builds each arm
    couldn't measure or lost to the exclusion rule."""
    r = v.get("report") or {}
    lines = [f"{v['skill']}: {v['status']}."] + [f"- {x}" for x in v.get("reasons", [])]
    for w in (v.get("beside") or {}).values():
        ps = "; ".join(f"against {o}, p {p:.3f}" for o, p in (w.get("p_one_sided") or {}).items())
        lines.append(f"- Beside it: {w['skill']} {w['status']}" + (f" ({ps})" if ps else "") + ".")
    for arm, m in (r.get("main") or {}).items():
        e = m["effect"]
        if e.get("n"):
            lines.append(f"- Against {arm}: target failure {e['rate_x']:.0%} with the skill, {e['rate_y']:.0%} without, "
                         f"on {e['n']} pairs (difference {e['diff']:+.0%}, 90% interval {e['lo']:+.0%} to {e['hi']:+.0%}; "
                         f"one-sided p {m['p_one_sided']:.3f}).")
    ps = r.get("placebo_shape")
    if ps:
        (sk_sec, pl_sec), (sk_bul, pl_bul) = ps["sections"], ps["bullets"]
        line = (f"- Placebo: {ps['placebo_render_tokens']} tokens to the skill's {ps['skill_render_tokens']}; "
                f"{pl_sec} sections and {pl_bul} bullets to the skill's {sk_sec} and {sk_bul}")
        if ps.get("files"):
            line += "; " + ", ".join(f"{path} {f['tokens'][1]} tokens to {f['of']}'s {f['tokens'][0]}"
                                     for path, f in ps["files"].items())
        lines.append(line + ".")
    if r.get("guardrail_power"):
        lines.append(f"- {r['guardrail_power']['text']}")
    op = r.get("ordinary_play")
    if op:
        lines.append("- Ordinary play, for leaving agent play out: " + (
            "unchanged." if op["unchanged"] else "not shown unchanged ("
            + "; ".join([f"moved: {', '.join(op['moved'])}"] * bool(op["moved"])
                        + [f"not shown: {', '.join(op['not_shown'])}"] * bool(op["not_shown"])
                        + [f"guardrails rose: {', '.join(op['guardrails_rose'])}"] * bool(op["guardrails_rose"])) + ")."))
    for metric, mc in {"the target check": r.get("missing_by_arm")}.items():
        if mc and mc.get("by_arm"):
            lines.append(f"- Unmeasurable by {metric}: " + "; ".join(
                f"{arm} {x['missing']}/{x['builds']}" for arm, x in mc["by_arm"].items()) + ".")
    ex = r.get("exclusions") or {}
    if ex.get("by_arm"):
        lines.append("- Runs excluded under the isolation rule: " + "; ".join(
            f"{arm} {x['excluded']}/{x['runs']}" + ("" if x.get("p_above_none") is None else f" (p above none {x['p_above_none']:.3f})")
            for arm, x in ex["by_arm"].items()) + ".")
    replaced = ex.get("replaced") or {}
    if any(x["replaced"] for x in replaced.values()):
        lines.append("- Runs replaced for other causes: " + "; ".join(
            f"{arm} {x['replaced']}/{x['runs']}" for arm, x in sorted(replaced.items())) + ".")
    causes = {a: c for a, c in (ex.get("by_cause") or {}).items() if c}
    if causes:
        lines.append("- By cause: " + "; ".join(f"{a}: " + ", ".join(f"{k} {n}" for k, n in sorted(c.items()))
                                                for a, c in sorted(causes.items())) + ".")
    if ex.get("reported"):
        lines.append("- Reported, not excluded: " + "; ".join(f"{a}: " + ", ".join(f"{k} {n}" for k, n in sorted(c.items()))
                                                              for a, c in sorted(ex["reported"].items())) + ".")
    for arm, m in (r.get("main") or {}).items():
        b = m.get("exclusion_bound")
        if b:
            lines.append(f"- The skill arm lost {b['k']} more builds to exclusion or replacement than {arm}; with them "
                         f"counted for {arm}, the test against it gives p {b['p_one_sided']:.3f} "
                         f"({'still passes' if b['pass'] else 'no longer passes'}).")
    return "\n".join(lines) + "\n"


def _target_failure(exp, skill_arm, skill):
    """The skill's target failure from its prediction. Where the prediction
    leaves the check to the harness owner (check: null), the check and its
    validation record come from the batch plan's entry for that skill
    (verdicts.<arm>: check, a checks/ folder, and validation)."""
    tf = dict((skill.prediction or {}).get("target_failure") or {})
    if tf and tf.get("check") is None:
        plan = ((getattr(exp, "spec", None) or {}).get("verdicts") or {}).get(skill_arm) or {}
        if plan.get("check"):
            tf["check"] = read_yaml(EVALS_ROOT / plan["check"] / "check.yaml")
            tf["validation"] = dict(plan.get("validation") or {})
    return tf


def placebo_shape(exp, placebo_arm):
    """The placebo's length and shape beside the skill's, shown with every
    verdict: tokens, sections and bullets, and each reference file's tokens."""
    arm = (getattr(exp, "arms", None) or {}).get(placebo_arm)
    info = getattr(arm, "info", None) or {}
    if "sections" not in info:
        return None
    out = {k: info[k] for k in ("skill_render_tokens", "placebo_render_tokens", "sections", "bullets") if k in info}
    if info.get("files"):
        out["files"] = {path: {"of": f["of"], "tokens": f["tokens"]} for path, f in info["files"].items()}
    return out


def comparison_arms(exp, skill_arm):
    """The arms a skill's verdict reads: the no-skill arm and the skill's own
    placebo, as the batch plan names them (verdicts.<arm>.against), or else
    the one placebo arm made from that skill (placebo_of); a batch from before
    placebo_of was recorded has one arm named "placebo". Returns (none arm,
    placebo arm, problems)."""
    name = exp.arms[skill_arm].skills[0].name
    against = ((((getattr(exp, "spec", None) or {}).get("verdicts") or {}).get(skill_arm) or {}).get("against"))
    placebos = [a for a, v in exp.arms.items() if v.kind == "placebo" and "twin_of" not in v.info]
    own = [a for a in placebos if _placebo_of(exp, a) == name]
    if against:
        none_arm, placebo_arm = against
        problems = [] if placebo_arm in own else [f"{placebo_arm}, which the plan names as {skill_arm}'s placebo, isn't a placebo of {name}"]
        if getattr(exp.arms.get(none_arm), "kind", None) != "none":
            problems.append(f"{none_arm}, which the plan names as {skill_arm}'s no-skill arm, isn't one")
        return none_arm, placebo_arm, problems
    if len(own) == 1:
        return "none", own[0], []
    if not own and placebos == ["placebo"] and not _placebo_of(exp, "placebo"):
        return "none", "placebo", []
    return "none", None, [f"{skill_arm} has {len(own)} placebo arms made from {name}, not one"]


def _placebo_of(exp, arm):
    return (exp.arms[arm].info or {}).get("placebo_of")


def skill_verdicts(exp, look="final", panel=None):
    """Every skill's verdict in a batch, each against the no-skill arm and its
    own placebo, with the others' verdicts beside it (skills judged on the same
    requests share the no-skill arm, so their verdicts move together)."""
    arms = [a for a, v in exp.arms.items() if v.kind == "skill" and "twin_of" not in (v.info or {})]
    out = {a: skill_verdict(exp, a, look=look, panel=panel) for a in arms}
    for a, v in out.items():
        v["beside"] = {b: {"skill": w["skill"], "status": w["status"],
                           "p_one_sided": {o: m["p_one_sided"] for o, m in ((w.get("report") or {}).get("main") or {}).items()}}
                       for b, w in out.items() if b != a}
    return out


def skill_verdict(exp, skill_arm, none_arm=None, placebo_arm=None, look="final", panel=None):
    """Every clause of ship rule v4 for one skill, against the no-skill arm and
    its own placebo (comparison_arms, unless named). Refuses to give a verdict
    without an untouched registration and a validated, independently approved
    target check."""
    from . import registry
    from .skills import load_skill

    rule = _rule()
    ok, why = registry.verdict_allowed(exp.spec_path)
    arm = exp.arms[skill_arm]
    skill = arm.skills[0]
    if none_arm is None or placebo_arm is None:
        found_none, found_placebo, problems = comparison_arms(exp, skill_arm)
        none_arm, placebo_arm = none_arm or found_none, placebo_arm or found_placebo
        why += problems
    tf = _target_failure(exp, skill_arm, skill)
    if not tf:
        why.append(f"{skill.name} has no registered target_failure")
    elif tf.get("check") is None:
        why.append(f"{skill.name}'s target check is named neither in its prediction nor in the batch plan")
    else:
        val = tf.get("validation") or {}
        tc = rule["target_check"]
        if not val.get("approved_by") or val.get("approved_by") == val.get("author"):
            why.append("the target check is not approved by someone other than the skill's author")
        why += _validation_problems(tf, tc)
        if _hook_check(tf["check"]):
            why += _arm_label_problems(exp, tf["check"], tc, val)
    why += delivery_problems(exp)
    why += exclusion_decision_problems(exp)
    if why:
        return {"skill": skill.name, "status": "refused", "ships": False, "reasons": why}
    chk = tf["check"]
    rows = analysis.load_outcomes(exp)
    fx = rule["fixes_its_failure"]
    reasons, report = [], {}
    if hasattr(exp, "exclusions_by_arm"):
        excl = exclusion_check(exp.exclusions_by_arm())
        report["exclusions"] = excl
        if excl["holds"]:
            return {"skill": skill.name, "status": "held", "ships": False, "report": report, "reasons": excl["holds"]}

    if look == "futility":
        inst = _pairs(exp, skill_arm, none_arm, role="signal", max_rep=None)
        half = sorted(inst, key=lambda i: (i["replicate"], i["cell"]))[: fx["futility_look_at"]]
        eff = _failure_on(rows, half, chk)
        stop = eff.get("n", 0) == 0 or eff["diff"] >= 0
        return {"skill": skill.name, "status": "stopped for futility" if stop else "continue", "ships": False,
                "look": {"pairs": len(half), "effect": eff},
                "reasons": ["at the look the skill's failure rate is not below none's"] if stop else []}

    main = {}
    for other in (none_arm, placebo_arm):
        inst = _pairs(exp, skill_arm, other, role="signal")
        eff = _failure_on(rows, inst, chk)
        p = _p_fewer(eff)
        main[other] = {"effect": eff, "p_one_sided": p, "pass": p < 0.05}
        if not main[other]["pass"]:
            reasons.append(f"target failure not significantly fewer than with {other} (p {p:.3f})")
    report["main"] = main
    shape = placebo_shape(exp, placebo_arm)
    if shape:
        report["placebo_shape"] = shape
    if hasattr(exp, "jobs") and hasattr(exp, "cells"):
        detail = exclusions_detail(exp)
        report.setdefault("exclusions", {})["by_cause"] = {a: r["by_cause"] for a, r in detail.items()}
        report["exclusions"]["replaced"] = {a: {"replaced": r["replaced"], "runs": r["runs"]} for a, r in detail.items()}
        report["exclusions"]["reported"] = {a: r["reported"] for a, r in detail.items() if r["reported"]}
        for other, b in exclusion_bound(main, exclusions_detail(exp, role="signal"), skill_arm).items():
            main[other]["exclusion_bound"] = b
            if main[other]["pass"] and not b["pass"]:
                reasons.append(f"the skill arm lost {b['k']} more builds to exclusion or replacement than {other}; counted as "
                               f"{b['k']} more discordant pairs for {other}, the main test no longer passes (p {b['p_one_sided']:.3f})")

    sig_none = _pairs(exp, skill_arm, none_arm, role="signal")
    miss = missing_rate(rows, sig_none, chk)
    report["missing"] = miss
    if miss["p_increase"] < 0.05:
        reasons.append(f"significantly more builds can't be measured with the skill ({miss['rate_x']:.0%} vs {miss['rate_y']:.0%})")
    mc = missing_check(rows, chk, base=none_arm, role="signal", rule=rule)
    report["missing_by_arm"] = mc
    if mc["holds"]:
        return {"skill": skill.name, "status": "held", "ships": False, "report": report, "reasons": mc["holds"]}

    g = guardrails(rows, sig_none, rule)
    report["guardrails"] = g
    report["guardrail_power"] = guardrail_power(len(sig_none), rule)
    if ((getattr(exp, "spec", None) or {}).get("verdicts") or {}).get(skill_arm, {}).get("agent_play") == "left_out":
        op = ordinary_play(rows, sig_none, rule)
        report["ordinary_play"] = op
        if not op["unchanged"]:
            if (getattr(exp, "spec", None) or {}).get("agent_play_setup"):
                return {"skill": skill.name, "status": "waits for agent play", "ships": False, "report": report,
                        "reasons": ["ordinary play isn't shown unchanged on the signal pairs (agent play's condition 3), "
                                    "so its agent play runs on 24 pairs before the verdict"]}
            return {"skill": skill.name, "status": "no verdict", "ships": False, "report": report,
                    "reasons": ["ordinary play isn't shown unchanged on the signal pairs (agent play's condition 3), and "
                                "the batch registered no agent-play set-up that passed the held-out rating test"]}
    reasons += [f"guardrail {m} rose significantly (Holm p {v['p_holm']:.3f})" for m, v in g.items() if v["blocks"]]

    neg = _pairs(exp, skill_arm, none_arm, role="negative")
    if neg:
        # A check may name what the skill must not do on its neutral request
        # (negative_reads); those are judged there instead of the target check,
        # which may rightly move where the failure shows too.
        ng = guardrails(rows, neg, rule)
        neff = _failure_on(rows, neg, chk)
        reads = {name: _failure_on(rows, neg, r) for name, r in (chk.get("negative_reads") or {}).items()}
        judged = reads or {"target": neff}
        moved = {name: e.get("mcnemar_p") is not None and e["mcnemar_p"] < 0.10 for name, e in judged.items()}
        report["negative_control"] = {"pairs": len(neg), "guardrails": ng, "target": neff, "reads": reads,
                                      "target_moved": neff.get("mcnemar_p") is not None and neff["mcnemar_p"] < 0.10,
                                      "moved": moved}
        reasons += [f"negative-control brief: guardrail {m} rose" for m, v in ng.items() if v["blocks"]]
        reasons += ["negative-control brief: the target check moved where the skill should change nothing" if name == "target"
                    else f"negative-control brief: {name} moved where the skill should change nothing"
                    for name, m in moved.items() if m]

    stack_minus = next((a for a, v in exp.arms.items() if v.kind == "stack" and v.info.get("minus") == skill.name), None)
    stack_all = next((a for a, v in exp.arms.items() if v.kind == "stack" and not v.info.get("minus")), None)
    if stack_minus and stack_all:
        sinst = _pairs(exp, stack_all, stack_minus)
        seff = _failure_on(rows, sinst, chk)
        p_add = _p_fewer(seff)
        harms = {}
        for other in exp.arms[stack_all].skills:
            if other.name == skill.name or not (other.prediction or {}).get("target_failure"):
                continue
            oeff = _failure_on(rows, sinst, other.prediction["target_failure"]["check"])
            harms[other.name] = oeff.get("mcnemar_p") if oeff.get("diff", 0) > 0 else 1.0
        hadj = stats.holm(harms, 0.10, none_as_one=True)
        report["stack"] = {"adds_p": p_add, "harms": {k: v["p_holm"] for k, v in hadj.items()}}
        if p_add >= 0.05:
            reasons.append("in the stack, removing the skill doesn't make its failure significantly more frequent")
        reasons += [f"in the stack it makes {k}'s failure more frequent" for k, v in hadj.items() if v["reject"]]

    family = [m for m in GUARDRAILS + SIDE_EFFECT_METRICS + ["input_ramp_ms"] if m not in rule["guardrails"]["metrics"]]
    report["side_effects"] = side_effects_v4(rows, sig_none, family)
    pinst = _pairs(exp, placebo_arm, none_arm, role="signal")
    report["placebo_vs_none"] = _failure_on(rows, pinst, chk)
    if panel is not None:
        report["panel"] = panel
        if panel.get("counted") and panel.get("hi", 1) < 0.5:
            reasons.append("the calibrated panel significantly prefers the other build")
    return {"skill": skill.name, "status": "ships" if not reasons else "does not ship", "ships": not reasons,
            "reasons": reasons, "report": report}
