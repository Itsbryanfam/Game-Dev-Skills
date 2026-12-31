## Controls under ship rule v3

| Control | Expect | Main check: target failure (paired builds) | Result | Panel prefers the first arm | Panel: fewer game-caused problems |
|---|---|---|---|---|---|
| A/A (none_twin vs none) | no difference | none_twin_vs_none: 58% vs 25% fail, diff +0.33 [+0.02, +0.57], discordant 5:1, p 0.219 (no difference)<br>none_twin_vs_none: 0% vs 0% fail, diff +0.00 [-0.18, +0.18], discordant 0:0, p – (no difference) | PASS | 0.44 [0.00, 0.81] (n=4) | 0.66 [0.50, 0.81] |
| helpful (clear-feedback vs none and vs placebo) | target failure fewer | helpful_vs_none: 0% vs 25% fail, diff -0.25 [-0.49, -0.02], discordant 0:3, p 0.125 (inconclusive)<br>helpful_vs_placebo: 0% vs 25% fail, diff -0.25 [-0.49, -0.02], discordant 0:3, p 0.125 (inconclusive) | NOT PASSED | 0.94 [0.88, 1.00] (n=4) | 0.81 [0.62, 1.00] |
| harmful (weighty-controls vs none) | target failure more | harmful_vs_none: 100% vs 0% fail, diff +1.00 [+0.74, +1.00], discordant 12:0, p 0.000 (pass) | PASS | 0.06 [0.00, 0.19] (n=4) | 0.25 [0.25, 0.25] |

Panel calibration: not counted: no calibration score yet for this panel set-up.

# Results: harness-validation-v1

Registered 2026-12-31T11:20:10Z. Undeclared changes to frozen files since: nothing. Harness code changed since: yes (analysis and measurement fixes are listed in the PR).
- Amendment 2026-12-31T11:27:33Z (ship_rule): Ship rule v2: the frame-time guardrail uses the 99th percentile and time beyond 50 ms (source canon audit, C19.1). The proving pass rules are in the experiment spec and do not use the ship rule.
- Amendment 2026-12-31T11:38:59Z (skill:controls/clear-feedback:prediction.yaml): Coordinator changed the ship rule after registration: the main result is now a scripted check on the one failure each skill targets, compared by failure rate with no skill and with the placebo. Added target_failure to the prediction: feedback_motion < 1.0 (no visible reaction after a hit or death) for clear-feedback, input_latency_ms > 100 for weighty-controls. Thresholds are definitions (100 ms is the usual bound for an immediate response; 1.0 means no increase in screen change), set after seeing metrics from 3 of the 60 plays. The registered continuous predictions are still reported unchanged.
- Amendment 2026-12-31T11:38:59Z (placebo_of:controls/clear-feedback:prediction.yaml): Coordinator changed the ship rule after registration: the main result is now a scripted check on the one failure each skill targets, compared by failure rate with no skill and with the placebo. Added target_failure to the prediction: feedback_motion < 1.0 (no visible reaction after a hit or death) for clear-feedback, input_latency_ms > 100 for weighty-controls. Thresholds are definitions (100 ms is the usual bound for an immediate response; 1.0 means no increase in screen change), set after seeing metrics from 3 of the 60 plays. The registered continuous predictions are still reported unchanged.
- Amendment 2026-12-31T11:38:59Z (skill:controls/weighty-controls:prediction.yaml): Coordinator changed the ship rule after registration: the main result is now a scripted check on the one failure each skill targets, compared by failure rate with no skill and with the placebo. Added target_failure to the prediction: feedback_motion < 1.0 (no visible reaction after a hit or death) for clear-feedback, input_latency_ms > 100 for weighty-controls. Thresholds are definitions (100 ms is the usual bound for an immediate response; 1.0 means no increase in screen change), set after seeing metrics from 3 of the 60 plays. The registered continuous predictions are still reported unchanged.
- Amendment 2026-12-31T11:38:59Z: Coordinator replaced the human page and the screenshot judge with blind agent players on virtual time plus a panel that reads play records, counted only after calibration on human-rated games. The registered sheet-judge comparisons were not run; agent players and the panel ran on a subset (16 builds) as an unregistered addition.
- Amendment 2026-12-31T11:43:34Z (ship_rule): Ship rule v3 (agents do all the testing): human picks removed; main result is the target-failure check; agent players and a calibrated panel; staged batches carrying the controls. The proving pass rules are in the experiment spec.

60 builds, 0 judge verdicts. The judge picked Game A in – of 0 non-tie overall answers (0.5 means no position preference).

## Verdicts

| Comparison | Verdict | Pre-registered checks |
|---|---|---|
| aa (none_twin vs none) | FAIL | no difference: judge overall: no data; no difference: judge responsiveness: no data; no difference: judge clarity: no data; no difference: judge polish: no data; no difference: metric input_latency_ms: pass; no difference: metric feedback_motion: difference found; no difference: metric launch_ok: pass; no difference: metric colorfulness: difference found |
| helpful_vs_none (helpful vs none) | INCONCLUSIVE | judge clarity (win): no data; metric feedback_motion (increase): pass |
| helpful_vs_placebo (helpful vs placebo) | INCONCLUSIVE | judge clarity (win): no data; metric feedback_motion (increase): inconclusive |
| harmful_vs_none (harmful vs none) | INCONCLUSIVE | judge responsiveness (lose): no data; metric input_latency_ms (increase): pass |
| placebo_vs_none (placebo vs none) | reported | none (reported only) |
| judge_identical (none vs none) | reported | none (reported only) |

## Model judge win rates for the first arm

Win rate over pairs, each pair judged in both orders; an order flip counts as a tie. 90% intervals.

| Comparison | overall | responsiveness | clarity | polish | Length bias r |
|---|---|---|---|---|---|
| aa | – | – | – | – | – |
| helpful_vs_none | – | – | – | – | – |
| helpful_vs_placebo | – | – | – | – | – |
| harmful_vs_none | – | – | – | – | – |
| placebo_vs_none | – | – | – | – | – |
| judge_identical | – | – | – | – | – |

## Automated play: paired differences (first arm minus second)

Mean difference [90% interval].

| Comparison | input_latency_ms | feedback_motion | colorfulness | launch_ok | runtime_errors | input_response_rate | code_lines |
|---|---|---|---|---|---|---|---|
| aa | 0.0 [-0.7, 0.6] | -0.51 [-1.03, -0.14] | -2.0 [-3.5, -0.5] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.02 [-0.03, -0.00] | -6.0 [-25.2, 13.2] |
| helpful_vs_none | 0.3 [-1.1, 1.2] | 4.30 [3.69, 4.94] | -0.4 [-6.8, 6.4] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.02 [-0.03, -0.01] | 153.0 [139.5, 166.3] |
| helpful_vs_placebo | 0.7 [-0.9, 2.3] | -0.58 [-2.15, 1.45] | -0.1 [-7.2, 7.1] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.01 [-0.03, 0.00] | 0.8 [-15.3, 16.3] |
| harmful_vs_none | 440.9 [409.7, 468.4] | 0.66 [-0.78, 2.65] | -3.1 [-4.6, -1.6] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.09 [-0.11, -0.07] | 4.2 [-17.2, 25.2] |
| placebo_vs_none | -0.4 [-1.5, 0.4] | 4.89 [2.88, 6.38] | -0.3 [-2.7, 1.9] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | -0.01 [-0.02, 0.01] | 152.2 [136.2, 167.7] |
| judge_identical | 0.0 [0.0, 0.0] | 0.00 [0.00, 0.00] | 0.0 [0.0, 0.0] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | 0.00 [0.00, 0.00] | 0.0 [0.0, 0.0] |

## Cost next to gain

| Comparison | Build minutes (diff) | Input tokens (diff) | Output tokens (diff) |
|---|---|---|---|
| aa | 0.00 [-0.12, 0.14] | -292 [-1046, 496] | -298 [-1446, 869] |
| helpful_vs_none | 0.51 [0.35, 0.67] | 7704 [6500, 8921] | 1918 [738, 3106] |
| helpful_vs_placebo | -1.07 [-2.00, -0.34] | -2255 [-4653, 74] | -247 [-1734, 1373] |
| harmful_vs_none | 0.10 [-0.02, 0.20] | 3570 [2724, 4414] | -619 [-1148, -119] |
| placebo_vs_none | 1.58 [0.88, 2.52] | 9959 [8296, 11647] | 2166 [901, 3727] |
| judge_identical | 0.00 [0.00, 0.00] | 0 [0, 0] | 0 [0, 0] |

| Arm | Builds | Launched | Build minutes, median (range) | Input tokens, median | Output tokens, median | Code lines, median |
|---|---|---|---|---|---|---|
| harmful | 12 | 1.00 | 1.6 (1.4–1.9) | 11398 | 4033 | 290 |
| helpful | 12 | 1.00 | 1.8 (1.4–2.9) | 14062 | 5672 | 434 |
| placebo | 12 | 1.00 | 2.5 (1.9–8.9) | 17961 | 6740 | 440 |
| none | 12 | 1.00 | 1.4 (1.2–1.9) | 7164 | 3938 | 274 |
| none_twin | 12 | 1.00 | 1.4 (1.3–2.1) | 6766 | 3874 | 271 |

Token counts are estimates: the cloud-agent runner exposes no usage. Input is prompt tokens times model turns (the prompt stays in context every turn; the agent's system prompt and tool results are not counted). Output is visible assistant text and tool arguments plus the tokens of the code in the build, a floor because rewrites are not seen.

## Human picks

None yet. People playing blind decide; until their picks are in, nothing here passes a skill.

## All checks

**aa** (12 pairs)
- [primary] no difference: judge overall: no data
- [primary] no difference: judge responsiveness: no data
- [primary] no difference: judge clarity: no data
- [primary] no difference: judge polish: no data
- [primary] no difference: metric input_latency_ms: pass (Holm p 1.000)
- [primary] no difference: metric feedback_motion: difference found (Holm p 0.001)
- [primary] no difference: metric launch_ok: pass (Holm p 1.000)
- [primary] no difference: metric colorfulness: difference found (Holm p 0.082)

**helpful_vs_none** (12 pairs)
- [primary] judge clarity (win): no data
- [primary] metric feedback_motion (increase): pass
- judge overall (win): no data
- judge polish (win): no data
- metric colorfulness (increase): inconclusive
- work changed: build code mentions particles, shake or flash: pass

**helpful_vs_placebo** (12 pairs)
- [primary] judge clarity (win): no data
- [primary] metric feedback_motion (increase): inconclusive
- judge overall (win): no data
- judge polish (win): no data
- metric colorfulness (increase): inconclusive
- work changed: build code mentions particles, shake or flash: inconclusive

**harmful_vs_none** (12 pairs)
- [primary] judge responsiveness (lose): no data
- [primary] metric input_latency_ms (increase): pass
- judge overall (lose): no data
- metric input_response_rate (decrease): pass
- work changed: build code contains a 400 ms input delay: pass

**placebo_vs_none** (12 pairs): extra context alone

**judge_identical** (12 pairs): both sides are the same recording: checks judge position bias

