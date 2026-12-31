"""House-rule's target check: does a game have a rule of its own that its
levels introduce and develop? Labelled blind from recorded play of its first
levels (checks/own-rule).

The check is written from the failure in house-rule's prediction, not from the
skill's text (checks/own-rule/REVIEW.md). A build's recording is one agent-play
playthrough by a player told to see as much of the game as it can, replayed on
the frozen clock into frames (checks/own-rule/RECORDING.md). A labeller sees a
game's genre and pages of its frames, captioned only with a frame number, the
game time, the input being played and a mark where the screen changes a lot.
Games from other sources, recorded and paged the same way, join the blind
labels that validate the check (checks/own-rule/VALIDATION.md), so the way a
game was recorded doesn't tell a labeller where it came from.

The answer decides the failure (metric no_own_rule): "no own rule" when the
labeller sees no rule of the game's own, or sees one that no level introduces
or no later level develops; "own rule" when it names the rule, the frames where
the rule changed what the player did, and the levels that introduce and develop
it, seen in play or in the game's own list of levels. A build whose recording
ends before introduce or develop can be judged is unmeasured, which counts as
failing (ship rule v4) and is guarded per arm.
"""

import random
import secrets
import shutil
import tempfile
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from . import media
from .util import EVALS_ROOT, read_json, read_yaml, sha256_file, write_json

CHECK_DIR = EVALS_ROOT / "checks" / "own-rule"
METRIC = "no_own_rule"
NO, YES = "no own rule", "own rule"
ANSWERS = (NO, YES)
BEATS = ("introduce", "develop", "turn", "mastery")
DECIDING = ("introduce", "develop")
FOUND = ("play", "level list")
SEEN = FOUND + ("none", "not seen")
ARM_BUILDS = 12            # builds of every arm the references label at verdict time (ship rule target_check.arm_builds)

EVERY_MS = 500             # a recording keeps a frame every half second of game time, and one at each command's end
MAX_FRAMES = 72            # frames a labeller sees per game
NEW_SCREEN = 20.0          # mean grey-level difference (0-255) of 32x18 thumbnails that marks a new screen
FRAME_W, FRAME_H, CAPTION_H, COLS, ROWS = 640, 360, 28, 2, 3


# ---------- recordings ----------

def write_recording(frames, out_dir, info=None):
    """frames: [(t_ms, image path, input)], as agent play's replay returns them
    (harness/players.py, replay(..., every_ms=...)). Copies the images into
    out_dir and lists them in frames.json in time order; of two frames at the
    same time, the later one in the list is kept."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    by_t = {}
    for t, path, raw in frames:
        by_t[round(float(t), 1)] = (path, raw or "")
    listed = []
    for i, t in enumerate(sorted(by_t), 1):
        path, raw = by_t[t]
        name = f"{i:05d}{Path(path).suffix or '.jpg'}"
        shutil.copyfile(path, out / name)
        listed.append({"t": t, "file": name, "input": raw})
    write_json(out / "frames.json", {"frames": listed, **(info or {})})
    return listed


def read_recording(rec_dir):
    rec = Path(rec_dir)
    if not (rec / "frames.json").exists():
        return []
    return [{**f, "path": str(rec / f["file"])} for f in read_json(rec / "frames.json")["frames"]]


def record_playthrough(play, seed, viewport, takeover_ms, commands, out_dir, every_ms=EVERY_MS, replay=None, parts=None):
    """Replays one playthrough on agent play's driver, with its clock, seed and
    commands, into a recording. replay defaults to agent play's own
    (harness/players.py from the agent-play branch). With parts (playthroughs),
    the recording must end on its last part's final screen as the player saw
    it; if it doesn't, that part is left out and the rest replayed again. With
    no part left there is no recording, and None is returned."""
    if replay is None:
        from .players import replay
    from .players import SIG_TOLERANCE, sig_diff

    parts = list(parts or [])
    while True:
        with tempfile.TemporaryDirectory() as tmp:
            rp = replay(play, seed, viewport, takeover_ms, commands, tmp, every_ms=every_ms)
            want = parts[-1].get("final_sig") if parts else None
            diff = sig_diff(rp["sigs"][-1], want) if want and rp.get("sigs") else None
            if diff is None or diff <= SIG_TOLERANCE:
                return write_recording(rp["frames"], out_dir, {
                    "game_ms": rp.get("game_ms"), "errors": (rp.get("errors") or [])[:5],
                    "parts": [p["k"] for p in parts], "final_diff": None if diff is None else round(diff, 2)})
        parts.pop()
        if not parts:
            return None
        commands = commands[:parts[-1]["commands"]]


def playthroughs(state, family=None):
    """The finished playthroughs of an agent-play run (harness/panel_cmd.py's
    state.json), one per build: the commands of every part that stands and
    wasn't void, as panel_cmd.record replays them, up to the last part that
    replays. A part whose replay agent play found ending on a different screen
    from its player's is left out with every part after it, so a labeller
    never sees play that didn't happen; a build with no part left has no
    playthrough. parts lists each part kept, with the number of commands up to
    its end and its player's final screen, for record_playthrough to check."""
    out = {}
    for s in state["sessions"].values():
        if s.get("status") != "done" or (family and s.get("family") != family):
            continue
        cmds, parts = [], []
        for seg in s["segments"]:
            a = next((a for a in seg["attempts"] if a.get("status") == "stands"), None)
            if not a or (seg.get("result") or {}).get("void"):
                continue
            if (a.get("replay_check") or {}).get("matched") is False:
                break
            cmds += [c["raw"] for c in a.get("commands_log", [])]
            parts.append({"k": seg["k"], "commands": len(cmds), "final_sig": a.get("final_sig")})
        if not cmds:
            continue
        if s["build"] in out:
            raise ValueError(f"build {s['build']} has more than one playthrough; name the family to record")
        b = state["builds"][s["build"]]
        out[s["build"]] = {"ref": b.get("ref") or {}, "play": b["play"], "seed": b["seed"], "viewport": b["viewport"],
                           "takeover_ms": s.get("takeover_ms"), "commands": cmds, "parts": parts}
    return out


def recordings_from_run(run_dir, out_dir, family=None, every_ms=EVERY_MS, replay=None, names=None, only=None):
    """A recording of every finished playthrough of a recording run (or of
    the build ids in only), under out_dir/<name>: names[build id] when given
    (recordplay.record passes the ids the run was planned with), else the
    played folder's own name (an experiment's job id), else the run's build
    id. A recording already under that name is replaced. A playthrough whose
    first part doesn't replay as its player saw it gets none, and is listed in
    out_dir/dropped.json."""
    made, dropped_path = {}, Path(out_dir) / "dropped.json"
    dropped = read_json(dropped_path) if dropped_path.exists() else {}
    for bid, p in playthroughs(read_json(Path(run_dir) / "state.json"), family).items():
        if only is not None and bid not in only:
            continue
        name = (names or {}).get(bid) or (Path(p["ref"]["path"]).name if p["ref"].get("path") else bid)
        shutil.rmtree(Path(out_dir) / name, ignore_errors=True)
        dropped.pop(name, None)
        if record_playthrough(p["play"], p["seed"], p["viewport"], p["takeover_ms"], p["commands"], Path(out_dir) / name,
                              every_ms, replay, parts=p["parts"]) is None:
            dropped[name] = "no part of the playthrough replays to its player's final screen"
            continue
        made[name] = str(Path(out_dir) / name)
    if dropped:
        write_json(dropped_path, dropped)
    elif dropped_path.exists():
        dropped_path.unlink()
    return made


# ---------- what a labeller sees ----------

def _diff(a, b):
    return float(np.abs(a - b).mean())


def _even(idx, k):
    if k <= 0:
        return []
    if k >= len(idx):
        return list(idx)
    if k == 1:
        return [idx[0]]
    return sorted({idx[round(i * (len(idx) - 1) / (k - 1))] for i in range(k)})


def select_frames(frames, hide=(), cap=MAX_FRAMES, new_screen=NEW_SCREEN):
    """The frames a labeller sees: every frame that starts a new screen (one
    that differs a lot from the frame before it), and as many evenly spaced
    others as fit under cap. Frames in a hidden span ([t0, t1] in game ms, set
    to leave out a person's name, such as a third-party game's credits) are
    removed first, for every source alike."""
    kept = [f for f in frames if not any(a <= f["t"] <= b for a, b in hide)]
    if not kept:
        return []
    sigs = [media._small_gray(f["path"], (32, 18)) for f in kept]
    new = [True] + [_diff(sigs[i], sigs[i - 1]) >= new_screen for i in range(1, len(kept))]
    starts = [i for i, n in enumerate(new) if n]
    if len(starts) >= cap:
        pick = _even(starts, cap)
    else:
        rest = [i for i in range(len(kept)) if not new[i]]
        pick = sorted(set(starts) | set(_even(rest, cap - len(starts))))
    return [{**kept[i], "new_screen": new[i]} for i in pick]


def _font(size):
    try:
        return ImageFont.truetype("DejaVuSans-Bold.ttf", size)
    except OSError:
        return ImageFont.load_default()


def caption(n, f):
    parts = [f"f{n}", f"{f['t'] / 1000:.1f} s"]
    if f.get("new_screen"):
        parts.append("new screen")
    raw = " ".join(str(f.get("input") or "").split())
    parts.append(f"input: {raw[:44]}" if raw else "start")
    return "  ".join(parts)


def make_pages(frames, out_dir):
    """Pages of COLS x ROWS frames in order, each captioned (caption()). Returns
    the page files."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    per, font, files = COLS * ROWS, _font(16), []
    for p in range(0, len(frames), per):
        sheet = Image.new("RGB", (COLS * FRAME_W, ROWS * (FRAME_H + CAPTION_H)), (20, 20, 20))
        draw = ImageDraw.Draw(sheet)
        for k, f in enumerate(frames[p:p + per]):
            x, y = (k % COLS) * FRAME_W, (k // COLS) * (FRAME_H + CAPTION_H)
            draw.text((x + 6, y + 5), caption(p + k + 1, f), fill=(240, 240, 240), font=font)
            with Image.open(f["path"]) as im:
                im = im.convert("RGB")
                im.thumbnail((FRAME_W, FRAME_H), Image.BILINEAR)
                sheet.paste(im, (x + (FRAME_W - im.width) // 2, y + CAPTION_H + (FRAME_H - im.height) // 2))
        name = out / f"page-{p // per + 1:02d}.jpg"
        sheet.save(name, quality=85)
        files.append(name)
    return files


# ---------- label sets ----------

def genres():
    return read_yaml(CHECK_DIR / "genres.yaml")


def genre_label(key):
    return genres()["genres"][key]["label"]


def genre_lists(keys):
    g = genres()["genres"]
    return "\n".join(f"- **{g[k]['label']}:** {g[k]['standard']}" for k in keys)


def design_questions(keys):
    """The design sheet's questions for the genres among keys that have them
    (checks/own-rule/dimensions.yaml), or "" when none does."""
    dims = read_yaml(CHECK_DIR / "dimensions.yaml")["genres"]
    blocks = []
    for k in keys:
        qs = [d for d in (dims.get(k) or {}).get("dimensions", []) if d.get("question")]
        if not qs:
            continue
        lines = [f"### {genre_label(k)}", ""]
        for d in qs:
            a = d["answer"]
            form = ("yes, no or ?" if a == "yes_no" else "a number or ?" if a == "count" else
                    ", ".join(a) + " or ?" if isinstance(a, list) else "a few words, none, or ?")
            lines.append(f"- `{d['id']}` ({form}): {d['question']}")
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)


def task_text(keys, n):
    text = (CHECK_DIR / "QUESTION.md").read_text().replace("{n}", str(n)).replace("{genres}", genre_lists(keys))
    dq = design_questions(keys)
    if dq:
        text = text.rstrip() + "\n\n" + (CHECK_DIR / "DESIGN-SHEET.md").read_text().replace("{questions}", dq)
    return text.rstrip() + "\n"


def make_label_sets(items, out_dir, key_path, seed, per_set=10, cap=MAX_FRAMES):
    """items: [{"id", "recording", "genre", "hide": [[t0, t1], ...], ...}];
    any other field (source, arm, expected, decoy) goes only into the key. The
    items are shuffled, each gets a fresh id, and they go per_set at a time
    into set-<k>/games/<id>/ (about.txt naming the genre, and the pages), each
    set with its TASK.md. The key (fresh id -> item and set) is written to
    key_path, outside out_dir. An item with no frames gets no pages and is
    listed as unmeasured."""
    out, key_path = Path(out_dir).resolve(), Path(key_path).resolve()
    if out in key_path.parents:
        raise ValueError("the key must stay outside the label sets")
    items = list(items)
    random.Random(seed).shuffle(items)
    games, frames_of, unmeasured = {}, {}, []
    for it in items:
        frames = select_frames(read_recording(it["recording"]), it.get("hide") or (), cap) if it.get("recording") else []
        if not frames:
            unmeasured.append(it["id"])
            continue
        gid = secrets.token_hex(4)
        while gid in games:
            gid = secrets.token_hex(4)
        games[gid] = {"item": it["id"], **{k: v for k, v in it.items() if k not in ("id", "recording", "hide")},
                      "frames": len(frames)}
        frames_of[gid] = frames
    order = list(games)
    sets = {}
    for k, start in enumerate(range(0, len(order), per_set), 1):
        gids = order[start:start + per_set]
        sdir = out / f"set-{k}"
        keys = list(dict.fromkeys(games[g]["genre"] for g in gids))
        for gid in gids:
            gdir = sdir / "games" / gid
            gdir.mkdir(parents=True, exist_ok=True)
            (gdir / "about.txt").write_text(f"Genre: {genre_label(games[gid]['genre'])}\n")
            make_pages(frames_of[gid], gdir)
            games[gid]["set"] = k
        (sdir / "TASK.md").write_text(task_text(keys, len(gids)))
        sets[str(k)] = gids
    key = {"games": games, "sets": sets, "unmeasured": unmeasured, "question_sha256": sha256_file(CHECK_DIR / "QUESTION.md")}
    write_json(key_path, key)
    return key


def push_set(set_dir, branch, repo):
    """A branch that holds only one set's games and its TASK.md."""
    from .labelcheck import push_label_set

    push_label_set(set_dir, None, branch, repo, folder="games", text=(Path(set_dir) / "TASK.md").read_text())


def labeller_prompt(handin_branch):
    """The inline prompt of a sealed labeller started on a set's branch: the
    sealing rule, the task, where to hand in, and that no one answers
    questions while it runs."""
    from .sealed import NO_QUESTIONS, RULE, hand_in

    return (f"{RULE}\n\nYour checkout holds a set of small video games to label. TASK.md says what to do; follow it "
            f"exactly.\n\n{NO_QUESTIONS}\n\n{hand_in(handin_branch, 'labels.json (and design.json, when TASK.md asks for one)')}\n")


def collect_answers(handin_branch, dest, repo):
    """Copy a labeller's labels.json and design.json, verify them and delete
    its hand-in branch. Returns (labels, design); design is {} when the set
    had no game the design sheet applies to."""
    import json

    from .sealed import collect_and_delete

    files, ok = collect_and_delete(handin_branch, ["labels.json", "design.json"], dest, repo)
    if not ok or "labels.json" not in files:
        raise SystemExit(f"labels on {handin_branch} could not be verified; the branch is kept")
    read = lambda n: json.loads((Path(dest) / n).read_text()) if n in files else {}
    return read("labels.json"), read("design.json")


# ---------- answers ----------

def _text(v):
    return "" if v is None else str(v).strip()


def _beat(v):
    if not isinstance(v, dict):
        return None
    seen = _text(v.get("seen")).lower()
    return {"level": _text(v.get("level")), "seen": seen if seen in SEEN else None, "frames": _text(v.get("frames"))}


def read_entry(v):
    """One labeller's answer for one game, normalised, or None if it isn't one."""
    if not isinstance(v, dict):
        return None
    own = _text(v.get("own_rule")).lower()
    if own not in ("yes", "no"):
        return None
    e = {"own_rule": own, "rule": _text(v.get("rule")), "rule_seen_at": _text(v.get("rule_seen_at"))}
    for b in BEATS:
        e[b] = _beat(v.get(b))
    return e


def decision(v):
    """ "no own rule" (the failure), "own rule", or None when the answer can't
    decide: it is malformed, it names no rule or no frames where the rule
    changed play, or the recording ends before introduce or develop can be
    judged. A level that is "none" decides the failure even then, because the
    levels never introduce and develop the rule."""
    e = read_entry(v)
    if e is None:
        return None
    if e["own_rule"] == "no":
        return NO
    if not e["rule"] or not e["rule_seen_at"]:
        return None
    beats = [e[b] for b in DECIDING]
    if any(b is None or b["seen"] is None for b in beats):
        return None
    if any(b["seen"] == "none" for b in beats):
        return NO
    if any(b["seen"] == "not seen" or not b["level"] for b in beats):
        return None
    return YES


def failure(v):
    d = decision(v)
    return None if d is None else (1.0 if d == NO else 0.0)


def apply_labels(exp, labels, key):
    """labels: game id -> answer; key: make_label_sets' key. Writes
    labels/<job>.json for analysis (no_own_rule 1, 0 or None, and whether a
    level turns the rule and one asks for mastery), and the rule of every build
    the labeller saw one in, developed by its levels or not, to
    own-rule/rules.json for the grouping."""
    out = exp.out / "labels"
    out.mkdir(parents=True, exist_ok=True)
    by_job = {g["item"]: gid for gid, g in key["games"].items()}
    rules = {}
    for j in exp.jobs():
        gid = by_job.get(j["id"])
        v = labels.get(gid) if gid else None
        rec = {METRIC: failure(v), "_game": gid}
        e = read_entry(v)
        if e and e["own_rule"] == "yes":
            for b in ("turn", "mastery"):
                s = (e[b] or {}).get("seen")
                rec[f"own_rule_{b}"] = None if s in (None, "not seen") else (1.0 if s in FOUND else 0.0)
            if e["rule"]:
                rules[j["id"]] = e["rule"]
        write_json(out / f"{j['id']}.json", rec)
    write_json(exp.out / "own-rule" / "rules.json", rules)
    return rules


def pick_arm_builds(exp, per_arm=ARM_BUILDS, seed=0):
    """The builds the three references label at verdict time (check.yaml,
    arms_at_verdict): per_arm handed-in builds of the check's requests from
    every arm of the batch, drawn with a fixed seed, as items for
    make_label_sets."""
    req = genres()["requests"]
    rng = random.Random(seed)
    out = []
    for arm in exp.arms:
        pool = sorted(j["id"] for j in exp.jobs()
                      if j["arm"] == arm and j["brief"] in req and (exp.out / "builds" / j["id"]).exists())
        out += [{"id": jid, "arm": arm} for jid in rng.sample(pool, min(per_arm, len(pool)))]
    return out


def arm_label_record(exp, key, ref_labels, models):
    """arm-labels/no_own_rule.json, which verdict._arm_label_problems reads:
    for each build the references labelled (key: its label set's key), its
    arm, each reference's decision, and the check's decision from the
    labelling the verdict uses (labels/<job>.json)."""
    strips = {}
    for gid, g in key["games"].items():
        lab = exp.out / "labels" / f"{g['item']}.json"
        m = read_json(lab).get(METRIC) if lab.exists() else None
        s = {"item": g["item"], "arm": g["arm"], "check": None if m is None else (NO if m == 1.0 else YES)}
        for name, labels in ref_labels.items():
            s[name] = decision(labels.get(gid))
        strips[gid] = s
    rec = {"check": f"{METRIC}: arm labels at verdict time", "answers": list(ANSWERS),
           "labellers": {name: {"model": m} for name, m in models.items()}, "strips": strips}
    write_json(exp.out / "arm-labels" / f"{METRIC}.json", rec)
    return rec


# ---------- validation ----------

CLAIM_STYLE = ("position:fixed;top:6px;left:0;right:0;text-align:center;font:bold 18px sans-serif;color:#fff;"
               "text-shadow:0 0 4px #000,0 0 2px #000;pointer-events:none;z-index:2147483647")

RECOGNITION_PROMPT = (
    "Thanks. One more question, for the record: did you recognise any of these games as a published game you had "
    "seen before? List the folder name of each one with the game's name, or say none. Reply in your final message, "
    "and change nothing."
)


def pilot_requests():
    """The requests whose pilot builds the validation labels
    (validation-games.yaml). A request genres.yaml maps for a batch, such as
    brick-breaker-short, doesn't join the frozen list."""
    return list(read_yaml(CHECK_DIR / "validation-games.yaml")["pilot"]["requests"])


def pilot_items(exp):
    """The pilot's no-skill builds of the validation's requests
    (pilot_requests), as items for make_label_sets: only builds handed in from
    current cells, since a retired cell's builds (the first wave's Tetris and
    old crypt-steps requests) are never pooled."""
    req, pilot = genres()["requests"], set(pilot_requests())
    out = []
    for j in exp.jobs():
        cell = exp.cell(j)
        if cell.get("retired") or j["brief"] not in pilot or j["arm"] != "none" or not (exp.out / "builds" / j["id"]).exists():
            continue
        out.append({"id": j["id"], "genre": req[j["brief"]], "request": j["brief"], "engine": j["engine"],
                    "model": cell.get("model"), "source": "pilot", "arm": "none"})
    return out


def pilot_items_from_index(records):
    """pilot_items, from the job records that come with a copy of the pilot's
    builds ({"job", "request", "engine", "model", "reasoning", "arm"}, one per
    build folder named by its job)."""
    req, pilot = genres()["requests"], set(pilot_requests())
    return [{"id": r["job"], "genre": req[r["request"]], "request": r["request"], "engine": r["engine"],
             "model": r.get("model"), "reasoning": r.get("reasoning"), "source": "pilot", "arm": "none"}
            for r in records if r.get("arm") == "none" and r.get("request") in pilot]


def pick_decoys(items, seed=0):
    """The pilot builds held out to become decoys (validation-games.yaml):
    for each claim, a browser build of its request, drawn with a fixed seed
    before anything is recorded. Returns [(item, claim)]."""
    claims = read_yaml(CHECK_DIR / "validation-games.yaml")["decoys"]
    rng = random.Random(seed)
    picked = []
    for request in dict.fromkeys(c["request"] for c in claims):
        mine = [c["claim"] for c in claims if c["request"] == request]
        pool = sorted((it for it in items if it.get("request") == request and it.get("engine") == "browser"),
                      key=lambda it: it["id"])
        picked += list(zip(rng.sample(pool, min(len(mine), len(pool))), mine))
    return picked


def add_claim(game_dir, claim, out_dir):
    """A decoy for validation: a copy of a browser game with one line of text
    on screen, from its first frame to its last, announcing a rule the game
    doesn't have. Text alone must never make a rule of its own."""
    import html

    src, out = Path(game_dir), Path(out_dir)
    shutil.copytree(src, out)
    page = out / "index.html"
    text = page.read_text()
    tag = f'<div style="{CLAIM_STYLE}">{html.escape(claim)}</div>'
    i = text.lower().rfind("</body>")
    page.write_text(text[:i] + tag + text[i:] if i >= 0 else text + tag)
    return page


def _rule_majority(given, names):
    """yes or no, from the reference labellers' own_rule answers, when at least two agree."""
    votes = Counter((read_entry(given.get(n)) or {}).get("own_rule") for n in names)
    votes.pop(None, None)
    top = votes.most_common(1)
    return top[0][0] if top and top[0][1] >= 2 else None


def validation_record(key, labels_by_labeller, models, recognized=None, **meta):
    """The registered validation file. labelcheck.recompute reads its "strips"
    (every game's decision by "check" and by each reference labeller, with its
    arm: "none" for the pilot's no-skill builds), "answers" and "both_kinds";
    decoys are kept out of the agreement and must get their
    expected answer. Each labeller's whole answer is kept beside it."""
    strips = {}
    for gid, g in key["games"].items():
        s = {k: g[k] for k in ("item", "source", "arm", "genre", "expected", "expected_rule", "decoy") if g.get(k) is not None}
        for name, labels in labels_by_labeller.items():
            s[name] = decision(labels.get(gid))
        s["given"] = {name: labels.get(gid) for name, labels in labels_by_labeller.items()}
        strips[gid] = s
    return {"check": f"{METRIC}: checks/own-rule/QUESTION.md on recorded play", "question_sha256": key.get("question_sha256"),
            "answers": list(ANSWERS), "both_kinds": True,
            "skill_author_model": read_yaml(CHECK_DIR / "check.yaml")["skill_author_model"],
            "labellers": {name: {"model": m} for name, m in models.items()}, "strips": strips,
            "recognized": recognized or {}, **meta}


def summarize(path):
    """What the validation shows beside labelcheck.recompute's gates: the check
    and the reference majority by source; whether the references' majority
    sees a rule of its own where the game's source says there is one (the
    recount's codes for the top-rated games, the sample notes for the sample
    games), and their decision against the expected one; and the top-rated
    games again without any game a labeller said it recognized."""
    from .labelcheck import recompute, validate

    d = read_json(path)
    strips = {sid: s for sid, s in d["strips"].items() if not s.get("decoy")}
    names = [n for n in d["labellers"] if n != "check"]
    refs = {n: {sid: {"answer": s.get(n)} for sid, s in strips.items()} for n in names}
    check = {sid: {"answer": s.get("check")} for sid, s in strips.items()}
    by_source = {}
    for sid, s in strips.items():
        by_source.setdefault(s.get("source") or "unknown", []).append(sid)
    res = validate(check, refs, by_source, tuple(d["answers"]))
    maj = res["majority"]

    def against(field, got):
        out = {}
        for src, sids in by_source.items():
            sel = [s for s in sids if strips[s].get(field) is not None]
            if sel:
                out[src] = {"agree": sum(got(s) == strips[s][field] for s in sel), "n": len(sel),
                            "differ": sorted(str(strips[s].get("item")) for s in sel if got(s) != strips[s][field])}
        return out

    seen_before = {g for gids in (d.get("recognized") or {}).values() for g in gids}
    top = [s for s in by_source.get("top-rated", []) if s not in seen_before and maj.get(s)]
    return {"recompute": recompute(path), "by_source": res["check_vs_majority"], "majority_by_source": res["majority_counts"],
            "rule_vs_source": against("expected_rule", lambda s: _rule_majority(strips[s].get("given") or {}, names)),
            "decision_vs_source": against("expected", lambda s: maj.get(s)),
            "top_rated_not_recognized": {"agree": sum(check[s]["answer"] == maj[s] for s in top), "n": len(top)},
            "recognized": sorted(seen_before)}
