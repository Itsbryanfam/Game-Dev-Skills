"""Statistics: intervals, paired effects, pairwise win rates, agreement, power.

Conventions: intervals are two-sided at `conf` (default 0.90), so "lower bound
above 0.5" is a one-sided test at 5%. Bootstrap resamples pairs within each
stratum (brief x engine), so estimates are conditional on the brief set.
"""

import math

import numpy as np

Z = {0.80: 1.2816, 0.90: 1.6449, 0.95: 1.9600, 0.99: 2.5758}


def z_for(conf):
    return Z.get(round(conf, 2)) or float(np.sqrt(2) * _erfinv(conf))


def _erfinv(y):
    a = 0.147
    ln = math.log(1 - y * y)
    t = 2 / (math.pi * a) + ln / 2
    return math.copysign(math.sqrt(math.sqrt(t * t - ln / a) - t), y)


def wilson(k, n, conf=0.90):
    if n == 0:
        return (None, None)
    z = z_for(conf)
    p = k / n
    den = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / den
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (max(0.0, centre - half), min(1.0, centre + half))


def _strata_index(strata):
    groups = {}
    for i, s in enumerate(strata):
        groups.setdefault(s, []).append(i)
    return [np.array(v) for v in groups.values()]


def bootstrap(values, strata=None, stat=np.mean, n_boot=10000, conf=0.90, seed=0):
    """Percentile bootstrap. Returns (estimate, lo, hi, samples)."""
    x = np.asarray(values, dtype=float)
    if len(x) == 0:
        return (None, None, None, np.array([]))
    rng = np.random.default_rng(seed)
    groups = _strata_index(strata if strata is not None else [0] * len(x))
    boots = np.empty(n_boot)
    for b in range(n_boot):
        idx = np.concatenate([g[rng.integers(0, len(g), len(g))] for g in groups])
        boots[b] = stat(x[idx])
    lo, hi = np.percentile(boots, [(1 - conf) / 2 * 100, (1 + conf) / 2 * 100])
    return (float(stat(x)), float(lo), float(hi), boots)


def boot_p_two_sided(boots, null=0.0):
    if len(boots) == 0:
        return None
    below = np.mean(boots <= null)
    above = np.mean(boots >= null)
    return float(min(1.0, 2 * min(below, above)))


def paired_effect(xs, ys, strata=None, conf=0.90, seed=0):
    """x - y for paired observations; drops pairs with a missing value."""
    keep = [i for i, (a, b) in enumerate(zip(xs, ys)) if a is not None and b is not None and not (isinstance(a, float) and math.isnan(a)) and not (isinstance(b, float) and math.isnan(b))]
    if not keep:
        return {"n": 0}
    d = np.array([xs[i] - ys[i] for i in keep], dtype=float)
    st = [strata[i] for i in keep] if strata is not None else None
    est, lo, hi, boots = bootstrap(d, st, conf=conf, seed=seed)
    sd = float(np.std(d, ddof=1)) if len(d) > 1 else float("nan")
    dz = est / sd if sd and sd > 0 else None
    sdx = np.std([xs[i] for i in keep], ddof=1) if len(keep) > 1 else float("nan")
    sdy = np.std([ys[i] for i in keep], ddof=1) if len(keep) > 1 else float("nan")
    s_av = (sdx + sdy) / 2 if np.isfinite(sdx) and np.isfinite(sdy) else float("nan")
    g_av = None
    if s_av and np.isfinite(s_av) and s_av > 0:
        n = len(d)
        g_av = float(est / s_av * (1 - 3 / (4 * (n - 1) - 1))) if n > 2 else float(est / s_av)
    return {
        "n": len(d),
        "diff": est,
        "lo": lo,
        "hi": hi,
        "p": boot_p_two_sided(boots),
        "d_z": dz,
        "g_av": g_av,
        "mean_x": float(np.mean([xs[i] for i in keep])),
        "mean_y": float(np.mean([ys[i] for i in keep])),
    }


def win_rate(scores, strata=None, conf=0.90, seed=0):
    """scores in [0, 1] per comparison (1 = x won both orders)."""
    s = [v for v in scores if v is not None]
    if not s:
        return {"n": 0}
    st = [strata[i] for i, v in enumerate(scores) if v is not None] if strata is not None else None
    est, lo, hi, boots = bootstrap(s, st, conf=conf, seed=seed)
    return {
        "n": len(s),
        "rate": est,
        "lo": lo,
        "hi": hi,
        "p": boot_p_two_sided(boots, 0.5),
        "x_wins": int(sum(v == 1.0 for v in s)),
        "y_wins": int(sum(v == 0.0 for v in s)),
        "split": int(sum(0.0 < v < 1.0 for v in s)),
    }


def wilcoxon_signed_rank(diffs, alternative="two-sided"):
    """Exact Wilcoxon signed-rank p (zeros dropped, average ranks for ties).
    alternative: "two-sided", "greater" (differences tend to be positive) or
    "less". Small-sample safe where the percentile bootstrap is too narrow."""
    d = [x for x in diffs if x is not None and abs(x) > 1e-12]
    n = len(d)
    if n == 0:
        return None
    order = sorted(range(n), key=lambda i: abs(d[i]))
    ranks = [0.0] * n
    i = 0
    while i < n:
        j = i
        while j + 1 < n and abs(abs(d[order[j + 1]]) - abs(d[order[i]])) < 1e-12:
            j += 1
        r = (i + j) / 2 + 1
        for k in range(i, j + 1):
            ranks[order[k]] = r
        i = j + 1
    w_plus = sum(r for r, x in zip(ranks, d) if x > 0)
    # Exact null distribution of W+ over sign flips, on doubled ranks (integers).
    r2 = [int(round(2 * r)) for r in ranks]
    total = sum(r2)
    dist = {0: 1}
    for r in r2:
        nxt = dict(dist)
        for s, c in dist.items():
            nxt[s + r] = nxt.get(s + r, 0) + c
        dist = nxt
    obs = int(round(2 * w_plus))
    if alternative == "greater":
        return min(1.0, sum(c for s, c in dist.items() if s >= obs) / 2**n)
    if alternative == "less":
        return min(1.0, sum(c for s, c in dist.items() if s <= obs) / 2**n)
    mean = total / 2
    extreme = abs(obs - mean)
    p = sum(c for s, c in dist.items() if abs(s - mean) >= extreme - 1e-9) / 2**n
    return min(1.0, p)


def fisher_one_sided(k1, n1, k0, n0):
    """Exact one-sided p that group 1's rate (k1 of n1) is above group 0's (k0 of n0)."""
    total, k = n1 + n0, k1 + k0
    if n1 == 0 or n0 == 0 or k == 0:
        return 1.0
    denom = math.comb(total, k)
    return min(1.0, sum(math.comb(n1, i) * math.comb(n0, k - i) for i in range(k1, min(n1, k) + 1)) / denom)


def mcnemar_one_sided(x_only, y_only):
    """Exact one-sided McNemar p that x fails more often than y."""
    n = x_only + y_only
    if n == 0:
        return 1.0
    return min(1.0, sum(math.comb(n, i) for i in range(x_only, n + 1)) / 2**n)


def holm(pvals: dict, alpha=0.10, none_as_one=False):
    """Holm step-down adjustment. With none_as_one, a family member that could
    not be tested (no variation) counts as p = 1, so the family's size is the
    one fixed in advance rather than whatever the data allowed."""
    if none_as_one:
        pvals = {k: (1.0 if p is None else p) for k, p in pvals.items()}
    items = sorted((p, k) for k, p in pvals.items() if p is not None)
    m = len(items)
    out = {}
    running = 0.0
    for i, (p, k) in enumerate(items):
        adj = min(1.0, (m - i) * p)
        running = max(running, adj)
        out[k] = running
    return {k: {"p_holm": v, "reject": v < alpha} for k, v in out.items()}


def newcombe_paired(both, x_only, y_only, neither, conf=0.90):
    """Difference of paired proportions (x minus y) with Newcombe's (1998)
    method 10 score interval. The percentile bootstrap is too narrow for paired
    yes/no outcomes with few discordant pairs."""
    n = both + x_only + y_only + neither
    if n == 0:
        return {"n": 0}
    p1, p2 = (both + x_only) / n, (both + y_only) / n
    l1, u1 = wilson(both + x_only, n, conf)
    l2, u2 = wilson(both + y_only, n, conf)
    margins = [(both + x_only), (y_only + neither), (both + y_only), (x_only + neither)]
    phi = 0.0
    if all(m > 0 for m in margins):
        phi = (both * neither - x_only * y_only) / math.sqrt(margins[0] * margins[1] * margins[2] * margins[3])
    d = p1 - p2
    delta = math.sqrt(max(0.0, (p1 - l1) ** 2 - 2 * phi * (p1 - l1) * (u2 - p2) + (u2 - p2) ** 2))
    eps = math.sqrt(max(0.0, (u1 - p1) ** 2 - 2 * phi * (u1 - p1) * (p2 - l2) + (p2 - l2) ** 2))
    disc = x_only + y_only
    p = None
    if disc:
        k = min(x_only, y_only)
        p = min(1.0, 2 * sum(math.comb(disc, i) for i in range(k + 1)) / 2**disc)
    return {"n": n, "diff": d, "lo": max(-1.0, d - delta), "hi": min(1.0, d + eps), "rate_x": p1, "rate_y": p2,
            "failing_x_only": x_only, "failing_y_only": y_only, "both_fail": both, "neither_fail": neither, "mcnemar_p": p}


# ---------- exact binomial planning for forced-choice human picks ----------

def binom_sf(k, n, p):
    """P(X >= k) for X ~ Binomial(n, p)."""
    return float(sum(math.comb(n, i) * p**i * (1 - p) ** (n - i) for i in range(k, n + 1)))


def critical_wins(n, alpha=0.05):
    for k in range(n + 1):
        if binom_sf(k, n, 0.5) <= alpha:
            return k
    return n + 1


def binomial_power(n, p_true, alpha=0.05):
    return binom_sf(critical_wins(n, alpha), n, p_true)


def picks_needed(p_true, power=0.80, alpha=0.05, n_max=400):
    for n in range(5, n_max + 1):
        if binomial_power(n, p_true, alpha) >= power:
            # Exact power is saw-toothed in n; require it to hold for the next few n too.
            if all(binomial_power(n + j, p_true, alpha) >= power for j in range(1, 4)):
                return n
    return None


def mcnemar_power(n, p_none, p_skill, alpha=0.05):
    """Power of the one-sided exact McNemar test with n paired builds, if the
    failure rate is p_none without the skill and p_skill with it (outcomes
    within a pair treated as independent)."""
    helps = (1 - p_skill) * p_none
    hurts = p_skill * (1 - p_none)
    pd = helps + hurts
    if pd == 0:
        return 0.0
    q = helps / pd
    power = 0.0
    for m in range(0, n + 1):
        pm = math.comb(n, m) * pd**m * (1 - pd) ** (n - m)
        if pm < 1e-12 or m == 0:
            continue
        k = critical_wins(m, alpha)
        if k <= m:
            power += pm * binom_sf(k, m, q)
    return power


def pairs_needed_failure(p_none, p_skill, power=0.80, alpha=0.05, n_max=400):
    for n in range(4, n_max + 1):
        if all(mcnemar_power(n + j, p_none, p_skill, alpha) >= power for j in range(3)):
            return n
    return None


def exact_p_greater(k, n):
    return binom_sf(k, n, 0.5) if n else None


# ---------- agreement between the model judge and human picks ----------

def agreement(judge, human, conf=0.90):
    """judge/human: dicts pair_id -> 'x'|'y' (judge ties dropped)."""
    common = [k for k in human if k in judge and judge[k] in ("x", "y")]
    n = len(common)
    if n == 0:
        return {"n": 0}
    agree = sum(judge[k] == human[k] for k in common)
    lo, hi = wilson(agree, n, conf)
    pj = sum(judge[k] == "x" for k in common) / n
    ph = sum(human[k] == "x" for k in common) / n
    pe = pj * ph + (1 - pj) * (1 - ph)
    po = agree / n
    kappa = (po - pe) / (1 - pe) if pe < 1 else None
    return {"n": n, "agreement": po, "lo": lo, "hi": hi, "kappa": kappa}
