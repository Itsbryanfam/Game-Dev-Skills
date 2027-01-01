"""Recompute router-trigger-v4's verdicts from its published rows and compare them with the published ones.

    python results/router-trigger-v4/recompute.py   (from evals/)

Each run's rows (one per agent, with how its run ended, which skills it opened and which search hits it was
only reported for) are summed again per kind of request and model over the last run of each slot, and the
registered verdict code is run on those sums. The rows were scored from the agents' transcripts, which are not
published; they are kept in the Project store at the path in transcripts.json, which also holds their sha256.

Beside the verdicts, and deciding nothing, it prints each kind whose count another reading would change:
- search hits: the reported search hits counted as openings;
- any stack skill: in a rule skill's run, any stack skill read on a near miss or an unrelated request is a fire,
  the router included (the registration's sentence for the rule skills, read alone);
- another rule skill: the same without the router and the decoys (that sentence read with the registration's
  "router and decoy openings never count as a fire of another skill").
The registered code counts only the skill's own file in a rule skill's run.
"""
import json
import sys
from pathlib import Path

import yaml

EVALS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(EVALS))

from harness import registry, trigger_cloud as tc  # noqa: E402

KEYS = ("n", "fired", "not_measured", "pending", "held", "meets")
ROUTER_RUNS = ("router with the line", "router without the line")
READINGS = ("search hits", "any stack skill", "another rule skill")


def other_readings(res, row):
    """Whether one measured row fires under each of READINGS."""
    stack, skill, router = res["stack"], res["skill"], res["router"]
    opened, hits, fired = row.get("opened") or [], row.get("search_hits") or [], bool(row["fired"])
    both = set(opened) | set(hits)
    if res["scored_as"] in ROUTER_RUNS:
        need = set((row.get("fits") or {}).get("required", []))
        hit = fired or (skill in both and need <= both if row["kind"] == "should" else any(s in stack for s in both))
        return hit, fired, fired
    if row["kind"] == "should":
        return fired or skill in both, fired, fired
    return (fired or skill in both, fired or any(s in stack for s in opened),
            fired or any(s in stack and s != router for s in opened))


def main():
    pub = json.loads((Path(__file__).parent / "results.json").read_text())
    spec = yaml.safe_load((EVALS / pub["spec"]).read_text())
    rule = spec["pass"]
    hold_above, hold_min = spec.get("hold_above", tc.HOLD_ABOVE), spec.get("hold_min", tc.HOLD_MIN)
    marks = {"should": ("at least", rule["should_min"]), "near_miss": ("at most", rule["near_miss_max"]),
             "none": ("at most", rule["none_max"])}
    mismatches, runs = [], {}
    for run_id, res in pub["runs"].items():
        head = res["skill"] if res["scored_as"] in ROUTER_RUNS else res["router"]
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
        res = runs[run_id]
        last = [r for r in tc._last_attempts([r for r in res["rows"] if r["kind"] != "probe"])
                if r.get("status") == "ok" and r.get("fired") is not None]
        for m, row in v["by_model"].items():
            print(f"  {m}: " + ", ".join(f"{k} {row['fired'][k]}" for k in tc.KINDS))
            for kind in tc.KINDS:
                rows = [r for r in last if r["model"] == m and r["kind"] == kind]
                counts = [sum(other_readings(res, r)[i] for r in rows) for i in range(len(READINGS))]
                registered = sum(bool(r["fired"]) for r in rows)
                if any(c != registered for c in counts):
                    side, lim = marks[kind]
                    print(f"    {kind} (mark {side} {lim}), deciding nothing: " + "; ".join(
                        f"{c} of {len(rows)} with {name}" for name, c in zip(READINGS, counts)))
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
