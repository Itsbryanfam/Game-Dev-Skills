"""Write a batch's raw per-build table and control verdicts into a results folder."""

import csv
import json
from pathlib import Path

from . import analysis

METRIC_COLUMNS = ["launch_ok", "hooks_ok", "runtime_errors", "input_latency_ms", "input_response_rate", "feedback_motion",
                  "colorfulness", "frame_time_p99_ms", "frame_time_max_ms", "time_beyond_50ms_ms", "frame_cost_p99_ms",
                  "survival_s", "progress_screens", "deaths", "goal_reached", "restart_ok"]


def builds_csv(exp, path):
    rows = analysis.load_outcomes(exp)
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["job", "brief", "engine", "arm", "replicate", "seed", "build_minutes", "turns", "est_input_tokens",
                    "est_output_tokens", "code_lines"] + METRIC_COLUMNS)
        for j in sorted(exp.jobs(), key=lambda j: (Path(j["brief"]).name, j["replicate"], j["arm"])):
            r = rows[j["id"]]
            run, m = r["run"], r["metrics"]
            mins = round(run["duration_s"] / 60, 2) if run.get("duration_s") is not None else ""
            w.writerow([j["id"], Path(j["brief"]).name, j["engine"], j["arm"], j["replicate"], j["seed"], mins,
                        run.get("turns", ""), run.get("input_tokens", ""), run.get("output_tokens", ""), r["loc"]]
                       + ["" if m.get(c) is None else round(m[c], 3) for c in METRIC_COLUMNS])


def controls_json(cv, path):
    Path(path).write_text(json.dumps(cv, indent=1, default=str))
