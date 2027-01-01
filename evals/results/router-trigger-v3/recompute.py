"""Recompute router-trigger-v3's verdicts from its published rows and compare them with the published ones.

    python results/router-trigger-v3/recompute.py   (from evals/)

Each run's rows (one per agent, with how its run ended and which skills it opened) are summed again per
kind of prompt and model over the last run of each prompt slot, and the registered verdict code is run on
those sums. The rows themselves were scored from the agents' transcripts, which are not published; they are
kept in the Project store at the path in transcripts.json, which also holds their sha256.
"""
import json
import sys
from pathlib import Path

import yaml

EVALS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(EVALS))

from harness import registry, trigger_cloud as tc  # noqa: E402

KEYS = ("n", "fired", "not_measured", "pending", "held", "meets")


def main():
    pub = json.loads((Path(__file__).parent / "results.json").read_text())
    spec = yaml.safe_load((EVALS / pub["spec"]).read_text())
    rule = spec["pass"]
    hold_above, hold_min = spec.get("hold_above", tc.HOLD_ABOVE), spec.get("hold_min", tc.HOLD_MIN)
    mismatches, runs = [], {}
    for run_id, res in pub["runs"].items():
        entry = res["scored_as"] == "router with the line"
        head = res["skill"] if entry else res["router"]
        last = tc._last_attempts([r for r in res["rows"] if r["kind"] != "probe"])
        by_model = {m: tc._summary([r for r in last if r.get("model") == m], rule, head, hold_above, hold_min)
                    for m in sorted({r["model"] for r in last if r.get("model")})}
        for m, s in by_model.items():
            for kind in tc.KINDS:
                got = {k: s[kind][k] for k in KEYS}
                want = {k: res["by_model"][m][kind][k] for k in KEYS}
                if got != want:
                    mismatches.append(f"{run_id} {m} {kind}: {got} != published {want}")
        runs[run_id] = {**res, "by_model": by_model}
    decision = tc.decide(spec, runs)
    for run_id, v in decision["verdicts"].items():
        published = pub["decision"]["verdicts"][run_id]
        if (v["verdict"], v["held"], v["failed"]) != (published["verdict"], published["held"], published["failed"]):
            mismatches.append(f"{run_id}: {v['verdict']} != published {published['verdict']}")
        print(f"{run_id}: {v['verdict']}")
        for m, row in v["by_model"].items():
            print(f"  {m}: " + ", ".join(f"{k} {row['fired'][k]}" for k in tc.KINDS))
        for f in v["failed"] + v["held"]:
            print(f"    {f}")
    ok, why = registry.verdict_allowed(str(EVALS / pub["spec"]))
    print("verdict gate:", "open" if ok else "closed (" + "; ".join(why) + "): the sums above are a recomputation, not a verdict")
    if mismatches:
        print("MISMATCH\n  " + "\n  ".join(mismatches))
        sys.exit(1)
    print("matches the published verdicts")


if __name__ == "__main__":
    main()
