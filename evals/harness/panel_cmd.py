"""`python -m harness.panel_cmd`: agent players on pairs of builds, from load check to pick.

Cloud agents are the only route (no API keys), and the harness can't start
them itself, so a run goes in rounds with the agent that orchestrates it:

  plan     --pairs PAIRS.json --run RUN --suffix=-b3d2 [--parts session|1|3] [--heldout calibration/heldout-v1.yaml]
                                         load-check every build; one session per pair and family, both builds
                                         in an order the harness sets (or, with --parts 1 or 3, the single-build
                                         fallback: one playthrough per build and family)
  jobs     --run RUN                     the parts ready to start: name, model, branch, prompt (RUN/jobs.json)
  started  --run RUN --job J --agent bc-...   which cloud agent took a job
  collect  --run RUN                     copy each hand-in, verify it, delete its branch, check the playthrough replays
  check    --run RUN --fetch DIR [...]   model and exclusion rule on transcripts from batch-fetch-details
  fail     --run RUN --job J --why TEXT  a job whose agent never handed in; it is replaced
  score    --run RUN [--truth T.json --criteria calibration/heldout-v1.yaml [--record]]
  never-started --run RUN                games every player said never started
  recheck  --run RUN --build B           one of them loaded again with a longer load, before the ratings are opened
  look     --scores RUN/score.json --truth T.json --criteria calibration/heldout-v1.yaml
                                         a held-out look, for whoever holds the ratings: continue, pass or fail per set-up
  decide   --run RUN --session D            record a look's answer and send out the next block of pairs
                                         (a single-build run: --full D --one-part D)
  record   --run RUN                     recordings of each build's playthrough, for the report-only video judge
  own-code --run RUN [...] [--fetch DIR ...] [--genres G.json]
                                         parts whose player wrote or ran code of its own, by family and genre
                                         (with --fetch, read from the transcripts, for a run played before the rule)
  status   --run RUN
  cleanup  --run RUN                     delete every play and hand-in branch the run made

Start each job with CreateAgent: its `model` with its `model_options` (the
set-up's reasoning and context), machine {"type": "new_cloud_vm", "base_branch":
<the job's branch>}, and the job's prompt as the prompt, never with fork_from.
A job whose transcript shows search, browsing or MCP calls gets sealed.QUOTE_PROMPT
as a follow-up before `check` can judge it.

PAIRS.json: {"pairs": [{"id": "p01", "a": BUILD, "b": BUILD, "genre": G}], "scan": [WORD, ...]},
where the optional genre (one for both games, or {"a": G, "b": G}) is only
reported, and a pair whose builds' own files name a word under "scan" (a
skill's name, an arm's label) is held for the experiment's owner. A build is a
folder (relative to the file; Godot projects are exported to the web), a URL,
{"url": URL, "viewport": [w, h], "click": [x, y]}, or {"fetch": URL, "sha256": HASH}.
Whatever says which build is which (arms, ratings) stays with whoever owns it:
`score --truth` reads it only once every playthrough is in.
"""

import argparse
import concurrent.futures as cf
import hashlib
import json
import os
import posixpath
import re
import secrets
import shutil
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path

from . import buildref, exclusion, playkit, sealed, shellparse
from . import panel as P
from .util import EVALS_ROOT, read_json, read_jsonl, read_yaml, sha256_bytes, write_json

REPO = EVALS_ROOT.parent
MAX_ATTEMPTS = 3            # a part's first agent and at most two replacements, as for builders
LOAD_PROBE_MS = 8000
REQUIREMENTS = "playwright>=1.45\npillow>=10.1\npyyaml>=6\n"
PLAY_PY = """import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
sys.path.insert(0, os.path.join(ROOT, "kit"))
from harness.playkit import main  # noqa: E402

main()
"""
GAME_ACCESS = re.compile(r"game\d?\.pak|session\.json|(?<![\w.])engine/|/play-t[0-9a-f]{8}-g?\d+/game|\breveal\b|\bunpack_game\b|"
                         r"\bloaded_hash\b|base64\s+(-d|--decode)")
TEXT_FILES = (".js", ".mjs", ".ts", ".html", ".htm", ".css", ".json", ".gd", ".tscn", ".tres", ".cfg", ".godot", ".txt", ".md", ".svg")
OWN_CODE = "code of its own"
COMPACTED = "the context was compacted"
# Languages a player has no use for: play.py is its one way to play. Tuples, so
# the set-up id hashes them in a fixed order.
INTERPRETERS = ("R", "Rscript", "awk", "bc", "bun", "c++", "cargo", "cc", "clang", "clang++", "clisp", "dc", "deno", "dotnet",
                "g++", "gawk", "gcc", "ghc", "ghci", "go", "guile", "ipython", "ipython3", "java", "javac", "jshell", "julia",
                "jupyter", "kotlin", "kotlinc", "lua", "luajit", "mawk", "nawk", "node", "nodejs", "ocaml", "octave", "perl",
                "php", "pypy", "pypy3", "python", "python3", "racket", "ruby", "runghc", "runhaskell", "rustc", "sbcl", "scala",
                "swift", "swiftc", "tcc", "tclsh")
SHELL_LOGIC = ("case", "elif", "if", "select", "until", "while")
PROGRAM_FILE = re.compile(r"\.(?:py|pyw|ipynb|js|mjs|cjs|ts|rb|pl|pm|php|lua|r|jl|java|kt|scala|c|cc|cpp|cxx|rs|go|swift|hs|ml|tcl|awk)$",
                          re.I)
WRITE_PATH_KEYS = ("target_file", "file_path", "path", "filename")
WRITE_BODY_KEYS = ("contents", "content", "file_text", "code_edit", "new_string")


def _now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _id(prefix):
    return prefix + secrets.token_hex(4)


def _map(fn, items, workers):
    """Each item in its own process (each plays a browser); in this one with workers <= 1."""
    if workers <= 1:
        return [fn(i) for i in items]
    with cf.ProcessPoolExecutor(max_workers=workers) as ex:
        return list(ex.map(fn, items))


def _state_path(run):
    return Path(run) / "state.json"


def load_state(run):
    return read_json(_state_path(run))


def save_state(run, st):
    write_json(_state_path(run), st)


def _log(run, **rec):
    with open(Path(run) / "log.jsonl", "a") as f:
        f.write(json.dumps({"at": _now(), **rec}) + "\n")


# ---------- builds ----------

def _ref(raw, base):
    if isinstance(raw, dict) and "fetch" in raw:
        return {"path": buildref.resolve(raw)["path"], **{k: raw[k] for k in ("viewport", "click") if k in raw}}
    if isinstance(raw, dict) and "url" in raw:
        return dict(raw)
    if buildref.is_url(str(raw)):
        return {"url": raw}
    p = Path(raw)
    return {"path": str((Path(base) / p).resolve() if not p.is_absolute() else p)}


def prepare_build(run, bid, b):
    """The playable form of a build: a URL as given, or a copy of the folder
    (a Godot project exported to the web)."""
    from . import webexport

    ref = b["ref"]
    if "url" in ref:
        b["kind"], b["play"] = "url", {k: ref[k] for k in ("url", "click") if k in ref}
        return b
    dest = Path(run) / "builds" / bid
    if webexport.is_godot(ref["path"]):
        webexport.export(ref["path"], dest / "game")
        b["kind"] = "godot"
    else:
        if (dest / "game").exists():
            shutil.rmtree(dest / "game")
        shutil.copytree(ref["path"], dest / "game", ignore=shutil.ignore_patterns(".git", "__pycache__", "node_modules"))
        b["kind"] = "local"
    b["play"] = str(dest / "game")
    return b


def load_check(play, out_dir, seed, viewport, takeover_ms=None):
    """The build on the players' driver for LOAD_PROBE_MS of game time after the
    takeover, with Enter, Space and a click in the middle at 2, 3 and 4 s,
    captured in the browser adapter's format for metrics' launch check.
    takeover_ms: a later takeover, for a longer load on the real clock."""
    from .stepper import open_stepper

    out = Path(out_dir)
    if out.exists():
        shutil.rmtree(out)
    (out / "frames").mkdir(parents=True)
    s = open_stepper(play, out / "raw", seed, viewport=viewport, takeover_ms=takeover_ms)
    t0 = time.time()
    events, info = [], {}
    try:
        first = s.start()
        info = dict(s.info)
        w, h = s.viewport
        tl = [(2000, ("down", "Enter")), (2060, ("up", "Enter")), (3000, ("down", "Space")), (3060, ("up", "Space")),
              (4000, ("move", w / 2, h / 2)), (4000, ("mdown",)), (4060, ("mup",))]
        marks = [250.0 * i for i in range(1, int(LOAD_PROBE_MS / 250) + 1)]
        obs = s.step(tl, LOAD_PROBE_MS, shots_at=marks)
        shots = [(0.0, first["shot"])] + list(obs["shots"])
        for i, (t, p) in enumerate(shots, 1):
            name = f"{i:06d}.jpg"
            shutil.copyfile(p, out / "frames" / name)
            events_meta = {"i": i, "t": round(t, 1), "file": name}
            with open(out / "frames.jsonl", "a") as f:
                f.write(json.dumps(events_meta) + "\n")
        for off, a in tl:
            if a[0] in ("down", "up"):
                events.append({"k": "input", "t": off, "code": a[1], "down": a[0] == "down"})
        for e in first.get("errors", []) + obs.get("errors", []):
            events.append({"k": "error", "t": 0.0, "text": str(e)[:500]})
        api = first.get("api", []) + obs.get("api", [])
        for a in api:
            events.append({"k": "api", "t": a["t_ms"], "name": a["name"], "detail": a["detail"]})
        for e in obs.get("events", []):
            events.append({"k": "tel", "t": e.get("t_ms", 0.0), "raw": json.dumps({k: v for k, v in e.items() if k != "t_ms"})})
        info["page_text"] = s.page_text()
        info["api"] = api
    except Exception as e:
        info["exception"] = str(e)[:300]
    finally:
        s.close()
    events.sort(key=lambda r: r["t"])
    with open(out / "events.jsonl", "w") as f:
        for r in events:
            f.write(json.dumps(r) + "\n")
    n = sum(1 for _ in open(out / "frames.jsonl")) if (out / "frames.jsonl").exists() else 0
    webgpu = any(a["name"].startswith("webgpu") or str(a.get("detail") or "").startswith("webgpu") for a in info.get("api", []))
    play_rec = {"adapter": "browser", "virtual": True, "load_ok": bool(info.get("load_ok")) and "exception" not in info,
                "frames_captured": n, "duration_ms": LOAD_PROBE_MS, "viewport": list(viewport or s.viewport),
                "page_text": info.get("page_text", ""), "webgpu": webgpu,
                "probe_wall_s": round(time.time() - t0, 1), **{k: v for k, v in info.items() if k not in ("page_text", "api")}}
    write_json(out / "play.json", play_rec)
    ok, why, marks = _launch(out, info)
    return {"ok": ok, "why": why, "marks": marks,
            "load": {k: info.get(k) for k in ("load_ok", "load_error", "network_idle", "load_s", "takeover_ms", "takeover_late",
                                              "chrome", "exception")},
            "frames": n, "wall_s": round(time.time() - t0, 1)}


def _launch(out, info):
    """metrics' launch check on a load capture, without its response test: a
    build fails when it didn't load, stays blank, shows an error or loading
    text, asks for WebGPU, or can't run on the frozen clock, and when its
    screen never changes after the first keys while the page throws an
    uncaught error, which is a crash. A screen that only doesn't react to the
    first keys passes, marked: many games wait on their title screen for a
    click on a button or another key, and a player says when a game never
    started (play.py end --never-started)."""
    from . import metrics

    ok, why = metrics.launch_check(out, respond=False)
    marks = []
    if ok:
        full_ok, full_why = metrics.launch_check(out)
        if not full_ok:
            events = read_jsonl(Path(out) / "events.jsonl") if (Path(out) / "events.jsonl").exists() else []
            thrown = [e.get("text") or "" for e in events if e.get("k") == "error" and not (e.get("text") or "").startswith("console: ")]
            if thrown:
                ok, why = False, f"the screen never changes after the first keys and the page threw an uncaught error: {thrown[0][:160]!r}"
            else:
                marks.append(full_why)
    if info.get("exception"):
        ok, why = False, info["exception"]
    return ok, why, marks


def _load_one(args):
    run, bid, play, seed, viewport = args
    try:
        return bid, load_check(play, Path(run) / "builds" / bid / "load", seed, viewport)
    except Exception as e:
        return bid, {"ok": False, "why": f"load check crashed: {e}"[:300]}


# ---------- plan ----------

def plan(pairs_path, run, suffix, families=P.FAMILIES, workers=3, parts=P.SESSION, heldout=None):
    """Load-checks every build and plans the play: with parts=P.SESSION one
    session per played pair and family, both builds in an order the harness
    sets (_first); otherwise the single-build fallback, one playthrough per
    build and family, `parts` parts deep. With `heldout`
    (calibration/heldout-v1.yaml) the pairs carry a group, decisive or close,
    and are taken in the file's order: per group, the first pairs whose games
    pass the load check are played, as many as the preregistration says, and
    the rest wait in that order as replacements. The first decisive pairs make
    up stage 1, played before the rest so the run can stop early (stage2)."""
    run = Path(run)
    if _state_path(run).exists():
        raise SystemExit(f"{run} already has a plan")
    design = read_yaml(heldout)["run"] if heldout else None
    run.mkdir(parents=True, exist_ok=True)
    spec = read_json(pairs_path)
    base = Path(pairs_path).resolve().parent
    builds, pairs, seen = {}, [], {}
    for i, p in enumerate(spec["pairs"], 1):
        seed = int(hashlib.sha256(str(p["id"]).encode()).hexdigest()[:8], 16)
        ids = {}
        for side in ("a", "b"):
            ref = _ref(p[side], base)
            key = json.dumps(ref, sort_keys=True)
            if key not in seen:
                bid = _id("b")
                seen[key] = bid
                builds[bid] = {"ref": ref, "seed": seed, "viewport": ref.get("viewport") or p.get("viewport") or [960, 540],
                               "genre": _genre(p.get("genre"), side)}
            ids[side] = seen[key]
        pairs.append({"id": p["id"], "a": ids["a"], "b": ids["b"], "group": p.get("group"), "order": i, "genre": p.get("genre")})
    for bid, b in builds.items():
        try:
            prepare_build(run, bid, b)
        except Exception as e:
            b["kind"], b["play"], b["load_check"] = "broken", None, {"ok": False, "why": f"could not prepare the build: {e}"[:300]}
    todo = [(str(run), bid, b["play"], b["seed"], b["viewport"]) for bid, b in builds.items() if b.get("play")]
    for bid, res in _map(_load_one, todo, workers):
        builds[bid]["load_check"] = res
    session = parts == P.SESSION
    if session:
        for bid, b in builds.items():
            if b.get("play") and b["load_check"]["ok"]:
                _pack_build(run, bid, b)
    _scan(pairs, builds, spec.get("scan") or [])
    _select(pairs, builds, design)
    kinds = (P.SESSION,) if session else ((P.FULL, P.ONE_PART) if parts == P.FULL else (parts,))
    setups = {str(k): P.setup_config(k) for k in kinds}
    st = {"setup": setups[str(parts)], "setups": setups, "parts": parts, "mode": "session" if session else "single",
          "secret": secrets.token_hex(8), "design": design, "suffix": suffix, "families": list(families), "created": _now(),
          "open_stage": 1, "pairs": pairs, "builds": builds, "sessions": {}}
    for p in pairs:
        if p["status"] != "played":
            continue
        if session:
            _new_pair_sessions(st, p, p["stage"])
        else:
            for side in ("a", "b"):
                _new_sessions(st, p[side], p["stage"])
    save_state(run, st)
    _log(run, op="plan", pairs=len(pairs), builds=len(builds), sessions=len(st["sessions"]),
         failed_load=[bid for bid, b in builds.items() if not b["load_check"]["ok"]],
         played=[p["id"] for p in pairs if p["status"] == "played"])
    return st


def _genre(g, side):
    """A pair's genre, one for both games or {"a": ..., "b": ...}; reported, never used to play."""
    return g.get(side) if isinstance(g, dict) else g


def _block(design, group, slot):
    """The block a played pair goes out in: the first decisive pairs and every
    close pair go first, then the decisive pairs in blocks."""
    if not design or group != "decisive" or slot <= design["first_block"]:
        return 1
    return 2 + (slot - design["first_block"] - 1) // design["block"]


def _select(pairs, builds, design):
    taken = {}
    for p in pairs:
        if design and p.get("group") not in design["play"]:
            raise SystemExit(f"pair {p['id']}: a held-out pair's group is one of {sorted(design['play'])}, not {p.get('group')!r}")
        if p.get("status") == "held":
            continue
        if not all(builds[p[side]]["load_check"]["ok"] for side in ("a", "b")):
            p["status"] = "failed_load"
            continue
        n = taken.get(p.get("group"), 0)
        if design and n >= design["play"][p["group"]]:
            p["status"] = "reserve"
            continue
        taken[p.get("group")] = n + 1
        p.update(status="played", slot=n + 1, stage=_block(design, p.get("group"), n + 1))


def _scan(pairs, builds, words):
    """Holds a pair whose builds' own files name any of `words` (a skill's name,
    an arm's label): text a builder put in a game can show which build is
    which, so the experiment's owner decides. A URL build has no files here."""
    words = [w for w in words if w]
    if not words:
        return
    pat = re.compile("|".join(re.escape(w) for w in words), re.I)
    for p in pairs:
        hits = []
        for side in ("a", "b"):
            src = builds[p[side]]["ref"].get("path")
            for f in sorted(Path(src).rglob("*")) if src and Path(src).is_dir() else []:
                rel = f.relative_to(src).as_posix()
                if f.is_file() and f.suffix.lower() in TEXT_FILES and ".git/" not in rel:
                    m = pat.search(rel) or pat.search(f.read_text(errors="ignore"))
                    if m:
                        hits.append({"side": side, "file": rel, "word": m.group(0)})
        if hits:
            p.update(status="held", held=hits[:10])


def _first(st, p, fam):
    """Which build of a pair a family plays first: two families one way and the
    third the other. Which way the two go alternates from pair to pair, and the
    third family rotates, both from the run's secret, so over each six pairs
    every family plays a first three times and b first three times, and the
    order never follows which build is which arm."""
    k = int(p.get("slot") or p.get("order") or 1) - 1
    seed = int(hashlib.sha256(st["secret"].encode()).hexdigest()[:8], 16)
    fams = list(st.get("families", P.FAMILIES))
    most = "ab"[(k + seed) % 2]
    rest = "b" if most == "a" else "a"
    return rest if len(fams) > 1 and fam == fams[(k + seed // 2) % len(fams)] else most


def _new_pair_sessions(st, p, stage, families=None, takeover=None):
    """A session for each family (or each of `families`) that has none going on
    this pair. takeover: {build: ms}, a later clock takeover for a build that a
    player couldn't start."""
    for fam in families or st.get("families", P.FAMILIES):
        if any(s.get("pair") == p["id"] and s["family"] == fam and s["status"] in ("active", "done") for s in st["sessions"].values()):
            continue
        first = _first(st, p, fam)
        token = _id("t")
        s = {"pair": p["id"], "first": first, "builds": [p[first], p["b" if first == "a" else "a"]], "family": fam,
             "model": P.PLAYER_MODELS[fam], "token": token, "branch": f"cursor/play-{token}{st['suffix']}", "status": "active",
             "stage": stage, "segments": [{"k": 1, "attempts": []}]}
        if takeover:
            s["takeover_ms"] = dict(takeover)
        st["sessions"][_id("s")] = s


def _new_sessions(st, bid, stage, takeover_ms=None, families=None):
    """A playthrough for each family (or each of `families`) that has none going on this build."""
    for fam in families or st.get("families", P.FAMILIES):
        if any(s["build"] == bid and s["family"] == fam and s["status"] in ("active", "done") for s in st["sessions"].values()):
            continue
        token = _id("t")
        s = {"build": bid, "family": fam, "model": P.PLAYER_MODELS[fam], "token": token, "branch": f"cursor/play-{token}{st['suffix']}",
             "status": "active", "stage": stage, "segments": [{"k": 1, "attempts": []}]}
        if takeover_ms:
            s["takeover_ms"] = takeover_ms
        st["sessions"][_id("s")] = s


def _parts(st, s):
    return s.get("parts") or st.get("parts", P.FULL)


# ---------- play branches ----------

def _kit(dest):
    src = EVALS_ROOT / "harness"
    for root, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if d not in ("__pycache__",)]
        rel = Path(root).relative_to(src)
        for f in files:
            if f.endswith(".pyc"):
                continue
            (dest / "kit" / "harness" / rel).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(Path(root) / f, dest / "kit" / "harness" / rel / f)


def _pack(game_dir, dest, engine_names=()):
    """game.pak: the build's own files, zipped and masked so they aren't read by
    accident; engine files shared by every Godot build go in engine/."""
    import io

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(Path(game_dir).rglob("*")):
            if p.is_file() and p.name not in engine_names:
                z.write(p, p.relative_to(game_dir).as_posix())
    raw = buf.getvalue()
    (dest / "game.pak").write_bytes(bytes(c ^ playkit.XOR[i % len(playkit.XOR)] for i, c in enumerate(raw)))
    if engine_names:
        (dest / "engine").mkdir(exist_ok=True)
        for n in engine_names:
            if (Path(game_dir) / n).exists():
                shutil.copyfile(Path(game_dir) / n, dest / "engine" / n)


def _git(repo, *args, env=None, check=True):
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, env=env, check=check)


def push_branch(src_dir, branch, repo=REPO, message="play"):
    """Publish a folder as the only commit of a branch, without touching the checkout."""
    with tempfile.TemporaryDirectory() as tmp:
        env = {**os.environ, "GIT_INDEX_FILE": str(Path(tmp) / "index"), "GIT_WORK_TREE": str(src_dir)}
        _git(repo, "read-tree", "--empty", env=env)
        _git(repo, "add", "-A", "-f", ".", env=env)
        tree = _git(repo, "write-tree", env=env).stdout.strip()
        commit = _git(repo, "-c", "user.name=harness", "-c", "user.email=harness@example.invalid", "commit-tree", tree,
                      "-m", message, env=env).stdout.strip()
    for attempt in range(5):
        r = _git(repo, "push", "-q", "-f", "origin", f"{commit}:refs/heads/{branch}", check=False)
        if r.returncode == 0:
            return commit
        time.sleep(4 * 2 ** attempt)
    raise RuntimeError(f"push of {branch} failed: {r.stderr[-300:]}")


def session_config(st, sid, handin):
    s = st["sessions"][sid]
    b = st["builds"][s["build"]]
    seg = s["segments"][-1]
    k = seg["k"]
    history, notes, expect = [], [], None
    for prev in s["segments"][:-1]:
        att = _standing(prev)
        history += [c["raw"] for c in att["commands_log"]]
        expect = att.get("final_sig") or expect
        a = att["answers"]
        notes.append({"segment": prev["k"], "progress": a.get("progress"), "notes": a.get("notes"), "handoff": a.get("handoff")})
    if b["kind"] == "url":
        game = playkit.obfuscate(b["play"])
    else:
        game = playkit.obfuscate({"pak": "game.pak", "engine": _engine_names(b)})
    return {"kit": st["setup"]["id"], "token": s["token"], "segment": k, "segments_max": _parts(st, s),
            "commands": P.SEGMENTS["commands_per_segment"], "game_ms_max": P.SEGMENTS["game_ms_max"], "handin": handin,
            "game": game, "seed": b["seed"], "viewport": b["viewport"], "takeover_ms": s.get("takeover_ms"),
            "history": history, "expect_sig": expect, "notes": notes}


def _pack_build(run, bid, b):
    """A build packed once for every session that plays it, and the hash its
    slot must report (playkit.loaded_hash): the masked pak's, or the URL's."""
    if b["kind"] == "url":
        b["slot_sha256"] = hashlib.sha256(json.dumps(b["play"], sort_keys=True).encode()).hexdigest()
        return
    dest = Path(run) / "builds" / bid / "packed"
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    _pack(b["play"], dest, _engine_names(b))
    b["packed"] = str(dest)
    b["slot_sha256"] = hashlib.sha256((dest / "game.pak").read_bytes()).hexdigest()


def pair_session_config(st, sid, handin):
    """session.json of a two-build session: the games in the session's order,
    under slot names only."""
    s = st["sessions"][sid]
    bs = [st["builds"][bid] for bid in s["builds"]]
    games = [playkit.obfuscate(b["play"]) if b["kind"] == "url" else playkit.obfuscate({"pak": f"game{i}.pak", "engine": _engine_names(b)})
             for i, b in enumerate(bs, 1)]
    takeover = s.get("takeover_ms") or {}
    return {"mode": "session", "kit": st["setup"]["id"], "token": s["token"], "commands": P.SESSION_BUDGET["commands_per_game"],
            "handin": handin, "games": games, "seeds": [b["seed"] for b in bs], "viewports": [b["viewport"] for b in bs],
            "takeover_ms": [takeover.get(bid) for bid in s["builds"]]}


def publish_session(st, sid, handin, repo=REPO):
    s = st["sessions"][sid]
    cfg = pair_session_config(st, sid, handin)
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        (d / "play.py").write_text(PLAY_PY)
        (d / "requirements.txt").write_text(REQUIREMENTS)
        (d / "session.json").write_text(json.dumps(cfg, indent=1))
        _kit(d)
        engine = {}
        for i, bid in enumerate(s["builds"], 1):
            b = st["builds"][bid]
            if b["kind"] == "url":
                continue
            shutil.copyfile(Path(b["packed"]) / "game.pak", d / f"game{i}.pak")
            for f in sorted((Path(b["packed"]) / "engine").glob("*")):
                data = f.read_bytes()
                if engine.setdefault(f.name, data) != data:
                    raise SystemExit(f"the builds of pair {s['pair']} need different engine files ({f.name}), so they can't share a session")
                (d / "engine").mkdir(exist_ok=True)
                (d / "engine" / f.name).write_bytes(data)
        push_branch(d, s["branch"], repo, message=f"play {s['token']} session")
    return cfg


def _engine_names(b):
    from .webexport import ENGINE_FILES

    return list(ENGINE_FILES) if b["kind"] == "godot" else []


def _standing(seg):
    return next((a for a in seg["attempts"] if a["status"] == "stands"), None)


def publish(st, sid, handin, repo=REPO):
    s = st["sessions"][sid]
    b = st["builds"][s["build"]]
    cfg = session_config(st, sid, handin)
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        (d / "play.py").write_text(PLAY_PY)
        (d / "requirements.txt").write_text(REQUIREMENTS)
        (d / "session.json").write_text(json.dumps(cfg, indent=1))
        _kit(d)
        if b["kind"] != "url":
            _pack(b["play"], d, _engine_names(b))
        push_branch(d, s["branch"], repo, message=f"play {s['token']} part {cfg['segment']}")
    return cfg


# ---------- jobs ----------

def jobs(run, repo=REPO, allow_setup_change=False):
    """Every part that can start now, each with its branch published. Every part
    of a run is played on the set-up it was planned on; a trial run may allow a
    change, which is recorded and keeps the run from ever counting."""
    run = Path(run)
    st = load_state(run)
    now = P.setup_config(st.get("parts", P.FULL))["id"]
    if now != (st.get("setup_changes") or [{"id": st["setup"]["id"]}])[-1]["id"]:
        if not allow_setup_change:
            raise SystemExit(f"this run was planned on agent-play set-up {st['setup']['id']} and the harness is now {now}: "
                             "every part of a run is played on one set-up. Start a new run, or pass --allow-setup-change "
                             "for a trial run, which then never counts.")
        st.setdefault("setup_changes", []).append({"id": now, "at": _now()})
    out = []
    for sid, s in st["sessions"].items():
        if s["status"] != "active" or s.get("stage", 1) > st.get("open_stage", 1):
            continue
        seg = s["segments"][-1]
        last = seg["attempts"][-1] if seg["attempts"] else None
        if last is None or last["status"] in ("excluded", "failed", "wrong_model"):
            if len(seg["attempts"]) >= MAX_ATTEMPTS:
                what = "the session" if "pair" in s else f"part {seg['k']}"
                _end_session(s, f"{what} had no run that stands after {MAX_ATTEMPTS} agents")
                continue
            n = len(seg["attempts"]) + 1
            handin = f"cursor/hand-{s['token']}-{seg['k']}{'abc'[n - 1]}{st['suffix']}"
            if "pair" in s:
                prompt = playkit.session_prompt(publish_session(st, sid, handin, repo))
            else:
                prompt = playkit.segment_prompt(publish(st, sid, handin, repo))
            job = _id("j")
            (run / "prompts").mkdir(exist_ok=True)
            (run / "prompts" / f"{job}.md").write_text(prompt)
            last = {"job": job, "handin": handin, "status": "ready", "created_at": _now(), "prompt_sha256": sha256_bytes(prompt.encode())}
            seg["attempts"].append(last)
        if last["status"] == "ready":
            out.append({"job": last["job"], "session": sid, "family": s["family"], "model": s["model"],
                        "model_options": dict(P.MODEL_OPTIONS[s["family"]]), "base_branch": s["branch"],
                        "name": f"Session {s['token'][1:5]}" if "pair" in s else f"Playthrough {s['token'][1:5]} part {seg['k']}",
                        "prompt": (run / "prompts" / f"{last['job']}.md").read_text()})
    save_state(run, st)
    write_json(run / "jobs.json", out)
    return out


def _find(st, job):
    for sid, s in st["sessions"].items():
        for seg in s["segments"]:
            for a in seg["attempts"]:
                if a["job"] == job:
                    return sid, s, seg, a
    raise SystemExit(f"no job {job}")


def started(run, job, agent):
    st = load_state(run)
    _, _, _, a = _find(st, job)
    a.update(agent=agent, status="dispatched", started_at=_now())
    save_state(run, st)


def fail(run, job, why):
    st = load_state(run)
    _, _, _, a = _find(st, job)
    a.update(status="failed", why=why, failed_at=_now())
    save_state(run, st)


# ---------- collect ----------

def _commands_so_far(s, upto_att):
    cmds = []
    for seg in s["segments"]:
        att = upto_att if upto_att in seg["attempts"] else _standing(seg)
        if att is None:
            break
        cmds += [c["raw"] for c in att.get("commands_log", [])]
        if att is upto_att:
            break
    return cmds


def _replay_one(args):
    from .players import replay, sig_diff

    play, seed, viewport, takeover_ms, commands, work, expect = args
    t0 = time.time()
    try:
        rp = replay(play, seed, viewport, takeover_ms, commands, work)
    except Exception as e:
        return {"matched": False, "error": str(e)[:300], "seconds": round(time.time() - t0, 1)}
    final = rp["sigs"][-1] if rp["sigs"] else None
    diff = sig_diff(final, expect) if final and expect else None
    from .players import SIG_TOLERANCE

    return {"matched": diff is not None and diff <= SIG_TOLERANCE, "diff": None if diff is None else round(diff, 2),
            "seconds": round(time.time() - t0, 1), "late": rp["takeover"].get("takeover_late")}


def _originality(landing, s, k):
    p = Path(landing) / "handin" / "originality.json"
    if not p.exists():
        return None
    o = read_json(p)
    if o.get("token") != s["token"] or o.get("segment") != k or o.get("score") not in (1, 2, 3, 4, 5):
        return None
    return {"score": o["score"], "rule": str(o.get("rule") or "")[:400]}


def _mine(h, name, token):
    p = Path(h) / name
    if not p.exists():
        return None
    rec = read_json(p)
    return rec if rec.get("token") == token else None


def _session_answers(s, a, h):
    """What a session hands in after its games: the pick, the confirmation when
    the pick contradicted the scores, and originality. The last two can arrive
    after the session was collected."""
    for name, key in (("answers.json", "answers"), ("confirm.json", "confirm"), ("originality.json", "originality")):
        rec = _mine(h, name, s["token"])
        if rec and key not in a:
            a[key] = {k: v for k, v in rec.items() if k != "token"}


def _answers_due(a):
    """Whether a collected session can still hand in answers."""
    if a.get("unplayable"):
        return False
    ans = a.get("answers")
    return not ans or bool(ans.get("contradiction") and "confirm" not in a) or "originality" not in a


def _collect_session(st, s, a, h):
    """A session's hand-in: both games' records, each slot checked against the
    build the harness put in it, and the answers so far."""
    recs = [_mine(h, f"game{i}.json", s["token"]) for i in (1, 2)]
    if None in recs:
        a.update(status="failed", why="the hand-in is not this session's, or a game's record is missing")
        return
    a["games"] = [{"answers": r.get("answers") or {}, "commands_log": r.get("commands", []), "final_sig": r.get("final_sig"),
                   "load": r.get("load"), "open_s": r.get("open_s"), "play_s": r.get("play_s"), "game_ms_end": r.get("game_ms_end"),
                   "stalled": bool(r.get("stalled")), "not_opened": bool(r.get("not_opened")), "loaded": r.get("loaded")} for r in recs]
    if any(g["not_opened"] or not (g["commands_log"] or g["answers"].get("never_started") or g["stalled"]) for g in a["games"]):
        a.update(status="failed", why="a game was handed in without playing: it was never opened or no command was played")
        return
    wrong = [i for i, (g, bid) in enumerate(zip(a["games"], s["builds"]), 1) if g["loaded"] != st["builds"][bid].get("slot_sha256")]
    a["slot_check"] = not wrong
    if wrong:
        a.update(status="failed", why=f"Game {wrong[0]} held something other than the build the harness put in its slot")
        return
    a.update(status="collected", unplayable=any(g["answers"].get("never_started") or g["stalled"] for g in a["games"]))
    _session_answers(s, a, h)


def collect(run, repo=REPO, workers=3):
    """Copies every hand-in that has arrived, verifies the copy against its
    branch and deletes the branch, then replays each playthrough so far on this
    machine: the next part can resume only from a playthrough that replays.
    A player's originality answer comes after its score, so one that arrives
    after its part was collected is picked up later."""
    run = Path(run)
    st = load_state(run)
    got, replays = [], []
    for sid, s in st["sessions"].items():
        for seg in s["segments"]:
            for a in seg["attempts"]:
                if a["status"] != "dispatched":
                    continue
                landing = run / "handins" / a["job"]
                try:
                    files, ok = sealed.collect_and_delete(a["handin"], ["handin/"], landing, repo)
                except subprocess.CalledProcessError:
                    continue
                if not files:
                    continue
                a.update(collected_at=_now(), copy_verified=ok, branch_deleted=ok)
                if "pair" in s:
                    _collect_session(st, s, a, landing / "handin")
                    got.append(a["job"])
                    continue
                rec = read_json(landing / "handin" / "segment.json")
                if rec.get("token") != s["token"] or rec.get("segment") != seg["k"]:
                    a.update(status="failed", why="the hand-in is for another playthrough or part")
                    continue
                ans = rec.get("answers") or {}
                if rec.get("not_opened") or not (rec.get("commands") or ans.get("void") or ans.get("never_started") or rec.get("stalled")):
                    a.update(status="failed", why="handed in without playing: the game was never opened or no command was played")
                    continue
                a.update(status="collected", answers=ans, commands_log=rec.get("commands", []), final_sig=rec.get("final_sig"),
                         restore=rec.get("restore"), load=rec.get("load"), open_s=rec.get("open_s"), play_s=rec.get("play_s"),
                         stalled=bool(rec.get("stalled")),
                         game_ms_start=rec.get("game_ms_start"), game_ms_end=rec.get("game_ms_end"))
                o = _originality(landing, s, seg["k"])
                if o:
                    a["originality"] = o
                if seg["k"] == 1 and rec.get("load"):
                    a["takeover_ms"] = rec["load"].get("takeover_ms")
                got.append(a["job"])
                if not ans.get("void") and a["commands_log"] and seg["k"] < _parts(st, s) and not ans.get("stop"):
                    b = st["builds"][s["build"]]
                    tk = s.get("takeover_ms") if seg["k"] > 1 else a.get("takeover_ms")
                    replays.append((sid, a, (b["play"], b["seed"], b["viewport"], tk, _commands_so_far(s, a),
                                             str(run / "replays" / a["job"]), a["final_sig"])))
    late = [(s, seg, a) for s in st["sessions"].values() for seg in s["segments"] for a in seg["attempts"]
            if a.get("collected_at") and a["status"] != "failed" and ("originality" not in a if "pair" not in s else _answers_due(a))]
    if late:
        present = sealed.remote_branches(repo, "cursor/hand-*")
        for s, seg, a in late:
            if a["handin"] not in present:
                continue
            landing = run / "handins" / f"{a['job']}-late"
            try:
                sealed.collect_and_delete(a["handin"], ["handin/"], landing, repo)
            except subprocess.CalledProcessError:
                continue
            if "pair" in s:
                _session_answers(s, a, landing / "handin")
                continue
            o = _originality(landing, s, seg["k"])
            if o:
                a["originality"] = o
                if seg.get("result") and seg.get("result_job") == a["job"]:
                    seg["result"]["originality"] = o
    save_state(run, st)
    if replays:
        results = _map(_replay_one, [r[2] for r in replays], workers)
        st = load_state(run)
        for (sid, a0, _), res in zip(replays, results):
            _, _, _, a = _find(st, a0["job"])
            a["replay_check"] = res
        save_state(run, st)
    _log(run, op="collect", jobs=got)
    return got


# ---------- check ----------

def _index(fetch_dirs):
    idx = {}
    for d in fetch_dirs:
        d = Path(d)
        if not (d / "index.json").exists():
            continue
        for a in read_json(d / "index.json")["agents"]:
            tp = d / a["bcId"] / "transcript.json"
            if tp.exists():
                idx[a["bcId"]] = (a, tp)
    return idx


def _beyond_play(cmd):
    """Shell text without what play.py commands are given: moves, notes and
    answers say what the player saw, and can't open the game's files."""
    words = []
    for c in shellparse.parse(cmd):
        argv = exclusion._unwrap(c.argv)
        words += c.assigns + (argv[:2] if _python_runs(argv) == "play.py" else c.argv)
        words += [r.target for r in c.redirects] + [r.body for r in c.redirects if r.body]
    return " ".join(words)


def game_access(transcript):
    """Calls that open, decode or search the game itself rather than playing it
    through play.py: its packed files, its session file, or its unpacked copy.
    Messages, and what play.py commands are given, aren't read."""
    found = []
    for m in transcript.get("messages", []):
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            if exclusion.MESSAGE_TOOLS.match(c.get("tool_name") or ""):
                continue
            args = c.get("tool_args")
            text = args if isinstance(args, str) else json.dumps(args)
            cmd = args.get("command") if isinstance(args, dict) else None
            hit = GAME_ACCESS.search(_beyond_play(cmd) if isinstance(cmd, str) else text or "")
            if hit:
                found.append({"rule": "the game's own files", "tool": c.get("tool_name"), "text": (text or "")[:240]})
    return found


class _Words(shellparse._Parser):
    """shellparse's commands, keeping the shell logic it drops: every if, elif,
    while, until, case and select, nested ones too."""

    def __init__(self, s, depth):
        super().__init__(s, depth)
        self.logic = []

    def _end_command(self, piped=False):
        self._end_word()
        for w in self.words:
            if w in SHELL_LOGIC:
                self.logic.append(w)
            elif w not in shellparse.RESERVED and w not in ("for", "function"):
                break
        super()._end_command(piped)

    def _nested(self, text):
        p = _Words(text, self.depth + 1)
        p.run()
        self.out.extend(p.out)
        self.logic += p.logic


def _python_runs(argv):
    """What a python command runs: "play.py", "setup" (pip or playwright as a module), or None for code."""
    if not argv or not re.fullmatch(r"python(\d(\.\d+)?)?", posixpath.basename(argv[0])):
        return None
    i = 1
    while i < len(argv):
        a = argv[i]
        if a == "-m":
            return "setup" if argv[i + 1:i + 2] in (["pip"], ["playwright"]) else None
        if a in ("-c", "-"):
            return None
        if not a.startswith("-"):
            return "play.py" if posixpath.basename(a) == "play.py" else None
        i += 2 if a in ("-X", "-W") else 1
    return None


def _program_file(path, body):
    first = (body or "").lstrip().split("\n", 1)[0]
    if first.startswith("#!"):
        return not re.search(r"\b(?:ba|z|da|k)?sh\b", first)
    return bool(PROGRAM_FILE.search(path or ""))


def _wrote(path, body, files):
    files[path] = files[posixpath.basename(path)] = body
    return [f"writes a program ({path})"] if _program_file(path, body) else []


def _run_file(path, files, depth):
    """A file it runs as a script; only a file it wrote itself can be its own code."""
    body = files.get(path, files.get(posixpath.basename(path or "")))
    if body is None:
        return []
    if _program_file(path, body):
        return [f"runs a program it wrote ({path})"]
    return _shell_code(body, files, depth + 1)


def _shell_run(argv, body, producer, files, depth):
    for i, a in enumerate(argv[1:], 1):
        if a == "-c" or (re.fullmatch(r"-[a-zA-Z]*c[a-zA-Z]*", a) and not a.startswith("--")):
            return _shell_code(argv[i + 1] if i + 1 < len(argv) else "", files, depth + 1)
    script = next((a for a in argv[1:] if not a.startswith("-")), None)
    if script:
        return _run_file(script, files, depth)
    if body is None and producer is not None:
        pa = exclusion._unwrap(producer.argv)
        if pa and posixpath.basename(pa[0]) in ("echo", "printf"):
            body = " ".join(a for a in pa[1:] if a not in ("-e", "-n", "-E")).replace("\\n", "\n")
        else:
            body = next((r.body for r in producer.redirects if r.op in ("<<", "<<-", "<<<")), None)
    return _shell_code(body, files, depth + 1) if body else []


def _tests_output(argv):
    """A command that reads play.py's output to decide something, rather than only showing it."""
    argv = exclusion._unwrap(argv)
    name = posixpath.basename(argv[0]) if argv else ""
    if name in ("read", "wc", "xargs", "test"):
        return True
    return name in ("grep", "egrep", "fgrep", "rg") and any(
        a in ("--quiet", "--silent", "--count", "--files-with-matches") or re.fullmatch(r"-[a-zA-Z]*[qcl][a-zA-Z]*", a)
        for a in argv[1:])


def _shell_code(text, files, depth=0):
    """Why shell text holds code of the player's own beyond play.py commands
    (empty when it doesn't): another language, a program file it writes or
    runs, shell logic, or play.py's output read by the shell. Loops that only
    repeat play.py commands, and helpers that only spell out its arguments,
    are not code of its own."""
    if depth > 4:
        return []
    p = _Words(text or "", 0)
    p.run()
    why = [f"shell logic ({w})" for w in dict.fromkeys(p.logic)]
    for k, cmd in enumerate(p.out):
        argv = exclusion._unwrap(cmd.argv)
        name = posixpath.basename(argv[0]) if argv else ""
        body = next((r.body for r in cmd.redirects if r.op in ("<<", "<<-", "<<<") and r.body is not None), None)
        target = next((r.target for r in cmd.redirects if r.op in (">", ">>", ">|")), None)
        if name == "tee":
            target = next((a for a in argv[1:] if not a.startswith("-")), target)
        if body is not None and target and name in ("cat", "tee"):
            why += _wrote(target, body, files)
        if not argv:
            continue
        runs = _python_runs(argv)
        if name == "test":
            why.append("shell logic (test)")
        elif name in INTERPRETERS or re.fullmatch(r"python\d(\.\d+)?", name):
            if runs is None:
                why.append("runs " + " ".join(argv[:2])[:80])
        elif name in exclusion.SHELLS:
            prev = p.out[k - 1] if k and p.out[k - 1].piped and p.out[k - 1].depth == cmd.depth else None
            why += _shell_run(argv, body, prev, files, depth)
        elif name in ("source", "."):
            why += _run_file(argv[1] if len(argv) > 1 else "", files, depth)
        elif name == "eval":
            why += _shell_code(" ".join(argv[1:]), files, depth + 1)
        elif name == "xargs":
            why += _shell_code(" ".join(exclusion._xargs_command(argv)), files, depth + 1)
        elif "/" in argv[0] and name != "play.py":
            why += _run_file(argv[0], files, depth)
        if runs == "play.py":
            if cmd.depth > 0:
                why.append("reads play.py's output in the shell")
            nxt = next((c for c in p.out[k + 1:] if c.depth == cmd.depth), None) if cmd.piped else None
            if nxt is not None and _tests_output(nxt.argv):
                why.append("tests play.py's output")
    return why


def own_code(transcript):
    """Calls that write or run code of the player's own rather than playing
    through play.py: the rules say to play the game yourself, as a person
    would, with no code that works out moves or looks at the screen for you."""
    found, files = [], {}
    for m in transcript.get("messages", []):
        if m.get("role") != "assistant":
            continue
        for c in m.get("tool_calls", []):
            args = c.get("tool_args")
            if not isinstance(args, dict):
                continue
            cmd = args.get("command") if isinstance(args.get("command"), str) else args.get("cmd")
            if isinstance(cmd, str):
                why, text = _shell_code(cmd, files), cmd
            else:
                path = next((args[k] for k in WRITE_PATH_KEYS if isinstance(args.get(k), str)), None)
                body = next((args[k] for k in WRITE_BODY_KEYS if isinstance(args.get(k), str)), None)
                if path is None or body is None:
                    continue
                why, text = _wrote(path, body, files), f"{path}: {body}"
            if why:
                found.append({"rule": OWN_CODE, "tool": c.get("tool_name"), "why": "; ".join(dict.fromkeys(why)),
                              "text": text[:240]})
    return found


def own_code_parts(states, idx=None, genres=None):
    """Parts whose player wrote or ran code of its own, out of the parts judged,
    by family and genre: from the exclusions `check` recorded or, with idx
    (_index of transcripts), from the transcripts themselves, for a run played
    before the rule. genres ({pair: genre, or {"a": ..., "b": ...}}) labels a
    run planned without them."""
    rows, judged = [], []
    for st in states:
        where = {}
        for p in st["pairs"]:
            for side in ("a", "b"):
                g = _genre((genres or {}).get(p["id"]), side) or st["builds"][p[side]].get("genre")
                where.setdefault(p[side], (p["id"], side, g or "unlabelled"))
        for s in st["sessions"].values():
            pair, side, genre = where.get(s.get("build") or s["builds"][0], (None, None, "unlabelled"))
            if "pair" in s:
                side = "both"
            for seg in s["segments"]:
                for a in seg["attempts"]:
                    if idx is not None:
                        if a.get("agent") not in idx:
                            continue
                        hits = own_code(json.loads(Path(idx[a["agent"]][1]).read_text()))
                    elif a.get("status") in ("stands", "excluded"):
                        hits = [f for f in a.get("exclusion") or [] if f.get("rule") == OWN_CODE]
                    else:
                        continue
                    judged.append((s["family"], genre))
                    if hits:
                        rows.append({"job": a["job"], "agent": a.get("agent"), "family": s["family"], "genre": genre,
                                     "pair": pair, "side": side, "part": seg["k"], "status": a["status"], "calls": len(hits),
                                     "why": list(dict.fromkeys(f.get("why", "") for f in hits))[:6]})

    def tally(key):
        out = {}
        for fam, genre in judged:
            out.setdefault(key(fam, genre), {"parts": 0, "of": 0})["of"] += 1
        for r in rows:
            out[key(r["family"], r["genre"])]["parts"] += 1
        return dict(sorted(out.items()))

    return {"parts": len(rows), "of": len(judged), "by_family": tally(lambda f, g: f), "by_genre": tally(lambda f, g: g),
            "by_family_and_genre": tally(lambda f, g: f"{f} / {g}"), "list": rows}


def compacted(transcript, prompt):
    """A transcript that doesn't start with its prompt, or that holds a message
    besides the quote follow-up: the player's context was compacted (or someone
    wrote to it), so its answers may not rest on its instructions."""
    users = [m for m in transcript.get("messages", []) if m.get("role") == "user"]
    found = []
    if prompt is not None and (not users or (users[0].get("text") or "").rstrip("\n") != prompt.rstrip("\n")):
        found.append({"rule": COMPACTED, "text": "the transcript does not start with the player's prompt"})
    found += [{"rule": COMPACTED, "text": (m.get("text") or "")[:240]} for m in users[1:] if sealed.QUOTE_MARK not in (m.get("text") or "")]
    return found


def check(run, fetch_dirs):
    """Model, exclusion rule (harness/exclusion.py), the players' own rules
    (game_access, own_code) and compaction on each collected job's transcript;
    a job that stands moves its playthrough on, and a session that stands is
    done."""
    from .transcripts import summarize

    run = Path(run)
    st = load_state(run)
    idx = _index(fetch_dirs)
    out = {}
    for sid, s in st["sessions"].items():
        seg = s["segments"][-1]
        for a in seg["attempts"]:
            if a["status"] not in ("collected", "needs_quotes") or a.get("agent") not in idx:
                continue
            meta, tp = idx[a["agent"]]
            model = meta.get("originalModelName")
            a["model_ran"] = model
            if model != s["model"]:
                a.update(status="wrong_model", why=f"ran as {model}, not {s['model']}")
                out[a["job"]] = a["status"]
                continue
            t = json.loads(Path(tp).read_text())
            quotes = sealed.quote_text(t)
            prompt_file = run / "prompts" / f"{a['job']}.md"
            found = (sealed.violations(t, quotes, own_branch=a["handin"], start_branch=s["branch"]) + game_access(t) + own_code(t)
                     + compacted(t, prompt_file.read_text() if prompt_file.exists() else None))
            summ = summarize(tp)
            a["cost"] = {"turns": summ["turns"], "tool_calls": summ["tool_calls"], "turn_s": summ.get("build_s"),
                         "start_s": round((summ["first_ms"] - meta["createdAtMs"]) / 1000, 1) if summ.get("first_ms") else None,
                         "image_reads": sum(1 for m in t.get("messages", []) if m.get("role") == "assistant"
                                            for c in m.get("tool_calls", []) if ".jpg" in json.dumps(c.get("tool_args", ""))),
                         "summarized": sum(1 for m in t.get("messages", []) if m.get("role") == "user" and
                                           "summar" in (m.get("text") or "").lower())}
            if found and quotes is None and all(f["rule"] == "hidden calls not accounted for" for f in found):
                a.update(status="needs_quotes", checked_at=_now())
            elif found:
                a.update(status="excluded", exclusion=found, checked_at=_now())
            elif "pair" in s and not a.get("unplayable") and not a.get("answers"):
                a.update(status="failed", why="the session was handed in without its answers", checked_at=_now())
            else:
                a.update(status="stands", exclusion=[], checked_at=_now())
                if "pair" in s:
                    _end_session_played(s, seg, a)
                else:
                    _advance(s, seg, a, _parts(st, s))
            out[a["job"]] = a["status"]
    save_state(run, st)
    _log(run, op="check", results=out)
    return out


def _end_session(s, why):
    s["status"] = "done"
    s["end"] = why


def _end_session_played(s, seg, a):
    seg["result_job"] = a["job"]
    s["chrome"] = ((a["games"][0].get("load") or {}) if a.get("games") else {}).get("chrome")
    games = a.get("games") or []
    if any(g["answers"].get("never_started") for g in games):
        return _end_session(s, "the player could not start a game, or it froze")
    if any(g["stalled"] for g in games):
        return _end_session(s, "a game stopped responding with its clock paused")
    _end_session(s, "both games were played")


def _advance(s, seg, a, parts):
    ans = a["answers"]
    k = seg["k"]
    seg["result_job"] = a.get("job")
    if k == 1:
        s["takeover_ms"] = a.get("takeover_ms")
        s["chrome"] = (a.get("load") or {}).get("chrome")
    if ans.get("void") or (a.get("restore") and not a["restore"].get("matched")):
        seg["result"] = {"void": True}
        _end_session(s, f"part {k} could not restore the earlier parts")
        return
    if a.get("stalled"):
        seg["result"] = {"void": True}
        _end_session(s, f"the game stopped responding with its clock paused in part {k}")
        return
    if ans.get("never_started"):
        seg["result"] = {"score": None, "never_started": True, "commands": len(a.get("commands_log", [])),
                         "game_ms_end": a.get("game_ms_end")}
        return _end_session(s, f"the player could not start the game, or it froze, in part {k}")
    seg["result"] = {"score": ans.get("score"), "commands": len(a.get("commands_log", [])), "game_ms_end": a.get("game_ms_end"),
                     "originality": a.get("originality")}
    if ans.get("stop"):
        return _end_session(s, f"the player stopped in part {k}: {ans['stop']}")
    if k >= parts:
        return _end_session(s, "every part was played")
    if (a.get("game_ms_end") or 0) >= P.SEGMENTS["game_ms_max"]:
        return _end_session(s, "the playthrough reached its time limit")
    rc = a.get("replay_check") or {}
    if not rc.get("matched"):
        return _end_session(s, f"the playthrough does not replay after part {k} ({rc.get('diff', rc.get('error'))})")
    s["segments"].append({"k": k + 1, "attempts": []})


def final_score(s):
    """The score of the last part that stands and was not void."""
    for seg in reversed(s["segments"]):
        r = seg.get("result")
        if r and not r.get("void") and r.get("score") in (1, 2, 3, 4, 5):
            return r["score"], seg["k"]
    return None, None


def part_score(s, k=1):
    """The score of part k, when it stands and was not void: the one-part set-up's score."""
    seg = next((g for g in s["segments"] if g["k"] == k), None)
    r = (seg or {}).get("result")
    if r and not r.get("void") and r.get("score") in (1, 2, 3, 4, 5):
        return r["score"], k
    return None, None


# ---------- score ----------

def _live(s):
    return s["status"] not in ("redone", "dropped")


def _part1_done(s):
    return s["status"] == "done" or bool(s["segments"] and s["segments"][0].get("result"))


def _results(states, scorer, done):
    """pair -> pair_pick() for one set-up's scoring rule, with how far each
    player got and the originality of the part that was scored."""
    results = {}
    for st in states:
        finals, depth, dones = {}, {}, {}
        for s in st["sessions"].values():
            if not _live(s):
                continue
            sc, k = scorer(s)
            att = [a for seg in s["segments"] for a in seg["attempts"] if a["status"] == "stands"]
            scored = next((g.get("result") or {} for g in s["segments"] if g["k"] == k), {})
            dones[(s["build"], s["family"])] = done(s)
            finals[(s["build"], s["family"])] = sc if done(s) else None
            depth[(s["build"], s["family"])] = {"parts": len([seg for seg in s["segments"] if seg.get("result")]),
                                                "game_s": round(max([a.get("game_ms_end") or 0 for a in att] or [0]) / 1000, 1),
                                                "commands": sum(len(a.get("commands_log", [])) for a in att),
                                                "progress": [a["answers"].get("progress") for a in att], "end": s.get("end"),
                                                "score": sc, "scored_part": k, "originality": scored.get("originality")}
        for p in st["pairs"]:
            if p.get("status", "played") != "played":
                continue
            if p["id"] in results:
                raise SystemExit(f"pair {p['id']} is in more than one run")
            r = P.pair_pick({f: finals.get((p["a"], f)) for f in P.FAMILIES}, {f: finals.get((p["b"], f)) for f in P.FAMILIES})
            r["load"] = {side: st["builds"][p[side]]["load_check"]["ok"] for side in ("a", "b")}
            r["load_marks"] = {side: st["builds"][p[side]]["load_check"].get("marks") or [] for side in ("a", "b")}
            r["players"] = {side: {f: depth.get((p[side], f)) for f in P.FAMILIES} for side in ("a", "b")}
            r.update(stage=p.get("stage", 1), order=p.get("order"), slot=p.get("slot") or p.get("order"), group=p.get("group"),
                     sent=p.get("stage", 1) <= st.get("open_stage", 1),
                     complete=all(dones.get((p[side], f)) for side in ("a", "b") for f in st.get("families", P.FAMILIES)))
            orig = {}
            for side in ("a", "b"):
                got = [(d.get("originality") or {}).get("score") for d in r["players"][side].values() if d and d.get("score") is not None]
                got = [g for g in got if g in (1, 2, 3, 4, 5)]
                orig[side] = round(sum(got) / len(got), 2) if got else None
            r["originality"] = orig
            r["original_lean"] = (None if None in orig.values() else "a" if orig["a"] > orig["b"] else "b" if orig["b"] > orig["a"] else "tie")
            results[p["id"]] = r
    return results


def _session_answer(s):
    """One family's answer on its pair, mapped from slots to builds a and b: the
    counted pick (the confirmation, when the first pick contradicted the scores;
    both are kept), its strength as a signed preference toward a, both scores
    and which game it found more original. None without an answer."""
    a = _standing(s["segments"][0])
    ans = (a or {}).get("answers")
    if not ans or a.get("unplayable"):
        return None
    side = {1: s["first"], 2: "b" if s["first"] == "a" else "a"}
    pick = a["confirm"] if ans.get("contradiction") and a.get("confirm") else ans
    picked = side[pick["higher"]]
    more = (a.get("originality") or {}).get("more")
    return {"pref": P.BY[pick["by"]] * (1 if picked == "a" else -1), "picked": picked, "by": pick["by"], "first": s["first"],
            "picked_first": picked == s["first"], "scores": {side[int(k)]: v for k, v in ans["scores"].items()},
            "contradiction": ({"first": {"picked": side[ans["higher"]], "by": ans["by"]}, "confirmed": bool(a.get("confirm")),
                               "changed": bool(a.get("confirm")) and picked != side[ans["higher"]]} if ans.get("contradiction") else None),
            "more_original": side.get(more), "job": a["job"]}


def _session_results(states):
    """pair -> pair_preference() from its sessions, with each family's answer,
    the order each played, and the pairs' bookkeeping."""
    results = {}
    for st in states:
        by_pair = {}
        for s in st["sessions"].values():
            if "pair" in s and _live(s):
                by_pair.setdefault(s["pair"], {})[s["family"]] = s
        for p in st["pairs"]:
            if p.get("status", "played") != "played":
                continue
            if p["id"] in results:
                raise SystemExit(f"pair {p['id']} is in more than one run")
            fams = by_pair.get(p["id"], {})
            answers = {f: _session_answer(s) if s["status"] == "done" else None for f, s in fams.items()}
            r = P.pair_preference({f: (d or {}).get("pref") for f, d in answers.items()},
                                  {f: (d or {}).get("scores") for f, d in answers.items()})
            orig = [1 if d["more_original"] == "a" else -1 for d in answers.values() if d and d.get("more_original")]
            r.update(families=answers, orders={f: s["first"] for f, s in fams.items()},
                     load={side: st["builds"][p[side]]["load_check"]["ok"] for side in ("a", "b")},
                     load_marks={side: st["builds"][p[side]]["load_check"].get("marks") or [] for side in ("a", "b")},
                     stage=p.get("stage", 1), order=p.get("order"), slot=p.get("slot") or p.get("order"), group=p.get("group"),
                     genre=p.get("genre"), sent=p.get("stage", 1) <= st.get("open_stage", 1),
                     complete=all(fams.get(f, {}).get("status") == "done" for f in st.get("families", P.FAMILIES)),
                     original_lean=(None if len(orig) < len(st.get("families", P.FAMILIES)) else
                                    "a" if sum(orig) > 0 else "b" if sum(orig) < 0 else "tie"))
            results[p["id"]] = r
    return results


def _session_report(states, results):
    """What a session run shows beside the pairs: the orders as played, each
    family's picks of the game it played first, and the slot checks."""
    sessions = [s for st in states for s in st["sessions"].values() if "pair" in s and _live(s)]
    fams = states[0].get("families", P.FAMILIES)
    attempts = [a for s in sessions for a in s["segments"][0]["attempts"] if "slot_check" in a]
    picks = [(f, d) for r in results.values() for f, d in (r.get("families") or {}).items() if d]
    return {"orders": {f: {"a_first": sum(1 for s in sessions if s["family"] == f and s["first"] == "a"),
                           "b_first": sum(1 for s in sessions if s["family"] == f and s["first"] == "b")} for f in fams},
            "position": {f: {"answers": sum(1 for g, _ in picks if g == f), "picked_first": sum(1 for g, d in picks if g == f and d["picked_first"]),
                             "picked_second": sum(1 for g, d in picks if g == f and not d["picked_first"])} for f in fams},
            "slot_checks": {"passed": sum(1 for a in attempts if a["slot_check"]), "failed": sum(1 for a in attempts if not a["slot_check"])},
            "compacted": sum(1 for s in sessions for a in s["segments"][0]["attempts"]
                             if any(f.get("rule") == COMPACTED for f in a.get("exclusion") or [])),
            "sessions": {"done": sum(1 for s in sessions if s["status"] == "done"), "of": len(sessions)}}


def _said_never_started(s, bid):
    if "pair" in s:
        a = _standing(s["segments"][0])
        return bool(a) and any(g["answers"].get("never_started") for g, b in zip(a.get("games") or [], s["builds"]) if b == bid)
    return bool((s["segments"][0].get("result") or {}).get("never_started"))


def _never_started(st):
    """What players' reports of a game that never started (or froze), in its
    session or in part 1, call for once all of a build's sessions or
    playthroughs are done: {build: step}. A report from every family calls for
    a blind recheck of the game with a longer load; from one or two, for those
    sessions or playthroughs to be played again with it, once. A game that
    still no player can start after that fails."""
    played = {p[side] for p in st["pairs"] if p.get("status", "played") == "played" for side in ("a", "b")}
    by = {}
    for s in st["sessions"].values():
        for bid in s.get("builds") or [s["build"]]:
            if _live(s) and bid in played and st["builds"][bid]["load_check"]["ok"]:
                by.setdefault(bid, []).append(s)
    fams = st.get("families", P.FAMILIES)
    out = {}
    for bid, ss in by.items():
        if len(ss) < len(fams) or any(s["status"] != "done" for s in ss):
            continue
        said = sorted(s["family"] for s in ss if _said_never_started(s, bid))
        if not said:
            continue
        if st["builds"][bid].get("restarted"):
            if len(said) == len(fams):
                out[bid] = {"step": "fail", "families": said}
        else:
            out[bid] = {"step": "recheck" if len(said) == len(fams) else "redo", "families": said}
    return out


def score(run, truth=None, criteria=None, record=False):
    """run: one run folder, or several planned on one set-up (a held-out test
    split between orchestrating agents), scored as one. A run planned at full
    depth also gives the one-part set-up's scores, from the same playthroughs'
    first parts. With truth (the ratings) and criteria, each set-up is scored
    against calibration/heldout-v1.yaml, and recorded with record."""
    runs = [Path(r) for r in (run if isinstance(run, (list, tuple)) else [run])]
    states = [load_state(r) for r in runs]
    setups = sorted({st["setup"]["id"] for st in states})
    if len(setups) > 1:
        raise SystemExit(f"these runs were planned on different set-ups ({', '.join(setups)}) and can't be scored as one")
    st = states[0]
    parts = st.get("parts", P.FULL)
    one_cfg = (st.get("setups") or {}).get(str(P.ONE_PART))
    if parts == P.SESSION:
        out = {"setup": st["setup"]["id"], "parts": parts, "pairs": _session_results(states)}
        out.update(_session_report(states, out["pairs"]))
    else:
        out = {"setup": st["setup"]["id"], "parts": parts,
               "pairs": _results(states, final_score, lambda s: s["status"] == "done")}
    if parts == P.FULL and one_cfg:
        out["one_part"] = {"setup": one_cfg["id"], "pairs": _results(states, part_score, _part1_done)}
    out["unplayed"] = {p["id"]: p["status"] for s_ in states for p in s_["pairs"] if p.get("status", "played") != "played"}
    out["own_code"] = own_code_parts(states)
    out["never_started_pending"] = {bid: step for s_ in states for bid, step in _never_started(s_).items()}
    if len(runs) > 1:
        out["runs"] = [str(r) for r in runs]
    if truth:
        if out["never_started_pending"]:
            raise SystemExit("every player said these games never started: recheck them (panel_cmd recheck) before the ratings "
                             f"are opened: {out['never_started_pending']}")
        tr = read_json(truth)
        crit = read_yaml(criteria)["criteria"] if criteria else None
        listed = {p["id"] for s_ in states for p in s_["pairs"]}
        out["not_in_any_run"] = [p for p in tr if p not in listed]
        still = any(pending(s_) or (not s_.get("ended") and _unopened(s_)) for s_ in states)
        blocks = [(_setup_name(parts), out, st["setup"])]
        if "one_part" in out:
            blocks.append(("one_part", out["one_part"], one_cfg))
        for name, block, cfg in blocks:
            res = block["pairs"]
            dropped = [p for p in tr if p in res and not all(res[p]["load"].values())]
            kept = {p: t for p, t in tr.items() if p in res and p not in dropped}
            block["dropped_failed_load"] = dropped
            if crit:
                h = P.score_heldout({p: res[p] for p in kept}, kept, crit)
                if h["decision"] == "continue" and not still:
                    h.update(decision="fail", passed=False, why=f"the decisive pairs ran out after {h['complete']} without a decision")
                block["heldout"] = h
        if crit and record:
            if any(s_.get("setup_changes") for s_ in states):
                out["not_recorded"] = "the set-up changed while the run was played"
            else:
                sessions = [s for s_ in states for s in s_["sessions"].values()]
                chrome = sorted({str(s.get("chrome") or "").split(".")[0] for s in sessions if s.get("chrome")})
                meta = {"chrome_major": chrome[0] if len(chrome) == 1 else chrome, "run": out.get("runs") or str(runs[0]),
                        "scored_at": _now(), "criteria_file": str(criteria)}
                for name, block, cfg in blocks:
                    P.record_calibration(cfg, block["heldout"], meta)
    write_json(runs[0] / "score.json", out)
    return out


def _unopened(st):
    return [s for s in st["sessions"].values() if s["status"] == "active" and s.get("stage", 1) > st.get("open_stage", 1)]


def _setup_name(parts):
    return "session" if parts == P.SESSION else "full" if parts == P.FULL else "one_part"


def _setup_blocks(sc):
    yield _setup_name(sc.get("parts", P.FULL)), sc
    if sc.get("one_part"):
        yield "one_part", sc["one_part"]


def look(scores_path, truth, criteria, decided=()):
    """One look of the held-out test, for whoever holds the ratings: from a run's
    score.json (which holds no ratings) and the ratings, each undecided
    set-up's continue, pass or fail, and nothing else. A look waits until the
    pairs it takes are complete."""
    sc = read_json(scores_path)
    tr = read_json(truth)
    looks = read_yaml(criteria)["criteria"]["looks"]
    if sc.get("never_started_pending"):
        raise SystemExit("some games' players all said they never started: the orchestrator rechecks them before this look")
    out = {}
    for name, block in _setup_blocks(sc):
        if name in decided:
            continue
        res = {p: r for p, r in block["pairs"].items() if p in tr and all(r["load"].values())}
        seq = P.sequential(res, tr, looks)
        waiting = [p for p, r in res.items() if seq["decision"] == "continue" and seq["next_look"] and tr[p]["kind"] == "decisive"
                   and (r.get("slot") or 0) <= seq["next_look"] and r.get("sent", True) and not r.get("complete")]
        if waiting:
            raise SystemExit(f"the {name} set-up's next look takes the first {seq['next_look']} decisive pairs, and {len(waiting)} "
                             "of those already sent out aren't complete: look again when every play of them is in")
        out[name] = seq["decision"]
    return out


def decide(run, decisions):
    """Records the ratings owner's answer at a look ({set-up: continue|pass|fail})
    and sends out the next block of pairs while a set-up is undecided: at full
    depth while the full set-up goes on, one part deep once only the one-part
    set-up does. With every set-up decided, or no pairs left, the run ends."""
    run = Path(run)
    st = load_state(run)
    parts = st.get("parts", P.FULL)
    names = ("full", "one_part") if parts == P.FULL else (_setup_name(parts),)
    if st.get("ended"):
        raise SystemExit(f"the run has ended: {st['ended']}")
    for name, d in decisions.items():
        if name not in names or d not in ("continue", "pass", "fail"):
            raise SystemExit(f"a decision is continue, pass or fail for one of {names}: got {name}={d}")
        if d != "continue":
            st.setdefault("decided", {})[name] = {"decision": d, "block": st.get("open_stage", 1), "at": _now()}
    live = [n for n in names if n not in st.get("decided", {})]
    if not live:
        st["ended"] = "every set-up was decided"
    else:
        if parts == P.FULL and "full" not in live:
            for s in st["sessions"].values():
                if s["status"] == "active":
                    s["parts"] = P.ONE_PART
        if _unopened(st):
            st["open_stage"] = st.get("open_stage", 1) + 1
        else:
            st["ended"] = "no pairs left to send out"
    save_state(run, st)
    _log(run, op="decide", decisions=decisions, open_stage=st.get("open_stage"), ended=st.get("ended"))
    return {"decided": st.get("decided", {}), "open_stage": st.get("open_stage"), "ended": st.get("ended")}


RECHECK_LOAD_MS = 60000


def never_started(run):
    return _never_started(load_state(run))


def recheck(run, bid, load_ms=RECHECK_LOAD_MS):
    """Takes the step _never_started calls for, before the ratings are opened.
    recheck: the game is loaded again with a longer load on the real clock; if
    it passes the load check, all its sessions (or playthroughs) are played
    again with that load, and if not, it fails. redo: the sessions whose
    players couldn't start it are played again with that load for it. fail: no
    player could start it after that either. A game that fails is not played:
    its pair is replaced by the next one waiting in its group, if any."""
    run = Path(run)
    st = load_state(run)
    step = _never_started(st).get(bid)
    if not step:
        raise SystemExit(f"{bid} has no never-started reports waiting (none, its playthroughs aren't all done, or it was rechecked already)")
    b = st["builds"][bid]
    session = st.get("mode") == "session"
    olds = [s for s in st["sessions"].values() if bid in (s.get("builds") or [s.get("build")]) and _live(s)]
    stage = min((s.get("stage", 1) for s in olds), default=1)
    res = {"ok": False, "why": "no player could start it, with the longer load either"}
    if step["step"] == "recheck":
        res = load_check(b["play"], run / "builds" / bid / "recheck", b["seed"], b["viewport"], takeover_ms=load_ms)
        b["recheck"] = {**res, "load_ms": load_ms, "at": _now()}
    played = step["step"] == "redo" or (step["step"] == "recheck" and res["ok"])
    if played:
        again = step["families"]
        for s in olds:
            if s["family"] in again:
                s["status"] = "redone"
        if session:
            for p in st["pairs"]:
                if p.get("status") == "played" and bid in (p["a"], p["b"]):
                    _new_pair_sessions(st, p, stage, families=again, takeover={bid: load_ms})
        else:
            _new_sessions(st, bid, stage, takeover_ms=load_ms, families=again)
        b["restarted"] = {"families": again, "load_ms": load_ms, "at": _now()}
    else:
        b["load_check"] = {**b["load_check"], "ok": False, "why": f"with a {load_ms / 1000:.0f} s load: {res['why']}"}
        for s in olds:
            s["status"] = "dropped"
        for p in st["pairs"]:
            if p.get("status") == "played" and bid in (p["a"], p["b"]):
                p["status"] = "replaced"
                nxt = next((q for q in st["pairs"] if q.get("status") == "reserve" and q.get("group") == p.get("group")), None)
                if nxt:
                    nxt.update(status="played", slot=p.get("slot"), stage=p.get("stage", 1))
                    p["replaced_by"] = nxt["id"]
                    if session:
                        _new_pair_sessions(st, nxt, nxt["stage"])
                    else:
                        for side in ("a", "b"):
                            _new_sessions(st, nxt[side], nxt["stage"])
    why = (f"{', '.join(step['families'])} played again with a {load_ms / 1000:.0f} s load" if played
           else b["load_check"]["why"])
    save_state(run, st)
    _log(run, op="recheck", build=bid, step=step["step"], families=step["families"], ok=played, why=why)
    return {"step": step["step"], "families": step["families"], "ok": played, "why": why}


def _originality_report(pairs):
    both = [r["originality"] for r in pairs if r.get("originality") and None not in r["originality"].values()]
    if not both:
        return {"pairs": 0}
    return {"pairs": len(both), "skill_mean": round(sum(o["a"] for o in both) / len(both), 2),
            "other_mean": round(sum(o["b"] for o in both) / len(both), 2),
            "skill_more_original": sum(1 for o in both if o["a"] > o["b"]), "other_more_original": sum(1 for o in both if o["b"] > o["a"])}


def preference_for(run):
    """A finished run's sign-flip test for build a (the skill's), whether it
    counts, and the players' originality answers, reported only."""
    st = load_state(run)
    pairs = list(score(run)["pairs"].values())
    ran = {"models": sorted({a.get("model_ran") for s in st["sessions"].values() for seg in s["segments"] for a in seg["attempts"]
                             if a["status"] == "stands" and a.get("model_ran")}),
           "chrome": sorted({s["chrome"] for s in st["sessions"].values() if s.get("chrome")})}
    cal = P.calibration_status(st["setup"], ran)
    if st.get("setup_changes"):
        cal = {"counted": False, "config": st["setup"]["id"], "why": "the set-up changed while the run was played"}
    if st.get("parts") == P.SESSION:
        leans = [r.get("original_lean") for r in pairs]
        return {**P.session_preference(pairs, cal), "run": str(run), "setup": st["setup"]["id"],
                "originality": {"pairs": sum(1 for v in leans if v), "skill_more_original": leans.count("a"),
                                "other_more_original": leans.count("b"), "tied": leans.count("tie")}}
    out = {**P.preference(pairs, cal, parts=st.get("parts", P.FULL)), "run": str(run), "setup": st["setup"]["id"],
           "originality": _originality_report(pairs)}
    if out["parts"] == P.ONE_PART and not cal.get("counted"):
        out["note"] = "one part per player: no agent-play set-up has passed the held-out test, so nothing the players find counts yet"
    return out


def experiment_run_dir(exp, x_arm, y_arm):
    return Path(exp.out) / "agent-play" / f"{x_arm}-vs-{y_arm}"


def arm_words(spec, arms):
    """What could name an arm in a build's own files: its label (not "none",
    which ordinary code is full of) and the name of its skill or the skill its
    placebo stands for."""
    words = set()
    for a in spec.get("arms", []):
        if a.get("id") not in arms:
            continue
        if not str(a["id"]).startswith("none"):
            words.add(str(a["id"]))
        for key in ("skill", "placebo_of"):
            if a.get(key):
                name = Path(a[key]).name
                words |= {name, name.replace("-", " "), name.replace("-", "_")}
    return sorted(words)


def pairs_from_experiment(exp, x_arm, y_arm, out_path):
    """The signal pairs of one comparison as a PAIRS file, with the x arm's build
    as "a" (sessions set their own order), and the words that hold a pair."""
    from . import analysis

    inst = analysis.instances_for(exp, {"id": f"{x_arm}_vs_{y_arm}", "a": x_arm, "b": y_arm})
    pairs = [{"id": i["id"], "a": str(Path(exp.out) / "builds" / i["x"]), "b": str(Path(exp.out) / "builds" / i["y"])}
             for i in inst if i["role"] == "signal" and (Path(exp.out) / "builds" / i["x"]).exists()
             and (Path(exp.out) / "builds" / i["y"]).exists()]
    write_json(out_path, {"pairs": pairs, "scan": arm_words(getattr(exp, "spec", {}) or {}, (x_arm, y_arm))})
    return pairs


def preference_for_experiment(exp, x_arm, y_arm):
    """The agent-play result a skill verdict reads, from its run folder; None if never run."""
    d = experiment_run_dir(exp, x_arm, y_arm)
    if not _state_path(d).exists():
        return None
    st = load_state(d)
    if pending(st) or _never_started(st):
        why = "the agent-play run is not finished" if pending(st) else "some games' never-started reports wait for panel_cmd recheck"
        return {"counted": False, "calibration": {"counted": False, "why": why}, "run": str(d)}
    return preference_for(d)


def pending(st):
    """Playthroughs still to be played: active ones in an open stage, unless the run has ended."""
    if st.get("ended"):
        return []
    return [s for s in st["sessions"].values() if s["status"] == "active" and s.get("stage", 1) <= st.get("open_stage", 1)]


def cost(run):
    """Agent time per pair of a session run, or per build of a single-build one:
    every agent that played it (replaced ones too), from start to the end of its turn."""
    st = load_state(run)
    per = {}
    for s in st["sessions"].values():
        pair = "pair" in s
        done = "sessions" if pair else "parts"
        c = per.setdefault(s["pair"] if pair else s["build"], {"agents": 0, "agent_min": 0.0, "start_min": 0.0, "open_min": 0.0, done: 0})
        for seg in s["segments"]:
            for a in seg["attempts"]:
                k = a.get("cost") or {}
                if not k:
                    continue
                c["agents"] += 1
                c["agent_min"] += ((k.get("turn_s") or 0) + (k.get("start_s") or 0)) / 60
                c["start_min"] += (k.get("start_s") or 0) / 60
                c["open_min"] += (sum(g.get("open_s") or 0 for g in a.get("games", [])) if pair else (a.get("open_s") or 0)) / 60
            c[done] += int(bool(seg.get("result_job") if pair else seg.get("result")))
    return {b: {k: round(v, 1) if isinstance(v, float) else v for k, v in c.items()} for b, c in per.items()}


# ---------- status and cleanup ----------

def status(run):
    st = load_state(run)
    counts = {}
    for s in st["sessions"].values():
        a = s["segments"][-1]["attempts"][-1]["status"] if s["segments"][-1]["attempts"] else "not started"
        where = "session" if "pair" in s else f"part {s['segments'][-1]['k']}"
        key = s["status"] if s["status"] in ("done", "redone", "dropped") else f"{where}: {a}"
        counts[key] = counts.get(key, 0) + 1
    failed = {bid: b["load_check"]["why"] for bid, b in st["builds"].items() if not b["load_check"]["ok"]}
    return {"sessions": counts, "builds_failed_load": failed}


def cleanup(run, repo=REPO):
    st = load_state(run)
    names = {s["branch"] for s in st["sessions"].values()}
    names |= {a["handin"] for s in st["sessions"].values() for seg in s["segments"] for a in seg["attempts"]}
    present = sealed.remote_branches(repo, "cursor/*")
    gone = sorted(n for n in names if n in present)
    sealed.delete_branches(gone, repo)
    _log(run, op="cleanup", deleted=gone)
    return gone


# ---------- recordings for the report-only video judge ----------

def record(run, family="anthropic", every_ms=500):
    """Replays each build's playthrough by one family on this machine into a
    captioned video: evidence for a video judge that is reported, never counted."""
    from PIL import Image, ImageDraw

    from .players import replay

    run = Path(run)
    st = load_state(run)
    if st.get("mode") == "session":
        raise SystemExit("recordings are made from single-build runs; a two-build session has no recording path yet")
    made = {}
    for sid, s in st["sessions"].items():
        if s["family"] != family or s["status"] != "done":
            continue
        b = st["builds"][s["build"]]
        cmds = []
        for seg in s["segments"]:
            a = _standing(seg)
            if a and not (seg.get("result") or {}).get("void"):
                cmds += [c["raw"] for c in a.get("commands_log", [])]
        if not cmds:
            continue
        work = run / "record" / s["build"]
        rp = replay(b["play"], b["seed"], b["viewport"], s.get("takeover_ms"), cmds, work, every_ms=every_ms)
        frames = work / "frames"
        frames.mkdir(parents=True, exist_ok=True)
        for i, (t, p, raw) in enumerate(rp["frames"], 1):
            with Image.open(p) as im:
                im = im.convert("RGB")
                bar = Image.new("RGB", (im.width, im.height + 24), (0, 0, 0))
                bar.paste(im, (0, 24))
                ImageDraw.Draw(bar).text((6, 5), f"game time {t / 1000:6.1f} s   input: {raw[:80]}", fill=(255, 255, 255))
                bar.save(frames / f"{i:06d}.jpg", quality=80)
        mp4 = run / "record" / f"{s['build']}.mp4"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(1000 / every_ms), "-i", str(frames / "%06d.jpg"),
                        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-pix_fmt", "yuv420p", str(mp4)], check=True)
        made[s["build"]] = str(mp4)
    _log(run, op="record", videos=len(made))
    return made


# ---------- `python -m harness panel` and `panel-score` ----------

def _fixed_setup(players, models):
    if models:
        raise SystemExit("there is no judging panel any more: agent players' own scores decide (harness/panel.py)")
    if players:
        raise SystemExit(f"the players are fixed by the calibrated set-up: {P.PLAYER_MODELS}")
    suffix = os.environ.get("HARNESS_BRANCH_SUFFIX")
    if not suffix:
        raise SystemExit("set HARNESS_BRANCH_SUFFIX to the branch-name suffix of the agent orchestrating the run (for example -b3d2)")
    return suffix


def run(build_a, build_b, brief_path, engine, out, players=None, models=None, via="auto"):
    """Two builds: plans on the first call, then lists the jobs waiting, then gives the pick.
    The brief and engine are not used: players get no description, and every
    build is played in the browser."""
    suffix = _fixed_setup(players, models)
    out = Path(out).resolve()
    if not _state_path(out).exists():
        out.mkdir(parents=True, exist_ok=True)
        write_json(out / "pairs.json", {"pairs": [{"id": "pair", "a": _cli_ref(build_a), "b": _cli_ref(build_b)}]})
        plan(out / "pairs.json", out, suffix)
    return _progress(out)


def _cli_ref(build):
    if isinstance(build, dict) or buildref.is_url(str(build)):
        return build
    return str(Path(build).resolve())


def _progress(out):
    st = load_state(out)
    if _never_started(st) and not pending(st):
        return {"status": "waiting for rechecks", "never_started": _never_started(st), "next": "panel_cmd recheck --build B for each"}
    if pending(st):
        return {"status": "waiting for players", "jobs": jobs(out), "next": "start each job as a cloud agent, then started, collect and check"}
    return {"status": "done", **score(out)}


def score_set(set_dir, out, players=None, models=None, via="auto"):
    """A calibration set: manifest.json {"pairs": [{"id", "build_a", "build_b", "preferred": a|b, "kind": decisive|close}]}."""
    suffix = _fixed_setup(players, models)
    set_dir, out = Path(set_dir), Path(out)
    man = read_json(set_dir / "manifest.json")
    if not _state_path(out).exists():
        out.mkdir(parents=True, exist_ok=True)
        pairs = [{"id": p["id"], "a": _set_ref(p["build_a"], set_dir), "b": _set_ref(p["build_b"], set_dir)} for p in man["pairs"]]
        write_json(out / "pairs.json", {"pairs": pairs})
        plan(out / "pairs.json", out, suffix)
    prog = _progress(out)
    if prog["status"] != "done":
        return prog
    truth = out / "truth.json"
    write_json(truth, {p["id"]: {"preferred": p["preferred"], "kind": p.get("kind", "decisive")} for p in man["pairs"]})
    return score(out, truth, EVALS_ROOT / "calibration" / "heldout-v1.yaml", record=True)


def _set_ref(ref, set_dir):
    if isinstance(ref, dict) or buildref.is_url(str(ref)):
        return ref
    return str((Path(set_dir) / ref).resolve())


def main(argv=None):
    ap = argparse.ArgumentParser(prog="harness.panel_cmd")
    ap.add_argument("op", choices=["plan", "jobs", "started", "collect", "check", "fail", "score", "never-started", "recheck",
                                   "look", "decide", "record", "status", "cleanup", "cost", "own-code"])
    ap.add_argument("--run", action="append", help="the run folder; score takes it more than once for a split run")
    ap.add_argument("--pairs")
    ap.add_argument("--suffix")
    ap.add_argument("--families", default=",".join(P.FAMILIES))
    ap.add_argument("--parts", default=P.SESSION, choices=(P.SESSION, str(P.FULL), str(P.ONE_PART)),
                    help="plan: session (both builds of a pair in one session, the default), or the single-build fallback's "
                         "parts per playthrough, 3 or 1")
    ap.add_argument("--heldout", help="plan: the preregistration whose run section picks and orders the pairs")
    ap.add_argument("--scores", help="look: a run's score.json")
    ap.add_argument("--full", help="decide: the full set-up's answer at the look (continue, pass or fail)")
    ap.add_argument("--one-part", help="decide: the one-part set-up's answer at the look")
    ap.add_argument("--session", help="decide: the session set-up's answer at the look")
    ap.add_argument("--build")
    ap.add_argument("--load-ms", type=int, default=RECHECK_LOAD_MS)
    ap.add_argument("--job")
    ap.add_argument("--agent")
    ap.add_argument("--why", default="")
    ap.add_argument("--fetch", action="append", default=[])
    ap.add_argument("--truth")
    ap.add_argument("--criteria")
    ap.add_argument("--record", action="store_true")
    ap.add_argument("--allow-setup-change", action="store_true", help="jobs: let a trial run go on after the set-up changed; it then never counts")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--genres", help="own-code: {pair: genre, or {\"a\": ..., \"b\": ...}} for runs planned without genres")
    a = ap.parse_args(argv)
    if a.op == "look":
        if not (a.scores and a.truth and a.criteria):
            ap.error("look needs --scores, --truth and --criteria")
        print(json.dumps(look(a.scores, a.truth, a.criteria), indent=1))
        return
    if not a.run:
        ap.error(f"{a.op} needs --run")
    if a.op == "own-code":
        idx = _index(a.fetch) if a.fetch else None
        print(json.dumps(own_code_parts([load_state(r) for r in a.run], idx, read_json(a.genres) if a.genres else None), indent=1))
        return
    if a.op != "score":
        if len(a.run) > 1:
            ap.error(f"{a.op} takes one --run")
        a.run = a.run[0]
    if a.op == "plan":
        if not a.pairs or not a.suffix:
            raise SystemExit("plan needs --pairs and --suffix (the branch-name suffix of the orchestrating agent)")
        parts = P.SESSION if a.parts == P.SESSION else int(a.parts)
        st = plan(a.pairs, a.run, a.suffix, families=tuple(a.families.split(",")), workers=a.workers, parts=parts, heldout=a.heldout)
        res = {"setup": st["setup"]["id"], "setups": {k: v["id"] for k, v in st["setups"].items()}, "pairs": len(st["pairs"]),
               "played": sum(1 for p in st["pairs"] if p["status"] == "played"), "sessions": len(st["sessions"]),
               "load": {bid: b["load_check"]["ok"] for bid, b in st["builds"].items()}}
    elif a.op == "jobs":
        res = [{k: v for k, v in j.items() if k != "prompt"} for j in jobs(a.run, allow_setup_change=a.allow_setup_change)]
    elif a.op == "started":
        started(a.run, a.job, a.agent)
        res = {"ok": True}
    elif a.op == "collect":
        res = collect(a.run, workers=a.workers)
    elif a.op == "check":
        res = check(a.run, a.fetch)
    elif a.op == "fail":
        fail(a.run, a.job, a.why)
        res = {"ok": True}
    elif a.op == "score":
        res = score(a.run, a.truth, a.criteria, a.record)
    elif a.op == "never-started":
        res = never_started(a.run)
    elif a.op == "recheck":
        if not a.build:
            ap.error("recheck needs --build")
        res = recheck(a.run, a.build, a.load_ms)
    elif a.op == "decide":
        res = decide(a.run, {k: v for k, v in (("session", a.session), ("full", a.full), ("one_part", a.one_part)) if v})
    elif a.op == "record":
        res = record(a.run)
    elif a.op == "status":
        res = status(a.run)
    elif a.op == "cost":
        res = cost(a.run)
    else:
        res = cleanup(a.run)
    print(json.dumps(res, indent=1, default=str))


if __name__ == "__main__":
    main()
