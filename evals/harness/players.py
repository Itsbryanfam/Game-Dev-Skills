"""Agent players: blind, human-like play on virtual time, with a play record.

A player sees what a person sees (the screen, the brief, the controls), decides
what to press for the next moment, and the session applies it the way a person
would: after a reaction delay, with some missed or wrong presses and uneven
holds. The record logs where the player died, stalled, got confused or gave up,
which is what the panel later reads.
"""

import json
import random
import time
from pathlib import Path

from .util import write_json


def _contact_sheet(shots, t0):
    """Frames from one queued stretch side by side, each labelled with its game time."""
    try:
        from PIL import Image, ImageDraw

        ims = [(t, Image.open(p).convert("RGB")) for t, p in shots if p]
        if not ims:
            return None
        w, h = ims[0][1].size
        cols = min(3, len(ims))
        rows = (len(ims) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * w, rows * (h + 18)), (15, 15, 15))
        draw = ImageDraw.Draw(sheet)
        for k, (t, im) in enumerate(ims):
            x, y = (k % cols) * w, (k // cols) * (h + 18)
            draw.text((x + 4, y + 3), f"{((t or 0) - (t0 or 0)) / 1000:.1f} s", fill=(230, 230, 230))
            sheet.paste(im.resize((w, h)), (x, y + 18))
        out = str(shots[-1][1]).replace(".jpg", "-stretch.jpg")
        sheet.save(out, quality=72)
        return out
    except Exception:
        return None


def _signature(path):
    """A 16x9 grey thumbnail of a screenshot, for telling whether the screen changed."""
    try:
        from PIL import Image

        with Image.open(path) as im:
            return list(im.convert("L").resize((16, 9)).getdata())
    except Exception:
        return None

# Tunable defaults. Simple visual reaction is about 200-250 ms; choosing what
# to do in a game adds to it, and novices are slower and sloppier.
SKILL = {
    "novice": {"reaction_ms": [420, 90], "miss": 0.10, "wrong": 0.05, "hold_jitter": 0.30},
    "average": {"reaction_ms": [300, 60], "miss": 0.05, "wrong": 0.02, "hold_jitter": 0.20},
    "expert": {"reaction_ms": [220, 40], "miss": 0.02, "wrong": 0.01, "hold_jitter": 0.10},
}
NEIGHBOR = {"ArrowLeft": "ArrowRight", "ArrowRight": "ArrowLeft", "ArrowUp": "Space", "Space": "ArrowUp",
            "KeyA": "KeyD", "KeyD": "KeyA", "KeyW": "KeyS", "KeyS": "KeyW"}
DEATH_EVENTS = {"hit", "death", "game_over", "die", "lose", "dead"}
WIN_EVENTS = {"goal", "win", "level_complete"}
DEATH_DEDUPE_MS = 100   # "hit" then "game_over" for one crash is one death
STALL_MS = 1500         # no movement while a direction is held
DIRECTION_KEYS = {"ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyA", "KeyD", "KeyW", "KeyS"}


class Session:
    def __init__(self, stepper, brief, skill, seed, record_dir, max_ms=40000, max_steps=40):
        self.stepper = stepper
        self.brief = brief
        self.skill = skill
        self.prof = SKILL[skill]
        self.rng = random.Random(f"player|{seed}|{skill}")
        self.dir = Path(record_dir)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.max_ms = max_ms
        self.max_steps = max_steps
        self.steps = 0
        self.t0 = None
        self.log = []
        self.deaths, self.wins, self.stalls, self.confusion, self.errors = [], [], [], [], []
        self.last_move_t = None
        self.last_pos = None
        self.wall0 = time.time()

    def begin(self):
        obs = self.stepper.start()
        self.t0 = obs["t"]
        self._note_obs(obs, [], 0.0, "")
        return self._public(obs)

    def act(self, intents, window_ms=1000, note="", confused=None, frames=1):
        """intents: [{"key": "ArrowLeft", "hold_ms": 300, "at_ms": 0}, ...]

        frames > 1 queues a longer stretch (up to 4 s): the inputs are played as
        planned, and the observation is one image with `frames` evenly spaced
        frames from that stretch, so a player sees what happened without a
        look per second. Fewer looks means fewer model turns per session."""
        frames = max(1, min(6, int(frames)))
        window_ms = max(200, min(4000 if frames > 1 else 2000, float(window_ms)))
        if confused:
            self.confusion.append({"t": self._t(), "why": confused})
        mu, sd = self.prof["reaction_ms"]
        reaction = max(120.0, self.rng.gauss(mu, sd))
        applied, dropped = [], []
        for it in intents or []:
            if it.get("click"):
                # A click, for games inside a page that need focus or a button press.
                if self.rng.random() < self.prof["miss"]:
                    dropped.append({"click": it["click"], "why": "missed"})
                    continue
                at = reaction + max(0.0, float(it.get("at_ms", 0)))
                if at < reaction + window_ms:
                    applied.append((round(at, 1), "Click", [float(v) for v in it["click"][:2]]))
                continue
            key = it.get("key")
            if not key:
                continue
            if self.rng.random() < self.prof["miss"]:
                dropped.append({"key": key, "why": "missed"})
                continue
            if key in NEIGHBOR and self.rng.random() < self.prof["wrong"]:
                dropped.append({"key": key, "why": f"pressed {NEIGHBOR[key]} instead"})
                key = NEIGHBOR[key]
            hold = float(it.get("hold_ms", 150)) * (1 + self.rng.uniform(-1, 1) * self.prof["hold_jitter"])
            at = reaction + max(0.0, float(it.get("at_ms", 0)))
            if at >= reaction + window_ms:
                continue
            end = min(at + max(40.0, hold), reaction + window_ms)
            applied += [(round(at, 1), key, True), (round(end, 1), key, False)]
        obs = self._play(applied, reaction + window_ms, frames)
        self.steps += 1
        self._note_obs(obs, applied, reaction, note, intents=intents, dropped=dropped)
        done = self.steps >= self.max_steps or (obs.get("t") is not None and obs["t"] - self.t0 >= self.max_ms) or obs.get("ended")
        return {**self._public(obs), "done": bool(done)}

    def _play(self, applied, total_ms, frames):
        if frames == 1:
            return self.stepper.step(applied, total_ms)
        cuts = [total_ms * (k + 1) / frames for k in range(frames)]
        shots, events, errors, obs, start = [], [], [], None, 0.0
        for end in cuts:
            part = [(a[0] - start, a[1], a[2]) for a in applied if start <= a[0] < end or (end == cuts[-1] and a[0] >= end)]
            obs = self.stepper.step(part, end - start)
            shots.append((obs.get("t"), obs.get("shot")))
            events += obs.get("events", [])
            errors += obs.get("errors", [])
            start = end
            if obs.get("ended"):
                break
        sheet = _contact_sheet(shots, self.t0)
        return {**obs, "shot": sheet or obs.get("shot"), "events": events, "errors": errors}

    def _t(self):
        return round((self.log[-1]["t"] if self.log else 0.0) / 1000, 2)

    def _note_obs(self, obs, applied, reaction, note, intents=None, dropped=None):
        t = (obs["t"] - self.t0) if obs.get("t") is not None and self.t0 is not None else None
        rec = {"step": self.steps, "t": t, "reaction_ms": round(reaction, 1), "intents": intents or [], "applied": applied,
               "noise": dropped or [], "player": obs.get("player"), "events": obs.get("events", []),
               "errors": obs.get("errors", []), "shot": obs.get("shot"), "note": note}
        self.log.append(rec)
        with open(self.dir / "steps.jsonl", "a") as f:
            f.write(json.dumps(rec) + "\n")
        for e in obs.get("events", []):
            if e["e"] in DEATH_EVENTS:
                et = e.get("t_ms", t)
                last = self.deaths[-1] if self.deaths else None
                if last is not None and last.get("_t_ms") is not None and et is not None and abs(et - last["_t_ms"]) <= DEATH_DEDUPE_MS:
                    last["events"].append(e["e"])
                    continue
                self.deaths.append({"t": round((t or 0) / 1000, 2), "event": e["e"], "events": [e["e"]], "_t_ms": et,
                                    "at": obs.get("player"), "shot": obs.get("shot")})
            if e["e"] in WIN_EVENTS:
                self.wins.append({"t": round((t or 0) / 1000, 2), "event": e["e"]})
        self.errors += obs.get("errors", [])
        pos = obs.get("player")
        if pos is None and obs.get("shot"):
            # No position hook (a game by URL, say): use the screen. A screen that
            # doesn't change while a direction is held reads as no movement.
            sig = _signature(obs["shot"])
            if sig is not None:
                prev = getattr(self, "_last_sig", None)
                self._last_sig = sig
                changed = prev is None or sum(abs(a - b) for a, b in zip(sig, prev)) / len(sig) > 1.5
                pos = {"x": float(self.steps * 10 if changed else getattr(self, "_screen_x", 0.0)), "y": 0.0}
                self._screen_x = pos["x"]
        moving_keys = [a for a in applied if a[2] is True and a[1] in DIRECTION_KEYS]
        if pos and self.last_pos is not None:
            moved = abs(pos["x"] - self.last_pos["x"]) + abs(pos["y"] - self.last_pos["y"]) > 2
            if moved or not moving_keys:
                self.last_move_t = t
            elif self.last_move_t is not None and t is not None and t - self.last_move_t >= STALL_MS:
                if not self.stalls or self.stalls[-1]["until"] < self.last_move_t / 1000:
                    self.stalls.append({"from": round(self.last_move_t / 1000, 2), "until": round(t / 1000, 2), "at": pos, "shot": obs.get("shot")})
                else:
                    self.stalls[-1]["until"] = round(t / 1000, 2)
        if pos:
            if self.last_pos is None:
                self.last_move_t = t
            self.last_pos = pos

    def _public(self, obs):
        happened = []
        for e in obs.get("events", []):
            v = e.get("v")
            if happened and happened[-1][0] == e["e"]:
                happened[-1][2] = v
                happened[-1][3] += 1
            else:
                happened.append([e["e"], v, v, 1])
        text = []
        for name, first, last, n in happened[-10:]:
            if first is not None and n > 1:
                text.append(f"{name} {first} to {last}")
            elif first is not None:
                text.append(f"{name} {first}")
            else:
                text.append(name if n == 1 else f"{name} x{n}")
        return {
            "t_s": round(((obs.get("t") or 0) - (self.t0 or 0)) / 1000, 2),
            "screen": obs.get("shot"),
            "you": obs.get("player"),
            "happened": text,
            "errors": obs.get("errors", [])[-3:],
        }

    def finish(self, player, notes="", rating=None, gave_up=None):
        try:
            self.stepper.close()
        except Exception:
            pass
        rec = {
            "player": player,
            "skill": self.skill,
            "profile": self.prof,
            "steps": self.steps,
            "virtual_s": round(((self.log[-1]["t"] or 0) if self.log else 0) / 1000, 2),
            "wall_s": round(time.time() - self.wall0, 1),
            "deaths": self.deaths,
            "wins": self.wins,
            "stalls": self.stalls,
            "confusion": self.confusion,
            "gave_up": gave_up,
            "errors": sorted(set(self.errors))[:20],
            "rating": rating,
            "notes": notes,
        }
        write_json(self.dir / "record.json", rec)
        return rec


def summarize_record(rec, steps=None, label="Player"):
    """Text the panel reads: what happened, not how it looked."""
    lines = [f"{label} ({rec['skill']} player): played {rec['virtual_s']} s of game time in {rec['steps']} moves."]
    if rec["deaths"]:
        lines.append("Died or was hit at: " + ", ".join(f"{d['t']} s ({d['event']})" for d in rec["deaths"][:12]))
    else:
        lines.append("Never died or got hit.")
    if rec["wins"]:
        lines.append("Reached the goal at: " + ", ".join(f"{w['t']} s" for w in rec["wins"]))
    if rec["stalls"]:
        lines.append("Stalled (pressing keys, not moving): " + ", ".join(f"{s['from']}-{s['until']} s" for s in rec["stalls"]))
    if rec["confusion"]:
        lines.append("Got confused: " + "; ".join(f"at {c['t']} s: {c['why']}" for c in rec["confusion"][:6]))
    if rec.get("gave_up"):
        lines.append(f"Gave up: {rec['gave_up']}")
    if rec.get("errors"):
        lines.append(f"Game errors seen: {len(rec['errors'])}")
    if rec.get("rating") is not None:
        lines.append(f"Rated the game {rec['rating']} out of 5.")
    if rec.get("notes"):
        lines.append(f"In their words: {rec['notes']}")
    if steps:
        moments = [s for s in steps if s.get("note")][:10]
        if moments:
            lines.append("Notes while playing: " + " | ".join(f"{(s['t'] or 0) / 1000:.1f} s: {s['note']}" for s in moments))
    return "\n".join(lines)
