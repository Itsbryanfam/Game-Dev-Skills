from harness import stats


def test_newcombe_paired_covers_the_true_difference():
    import random

    rng = random.Random(3)
    p_x, p_y, n, hits, trials = 0.2, 0.5, 24, 0, 2000
    for _ in range(trials):
        cells = [0, 0, 0, 0]  # both, x only, y only, neither
        for _ in range(n):
            fx, fy = rng.random() < p_x, rng.random() < p_y
            cells[0 if fx and fy else 1 if fx else 2 if fy else 3] += 1
        r = stats.newcombe_paired(*cells, conf=0.90)
        assert r["lo"] <= r["diff"] <= r["hi"]
        hits += r["lo"] <= p_x - p_y <= r["hi"]
    assert 0.86 <= hits / trials <= 0.96


def test_mcnemar_power_grows_with_pairs_and_effect():
    assert stats.mcnemar_power(12, 0.5, 0.0) > 0.75
    assert stats.mcnemar_power(12, 0.5, 0.25) < stats.mcnemar_power(40, 0.5, 0.25)
    assert stats.pairs_needed_failure(0.5, 0.0) == 12
