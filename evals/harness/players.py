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
STALL_MS = 3000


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

    def act(self, intents, window_ms=1000, note="", confused=None):
        """intents: [{"key": "ArrowLeft", "hold_ms": 300, "at_ms": 0}, ...]"""
        window_ms = max(200, min(2000, float(window_ms)))
        if confused:
            self.confusion.append({"t": self._t(), "why": confused})
        mu, sd = self.prof["reaction_ms"]
        reaction = max(120.0, self.rng.gauss(mu, sd))
        applied, dropped = [], []
        for it in intents or []:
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
        obs = self.stepper.step(applied, reaction + window_ms)
        self.steps += 1
        self._note_obs(obs, applied, reaction, note, intents=intents, dropped=dropped)
        done = self.steps >= self.max_steps or (obs.get("t") is not None and obs["t"] - self.t0 >= self.max_ms) or obs.get("ended")
        return {**self._public(obs), "done": bool(done)}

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
                self.deaths.append({"t": round((t or 0) / 1000, 2), "event": e["e"], "at": obs.get("player"), "shot": obs.get("shot")})
            if e["e"] in WIN_EVENTS:
                self.wins.append({"t": round((t or 0) / 1000, 2), "event": e["e"]})
        self.errors += obs.get("errors", [])
        pos = obs.get("player")
        moving_keys = [a for a in applied if a[2]]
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
