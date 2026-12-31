"""Markdown results: verdicts first, then effects, with cost next to every gain."""

from . import judge as judge_mod


def _f(v, d=2):
    return "–" if v is None else f"{v:.{d}f}"


def _ci(e, d=2, scale=1.0):
    if not e or e.get("n", 0) == 0 or e.get("lo") is None:
        return "–"
    return f"{e.get('diff', e.get('rate', 0)) * scale:.{d}f} [{e['lo'] * scale:.{d}f}, {e['hi'] * scale:.{d}f}]"


def _wr(e):
    if not e or e.get("n", 0) == 0:
        return "–"
    return f"{e['rate']:.2f} [{e['lo']:.2f}, {e['hi']:.2f}] (n={e['n']})"


SHOW_METRICS = ["input_latency_ms", "feedback_motion", "colorfulness", "launch_ok", "runtime_errors", "input_response_rate", "code_lines"]


def verdict(checks):
    prim = [c for c in checks if c.get("primary")]
    if not prim:
        return "reported"
    if all(c["result"] == "pass" for c in prim):
        return "PASS"
    if any(c["result"] in ("wrong way", "difference found") for c in prim):
        return "FAIL"
    return "INCONCLUSIVE"


def render(exp, res, reg):
    lines = [f"# Results: {res['experiment']}", ""]
    if reg.get("registered"):
        changed = ", ".join(reg["changed"]) or "nothing"
        lines.append(f"Registered {reg['registered_at']}. Undeclared changes to frozen files since: {changed}. Harness code changed since: {'yes' if reg.get('harness_code_changed') else 'no'} (analysis and measurement fixes are listed in the PR).")
        for am in reg.get("amendments", []):
            lines.append(f"- Amendment {am['at']}{' (' + am['file'] + ')' if am.get('file') else ''}: {am['reason']}")
    else:
        lines.append("Not registered: these results are exploratory.")
    # Batches under ship rule v4 and later carry `checks`; their controls come from
    # verdict.control_verdicts, and the v3 verdicts, judge and human sections don't apply.
    v3 = not exp.spec.get("checks")
    lines += ["", f"{res['jobs']} builds."]
    if res.get("judgments"):
        pb = res.get("position_bias_A")
        lines[-1] += (f" {res['judgments']} judge verdicts; the judge picked Game A in {_f(pb)} of "
                      f"{res.get('position_bias_n', 0)} non-tie overall answers (0.5 means no position preference).")
    lines.append("")

    if v3:
        lines += ["## Verdicts", "", "| Comparison | Verdict | Pre-registered checks |", "|---|---|---|"]
        for c in res["comparisons"]:
            checks = "; ".join(f"{k['check']}: {k['result']}" for k in c["checks"] if k.get("primary")) or "none (reported only)"
            lines.append(f"| {c['comparison']} ({c['x']} vs {c['y']}) | {verdict(c['checks'])} | {checks} |")

    if res.get("judgments"):
        lines += ["", "## Model judge win rates for the first arm", "",
                  "Win rate over pairs, each pair judged in both orders; an order flip counts as a tie. 90% intervals.", "",
                  "| Comparison | " + " | ".join(judge_mod.DIMENSIONS) + " | Length bias r |", "|---|" + "---|" * (len(judge_mod.DIMENSIONS) + 1)]
        for c in res["comparisons"]:
            cells = [_wr(c["judge"].get(d)) for d in judge_mod.DIMENSIONS]
            lines.append(f"| {c['comparison']} | " + " | ".join(cells) + f" | {_f(c['judge'].get('length_bias_r'))} |")

    lines += ["", "## Automated play: paired differences (first arm minus second)", "", "Mean difference [90% interval].", "",
              "| Comparison | " + " | ".join(SHOW_METRICS) + " |", "|---|" + "---|" * len(SHOW_METRICS)]
    for c in res["comparisons"]:
        cells = [_ci(c["metrics"].get(m), 1 if m in ("input_latency_ms", "code_lines", "colorfulness") else 2) for m in SHOW_METRICS]
        lines.append(f"| {c['comparison']} | " + " | ".join(cells) + " |")

    lines += ["", "## Cost next to gain", "", "| Comparison | Build minutes (diff) | Input tokens (diff) | Output tokens (diff) |", "|---|---|---|---|"]
    for c in res["comparisons"]:
        cc = c["cost"]
        lines.append(f"| {c['comparison']} | {_ci(cc.get('build_minutes'))} | {_ci(cc.get('input_tokens'), 0)} | {_ci(cc.get('output_tokens'), 0)} |")
    lines += ["", "| Arm | Builds | Launched | Build minutes, median (range) | Input tokens, median | Output tokens, median | Code lines, median |", "|---|---|---|---|---|---|---|"]
    for arm, d in res["per_arm"].items():
        bm = d.get("build_minutes", {})
        lo = d.get("launch_ok", {})
        loc = d.get("loc", {})
        bm_s = f"{bm['median']:.1f} ({bm['min']:.1f}–{bm['max']:.1f})" if bm.get("n") else "–"
        tin, tout = d.get("input_tokens", {}), d.get("output_tokens", {})
        lines.append(f"| {arm} | {lo.get('n', 0)} | {_f(lo.get('mean'))} | {bm_s} | {_f(tin.get('median'), 0)} | {_f(tout.get('median'), 0)} | {_f(loc.get('median'), 0)} |")
    if res.get("tokens_are_estimates"):
        lines += ["", "Token counts are estimates: the cloud-agent runner exposes no usage. Input is prompt tokens times model turns (the prompt stays in context every turn; the agent's system prompt and tool results are not counted). Output is visible assistant text and tool arguments plus the tokens of the code in the build, a floor because rewrites are not seen."]

    human_rows = [c for c in res["comparisons"] if c.get("human")]
    if human_rows:
        lines += ["", "## Human picks", "", "| Comparison | First arm picked | 90% interval | One-sided p |", "|---|---|---|---|"]
        for c in human_rows:
            h = c["human"]
            lines.append(f"| {c['comparison']} | {h['rate']:.2f} (n={h['n']}) | [{h['lo']:.2f}, {h['hi']:.2f}] | {_f(h['p_one_sided'], 3)} |")
    elif v3:
        lines += ["", "## Human picks", "", "None yet. People playing blind decide; until their picks are in, nothing here passes a skill."]

    if not v3:
        return "\n".join(lines) + "\n"
    lines += ["", "## All checks", ""]
    for c in res["comparisons"]:
        lines.append(f"**{c['comparison']}** ({c['pairs']} pairs){': ' + c['note'] if c.get('note') else ''}")
        for k in c["checks"]:
            extra = f" (Holm p {k['p_holm']:.3f})" if k.get("p_holm") is not None else ""
            lines.append(f"- {'[primary] ' if k.get('primary') else ''}{k['check']}: {k['result']}{extra}")
        lines.append("")
    return "\n".join(lines) + "\n"
