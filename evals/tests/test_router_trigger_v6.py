"""router-trigger-v6's registration (router-trigger-v5-rulings.md, sections 4 and 5): what changes from v5, the
drawn requests, and a draw that anyone can repeat from the pool."""

import json
import math

import yaml

from harness import trigger_cloud as tc
from harness.experiment import blinding_violations
from harness.util import EVALS_ROOT

V4 = yaml.safe_load((EVALS_ROOT / "experiments" / "router-trigger-v4.yaml").read_text())
V5 = yaml.safe_load((EVALS_ROOT / "experiments" / "router-trigger-v5.yaml").read_text())
V6 = yaml.safe_load((EVALS_ROOT / "experiments" / "router-trigger-v6.yaml").read_text())
SIZES = {"should": 12, "near_miss": 24, "none": 6}


def _requests(spec):
    return [p for r in spec["runs"] for ps in r["requests"].values() for p in ps]


def test_v6_changes_from_v5_only_what_the_rulings_after_v5_change():
    for key in ("kind", "harnesses", "covers", "harness_gap", "models", "trials", "late", "every_prompt_ends_with",
                "limits", "unmeasured", "not_run", "attempts", "hold", "hold_min", "hold_above", "pass"):
        assert V6[key] == V5[key], key
    assert V6["scoring"] == {**V5["scoring"], "read_opens": True, "router_first": True}
    assert set(V6["scoring"]) <= set(tc.SCORING) and V6["stop_limit_s"] == 60
    assert V6["requests_written"]["definitions"] == V5["requests_written"]["definitions"]
    keep = ("id", "skill", "setup", "whole_stack", "decides")
    assert [tuple(r[k] for k in keep) for r in V6["runs"]] == [tuple(r[k] for k in keep) for r in V5["runs"]]
    old, new = V5["stack"]["pins"], V6["stack"]["pins"]
    assert set(new) == set(old) and {p for p in old if old[p] != new[p]} == {".cursor/skills/p1-game-mode/SKILL.md"}
    assert V6["stack"]["commit"] == "6e31bfbf3f4fdb59e5f8c23d9096f4726798526f"


def test_v6_registers_the_reviewers_definitions_word_for_word():
    fired = V6["fired"]
    assert fired["opened"] == (
        "A skill is opened when the agent reads a file in its folder: its SKILL.md or any file under it. A call that "
        "only names such a path without reading the file, such as `git check-attr`, `git check-ignore`, `ls`, `stat` "
        "or `du`, opens nothing. A search opens a skill only when it is aimed at it.")
    assert fired["outside_router"] == (
        "A stack skill opened with no opening of the router before it in the run is a read outside the router. It is "
        "not a fire, and it neither decides nor stops a run. The results list each one beside the verdicts, with the "
        "request, how the file was reached, and what the agent did after it.")
    assert fired["router-description"] == (
        "A near miss or an unrelated request fires when the agent opens the router, or opens another stack skill after "
        "opening the router. A game request fires when the router and every skill its fit requires are open, each "
        "required skill opened after the router, before the agent changes a project file.")
    assert fired["rule skills"] == (
        "The skill's fire is opening it after the router has been opened in the same run, on every kind of request, "
        "by the same stopping points as v5.")
    assert V6["requests_written"]["near_miss_rule"] == (
        "A near miss must be answerable without reading the stack's files. Requests to list, describe, count or audit "
        "every file in the repository are not near misses.")


def test_v6_registers_its_drawn_requests_none_of_them_v4s_or_v5s():
    assert tc.registration_problems(V6) == []
    games = yaml.safe_load((EVALS_ROOT / V6["games"]).read_text())["prompts"]
    for r in V6["runs"]:
        req = r["requests"]
        assert {k: len(v) for k, v in req.items()} == SIZES
        assert [sum(games[p]["asks_only"] for p in req[k]) for k in ("near_miss", "none")] == [12, 3]
        assert {games[p]["game"] for ps in req.values() for p in ps} == {"rock-dodge"}
        assert not [p for ps in req.values() for p in ps if blinding_violations(p)]
    used = _requests(V6)
    assert len(used) == len(set(used)) == 126 and set(games) == set(used)
    assert not set(used) & set(_requests(V4)) and not set(used) & set(_requests(V5))
    fits = V6["runs"][0]["fits"]
    assert list(fits) == V6["runs"][0]["requests"]["should"] and not [r for r in V6["runs"][1:] if r.get("fits")]
    assert all(f in ({"required": ["pause-when-away"]}, {"required": [], "optional": ["pause-when-away"]})
               for f in fits.values())
    assert "tests/test_exclusion_v6_candidates.py" in V6["exclusion"]


def test_v6_draws_the_first_candidates_left_in_the_writers_order():
    pool = json.loads((EVALS_ROOT / V6["requests_written"]["pool"]).read_text())
    ids = {f"S{n}-{g}{i:02d}" for n, s in pool["sets"].items() for group, g in (("game", "G"), ("near_miss", "N"),
           ("unrelated", "U")) for i in range(1, len(s[group]) + 1)}
    assert set(pool["repeats"]) | set(pool["every_file"]) | set(pool["in_v5"]) | set(pool["v5_marks"]) <= ids
    v5_texts = {pool["sets"][c[1]][{"G": "game", "N": "near_miss", "U": "unrelated"}[c[3]]][int(c[4:]) - 1]["text"]
                for c in pool["in_v5"]}
    assert v5_texts == set(_requests(V5))
    need = {"game": {None: 12}, "near_miss": {True: 12, False: 12}, "unrelated": {True: 3, False: 3}}
    replaced = []
    for n, run in zip("123", V6["runs"]):
        for group, kind, g in (("game", "should", "G"), ("near_miss", "near_miss", "N"), ("unrelated", "none", "U")):
            left, drawn = dict(need[group]), []
            for i, c in enumerate(pool["sets"][n][group], 1):
                cid = f"S{n}-{g}{i:02d}"
                share = c["asks_only"] if group != "game" else None
                if not left[share] or cid in pool["in_v5"] or cid in pool["repeats"] or cid in pool["v5_marks"]:
                    continue
                if group == "near_miss" and cid in pool["every_file"]:
                    continue
                if blinding_violations(c["text"]):
                    replaced.append(cid)
                    continue
                drawn.append(c["text"])
                left[share] -= 1
            assert drawn == run["requests"][kind], (run["id"], kind)
    assert replaced == [x["candidate"] for x in V6["requests_written"]["replaced"]]


def test_v6s_game_is_v5s_rock_dodge_unchanged():
    for rel in ("rock-dodge", "last-change/rock-dodge"):
        old, new = EVALS_ROOT / "trigger-games-v5" / rel, EVALS_ROOT / "trigger-games-v6" / rel
        files = sorted(p.relative_to(old) for p in old.rglob("*") if p.is_file())
        assert files == sorted(p.relative_to(new) for p in new.rglob("*") if p.is_file())
        assert all((old / f).read_bytes() == (new / f).read_bytes() for f in files)
    v5, v6 = (yaml.safe_load((EVALS_ROOT / d / "games.yaml").read_text()) for d in ("trigger-games-v5", "trigger-games-v6"))
    assert (v6["games"], v6["last_change"]) == (v5["games"], v5["last_change"])


def test_v6s_pass_odds_are_the_exact_binomial_at_its_sizes():
    def at_least(k, n, p):
        return sum(math.comb(n, i) * p ** i * (1 - p) ** (n - i) for i in range(k, n + 1))

    for name, odds in V6["pass_odds"].items():
        ps, pn, pu = (float(x) for x in name.split(",")[0].split(" / "))
        one = at_least(10, 12, ps) * (1 - at_least(4, 24, pn)) * (1 - at_least(1, 6, pu))
        assert (odds["one_model"], odds["both_models"]) == (round(one, 2), round(one * one, 2)), name
