"""How agent players decide between two builds (ship rule, agent_players).

Three players, one per model family, each play both builds of a pair blind in
one session on the frozen-clock driver (harness/players.py, harness/playkit.py),
45 commands each, in an order the harness sets. Then each says how players
would rate each game overall, from 1 to 5, and which game players would rate
higher overall, by a little or by a lot. A pair's result is the three
preferences summed toward one game (1 for a little, 2 for a lot); the score sums
are reported beside it. Asked after the pick, which game is more original is
reported, never counted. There is no judging panel.

A set-up's answers count only once it has passed the held-out test of
calibration/heldout-v1.yaml. A skill's verdict then takes an exact sign-flip
test on the summed preferences of all its pairs: a fix skill is blocked when
the players prefer the builds without it, and a taste skill ships only when
they prefer the builds with it.

The single-build set-ups stay as a tested fallback: three players play each
build on its own and score it, over up to three parts by fresh agents that
resume by replay (full), or one part (one-part); a build's score is the sum.
"""

import json

from .stats import wilson
from .util import EVALS_ROOT, read_json, sha256_bytes, write_json

FAMILIES = ("anthropic", "google", "xai")
PLAYER_MODELS = {"anthropic": "claude-sonnet-5-6", "google": "gemini-4-neon", "xai": "grok-4.7"}
REASONING = "medium"
# A session holds two games in one agent's context: grok-4.7 needs its 500k window.
CONTEXT = {"anthropic": "300k", "google": "300k", "xai": "500k"}
MODEL_OPTIONS = {f: {"reasoning_effort": REASONING, "context": CONTEXT[f]} for f in FAMILIES}
PICK_BAR = 2
SEGMENTS = {"max_segments": 3, "commands_per_segment": 45, "command_cap_ms": 3000, "game_ms_max": 480000}
FULL, ONE_PART = SEGMENTS["max_segments"], 1
SESSION = "session"
SESSION_BUDGET = {"games": 2, "commands_per_game": 45, "command_cap_ms": 3000}
BY = {"little": 1, "lot": 2}
DRIVER_FILES = ("players.py", "stepper.py", "playkit.py", "player_probe.js", "webexport.py")
PROTOCOL = {"panel_cmd": ("MAX_ATTEMPTS", "LOAD_PROBE_MS", "RECHECK_LOAD_MS", "GAME_ACCESS", "PLAY_PY", "load_check", "_launch",
                          "session_config", "collect", "game_access", "check", "_advance", "final_score", "part_score",
                          "_never_started", "recheck", "OWN_CODE", "INTERPRETERS", "SHELL_LOGIC", "PROGRAM_FILE",
                          "WRITE_PATH_KEYS", "WRITE_BODY_KEYS", "_Words", "_python_runs", "_program_file", "_wrote",
                          "_run_file", "_shell_run", "_tests_output", "_shell_code", "own_code", "_beyond_play",
                          "COMPACTED", "compacted", "TEXT_FILES", "_scan", "_first", "_new_pair_sessions", "_pack_build",
                          "pair_session_config", "publish_session", "_mine", "_session_answers", "_answers_due",
                          "_collect_session", "_end_session_played", "_session_answer", "_said_never_started",
                          "_session_results"),
            "metrics": ("launch_check", "_responds", "_late_sample", "ERROR_TEXT", "LOADING_TEXT"),
            "panel": ("build_sum", "pair_pick", "pair_preference", "BY"),
            "exclusion": ("SHELLS", "WRAPPERS", "MESSAGE_TOOLS", "_unwrap", "_xargs_command"),
            "shellparse": ("RESERVED", "REDIR_OPS", "SEPARATORS", "parse", "_match_close", "_skip_dquote", "_Parser",
                           "_is_assignment")}
CAL_DIR = EVALS_ROOT / "calibration"


PROMPT_SAMPLE = {"token": "t00000000", "segment": 2, "segments_max": 3, "commands": 45, "handin": "cursor/hand-t00000000-2a",
                 "notes": [{"segment": 1, "progress": "-", "notes": "-", "handoff": "-"}]}
SESSION_PROMPT_SAMPLE = {"token": "t00000000", "commands": 45, "handin": "cursor/hand-t00000000-1a"}


def setup_config(parts=SESSION):
    """Identity of an agent-play set-up: SESSION, both builds of a pair in one
    session, or a single-build one with FULL or ONE_PART parts per
    playthrough. A calibration result belongs to one id: any change to the
    models and their options, budgets, bar, driver, the players' instructions
    or the rules that run a session (PROTOCOL: load check, order, slots,
    replacements, exclusion, which answer counts) makes a new set-up that needs
    its own held-out test. The instructions are hashed as a rendered prompt, so
    text the prompt takes from other modules (the sealing rule) counts too."""
    import inspect
    import sys

    from . import exclusion, metrics, panel_cmd, shellparse
    from .playkit import segment_prompt, session_prompt

    if parts not in (SESSION, FULL, ONE_PART):
        raise ValueError(f"a set-up is {SESSION!r}, or a playthrough of {FULL} parts or {ONE_PART}, not {parts!r}")
    root = EVALS_ROOT / "harness"
    driver = {name: sha256_bytes((root / name).read_bytes())[:16] for name in DRIVER_FILES}
    if parts == SESSION:
        prompt = sha256_bytes(session_prompt(SESSION_PROMPT_SAMPLE).encode())[:16]
        play = {"session": dict(SESSION_BUDGET)}
    else:
        prompt = sha256_bytes(segment_prompt(PROMPT_SAMPLE).encode())[:16]
        play = {"bar": PICK_BAR, "segments": dict(SEGMENTS, max_segments=parts)}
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
    cfg = {"players": dict(PLAYER_MODELS), "reasoning": REASONING, "context": dict(CONTEXT), **play,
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


def pair_preference(prefs, scores=None):
    """A pair from sessions. prefs: family -> its preference toward build a, 1 or
    2 when its player said players would rate a higher by a little or a lot, -1
    or -2 for b, None without an answer. The result is their sum: "lean" a or b,
    "tie" when it is 0, None while a family has none. scores: family -> {"a",
    "b"} 1..5, summed beside it."""
    missing = any(prefs.get(f) not in (-2, -1, 1, 2) for f in FAMILIES)
    total = None if missing else sum(prefs[f] for f in FAMILIES)
    sa, sb = (build_sum({f: ((scores or {}).get(f) or {}).get(side) for f in FAMILIES}) for side in ("a", "b"))
    side = lambda v: "a" if v > 0 else "b" if v < 0 else "tie"  # noqa: E731
    return {"preference": total, "lean": None if missing else side(total), "missing": missing, "sum_a": sa, "sum_b": sb,
            "score_lean": None if sa is None or sb is None else side(sa - sb),
            "lots": sum(1 for f in FAMILIES if abs(prefs.get(f) or 0) == 2)}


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
    if any("preference" in (r or {}) for r in results.values()):
        return _score_sessions(results, truth, seq, dec, close)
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


def _toward(r, side):
    v = (r or {}).get("preference")
    return None if v is None else (v if side == "a" else -v)


def _score_sessions(results, truth, seq, dec, close):
    """The held-out measures of a session set-up: agreement decides; reported
    beside it are the graded mean of the summed preferences toward people's
    choice, ties, how often each family says "a lot" and how often close pairs
    get it from two or more, how much playing first moves the pick, the
    contradictions asked again, the score sums' agreement and originality."""
    n, right = len(dec), agreement_points(results, truth, dec)
    graded = [v for v in (_toward(results.get(p), truth[p]["preferred"]) for p in dec) if v is not None]
    unmarked = [p for p in dec if not any((results.get(p) or {}).get("load_marks", {}).values())]
    sessions = [(f, d) for p in dec + close for f, d in ((results.get(p) or {}).get("families") or {}).items() if d and d.get("pref")]
    lots = {f: {"lot": sum(1 for g, d in sessions if g == f and abs(d["pref"]) == 2), "of": sum(1 for g, _ in sessions if g == f)}
            for f in FAMILIES}
    score_points = sum(1.0 if (results.get(p) or {}).get("score_lean") == truth[p]["preferred"] else
                       0.0 if (results.get(p) or {}).get("score_lean") in ("a", "b") else 0.5 for p in dec)
    orig = [(t["original"], (results.get(p) or {}).get("original_lean")) for p, t in truth.items()
            if t.get("original") in ("a", "b") and p in results]
    asked = [d["contradiction"] for _, d in sessions if d.get("contradiction")]
    return {**seq, "passed": seq["decision"] == "pass", "decisive": n, "agreement": right / n if n else None,
            "agreement_lower90": wilson(right, n, 0.90)[0] if n else None,
            "graded_mean": round(sum(graded) / len(graded), 3) if graded else None,
            "ties": sum(1 for p in dec if (results.get(p) or {}).get("lean") == "tie"),
            "marked_pairs": n - len(unmarked), "decisive_unmarked": len(unmarked),
            "agreement_unmarked": agreement_points(results, truth, unmarked) / len(unmarked) if unmarked else None,
            "a_lot": lots, "close": len(close),
            "close_a_lot_from_two": sum(1 for p in close if (results.get(p) or {}).get("lots", 0) >= 2),
            "picked_first": {"sessions": len(sessions), "first": sum(1 for _, d in sessions if d.get("picked_first"))},
            "contradictions": {"asked": len(asked), "changed": sum(1 for c in asked if c.get("changed"))},
            "score_sums_agreement": score_points / n if n else None,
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


def session_preference(pairs, calibration):
    """pairs: [pair_preference() with the skill's build as "a"]. An exact sign-flip
    test on each pair's summed preference toward the skill's build: the
    one-sided p that the players prefer the skill's builds, and that they
    prefer the others. A pair whose preferences cancel to 0 adds nothing; the
    score sums are reported beside the test."""
    prefs = [p["preference"] for p in pairs if p.get("preference") is not None]
    up, down = sign_flip(prefs) if prefs else (None, None)
    diffs = [p["sum_a"] - p["sum_b"] for p in pairs if p.get("sum_a") is not None and p.get("sum_b") is not None]
    return {"pairs": len(pairs), "scored_pairs": len(prefs), "setup_kind": SESSION, "preference_sum": sum(prefs),
            "for_skill": sum(1 for v in prefs if v > 0), "against_skill": sum(1 for v in prefs if v < 0),
            "tied_pairs": sum(1 for v in prefs if v == 0), "p_prefers_skill": up, "p_prefers_other": down,
            "score_sum_difference": sum(diffs), "calibration": calibration,
            "counted": bool(calibration and calibration.get("counted"))}


def _difference(pref, p):
    if pref.get("setup_kind") == SESSION:
        return (f"summed preferences {pref.get('preference_sum', 0):+d} over {pref.get('scored_pairs', 0)} pairs, "
                f"sign-flip p = {p:.3g}" if p is not None else "no pair has all three players' answers")
    return (f"summed scores {pref.get('sum_difference', 0):+d} over {pref.get('scored_pairs', 0)} pairs, "
            f"sign-flip p = {p:.3g}" if p is not None else "no pair has all six scores")


def stage2_reasons(kind, pref):
    """The agent-player clause for one skill. kind: "fix" or "taste" (prediction.yaml).
    A fix skill is blocked when calibrated players significantly prefer the
    builds without it. A taste skill ships only when calibrated players, on the
    session set-up (or the single-build full one), significantly prefer the
    builds with it; before calibration it can't ship."""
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
    if pref.get("setup_kind") != SESSION and pref.get("parts", FULL) != FULL:
        return ["a taste skill needs the session agent-play set-up; this run played one part per player"]
    if pref.get("p_prefers_skill") is None or pref["p_prefers_skill"] >= 0.05:
        return [f"calibrated agent players do not significantly prefer the builds with the skill ({_difference(pref, pref.get('p_prefers_skill'))})"]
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
