"""How agent players decide between two builds (ship rule, agent_players).

Three players, one per model family, play each build blind on the frozen-clock
driver (harness/players.py, harness/playkit.py) and give it their own 1 to 5
score right after playing it: the score of the last segment of their
playthrough. A pair's pick is the build with the higher sum of the three
scores, and a pick counts only when the sums differ by PICK_BAR or more. There
is no judging panel: on the calibration pilot a panel reading the players'
notes added nothing over the players' own scores. A video judge may run beside
them (panel_cmd.py record), reported and never counted.

The scores count only once this exact set-up has passed the held-out test of
calibration/heldout-v1.yaml: same models, reasoning, driver, instructions and
budgets (setup_config). A fix skill can then be blocked when the players
prefer the build without it; a taste skill ships only when they prefer the
build with it.
"""

import json

from .stats import binom_sf, wilson
from .util import EVALS_ROOT, read_json, sha256_bytes, write_json

FAMILIES = ("anthropic", "google", "xai")
PLAYER_MODELS = {"anthropic": "claude-sonnet-5-6", "google": "gemini-4-neon", "xai": "grok-4.7"}
REASONING = "medium"
PICK_BAR = 2
SEGMENTS = {"max_segments": 3, "commands_per_segment": 45, "command_cap_ms": 3000, "game_ms_max": 480000}
DRIVER_FILES = ("players.py", "stepper.py", "playkit.py", "adapters/browser_probe.js")
PROTOCOL = {"panel_cmd": ("MAX_ATTEMPTS", "LOAD_PROBE_MS", "GAME_ACCESS", "PLAY_PY", "load_check", "session_config", "collect",
                          "game_access", "check", "_advance", "final_score"),
            "panel": ("build_sum", "pair_pick")}
CAL_DIR = EVALS_ROOT / "calibration"


PROMPT_SAMPLE = {"token": "t00000000", "segment": 2, "segments_max": 3, "commands": 45, "handin": "cursor/hand-t00000000-2a",
                 "notes": [{"segment": 1, "progress": "-", "notes": "-", "handoff": "-"}]}


def setup_config():
    """Identity of the agent-play set-up. A calibration result belongs to one id:
    any change to the models, reasoning, budgets, bar, driver, the players'
    instructions or the rules that run a playthrough (PROTOCOL: load check,
    replacements, exclusion, when a part follows, which score counts) makes a
    new set-up that needs its own held-out test. The instructions are hashed as
    a rendered prompt, so text the prompt takes from other modules (the sealing
    rule) counts too."""
    import inspect
    import sys

    from . import panel_cmd
    from .playkit import segment_prompt

    root = EVALS_ROOT / "harness"
    driver = {name: sha256_bytes((root / name).read_bytes())[:16] for name in DRIVER_FILES}
    prompt = sha256_bytes(segment_prompt(PROMPT_SAMPLE).encode())[:16]
    mods = {"panel_cmd": panel_cmd, "panel": sys.modules[__name__]}
    parts = []
    for mod, names in PROTOCOL.items():
        for name in names:
            v = getattr(mods[mod], name)
            parts.append(inspect.getsource(v) if callable(v) else repr(getattr(v, "pattern", v)))
    protocol = sha256_bytes("\n".join(parts).encode())[:16]
    cfg = {"players": dict(PLAYER_MODELS), "reasoning": REASONING, "bar": PICK_BAR, "segments": dict(SEGMENTS), "driver": driver,
           "prompt": prompt, "protocol": protocol}
    cfg["id"] = sha256_bytes(json.dumps(cfg, sort_keys=True).encode())[:12]
    return cfg


# ---------- one pair ----------

def build_sum(scores):
    """scores: family -> 1..5 (or None). The sum, or None if any family is missing."""
    if any(scores.get(f) not in (1, 2, 3, 4, 5) for f in FAMILIES):
        return None
    return sum(scores[f] for f in FAMILIES)


def pair_pick(scores_a, scores_b, bar=PICK_BAR):
    """{"sum_a", "sum_b", "lean": a|b|tie|None, "pick": a|b|None}; the pick counts
    only when the sums differ by bar or more."""
    sa, sb = build_sum(scores_a), build_sum(scores_b)
    if sa is None or sb is None:
        return {"sum_a": sa, "sum_b": sb, "lean": None, "pick": None, "missing": True}
    lean = "a" if sa > sb else "b" if sb > sa else "tie"
    pick = lean if abs(sa - sb) >= bar else None
    return {"sum_a": sa, "sum_b": sb, "lean": lean, "pick": pick, "missing": False}


# ---------- the held-out test ----------

def clopper_pearson_lower(k, n, alpha=0.05):
    """Exact one-sided lower confidence bound for a binomial proportion."""
    if n == 0 or k == 0:
        return 0.0
    lo, hi = 0.0, k / n
    for _ in range(60):
        mid = (lo + hi) / 2
        if binom_sf(k, n, mid) > alpha:
            hi = mid
        else:
            lo = mid
    return lo


def score_heldout(results, truth, criteria):
    """results: pair -> pair_pick(); truth: pair -> {"preferred": a|b, "kind": decisive|close}.
    criteria (calibration/heldout-v1.yaml): agreement_min, lower90_min, counted_lower95_min,
    min_decisive. Returns the measures and whether the set-up passed."""
    dec = [p for p, t in truth.items() if t["kind"] == "decisive"]
    close = [p for p, t in truth.items() if t["kind"] == "close"]
    right = 0.0
    counted = counted_right = 0
    for p in dec:
        r = results.get(p) or {"lean": None, "pick": None}
        want = truth[p]["preferred"]
        right += 1.0 if r["lean"] == want else (0.0 if r["lean"] in ("a", "b") else 0.5)
        if r.get("pick") in ("a", "b"):
            counted += 1
            counted_right += int(r["pick"] == want)
    n = len(dec)
    agree = right / n if n else None
    lo90 = wilson(right, n, 0.90)[0] if n else None
    lower95 = clopper_pearson_lower(counted_right, counted) if counted else 0.0
    fired_close = sum(1 for p in close if (results.get(p) or {}).get("pick") in ("a", "b"))
    out = {"decisive": n, "agreement": agree, "agreement_lower90": lo90, "counted": counted, "counted_right": counted_right,
           "counted_share": counted / n if n else None, "counted_accuracy": counted_right / counted if counted else None,
           "counted_lower95": lower95, "close": len(close), "close_fired": fired_close,
           "missing": sorted(p for p in dec + close if (results.get(p) or {}).get("missing", True))}
    checks = {
        "enough decisive pairs": n >= criteria["min_decisive"],
        "agreement": agree is not None and agree >= criteria["agreement_min"],
        "agreement lower bound": lo90 is not None and lo90 >= criteria["lower90_min"],
        "counted picks lower bound": lower95 >= criteria["counted_lower95_min"],
    }
    out["checks"] = checks
    out["passed"] = all(checks.values())
    return out


def record_calibration(cfg, measures, meta):
    res = {"setup": cfg, **measures, **meta}
    write_json(CAL_DIR / f"agentplay-{cfg['id']}.json", res)
    return res


def calibration_status(cfg, ran=None):
    """Whether the players' scores count. ran: what the play run actually used,
    {"models": [...], "chrome": [...]}, from the players' run records; a score
    belongs to exact model ids and one Chrome major version."""
    if cfg.get("legacy_panel"):
        return {"counted": False, "why": "no calibration score yet for this panel set-up", "config": cfg["id"]}
    p = CAL_DIR / f"agentplay-{cfg['id']}.json"
    if not p.exists():
        return {"counted": False, "config": cfg["id"], "why": "this agent-play set-up has not passed the held-out test"}
    res = read_json(p)
    if not res.get("passed"):
        return {"counted": False, "config": cfg["id"], "score": res,
                "why": f"the held-out test was not passed (agreement {res.get('agreement')}, counted-pick lower bound {res.get('counted_lower95')})"}
    if ran is not None:
        models = sorted(set(ran.get("models", [])))
        if models and models != sorted(PLAYER_MODELS.values()):
            return {"counted": False, "config": cfg["id"], "score": res, "why": f"the players ran as {models}, not {sorted(PLAYER_MODELS.values())}"}
        majors = sorted({str(c).split(".")[0] for c in ran.get("chrome", []) if c})
        if majors and res.get("chrome_major") and majors != [str(res["chrome_major"])]:
            return {"counted": False, "config": cfg["id"], "score": res, "why": f"Chrome {majors} differs from the calibrated {res['chrome_major']}"}
    return {"counted": True, "config": cfg["id"], "score": res}


# ---------- a skill's comparison ----------

def preference(pairs, calibration):
    """pairs: [pair_pick() with x = the skill's build as "a"]. Counted picks only.
    Rate of picks for the skill, its 90% interval, and the one-sided exact p
    that the players prefer the skill's builds."""
    picks = [p["pick"] for p in pairs if p.get("pick") in ("a", "b")]
    n, k = len(picks), sum(1 for p in picks if p == "a")
    lo, hi = wilson(k, n, 0.90) if n else (None, None)
    return {"pairs": len(pairs), "counted_picks": n, "for_skill": k, "against_skill": n - k, "rate": k / n if n else None,
            "lo": lo, "hi": hi, "p_prefers_skill": binom_sf(k, n, 0.5) if n else None,
            "p_prefers_other": binom_sf(n - k, n, 0.5) if n else None,
            "calibration": calibration, "counted": bool(calibration and calibration.get("counted"))}


def stage2_reasons(kind, pref):
    """The agent-player clause for one skill. kind: "fix" or "taste" (prediction.yaml).
    A fix skill is blocked when calibrated players significantly prefer the
    build without it. A taste skill ships only when calibrated players
    significantly prefer the build with it; before calibration it can't ship."""
    if kind not in ("fix", "taste"):
        return [f"prediction.yaml must say kind: fix or taste (got {kind!r})"]
    counted = bool(pref and pref.get("counted"))
    if kind == "fix":
        if counted and pref["p_prefers_other"] is not None and pref["p_prefers_other"] < 0.05:
            return ["calibrated agent players significantly prefer the builds without the skill"]
        return []
    if not counted:
        why = (pref or {}).get("calibration", {}).get("why", "agent players were not run") if pref else "agent players were not run"
        return [f"a taste skill needs calibrated agent players to prefer its builds, and they don't count yet: {why}"]
    if pref["p_prefers_skill"] is None or pref["p_prefers_skill"] >= 0.05:
        return [f"calibrated agent players do not significantly prefer the builds with the skill "
                f"({pref['for_skill']} of {pref['counted_picks']} counted picks)"]
    return []


# ---------- the v3 batch's panel rows (harness-validation-v1) ----------

def panel_config(models, players):
    """The panel set-up harness-validation-v1 reported against; it never had a
    calibration score."""
    cfg = {"models": sorted(models), "players": sorted(players), "legacy_panel": True}
    cfg["id"] = sha256_bytes(json.dumps(cfg, sort_keys=True).encode())[:12]
    return cfg


def x_scores(rows, question):
    """Per instance: share of the v3 panel's judgments (both orders, all models) that favour x."""
    by = {}
    for r in rows:
        v = r[question]
        s = 0.5 if v == "same" else (1.0 if (v == "A") == (r["order"] == "xy") else 0.0)
        by.setdefault(r["instance"], []).append(s)
    return {k: sum(v) / len(v) for k, v in by.items()}
