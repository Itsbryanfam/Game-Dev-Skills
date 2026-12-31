"""A batch's running agent-hours, counted from its first verdict build and shown
in every report (the limit set for testing pause-when-away and playtest, Dec 31).

A builder's time runs from its first message to its last before the follow-up
that asks for its calls, as transcripts.summarize counts it; a labeller's or a
player's to its last message. Dispatchers only wait, and an agent a builder
starts runs inside its builder's time, so both are listed apart, not counted.
"""

import json
from pathlib import Path

from . import transcripts

COUNTED = ("builder", "replacement", "labeller", "player")
APART = ("dispatcher", "started")


def agent_minutes(transcript_path, kind):
    if kind in ("builder", "replacement"):
        return (transcripts.summarize(transcript_path)["build_s"] or 0.0) / 60
    msgs = json.loads(Path(transcript_path).read_text()).get("messages", [])
    stamps = [int(m.get("completed_at_ms") or m.get("timestamp_ms") or 0) for m in msgs]
    stamps = [s for s in stamps if s]
    return (max(stamps) - min(stamps)) / 60000 if stamps else 0.0


def running_total(agents, limit=100.0, alert=70.0):
    """agents: [{"id", "kind", "transcript"}], every agent since the batch's
    first verdict build. The counted hours, the hours listed apart, and the
    line every report carries."""
    by_kind = {}
    for a in agents:
        if a["kind"] not in COUNTED + APART:
            raise ValueError(f"agent {a['id']} has an unknown kind {a['kind']!r}")
        by_kind[a["kind"]] = by_kind.get(a["kind"], 0.0) + agent_minutes(a["transcript"], a["kind"]) / 60
    counted = sum(v for k, v in by_kind.items() if k in COUNTED)
    apart = sum(v for k, v in by_kind.items() if k in APART)
    line = (f"Agent-hours since the first verdict build: {counted:.1f} of {limit:g}"
            + (f" (past {alert:g}: tell the coordinator)" if alert <= counted < limit else "")
            + (" (at the limit: stop)" if counted >= limit else "")
            + f"; listed apart, not counted: {apart:.1f} (dispatchers, and agents builders started).")
    return {"hours": {k: round(v, 2) for k, v in sorted(by_kind.items())}, "counted": round(counted, 2),
            "apart": round(apart, 2), "alert": counted >= alert, "stop": counted >= limit, "line": line}
