"""House-rule's sameness measures (checks/own-rule/check.yaml), so that the
skill can't pass by giving every build the same rule or the same design.

Grouping: the check labeller writes each build's rule in one sentence
(harness/ownrule.py). Three groupers from three families, sealed agents like
labellers, each sort the sentences of every build of one request into groups
that describe the same rule (checks/own-rule/GROUPING.md), shown under fresh
ids in shuffled order, with no arm. Two of the skill's builds share a rule
when at least MAJORITY of the groupers put them in one group. Pairs are
formed only between builds of the same builder model, and a build without a
rule shares none. The share of those pairs that share a rule, averaged over
the requests, may be at most PAIR_SHARE_MAX, fixed at registration; each
request's share is reported beside each grouper's own and the range with the
split pairs counted both ways.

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
# The groupers and their validation (check.yaml sameness.grouping, VALIDATION.md "The grouping step")
VOTERS = ("check", "ref-a", "ref-b")   # gemini-4-neon, grok-4.7 and muse-wonder-1.0
MAJORITY = 2
DISPUTED_MAX = 0.35
SAMPLE_MISSES_MAX = 1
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
    """{request: majority_share result}. The mean of the requests' shares
    decides: the skill passes at max_share or below."""
    shares = [r["share"] for r in per_request.values()]
    mean = sum(shares) / len(shares) if shares and None not in shares else None
    return {"requests": per_request, "mean": mean, "max_share": max_share, "pass": mean is not None and mean <= max_share}


def votes(groupings, ids):
    """For every pair of ids, how many of the groupings put it in one group."""
    shared = [together(g) for g in groupings]
    return {p: sum(p in t for t in shared) for p in map(frozenset, itertools.combinations(sorted(set(ids)), 2))}


def majority_share(groupings, skill_items, model_of, majority=MAJORITY):
    """One request, from each grouper's groups ({grouper: groups}): of the
    same-model pairs of the skill's builds, the share that at least majority
    of the groupers put in one group, which the bar reads; its range with the
    split pairs counted both ways, as different (only the pairs every grouper
    groups) and as the same (the pairs any grouper groups); and each grouper's
    own share."""
    pairs = same_model_pairs(skill_items, model_of)
    v = votes(groupings.values(), skill_items)
    count = lambda least: sum(v[p] >= least for p in pairs)
    share = lambda k: k / len(pairs) if pairs else None
    shared = count(majority)
    return {"builds": len(set(skill_items)), "pairs": len(pairs), "shared": shared, "share": share(shared),
            "range": [share(count(len(groupings))), share(count(1))],
            "by_grouper": {name: _share(together(g), pairs) for name, g in groupings.items()}}


def describe(grouping, models=None):
    """Each request's majority share as the verdict prints it, with its range
    and each grouper's own share beside it."""
    if models is None:
        models = {n: g["model"] for n, g in config()["sameness"]["grouping"]["groupers"].items()}
    lines = []
    for req, r in sorted(grouping["requests"].items()):
        if r.get("share") is None:
            lines.append(f"{req}: no pairs")
            continue
        line = f"{req}: {r['share']:.2f} shared by a majority"
        if r.get("range"):
            line += f"; {r['range'][0]:.2f} to {r['range'][1]:.2f} with the split pairs counted both ways"
        each = [f"{models.get(n, n)} {s:.2f}" for n, s in (r.get("by_grouper") or {}).items() if s is not None]
        lines.append(line + ("; " + ", ".join(each) if each else ""))
    return lines


def _set_report(by_grouper, ids, model_of, voters, majority):
    """One set of sentences: the majority's share, its range and each
    grouper's share, the voters' and any reported beside them; and the pairs
    any voter groups, with how many of them are disputed (grouped by some
    voters and not all)."""
    r = majority_share({n: by_grouper[n] for n in voters}, ids, model_of, majority)
    pairs = same_model_pairs(ids, model_of)
    r["by_grouper"].update({n: _share(together(g), pairs) for n, g in by_grouper.items() if n not in voters})
    v = votes([by_grouper[n] for n in voters], ids)
    grouped = [p for p, k in v.items() if k]
    r["any"], r["disputed"] = len(grouped), sum(v[p] < len(voters) for p in grouped)
    return r, v


def grouping_validation(groupings, model_of, plan_sets=None, fresh_sets=None, sample_sets=None, planned=None,
                        voters=VOTERS, majority=MAJORITY, disputed_max=DISPUTED_MAX,
                        sample_misses_max=SAMPLE_MISSES_MAX):
    """The grouping's validation (VALIDATION.md, "The grouping step").
    groupings: {grouper: {set: groups}}, the voters and any grouper reported
    beside them (composer-2.5, never a bar); plan_sets, fresh_sets and
    sample_sets: {set: ids}; planned: {sample set: [[ids planned to share a
    rule], ...]}.

    The plan sets, which the wording was written from, are reported only:
    each set's majority share, its range and each grouper's share, and the
    share of the pairs any voter groups that are disputed. The fresh sets
    pass when at most disputed_max of the pairs any voter groups are
    disputed. The sample sets pass when the majority groups every planned
    pair and no other, with at most sample_misses_max misses over all of
    them. The grouping is validated once both have passed; while either
    fails or isn't in, its share decides nothing."""
    out, problems = {}, []
    for kind, sets in (("plan", plan_sets), ("fresh", fresh_sets), ("sample", sample_sets)):
        if not sets:
            continue
        reports = {s: _set_report({n: g[s] for n, g in groupings.items() if n in voters or s in g}, ids, model_of,
                                  voters, majority) for s, ids in sets.items()}
        n_any = sum(r["any"] for r, _ in reports.values())
        n_disputed = sum(r["disputed"] for r, _ in reports.values())
        part = {"sets": {s: r for s, (r, _) in reports.items()},
                "disputed": {"pairs": n_disputed, "any": n_any, "share": n_disputed / n_any if n_any else None}}
        if kind == "fresh":
            part["pass"] = n_disputed <= disputed_max * n_any
            if not part["pass"]:
                problems.append(f"{n_disputed} of the {n_any} pairs any grouper groups in the fresh sets are disputed "
                                f"({n_disputed / n_any:.1%}), above {disputed_max:.0%}")
        elif kind == "sample":
            misses = []
            for s, (_, v) in reports.items():
                present = set(sets[s])
                want = {frozenset(p) for group in (planned or {}).get(s, [])
                        for p in itertools.combinations(sorted(set(group) & present), 2)}
                got = {p for p, k in v.items() if k >= majority}
                misses += [{"set": s, "pair": sorted(p), "miss": "planned, not grouped"} for p in sorted(want - got, key=sorted)]
                misses += [{"set": s, "pair": sorted(p), "miss": "grouped, not planned"} for p in sorted(got - want, key=sorted)]
            part["misses"], part["pass"] = misses, len(misses) <= sample_misses_max
            if not part["pass"]:
                problems.append(f"the majority misses the planned overlap on {len(misses)} pairs of the sample sets, "
                                f"more than {sample_misses_max}")
        out[kind] = part
    pending = [f"the {kind} sets aren't grouped yet" for kind in ("fresh", "sample") if kind not in out]
    return {"voters": list(voters), "majority": majority, **out, "problems": problems, "pending": pending,
            "validated": not problems and not pending}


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

def verdict(grouping, matchings, validation=None):
    """grouping: pair_shares() over each request's majority_share();
    matchings: {request: matching_test result, or None where the request's
    genre has no frozen dimensions}; validation: grouping_validation(). The
    reasons the skill fails sameness, for verdict.skill_verdict(...,
    sameness=...), and the grouping as printed (describe). A grouping that
    isn't validated decides nothing: its share is reported only, and the
    skill can't ship on it."""
    reasons, report = [], describe(grouping) if grouping is not None else []
    if grouping is not None and validation is not None and not validation["validated"]:
        why = "; ".join(validation["problems"] + validation["pending"])
        reasons.append(f"the grouping isn't validated ({why}), so its share decides nothing: it is reported only, "
                       "and the skill can't ship on it")
    elif grouping is not None and not grouping["pass"]:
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
    return {"grouping": grouping, "report": report, "validation": validation, "matchings": matchings,
            "reasons": reasons, "pass": not reasons}
