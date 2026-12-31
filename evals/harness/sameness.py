"""House-rule's sameness measures (checks/own-rule/check.yaml), so that the
skill can't pass by giving every build the same rule or the same design.

Grouping: the check labeller writes each build's rule in one sentence
(harness/ownrule.py). A grouper, a sealed agent like a labeller, sorts the
sentences of every build of one request into groups that describe the same
rule (checks/own-rule/GROUPING.md), shown under fresh ids in shuffled order,
with no arm. Two of the skill's builds share a rule when they sit in one
group. Pairs are formed only between builds of the same builder model, and a
build without a rule shares none. The share of those pairs that share a rule,
averaged over the requests, may be at most PAIR_SHARE_MAX, fixed at
registration; each request's share is reported too.

Matching: pairs of the skill's builds of one request may not match each other
on the gap study's frozen design dimensions (checks/own-rule/dimensions.yaml,
from its frozen sameness checklist) more often than pairs of its no-skill
builds. Each build's choices come from the design sheet its labeller answers
from the recording (checks/own-rule/DESIGN-SHEET.md).
"""

import itertools
import random
import secrets
from collections import Counter
from pathlib import Path

import numpy as np

from .util import EVALS_ROOT, read_yaml, sha256_file, write_json

CHECK_DIR = EVALS_ROOT / "checks" / "own-rule"
PAIR_SHARE_MAX = 0.10
# The grouper's validation (checks/own-rule/VALIDATION.md, check.yaml sameness.grouping.validation)
DECIDERS = ("ref-a", "ref-b")
UNDECIDED_MAX = 0.15
DECIDED_SETS_MIN = 8
SIDE_MISSES_MAX = 1
YES_NO = {"yes": 1, "y": 1, "true": 1, "1": 1, "no": 0, "n": 0, "false": 0, "0": 0}
UNKNOWN = ("", "?", "unknown", "not shown", "can't tell", "cannot tell")


def config():
    return read_yaml(CHECK_DIR / "check.yaml")


# ---------- grouping ----------

def make_grouping_sets(sets, out_dir, key_path, seed):
    """sets: {set name (a request): {"genre": label, "rules": {item id:
    one-sentence rule}}}. Writes out_dir/rules/<file>.json for each set, its
    sentences under fresh ids in shuffled order, and out_dir/TASK.md. Files
    get fresh names too, so a grouper sees no request id. The key (file ->
    set, and each fresh id -> item) goes to key_path, outside out_dir."""
    out, key_path = Path(out_dir).resolve(), Path(key_path).resolve()
    if out in key_path.parents:
        raise ValueError("the key must stay outside the grouping set")
    rng = random.Random(seed)
    key, used = {}, set()

    def fresh(prefix):
        while True:
            v = prefix + secrets.token_hex(3)
            if v not in used:
                used.add(v)
                return v

    for name in sorted(sets):
        items = sorted(sets[name]["rules"].items())
        rng.shuffle(items)
        f, ids, shown = fresh("set-"), {}, {}
        for item, sentence in items:
            rid = fresh("r")
            ids[rid], shown[rid] = item, sentence
        write_json(out / "rules" / f"{f}.json", {"genre": sets[name]["genre"], "rules": shown})
        key[f] = {"set": name, "rules": ids}
    (out / "TASK.md").write_text((CHECK_DIR / "GROUPING.md").read_text().replace("{k}", str(len(key))))
    write_json(key_path, key)
    return key


def push_grouping_set(set_dir, branch, repo):
    """A branch that holds only the sets of rules and their TASK.md."""
    from .labelcheck import push_label_set

    push_label_set(set_dir, None, branch, repo, folder="rules", text=(Path(set_dir) / "TASK.md").read_text())


def grouper_prompt(handin_branch):
    from .sealed import NO_QUESTIONS, RULE, hand_in

    return (f"{RULE}\n\nYour checkout holds sets of sentences to group. TASK.md says what to do; follow it exactly.\n\n"
            f"{NO_QUESTIONS}\n\n{hand_in(handin_branch, 'groups.json')}\n")


def collect_groups(handin_branch, dest, repo):
    """Copy a grouper's groups.json, verify it and delete its hand-in branch."""
    import json

    from .sealed import collect_and_delete

    files, ok = collect_and_delete(handin_branch, ["groups.json"], dest, repo)
    if not ok:
        raise SystemExit(f"groups on {handin_branch} could not be verified; the branch is kept")
    return json.loads((Path(dest) / "groups.json").read_text())


def read_groupings(answer, key):
    """A grouper's groups.json, per set: {set name: (groups of item ids,
    problems)}. A file with no answer is all problems: every id alone."""
    out = {}
    for f, k in key.items():
        groups, problems = parse_groups((answer or {}).get(f), list(k["rules"]))
        out[k["set"]] = ([[k["rules"][i] for i in g] for g in groups], problems)
    return out


def parse_groups(answer, ids):
    """(groups, problems): groups as lists of ids, every id in exactly one. An
    id in no group becomes a group of its own and an id already placed stays
    in its first group; unknown ids are dropped. Each is listed as a problem."""
    ids, placed, groups, problems = set(ids), set(), [], []
    raw = answer.get("groups") if isinstance(answer, dict) else None
    if not isinstance(raw, list):
        raw, problems = [], ["the answer has no list of groups"]
    for g in raw:
        members = g.get("ids") if isinstance(g, dict) else None
        keep = []
        for i in members if isinstance(members, list) else []:
            if i not in ids:
                problems.append(f"unknown id {i}")
            elif i in placed:
                problems.append(f"{i} is in more than one group")
            else:
                placed.add(i)
                keep.append(i)
        if keep:
            groups.append(keep)
    for i in sorted(ids - placed):
        problems.append(f"{i} is in no group")
        groups.append([i])
    return groups, problems


def together(groups):
    """The pairs of ids a grouping puts in the same group."""
    return {frozenset(p) for g in groups for p in itertools.combinations(sorted(set(g)), 2)}


def same_model_pairs(items, model_of):
    """Every pair of items (builds) made by the same builder model."""
    by_model = {}
    for i in sorted(set(items)):
        by_model.setdefault(model_of[i], []).append(i)
    return [frozenset(p) for ids in by_model.values() for p in itertools.combinations(ids, 2)]


def _share(shared_pairs, pairs):
    return sum(p in shared_pairs for p in pairs) / len(pairs) if pairs else None


def pair_share(groups, skill_items, model_of):
    """One request, from groups of item ids (read_groupings): of the pairs of
    the skill's builds made by the same builder model, the share that share a
    rule. skill_items is every with-skill build of the request, with a rule or
    without one; a build without a rule is in no group and shares none. Other
    arms' builds in the groups are left out."""
    pairs = same_model_pairs(skill_items, model_of)
    shared = together(groups)
    n = sum(p in shared for p in pairs)
    return {"builds": len(set(skill_items)), "pairs": len(pairs), "shared": n, "share": n / len(pairs) if pairs else None}


def pair_shares(per_request, max_share=PAIR_SHARE_MAX):
    """{request: pair_share result}. The mean of the requests' shares decides:
    the skill passes at max_share or below."""
    shares = [r["share"] for r in per_request.values()]
    mean = sum(shares) / len(shares) if shares and None not in shares else None
    return {"requests": per_request, "mean": mean, "max_share": max_share, "pass": mean is not None and mean <= max_share}


def decided_pairs(first, second, ids):
    """Two reference groupings decide each pair of ids: the same when both put
    it in one group, different when both keep it apart, and undecided when
    they disagree. Returns (same, different, undecided)."""
    a, b = together(first), together(second)
    pairs = {frozenset(p) for p in itertools.combinations(sorted(ids), 2)}
    same = {p for p in pairs if p in a and p in b}
    undecided = {p for p in pairs if (p in a) != (p in b)}
    return same, pairs - same - undecided, undecided


def _agreement(tallies):
    total = {}
    for t in tallies:
        for n, kinds in t.items():
            for k, (a, m) in kinds.items():
                total.setdefault(n, {}).setdefault(k, [0, 0])
                total[n][k][0] += a
                total[n][k][1] += m
    return {n: {k: {"agree": a, "n": m, "rate": a / m if m else None} for k, (a, m) in v.items()}
            for n, v in total.items()}


def _undecided(entries, undecided_max, where=""):
    n_und = sum(e["undecided_pairs"] for e in entries)
    n_either = sum(e["either_same"] for e in entries)
    share = n_und / n_either if n_either else None
    problem = (f"the deciding references disagree on {n_und} of the {n_either} pairs either groups together{where} "
               f"({share:.0%}), above {undecided_max:.0%}: the question needs more work"
               if share is not None and share > undecided_max else None)
    return {"pairs": n_und, "either_same": n_either, "share": share}, problem


def grouping_validation(check, refs, sets, model_of, deciders=DECIDERS, fresh_sets=(), max_share=PAIR_SHARE_MAX,
                        agreement_min=0.85, undecided_max=UNDECIDED_MAX, decided_sets_min=DECIDED_SETS_MIN,
                        side_misses_max=SIDE_MISSES_MAX):
    """The grouper's validation on sets of sentences with known overlap.
    check: {set: groups}; refs: {reference: {set: groups}}; sets: {set: ids}.
    The two deciders decide each pair (decided_pairs); the check's agreement
    is counted on the decided pairs alone, apart on same and different ones,
    so a grouping that lumps or splits everything can't score on one kind by
    the size of the other. An undecided pair stays out of the agreement and
    the shares, and is listed with every other grouper's answer on it.

    Each set's share of same-model pairs that share a rule is worked out with
    its undecided pairs counted both ways (as different, then as the same):
    a set whose two shares fall on both sides of max_share is undecided. On
    the sets whose overlap is known, at least decided_sets_min must be
    decided, and the check must be on the references' side on every decided
    set but at most side_misses_max. For an undecided set it is reported
    whether the check's share lies between the two.

    fresh_sets were made after the question's wording last changed, and
    nobody read them before they were grouped: the undecided bar holds on
    their pairs on their own as well as on all pairs together, and their
    sides are reported without counting toward the decided sets or the
    misses. Returns the figures and the problems found."""
    others = [n for n in refs if n not in deciders]
    fresh = [s for s in sets if s in set(fresh_sets)]
    per_set, listed, tallies = {}, [], {}
    for s, ids in sets.items():
        same, different, undecided = decided_pairs(refs[deciders[0]][s], refs[deciders[1]][s], ids)
        grouped = {"check": together(check[s]), **{n: together(refs[n][s]) for n in others}}
        tallies[s] = {n: {"same": [len(same & t), len(same)], "different": [len(different - t), len(different)]}
                      for n, t in grouped.items()}
        first = together(refs[deciders[0]][s])
        for p in sorted(undecided, key=sorted):
            listed.append({"set": s, "pair": sorted(p), "grouped_by": deciders[0] if p in first else deciders[1],
                           **{n: p in t for n, t in grouped.items()}})
        pairs = set(same_model_pairs(ids, model_of))
        n, n_same, n_und = len(pairs), len(same & pairs), len(undecided & pairs)
        entry = {"pairs": n, "same": n_same, "undecided": n_und, "different": n - n_same - n_und,
                 "either_same": len(same) + len(undecided), "undecided_pairs": len(undecided),
                 "share": n_same / (n - n_und) if n - n_und else None,
                 "bounds": [n_same / n, (n_same + n_und) / n] if n else None,
                 "check_share": _share(grouped["check"], pairs), "fresh": s in fresh}
        low, high = entry["bounds"] or (None, None)
        entry["decided"] = low is not None and (low <= max_share) == (high <= max_share)
        if entry["decided"]:
            entry["side"] = "at or below" if low <= max_share else "above"
            entry["check_on_side"] = (entry["check_share"] <= max_share) == (low <= max_share)
        elif low is not None:
            entry["check_between"] = low <= entry["check_share"] <= high
        per_set[s] = entry
    agreement = _agreement(tallies.values())
    side_sets = [s for s in sets if s not in fresh]
    decided = [s for s in side_sets if per_set[s]["decided"]]
    misses = [s for s in decided if not per_set[s]["check_on_side"]]
    undecided_all, problem_all = _undecided(per_set.values(), undecided_max)
    problems = [problem_all] if problem_all else []
    fresh_report = None
    if fresh:
        undecided_fresh, problem_fresh = _undecided([per_set[s] for s in fresh], undecided_max, " in the fresh sets")
        problems += [problem_fresh] if problem_fresh else []
        fresh_decided = [s for s in fresh if per_set[s]["decided"]]
        fresh_report = {"sets": fresh, "undecided": undecided_fresh,
                        "agreement": _agreement(tallies[s] for s in fresh)["check"],
                        "decided_sets": len(fresh_decided),
                        "check_misses": [s for s in fresh_decided if not per_set[s]["check_on_side"]]}
    for k in ("same", "different"):
        a = agreement["check"][k]
        if a["rate"] is None or a["rate"] < agreement_min:
            problems.append(f"the check agrees with the references on {a['agree']} of {a['n']} {k} pairs, "
                            f"below {agreement_min:.0%}")
    if len(decided) < decided_sets_min:
        problems.append(f"{len(decided)} of {len(side_sets)} sets are decided, fewer than {decided_sets_min}")
    if len(misses) > side_misses_max:
        problems.append(f"the check is off the references' side of {max_share:.2f} on {len(misses)} decided sets "
                        f"({', '.join(misses)}), more than {side_misses_max}")
    return {"deciders": list(deciders), "agreement": agreement, "undecided": {**undecided_all, "list": listed},
            "sets": per_set, "decided_sets": len(decided), "side_sets": len(side_sets), "check_misses": misses,
            "fresh": fresh_report, "max_share": max_share, "problems": problems}


# ---------- matching ----------

def dimensions():
    return read_yaml(CHECK_DIR / "dimensions.yaml")


def checklist_intact():
    d = dimensions()
    return sha256_file(CHECK_DIR / d["checklist"]) == d["checklist_sha256"]


def dimension_specs(genre):
    return {d["id"]: d for d in dimensions()["genres"][genre]["dimensions"]}


def compared(request):
    """The dimensions a request's builds are compared on, or None when its
    genre has no frozen dimensions."""
    m = (config().get("matching") or {}).get("requests", {}).get(request)
    return list(m["compared"]) if isinstance(m, dict) and m.get("compared") else None


def normalize(spec, value):
    """A design-sheet answer as a comparable value: yes/no as 1/0, a count as
    an integer, a listed option as itself, free text in lower case; "?" and
    anything that isn't an answer as None."""
    if value is None:
        return None
    v = " ".join(str(value).strip().lower().split())
    if v in UNKNOWN:
        return None
    kind = spec.get("answer")
    if kind == "yes_no":
        return YES_NO.get(v)
    if kind == "count":
        try:
            return int(float(v))
        except ValueError:
            return None
    if isinstance(kind, list):
        return v if v in [str(o).lower() for o in kind] else None
    if kind == "text":
        return "none" if v in ("none", "no", "nothing") else v
    return None


def design_codes(entry, genre):
    """One game's design sheet as {dimension: value or None}."""
    entry = entry if isinstance(entry, dict) else {}
    return {d: normalize(spec, entry.get(d)) for d, spec in dimension_specs(genre).items()}


def pair_match(a, b, dims):
    """Matches and dimensions known for both: the gap study's pair_match."""
    known = [(a.get(d), b.get(d)) for d in dims if a.get(d) is not None and b.get(d) is not None]
    return sum(x == y for x, y in known), len(known)


def _rates(codes, ids, dims):
    n = len(ids)
    rate = np.full((n, n), np.nan)
    for i, j in itertools.combinations(range(n), 2):
        m, k = pair_match(codes[ids[i]], codes[ids[j]], dims)
        if k:
            rate[i, j] = m / k
    return rate


def _arm_means(rate, known, lab):
    out = []
    for side in (lab, ~lab):
        mask = known & np.outer(side, side)
        c = int(mask.sum())
        out.append(float(rate[mask].sum() / c) if c else float("nan"))
    return out


def matching_test(codes, arm_of, stratum_of, dims, skill="skill", none="none", n_perm=10000, seed=0, alpha=0.05):
    """Builds of one request. Do pairs of the skill's builds match each other
    on dims more often than pairs of its no-skill builds? The mean match rate
    over every pair within each arm (pairs with no dimension known for both
    left out), skill minus none, and a one-sided permutation p that reassigns
    the two arms' labels among the builds within each stratum (engine and
    builder model). It fails when p < alpha."""
    ids = sorted(i for i in codes if arm_of.get(i) in (skill, none))
    rate = _rates(codes, ids, dims)
    known = ~np.isnan(rate)
    rate = np.nan_to_num(rate)
    lab = np.array([arm_of[i] == skill for i in ids], dtype=bool)
    ms, mn = _arm_means(rate, known, lab)
    out = {"skill_rate": ms, "none_rate": mn, "builds": {skill: int(lab.sum()), none: int((~lab).sum())},
           "pairs_known": {skill: int((known & np.outer(lab, lab)).sum()), none: int((known & np.outer(~lab, ~lab)).sum())},
           "dimensions": list(dims), "alpha": alpha, "n_perm": n_perm}
    if np.isnan(ms) or np.isnan(mn):
        return {**out, "diff": None, "p_more_alike": None, "fails": False, "why": "no pair in an arm has a dimension known for both"}
    diff = ms - mn
    strata = {}
    for k, i in enumerate(ids):
        strata.setdefault(stratum_of.get(i), []).append(k)
    groups = [np.array(v) for v in strata.values()]
    rng = np.random.default_rng(seed)
    ge = valid = 0
    for _ in range(n_perm):
        perm = lab.copy()
        for g in groups:
            perm[g] = rng.permutation(perm[g])
        a, b = _arm_means(rate, known, perm)
        if np.isnan(a) or np.isnan(b):
            continue
        valid += 1
        ge += a - b >= diff - 1e-12
    p = (ge + 1) / (valid + 1)
    return {**out, "diff": diff, "p_more_alike": p, "fails": p < alpha}


def dimension_agreement(check, refs, ids, genre, labellers_min=0.80, agreement_min=0.85):
    """Design sheets of the validation games. For each dimension, the value at
    least two of the three reference labellers gave is the shared one; each
    labeller's and the check labeller's agreement with it, over the games
    that have one. A dimension stays in the comparison only where at least two
    references meet labellers_min and the check meets agreement_min."""
    specs = dimension_specs(genre)
    out = {}
    for d, spec in specs.items():
        shared = {}
        for g in ids:
            votes = Counter(normalize(spec, (r.get(g) or {}).get(d)) for r in refs.values())
            votes.pop(None, None)
            top = votes.most_common(1)
            if top and top[0][1] >= 2:
                shared[g] = top[0][0]
        rate = lambda lab: (sum(normalize(spec, (lab.get(g) or {}).get(d)) == v for g, v in shared.items()) / len(shared)
                            if shared else None)
        per = {n: rate(r) for n, r in refs.items()}
        c = rate(check)
        out[d] = {"n": len(shared), "check": c, "labellers": per,
                  "keep": bool(shared) and c is not None and c >= agreement_min
                  and sum(1 for v in per.values() if v is not None and v >= labellers_min) >= 2}
    return out


# ---------- the verdict's sameness clause ----------

def verdict(grouping, matchings):
    """grouping: pair_shares(); matchings: {request: matching_test result, or
    None where the request's genre has no frozen dimensions}. The reasons the
    skill fails sameness, for verdict.skill_verdict(..., sameness=...)."""
    reasons = []
    if grouping is not None and not grouping["pass"]:
        per = ", ".join(f"{req} " + ("no pairs" if r["share"] is None else f"{r['share']:.2f}")
                        for req, r in sorted(grouping["requests"].items()))
        mean = "can't be computed" if grouping["mean"] is None else f"is {grouping['mean']:.2f}"
        reasons.append(f"the share of same-model pairs of the skill's builds that share a rule {mean} over the requests "
                       f"({per}), above {grouping['max_share']:.2f}")
    for req, m in sorted(matchings.items()):
        if m and m.get("fails"):
            reasons.append(f"{req}: pairs of the skill's builds match each other on the frozen design dimensions more often "
                           f"than pairs of no-skill builds ({m['skill_rate']:.2f} vs {m['none_rate']:.2f}, "
                           f"p {m['p_more_alike']:.3f})")
    return {"grouping": grouping, "matchings": matchings, "reasons": reasons, "pass": not reasons}
