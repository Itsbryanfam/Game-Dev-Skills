"""The panel: picks between two builds from what happened when agents played them.

Inputs are play records, not looks: deaths, stalls, confusion, give-ups,
ratings and the players' own words, with a few screenshots as support. Every
comparison gets the same instructions and the same description of both games
(source canon C23). Each pair is judged in both orders, in separate sessions,
by models from families other than the players'.

The panel's picks count toward a verdict only once it has a calibration score:
how often it picks the game people preferred, on games people already rated
(`calibration_status`). Until then verdicts print the panel as "not counted".
"""

import json
import random
import shutil
from pathlib import Path

from .judge import model_family, normalize
from .players import summarize_record
from .stats import wilson
from .util import EVALS_ROOT, opaque_id, read_json, read_jsonl, sha256_bytes, write_json

QUESTIONS = {
    "prefer": "Which game would players rather keep playing?",
    "failures": "In which game did players run into fewer problems that were the game's fault (unfair deaths, controls that did not respond, not knowing what to do, bugs)?",
}

INSTRUCTIONS = """# Picking between two games from how agents played them

Each item is two small games, Game A and Game B, made from the same request (the brief shown with the item). The same set of agent players played each game blind, with real key presses, on a clock that paused while they thought. Each record says what happened: when they died or were hit, where they stalled, when they were confused, whether they gave up, how they rated the game and what they said. A few screenshots from each session are attached as support. Do not pick from the screenshots alone; pick from what happened during play.

For each item answer with A, B or same:

{questions}

Answer "same" only when the records give no reason to prefer either. Judge each item on its own.
"""


def instructions():
    q = "\n".join(f"{i + 1}. {k}: {v}" for i, (k, v) in enumerate(QUESTIONS.items()))
    return INSTRUCTIONS.format(questions=q)


def panel_config(models, players):
    """Identity of a panel set-up; a calibration score belongs to one config."""
    cfg = {"models": sorted(models), "players": sorted(players), "instructions": sha256_bytes(instructions().encode())[:12]}
    cfg["id"] = sha256_bytes(json.dumps(cfg, sort_keys=True).encode())[:12]
    return cfg


def check_panel_families(panel_models, player_models, builder_model=None):
    pf = {model_family(m) for m in panel_models}
    lf = {model_family(m) for m in player_models}
    if pf & lf:
        raise SystemExit(f"panel families {sorted(pf)} overlap player families {sorted(lf)}")
    warn = []
    if builder_model and model_family(builder_model) in pf:
        warn.append(f"panel includes the builder's family ({model_family(builder_model)}); both games of a pair share it")
    return warn


def keyframes(record_dir, rec, n=3):
    steps = read_jsonl(Path(record_dir) / "steps.jsonl")
    shots = [s["shot"] for s in steps if s.get("shot")]
    pick = []
    if shots:
        pick.append(shots[min(2, len(shots) - 1)])
    if rec.get("deaths") and rec["deaths"][0].get("shot"):
        pick.append(rec["deaths"][0]["shot"])
    if shots:
        pick.append(shots[-1])
    seen = []
    for p in pick:
        if p and p not in seen and Path(p).exists():
            seen.append(p)
    return seen[:n]


def build_text(record_dirs):
    """Records of one build, in a fixed player order."""
    parts, frames = [], []
    for i, d in enumerate(record_dirs):
        rec = read_json(Path(d) / "record.json")
        steps = read_jsonl(Path(d) / "steps.jsonl")
        parts.append(summarize_record(rec, steps, label=f"Player {i + 1}"))
        frames += keyframes(d, rec)
    return "\n\n".join(parts), frames


def prepare(items, out_dir, sessions_root, panel_models, seed=0):
    """items: [{"id", "brief": Brief, "x_records": [dirs], "y_records": [dirs]}].
    One session per (model, order half); the key stays in out_dir."""
    out_dir = Path(out_dir)
    sroot = Path(sessions_root)
    if sroot.exists():
        shutil.rmtree(sroot)
    rng = random.Random(f"panel|{seed}")
    key = {}
    for model in panel_models:
        for order in ("xy", "yx"):
            sid = f"{model_family(model)}-{order}-{opaque_id(4)}"
            sdir = sroot / sid
            (sdir / "images").mkdir(parents=True, exist_ok=True)
            public = []
            order_items = list(items)
            rng.shuffle(order_items)
            for it in order_items:
                iid = opaque_id(8)
                xt, xf = build_text(it["x_records"])
                yt, yf = build_text(it["y_records"])
                a_text, a_frames, b_text, b_frames = (xt, xf, yt, yf) if order == "xy" else (yt, yf, xt, xf)
                imgs = {}
                for tag, frames in (("A", a_frames), ("B", b_frames)):
                    imgs[tag] = []
                    for k, f in enumerate(frames):
                        dst = sdir / "images" / f"{iid}-{tag}{k + 1}.jpg"
                        shutil.copyfile(f, dst)
                        imgs[tag].append(str(dst))
                public.append({"item": iid, "brief": it["brief"].text, "controls": it["brief"].controls,
                               "game_a": {"records": a_text, "screenshots": imgs["A"]},
                               "game_b": {"records": b_text, "screenshots": imgs["B"]}})
                key[iid] = {"instance": it["id"], "order": order, "model": model, "session": sid}
            write_json(sdir / "items.json", public)
            (sdir / "INSTRUCTIONS.md").write_text(
                instructions()
                + f"\n## How to work\n\nRead `{sdir / 'items.json'}`. For each item read both games' records, open their screenshots, "
                + f"and write all answers to `{sdir / 'verdicts.json'}` as a JSON list:\n\n"
                + '[{"item": "<id>", "prefer": "A|B|same", "failures": "A|B|same", "reason": "..."}]\n'
            )
    write_json(out_dir / "panel-key.json", key)
    write_json(out_dir / "panel-sessions.json", {"root": str(sroot), "models": list(panel_models)})
    return sorted(str(p) for p in sroot.iterdir())


def collect(out_dir):
    out_dir = Path(out_dir)
    key = read_json(out_dir / "panel-key.json")
    root = Path(read_json(out_dir / "panel-sessions.json")["root"])
    rows, missing = [], []
    for sdir in sorted(root.iterdir()):
        vp = sdir / "verdicts.json"
        if not vp.exists():
            missing.append(sdir.name)
            continue
        for v in read_json(vp):
            k = key.get(v.get("item"))
            if k:
                rows.append({**k, **{q: normalize(v.get(q)) for q in QUESTIONS}, "reason": v.get("reason", "")})
    write_json(out_dir / "panel-verdicts.json", rows)
    return rows, missing


def x_scores(rows, question):
    """Per instance: share of panel judgments (both orders, all models) that favour x."""
    by = {}
    for r in rows:
        v = r[question]
        s = 0.5 if v == "same" else (1.0 if (v == "A") == (r["order"] == "xy") else 0.0)
        by.setdefault(r["instance"], []).append(s)
    return {k: sum(v) / len(v) for k, v in by.items()}


# ---------- calibration ----------

CAL_DIR = EVALS_ROOT / "calibration"
MIN_PAIRS = 40
MIN_AGREEMENT = 0.70
MIN_LOWER = 0.60


def score_calibration(picks, human, cfg):
    """picks: instance -> panel score for 'a' in [0,1]; human: instance -> 'a'|'b'.
    Ties (0.5) count as half right."""
    common = [k for k in human if k in picks]
    if not common:
        return {"n": 0}
    right = sum(1.0 if (picks[k] > 0.5) == (human[k] == "a") else (0.5 if picks[k] == 0.5 else 0.0) for k in common)
    lo, hi = wilson(round(right), len(common))
    res = {"config": cfg, "n": len(common), "agreement": right / len(common), "lo": lo, "hi": hi}
    res["earned_vote"] = res["n"] >= MIN_PAIRS and res["agreement"] >= MIN_AGREEMENT and lo >= MIN_LOWER
    write_json(CAL_DIR / f"panel-{cfg['id']}.json", res)
    return res


def calibration_status(cfg, ran_models=None):
    """ran_models: the exact model ids the panel agents ran as (from their run
    records). A score belongs to exact ids: a "-fast" variant is another set-up."""
    if ran_models is not None and sorted(set(ran_models)) != sorted(set(cfg["models"])):
        return {"counted": False, "config": cfg["id"],
                "why": f"the panel ran as {sorted(set(ran_models))} but the set-up is {cfg['models']}"}
    p = CAL_DIR / f"panel-{cfg['id']}.json"
    if not p.exists():
        return {"counted": False, "why": "no calibration score yet for this panel set-up", "config": cfg["id"]}
    res = read_json(p)
    if not res.get("earned_vote"):
        return {"counted": False, "why": f"calibration too weak: {res['agreement']:.2f} agreement on {res['n']} pairs (needs {MIN_AGREEMENT} on {MIN_PAIRS}, lower bound {MIN_LOWER})",
                "score": res, "config": cfg["id"]}
    return {"counted": True, "score": res, "config": cfg["id"]}
