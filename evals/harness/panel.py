"""How agent players decide between two builds (ship rule, agent_players).

Three players, one per model family, play each build blind on the frozen-clock
driver (harness/players.py, harness/playkit.py) and give it their own 1 to 5
score right after playing it. A build's score is the sum of the three. One run
gives two set-ups (setup_config): the full one scores a playthrough by its last
part, of up to three; the one-part set-up scores it by its first part, whose
player is told nothing about later parts. There is no judging panel: on the
calibration pilot a panel reading the players' notes added nothing over the
players' own scores. A video judge may run beside them (panel_cmd.py record),
and each player is asked how original the game is after scoring it; both are
reported, never counted.

A set-up's scores count only once it has passed the held-out test of
calibration/heldout-v1.yaml. A skill's verdict then takes an exact sign-flip
test on the summed-score differences of all its pairs: a fix skill is blocked
when the players prefer the builds without it, and a taste skill ships only
when they prefer the builds with it. A fix verdict may use the one-part set-up
once that has passed; a taste verdict uses the full one.
"""

import json

from .stats import wilson
from .util import EVALS_ROOT, read_json, sha256_bytes, write_json

FAMILIES = ("anthropic", "google", "xai")
PLAYER_MODELS = {"anthropic": "claude-sonnet-5-6", "google": "gemini-4-neon", "xai": "grok-4.7"}
REASONING = "medium"
PICK_BAR = 2
SEGMENTS = {"max_segments": 3, "commands_per_segment": 45, "command_cap_ms": 3000, "game_ms_max": 480000}
FULL, ONE_PART = SEGMENTS["max_segments"], 1
DRIVER_FILES = ("players.py", "stepper.py", "playkit.py", "player_probe.js", "webexport.py")
PROTOCOL = {"panel_cmd": ("MAX_ATTEMPTS", "LOAD_PROBE_MS", "RECHECK_LOAD_MS", "GAME_ACCESS", "PLAY_PY", "load_check", "_launch",
                          "session_config", "collect", "game_access", "check", "_advance", "final_score", "part_score",
                          "_never_started", "recheck", "OWN_CODE", "INTERPRETERS", "SHELL_LOGIC", "PROGRAM_FILE",
                          "WRITE_PATH_KEYS", "WRITE_BODY_KEYS", "_Words", "_python_runs", "_program_file", "_wrote",
                          "_run_file", "_shell_run", "_tests_output", "_shell_code", "own_code", "_beyond_play"),
            "metrics": ("launch_check", "_responds", "_late_sample", "ERROR_TEXT", "LOADING_TEXT"),
            "panel": ("build_sum", "pair_pick"),
            "exclusion": ("SHELLS", "WRAPPERS", "MESSAGE_TOOLS", "_unwrap", "_xargs_command"),
            "shellparse": ("RESERVED", "REDIR_OPS", "SEPARATORS", "parse", "_match_close", "_skip_dquote", "_Parser",
                           "_is_assignment")}
CAL_DIR = EVALS_ROOT / "calibration"


PROMPT_SAMPLE = {"token": "t00000000", "segment": 2, "segments_max": 3, "commands": 45, "handin": "cursor/hand-t00000000-2a",
                 "notes": [{"segment": 1, "progress": "-", "notes": "-", "handoff": "-"}]}


def setup_config(parts=FULL):
    """Identity of the agent-play set-up with `parts` parts per playthrough (FULL
    or ONE_PART). A calibration result belongs to one id: any change to the
    models, reasoning, budgets, bar, driver, the players' instructions or the
    rules that run a playthrough (PROTOCOL: load check, replacements,
    exclusion, when a part follows, which score counts) makes a new set-up that
    needs its own held-out test. The instructions are hashed as a rendered
    prompt, so text the prompt takes from other modules (the sealing rule)
    counts too."""
    import inspect
    import sys

    from . import exclusion, metrics, panel_cmd, shellparse
    from .playkit import segment_prompt

    if parts not in (FULL, ONE_PART):
        raise ValueError(f"a playthrough has {FULL} parts or {ONE_PART}, not {parts}")
    root = EVALS_ROOT / "harness"
    driver = {name: sha256_bytes((root / name).read_bytes())[:16] for name in DRIVER_FILES}
    prompt = sha256_bytes(segment_prompt(PROMPT_SAMPLE).encode())[:16]
    mods = {"panel_cmd": panel_cmd, "metrics": metrics, "panel": sys.modules[__name__], "exclusion": exclusion,
            "shellparse": shellparse}
    src = []
    for mod, names in PROTOCOL.items():
        for name in names:
            v = getattr(mods[mod], name)
            if callable(v):
                src.append(inspect.getsource(v))
            else:
                src.append(repr(sorted(v) if isinstance(v, (set, frozenset)) else getattr(v, "pattern", v)))
    protocol = sha256_bytes("\n".join(src).encode())[:16]
    cfg = {"players": dict(PLAYER_MODELS), "reasoning": REASONING, "bar": PICK_BAR, "segments": dict(SEGMENTS, max_segments=parts),
           "driver": driver, "prompt": prompt, "protocol": protocol}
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

def agreement_points(results, truth, pairs):
    """1 for each pair whose higher sum is the game people preferred, 0.5 for equal
    sums or a missing score, 0 otherwise."""
    pts = 0.0
    for p in pairs:
        lean = (results.get(p) or {}).get("lean")
        pts += 1.0 if lean == truth[p]["preferred"] else (0.0 if lean in ("a", "b") else 0.5)
    return pts


def sequential(results, truth, looks):
    """The held-out test's sequential rule for one set-up. Its decisive pairs are
    taken in play order (each result's slot); a look at n pairs is taken once
    the first n are complete (every play in), and the first look whose pass or
    fail bound the agreement points reach decides. Until then: continue."""
    order = sorted((p for p in results if truth.get(p, {}).get("kind") == "decisive"), key=lambda p: results[p].get("slot") or 0)
    done = 0
    while done < len(order) and results[order[done]].get("complete", not results[order[done]].get("missing", True)):
        done += 1
    for lk in looks:
        n = lk["pairs"]
        if done < n:
            return {"decision": "continue", "look": None, "complete": done, "next_look": n, "order": order}
        pts = agreement_points(results, truth, order[:n])
        if pts >= lk["pass_at"] or pts <= lk["fail_at"]:
            return {"decision": "pass" if pts >= lk["pass_at"] else "fail", "look": n, "points": pts, "complete": done, "order": order}
    return {"decision": "continue", "look": None, "complete": done, "next_look": None, "order": order}


def score_heldout(results, truth, criteria):
    """results: pair -> pair_pick() with "slot" (play order) and "complete";
    truth: pair -> {"preferred": a|b, "kind": decisive|close, optionally
    "original": a|b, the game people rated more original}; criteria: the
    looks of calibration/heldout-v1.yaml. The sequential rule decides; the
    measures over the pairs the deciding look took (all complete ones until
    then) are reported, as are the pairs whose sums differ by PICK_BAR or more
    and the players' originality."""
    seq = sequential(results, truth, criteria["looks"])
    order = seq.pop("order")
    dec = order[:seq["look"]] if seq["look"] else order[:seq["complete"]]
    close = [p for p, t in truth.items() if t["kind"] == "close" and p in results]
    counted = counted_right = 0
    for p in dec:
        r = results.get(p) or {}
        if r.get("pick") in ("a", "b"):
            counted += 1
            counted_right += int(r["pick"] == truth[p]["preferred"])
    n, right = len(dec), agreement_points(results, truth, dec)
    unmarked = [p for p in dec if not any((results.get(p) or {}).get("load_marks", {}).values())]
    orig = [(t["original"], (results.get(p) or {}).get("original_lean")) for p, t in truth.items()
            if t.get("original") in ("a", "b") and p in results]
    return {**seq, "passed": seq["decision"] == "pass", "decisive": n, "agreement": right / n if n else None,
            "marked_pairs": n - len(unmarked), "decisive_unmarked": len(unmarked),
            "agreement_unmarked": agreement_points(results, truth, unmarked) / len(unmarked) if unmarked else None,
            "agreement_lower90": wilson(right, n, 0.90)[0] if n else None, "counted": counted, "counted_right": counted_right,
            "counted_share": counted / n if n else None, "counted_accuracy": counted_right / counted if counted else None,
            "close": len(close), "close_fired": sum(1 for p in close if (results.get(p) or {}).get("pick") in ("a", "b")),
            "originality_pairs": len(orig),
            "originality_agreement": (sum(1.0 if got == want else 0.5 if got not in ("a", "b") else 0.0 for want, got in orig) / len(orig)
                                      if orig else None),
            "missing": sorted(p for p in dec + close if (results.get(p) or {}).get("missing", True))}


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
                "why": f"the held-out test was not passed ({res.get('decision')} at {res.get('look')} decisive pairs, agreement {res.get('agreement')})"}
    if ran is not None:
        models = sorted(set(ran.get("models", [])))
        if models and models != sorted(PLAYER_MODELS.values()):
            return {"counted": False, "config": cfg["id"], "score": res, "why": f"the players ran as {models}, not {sorted(PLAYER_MODELS.values())}"}
        majors = sorted({str(c).split(".")[0] for c in ran.get("chrome", []) if c})
        if majors and res.get("chrome_major") and majors != [str(res["chrome_major"])]:
            return {"counted": False, "config": cfg["id"], "score": res, "why": f"Chrome {majors} differs from the calibrated {res['chrome_major']}"}
    return {"counted": True, "config": cfg["id"], "score": res}


# ---------- a skill's comparison ----------

def sign_flip(diffs):
    """Exact one-sided p-values of a sign-flip test on integer differences: the
    share of all 2^n sign patterns whose sum is at least (up) or at most (down)
    the observed sum."""
    obs = sum(diffs)
    dist = {0: 1}
    for d in diffs:
        a = abs(int(d))
        nxt = {}
        for s, c in dist.items():
            nxt[s + a] = nxt.get(s + a, 0) + c
            nxt[s - a] = nxt.get(s - a, 0) + c
        dist = nxt
    total = 2 ** len(diffs)
    return (sum(c for s, c in dist.items() if s >= obs) / total, sum(c for s, c in dist.items() if s <= obs) / total)


def preference(pairs, calibration, parts=FULL):
    """pairs: [pair_pick() with the skill's build as "a"]. An exact sign-flip test
    on the summed-score differences (skill minus other) of every pair with all
    six scores: the one-sided p that the players prefer the skill's builds,
    and that they prefer the others. Pairs whose sums differ by PICK_BAR or
    more are reported, not counted."""
    diffs = [p["sum_a"] - p["sum_b"] for p in pairs if p.get("sum_a") is not None and p.get("sum_b") is not None]
    up, down = sign_flip(diffs) if diffs else (None, None)
    apart = [d for d in diffs if abs(d) >= PICK_BAR]
    return {"pairs": len(pairs), "scored_pairs": len(diffs), "sum_difference": sum(diffs),
            "mean_difference": sum(diffs) / len(diffs) if diffs else None, "p_prefers_skill": up, "p_prefers_other": down,
            "apart_by_bar": len(apart), "apart_for_skill": sum(1 for d in apart if d > 0),
            "apart_against_skill": sum(1 for d in apart if d < 0), "parts": parts,
            "calibration": calibration, "counted": bool(calibration and calibration.get("counted"))}


def _difference(pref, p):
    return (f"summed scores {pref.get('sum_difference', 0):+d} over {pref.get('scored_pairs', 0)} pairs, "
            f"sign-flip p = {p:.3g}" if p is not None else "no pair has all six scores")


def stage2_reasons(kind, pref):
    """The agent-player clause for one skill. kind: "fix" or "taste" (prediction.yaml).
    A fix skill is blocked when calibrated players significantly prefer the
    builds without it. A taste skill ships only when calibrated players, on the
    full set-up, significantly prefer the builds with it; before calibration it
    can't ship."""
    if kind not in ("fix", "taste"):
        return [f"prediction.yaml must say kind: fix or taste (got {kind!r})"]
    counted = bool(pref and pref.get("counted"))
    if kind == "fix":
        if counted and pref.get("p_prefers_other") is not None and pref["p_prefers_other"] < 0.05:
            return [f"calibrated agent players significantly prefer the builds without the skill ({_difference(pref, pref['p_prefers_other'])})"]
        return []
    if not counted:
        why = (pref or {}).get("calibration", {}).get("why", "agent players were not run") if pref else "agent players were not run"
        return [f"a taste skill needs calibrated agent players to prefer its builds, and they don't count yet: {why}"]
    if pref.get("parts", FULL) != FULL:
        return ["a taste skill needs the full agent-play set-up; this run played one part per player"]
    if pref.get("p_prefers_skill") is None or pref["p_prefers_skill"] >= 0.05:
        return [f"calibrated agent players do not significantly prefer the builds with the skill ({_difference(pref, pref.get('p_prefers_skill'))})"]
    return []


def verdict_parts(kind):
    """Parts per playthrough for a skill's agent play. A fix skill's players play
    one part once the one-part set-up has passed the held-out test, and also
    while no set-up has passed, since nothing they find can count yet. A fix
    skill otherwise, and a taste skill always, gets the full depth."""
    if kind == "fix" and (calibration_status(setup_config(ONE_PART)).get("counted")
                          or not calibration_status(setup_config(FULL)).get("counted")):
        return ONE_PART
    return FULL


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
