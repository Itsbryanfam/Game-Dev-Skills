"""Human A/B page: the deciding layer.

A person plays two unlabeled builds of the same brief and picks one. Both games
get the identical description (source canon C23); which build is "Game 1" is
random per pair, pair order is random per session, and build URLs are opaque
tokens. Every pick is appended to picks.jsonl on the server and kept in the
browser until the server confirms it.

The page needs no setup beyond a browser. Godot builds are played through a web
export, which needs Godot's web export templates on the machine that builds the
session.
"""

import functools
import http.server
import json
import random
import shutil
import threading
from pathlib import Path

from ..adapters import get_adapter
from ..stats import exact_p_greater, wilson
from ..util import now_iso, opaque_id, read_json, read_jsonl, write_json

PAGE = Path(__file__).parent / "page"


def build_session(exp, instances, out_name=None, seed=0, min_play_s=20):
    """instances: list of {"id", "x", "y"} where x and y are job ids (one pair each)."""
    sid = out_name or f"h{opaque_id(6)}"
    root = exp.out / "human" / sid
    pub = root / "public"
    if pub.exists():
        shutil.rmtree(pub)
    (pub / "b").mkdir(parents=True)
    rng = random.Random(f"{seed}|{sid}")
    jobs = {j["id"]: j for j in exp.jobs()}
    exported = {}
    skipped = []

    def export(job_id):
        if job_id in exported:
            return exported[job_id]
        job = jobs[job_id]
        token = opaque_id(10)
        adapter = get_adapter(job["engine"])
        entry = adapter.export_for_human(exp.out / "builds" / job_id, pub / "b" / token)
        exported[job_id] = (f"b/{token}/{Path(entry).name}" if entry else None)
        return exported[job_id]

    pairs, key = [], {}
    order = list(instances)
    rng.shuffle(order)
    for inst in order:
        ux, uy = export(inst["x"]), export(inst["y"])
        if not ux or not uy:
            skipped.append(inst["id"])
            continue
        brief = exp.cell(jobs[inst["x"]])["brief_obj"]
        x_first = rng.random() < 0.5
        pid = opaque_id(8)
        pairs.append({
            "pair": pid,
            "title": brief.title,
            "brief": brief.text,
            "controls": brief.controls,
            "game1": ux if x_first else uy,
            "game2": uy if x_first else ux,
        })
        key[pid] = {"instance": inst["id"], "x": inst["x"], "y": inst["y"], "game1_is_x": x_first}
    write_json(pub / "session.json", {"session": sid, "pairs": pairs, "min_play_s": min_play_s, "created": now_iso()})
    write_json(root / "key.json", key)
    return sid, len(pairs), skipped


class _Handler(http.server.SimpleHTTPRequestHandler):
    root: Path = None

    def log_message(self, *a):
        pass

    def translate_path(self, path):
        path = path.split("?", 1)[0].split("#", 1)[0]
        if path in ("/", "/index.html"):
            return str(PAGE / "index.html")
        if path in ("/app.js", "/style.css"):
            return str(PAGE / path.lstrip("/"))
        if path == "/api/session":
            return str(self.root / "public" / "session.json")
        if path.startswith("/b/"):
            target = (self.root / "public" / path.lstrip("/")).resolve()
            if str(target).startswith(str((self.root / "public").resolve())):
                return str(target)
        return str(self.root / "public" / "__missing__")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path.split("?")[0] != "/api/pick":
            self.send_error(404)
            return
        n = int(self.headers.get("content-length", 0))
        try:
            rec = json.loads(self.rfile.read(n))
            key = read_json(self.root / "key.json")
            if rec.get("pair") not in key or rec.get("choice") not in (1, 2):
                raise ValueError("unknown pair or bad choice")
        except Exception as e:
            self.send_error(400, str(e))
            return
        rec["received"] = now_iso()
        with open(self.root / "picks.jsonl", "a") as f:
            f.write(json.dumps(rec) + "\n")
        self.send_response(204)
        self.end_headers()


def serve(exp, session_id, port=8765, host="127.0.0.1", block=True):
    root = exp.out / "human" / session_id
    handler = type("H", (_Handler,), {"root": root})
    httpd = http.server.ThreadingHTTPServer((host, port), functools.partial(handler))
    if block:
        print(f"Human A/B page: http://{host}:{httpd.server_address[1]}/  (picks -> {root / 'picks.jsonl'})")
        httpd.serve_forever()
        return None
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd


def results(exp, session_id):
    """Picks mapped back to instances: x won or y won. One rater's picks are
    one taste; report raters separately when several people take part."""
    root = exp.out / "human" / session_id
    key = read_json(root / "key.json")
    out = []
    for p in read_jsonl(root / "picks.jsonl"):
        k = key.get(p["pair"])
        if not k:
            continue
        x_won = (p["choice"] == 1) == k["game1_is_x"]
        out.append({**k, "rater": p.get("rater"), "x_won": x_won, "close": p.get("close"), "note": p.get("note"),
                    "play1_s": p.get("play1_s"), "play2_s": p.get("play2_s"), "decide_s": p.get("decide_s")})
    return out


def summarize(picks, comparison_of):
    by = {}
    for p in picks:
        by.setdefault(comparison_of(p["instance"]), []).append(p)
    table = {}
    for comp, ps in by.items():
        k = sum(p["x_won"] for p in ps)
        n = len(ps)
        lo, hi = wilson(k, n)
        mins = [((p.get("play1_s") or 0) + (p.get("play2_s") or 0) + (p.get("decide_s") or 0)) / 60 for p in ps]
        table[comp] = {"n": n, "x_wins": k, "rate": k / n, "lo": lo, "hi": hi, "p_one_sided": exact_p_greater(k, n),
                       "minutes_per_pick": sum(mins) / len(mins) if mins else None}
    return table
