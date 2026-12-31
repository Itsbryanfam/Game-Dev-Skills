"""House-rule's sameness measures (checks/own-rule/check.yaml), so that the
skill can't pass by giving every build the same rule or the same design.

Grouping: the check labeller writes each build's rule in one sentence
(harness/ownrule.py). A grouper, a sealed agent like a labeller, sorts the
sentences of every build of one request into groups that describe the same
rule (checks/own-rule/GROUPING.md), shown under fresh ids in shuffled order,
with no arm. The most common rule may appear in at most max_share of the
skill's builds of the request, a share fixed at registration (house-rule's
prediction: at most 3 of 12).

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
MAX_SHARE = 0.25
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


def largest_group(groups, members):
    """How many of members (ids) the most common rule holds."""
    members = set(members)
    return max((sum(1 for i in g if i in members) for g in groups), default=0)


def grouping_result(groups, skill_items, n_skill_builds, max_share=MAX_SHARE):
    """One request, from groups of item ids (read_groupings): the most common
    rule's count among the skill's builds, and its share of all
    n_skill_builds of the request, whether they have a rule or not. It passes
    at max_share or below."""
    skill_items = set(skill_items)
    top = largest_group(groups, skill_items)
    share = top / n_skill_builds if n_skill_builds else None
    return {"largest": top, "builds": n_skill_builds, "with_rule": sum(i in skill_items for g in groups for i in g),
            "share": share, "max_share": max_share, "pass": share is not None and share <= max_share}


def together(groups):
    """The pairs of ids a grouping puts in the same group."""
    return {frozenset(p) for g in groups for p in itertools.combinations(sorted(set(g)), 2)}


def pair_agreement(check, refs, ids):
    """check: one grouping; refs: {name: grouping} of the reference groupers.
    A pair of ids is "same" when at least two references group them together.
    Agreement with that majority is counted separately on same and different
    pairs, so a grouping that keeps everything apart, or lumps everything
    together, can't score well on one by the size of the other."""
    pairs = [frozenset(p) for p in itertools.combinations(sorted(ids), 2)]
    sets = {n: together(g) for n, g in refs.items()}
    same = {p for p in pairs if sum(p in s for s in sets.values()) >= 2}

    def agree(t):
        return {"same": {"agree": sum(p in t for p in same), "n": len(same)},
                "different": {"agree": sum(p not in t for p in pairs if p not in same), "n": len(pairs) - len(same)}}

    return {"check": agree(together(check)), "labellers": {n: agree(s) for n, s in sets.items()}}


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

def verdict(groupings, matchings, max_share=MAX_SHARE):
    """groupings: {request: grouping_result}; matchings: {request:
    matching_test result, or None where the request's genre has no frozen
    dimensions}. The reasons the skill fails sameness, for
    verdict.skill_verdict(..., sameness=...)."""
    reasons = []
    for req, g in sorted(groupings.items()):
        if not g["pass"]:
            share = "no builds" if g["share"] is None else f"{g['largest']} of {g['builds']} ({g['share']:.0%})"
            reasons.append(f"{req}: the most common rule appears in {share} of the skill's builds, above {max_share:.0%}")
    for req, m in sorted(matchings.items()):
        if m and m.get("fails"):
            reasons.append(f"{req}: pairs of the skill's builds match each other on the frozen design dimensions more often "
                           f"than pairs of no-skill builds ({m['skill_rate']:.2f} vs {m['none_rate']:.2f}, "
                           f"p {m['p_more_alike']:.3f})")
    return {"groupings": groupings, "matchings": matchings, "reasons": reasons, "pass": not reasons}
