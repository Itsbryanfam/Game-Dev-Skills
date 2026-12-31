"""Verdicts under ship rule v3 (agents do all the testing).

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


def control_verdicts(exp, panel_dir=None, panel_models=None, players=None):
    """The three controls under ship rule v3, as carried in every batch."""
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


def render_controls(res):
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


def guardrail_breaches(side, rule):
    g = rule.get("automated_play", {}).get("guardrails", {})
    breaches = []
    if "launch_ok" in side and side["launch_ok"]["lo"] < -g.get("launch_ok", {}).get("max_drop", 0.10):
        breaches.append("launch rate may drop more than allowed")
    if "runtime_errors" in side and side["runtime_errors"]["lo"] > g.get("runtime_errors", {}).get("max_increase", 0.5):
        breaches.append("more runtime errors")
    if "time_beyond_50ms_ms" in side and side["time_beyond_50ms_ms"]["lo"] > g.get("time_beyond_50ms_ms", {}).get("max_increase", 100):
        breaches.append("more time in frames beyond 50 ms")
    return breaches
