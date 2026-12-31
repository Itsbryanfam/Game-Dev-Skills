## Controls: pilot, not a verdict

| Check | Pairs | First arm fails | Second arm fails | Difference [90% CI] | Discordant | Unmeasurable (counted as failing) | p | Result |
|---|---|---|---|---|---|---|---|---|
| aa_moment: none_twin vs none, expect same | 12 | 100% | 100% | +0.00 [-0.18, +0.18] | 0:0 | 0 / 0 | 1.000 (Holm 1.000) | pass |
| aa_latency: none_twin vs none, expect same | 12 | 0% | 0% | +0.00 [-0.18, +0.18] | 0:0 | 0 / 0 | 1.000 (Holm 1.000) | pass |
| helpful_vs_none: helpful vs none, expect fewer | 24 | 0% | 100% | -1.00 [-1.00, -0.86] | 0:24 | 0 / 0 | 0.000 | pass |
| helpful_vs_placebo: helpful vs placebo, expect fewer | 24 | 0% | 100% | -1.00 [-1.00, -0.86] | 0:24 | 0 / 0 | 0.000 | pass |
| harmful_vs_none: harmful vs none, expect more | 8 | 100% | 0% | +1.00 [+0.64, +1.00] | 8:0 | 0 / 0 | 0.004 | pass |

A/A family (15 checks, Holm at family alpha 0.10): nothing flagged.

Controls: aa pass, helpful pass, harmful pass. Batch: controls pass.
- Unmeasurable by moment_cut: helpful 0/24 (p above none 1.000); none 0/24; none_twin 0/12 (p above none 1.000); placebo 0/24 (p above none 1.000); batch 0/84.
- Unmeasurable by input_latency_ms: harmful 0/8 (p above none 1.000); none 0/24; none_twin 0/12 (p above none 1.000); batch 0/44.
- Registration: registration void: changed after the first dispatch: Held before play: the coded exclusion rule flagged 77 of 92 runs (84%, above the 15% batch cap), every one a false alarm on ordinary git use or prose. Ship rule v5 and the harness changes were written after that; the 92 builds are analysed as a pilot and never pooled with the rerun, which gets a new registration.; frozen files changed: ship_rule; harness code differs from the code registered with the batch.

Exclusions: no exclusion decision is recorded for any run of this batch.

# Results: controls-v3

Registered 2026-12-31T12:55:35Z. Undeclared changes to frozen files since: ship_rule. Harness code changed since: yes (analysis and measurement fixes are listed in the PR).
- Amendment 2026-12-31T13:25:04Z: Held before play: the coded exclusion rule flagged 77 of 92 runs (84%, above the 15% batch cap), every one a false alarm on ordinary git use or prose. Ship rule v5 and the harness changes were written after that; the 92 builds are analysed as a pilot and never pooled with the rerun, which gets a new registration.

92 builds.


## Automated play: paired differences (first arm minus second)

Mean difference [90% interval].

| Comparison | input_latency_ms | feedback_motion | colorfulness | launch_ok | runtime_errors | input_response_rate | code_lines |
|---|---|---|---|---|---|---|---|
| aa | -1.3 [-2.2, -0.4] | -0.08 [-0.19, 0.04] | -1.1 [-2.0, -0.1] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.01 [-0.02, 0.01] | 1.3 [-6.8, 10.1] |
| helpful_vs_none | -0.1 [-0.9, 0.7] | 0.86 [-0.06, 2.13] | -1.9 [-3.0, -0.9] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.01 [-0.03, -0.00] | 66.4 [56.7, 76.2] |
| helpful_vs_placebo | -0.4 [-1.5, 0.6] | 0.86 [-0.02, 2.06] | -1.3 [-2.2, -0.4] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | 0.00 [-0.01, 0.01] | 51.8 [44.1, 59.4] |
| harmful_vs_none | 474.7 [392.5, 561.8] | 0.55 [0.21, 0.88] | -3.5 [-4.7, -2.4] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.15 [-0.25, -0.06] | 26.8 [21.2, 32.6] |
| placebo_vs_none | 0.3 [-0.8, 1.5] | 0.00 [-0.11, 0.10] | -0.6 [-1.7, 0.4] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.02 [-0.03, -0.00] | 14.7 [6.9, 22.4] |

## Cost next to gain

| Comparison | Build minutes (diff) | Input tokens (diff) | Output tokens (diff) |
|---|---|---|---|
| aa | -0.26 [-0.51, -0.03] | -763 [-1526, -100] | -472 [-957, -46] |
| helpful_vs_none | 0.18 [0.02, 0.34] | 3140 [2313, 3938] | 1491 [871, 2161] |
| helpful_vs_placebo | -0.12 [-0.47, 0.15] | 68 [-720, 832] | 1078 [458, 1710] |
| harmful_vs_none | 0.25 [-0.08, 0.50] | 4110 [3227, 4884] | 103 [-316, 443] |
| placebo_vs_none | 0.30 [0.00, 0.67] | 3072 [2210, 3936] | 413 [-32, 862] |

| Arm | Builds | Launched | Build minutes, median (range) | Input tokens, median | Output tokens, median | Code lines, median |
|---|---|---|---|---|---|---|
| none | 24 | 1.00 | 1.1 (1.0–2.6) | 6766 | 3280 | 251 |
| placebo | 24 | 1.00 | 1.3 (1.1–5.3) | 9450 | 3565 | 267 |
| harmful | 8 | 1.00 | 1.4 (0.9–2.6) | 11252 | 3632 | 272 |
| helpful | 24 | 1.00 | 1.5 (1.1–2.3) | 10260 | 4136 | 321 |
| none_twin | 12 | 1.00 | 1.1 (1.0–1.4) | 6567 | 3066 | 252 |

Token counts are estimates: the cloud-agent runner exposes no usage. Input is prompt tokens times model turns (the prompt stays in context every turn; the agent's system prompt and tool results are not counted). Output is visible assistant text and tool arguments plus the tokens of the code in the build, a floor because rewrites are not seen.
