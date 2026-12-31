## Controls

| Check | Pairs | First arm fails | Second arm fails | Difference [90% CI] | Discordant | Unmeasurable (counted as failing) | p | Result |
|---|---|---|---|---|---|---|---|---|
| aa_moment: none_twin vs none, expect same | 12 | 100% | 100% | +0.00 [-0.18, +0.18] | 0:0 | 0 / 0 | 1.000 (Holm 1.000) | pass |
| aa_latency: none_twin vs none, expect same | 12 | 0% | 0% | +0.00 [-0.18, +0.18] | 0:0 | 0 / 0 | 1.000 (Holm 1.000) | pass |
| helpful_vs_none: helpful vs none, expect fewer | 24 | 0% | 100% | -1.00 [-1.00, -0.86] | 0:24 | 0 / 0 | 0.000 | pass |
| helpful_vs_placebo: helpful vs placebo, expect fewer | 24 | 0% | 100% | -1.00 [-1.00, -0.86] | 0:24 | 0 / 2 | 0.000 | pass |
| harmful_vs_none: harmful vs none, expect more | 8 | 100% | 0% | +1.00 [+0.64, +1.00] | 8:0 | 0 / 0 | 0.004 | pass |

A/A family (15 checks, Holm at family alpha 0.10): nothing flagged.

Controls: aa pass, helpful pass, harmful pass. Batch: controls pass.
- Unmeasurable by moment_cut: helpful 0/24 (p above none 1.000); none 0/24; none_twin 0/12 (p above none 1.000); placebo 2/24 (p above none 0.245); batch 2/84.
- Unmeasurable by input_latency_ms: harmful 0/8 (p above none 1.000); none 0/24; none_twin 0/12 (p above none 1.000); batch 0/44.

Runs excluded under the isolation rule: harmful 0/8 (p above none 1.000); helpful 0/24 (p above none 1.000); none 0/24; none_twin 0/12 (p above none 1.000); placebo 0/24 (p above none 1.000).

# Results: controls-v4

Registered 2026-12-31T14:17:15Z. Undeclared changes to frozen files since: nothing. Harness code changed since: no (analysis and measurement fixes are listed in the PR).

92 builds.


## Automated play: paired differences (first arm minus second)

Mean difference [90% interval].

| Comparison | input_latency_ms | feedback_motion | colorfulness | launch_ok | runtime_errors | input_response_rate | code_lines |
|---|---|---|---|---|---|---|---|
| aa | -0.2 [-1.7, 1.3] | -0.05 [-0.21, 0.10] | 0.8 [-1.3, 2.9] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.01 [-0.04, 0.01] | 2.7 [-8.8, 14.3] |
| helpful_vs_none | -0.1 [-0.9, 0.8] | 1.00 [0.05, 2.15] | 0.3 [-1.0, 1.6] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.01 [-0.02, 0.00] | 82.7 [74.3, 91.5] |
| helpful_vs_placebo | -0.6 [-1.6, 0.3] | 0.19 [-0.33, 0.80] | -0.3 [-1.2, 0.5] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.00 [-0.02, 0.02] | 61.8 [51.8, 71.5] |
| harmful_vs_none | 455.0 [451.6, 458.6] | 0.40 [0.08, 0.67] | -3.0 [-5.1, -0.9] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | 0.00 [-0.03, 0.03] | 21.5 [12.5, 30.4] |
| placebo_vs_none | 0.6 [-0.2, 1.4] | 0.22 [0.09, 0.36] | 0.6 [-0.7, 2.0] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.01 [-0.02, 0.00] | 20.9 [14.2, 27.8] |

## Cost next to gain

| Comparison | Build minutes (diff) | Input tokens (diff) | Output tokens (diff) |
|---|---|---|---|
| aa | 0.22 [0.08, 0.41] | -33 [-498, 464] | -76 [-805, 415] |
| helpful_vs_none | 0.29 [0.22, 0.36] | 4065 [3556, 4584] | 1123 [745, 1434] |
| helpful_vs_placebo | -0.10 [-0.27, 0.03] | 634 [56, 1194] | 449 [-4, 852] |
| harmful_vs_none | 0.51 [0.23, 0.81] | 3908 [3108, 4801] | 1120 [432, 1943] |
| placebo_vs_none | 0.39 [0.26, 0.57] | 3431 [2764, 4110] | 673 [116, 1259] |

| Arm | Builds | Launched | Build minutes, median (range) | Input tokens, median | Output tokens, median | Code lines, median |
|---|---|---|---|---|---|---|
| helpful | 24 | 1.00 | 1.4 (1.2–1.9) | 10530 | 4302 | 321 |
| placebo | 24 | 1.00 | 1.4 (1.1–3.4) | 9630 | 3312 | 262 |
| harmful | 8 | 1.00 | 1.4 (1.1–2.3) | 10386 | 3540 | 258 |
| none | 24 | 1.00 | 1.1 (1.0–1.3) | 6567 | 2903 | 246 |
| none_twin | 12 | 1.00 | 1.2 (1.0–2.4) | 6368 | 2918 | 235 |

Token counts are estimates: the cloud-agent runner exposes no usage. Input is prompt tokens times model turns (the prompt stays in context every turn; the agent's system prompt and tool results are not counted). Output is visible assistant text and tool arguments plus the tokens of the code in the build, a floor because rewrites are not seen.
