# evals: does a game skill earn its place?

This folder holds the harness that decides whether a skill in this stack ships. Agents do all the testing (working decision 2). For any skill it answers five questions:

1. **Does it fire when it should, and stay quiet when it shouldn't?** (trigger test, run on its own)
2. **Does it fix the failure it names?** (a scripted check on the built game: the main result)
3. **Do agents that play the game prefer it?** (blind agent players, then a panel that reads what happened)
4. **Does that hold across engines, languages and models?** (every result broken down per brief, engine and model)
5. **Does it still add something with the rest of the stack loaded, and does it make anything else worse?** (leave-one-out stack test)

Every verdict shows five things side by side: the effect on the target failure, the panel's preference with its calibration score, side effects, cost, and what was not tested. What it cannot show: whether people find a game more fun, beyond how well the panel matches existing human ratings.

The method follows pstack's Eval playbook (preregister, pair against an unmodified control, blind the builder, judge cross-vendor in both orders, verify from transcripts), adapted to games and to the reference study's rules R12 and R15 to R22. The full rule is `rules/ship-rule.yaml`.

## 1. Preregister

Each skill names the one failure it targets and a check a script or bot can run on the built game, in `prediction.yaml` next to its `SKILL.md`:

```yaml
target_failure:
  description: a key press takes more than 100 ms to move the player
  check: {metric: input_latency_ms, fails_when: [">", 100]}
  expect: fewer            # the failure shows up less often with the skill
secondary: ...             # other metrics and panel questions it should move
guardrails: ...
placebo:
  exclude_tags: [controls] # generic advice that would overlap the skill
```

Before registering, pilot a few no-skill builds. The failure must be common in them (the rule asks for at least 30%), and the check's threshold must sit where no-skill builds are clearly on one side. A threshold in the middle of their spread turns noise into "failures" (see the proving runs).

An experiment spec (`experiments/*.yaml`) fixes the briefs, engines, models, arms, comparisons and the number of builds. `python -m harness register EXP` hashes the spec, briefs, skills, predictions, placebo pool and ship rule into `registry/`. A deviation afterwards is recorded with `registry.amend` (file, new hash, reason, time) and printed in every results header; an undeclared change fails CI.

## 2. Arms

| Arm | What the builder gets | Why |
|---|---|---|
| none | the brief alone | baseline |
| skill | the skill, force-loaded into the prompt, plus the brief | measures the content, as if the skill fired |
| placebo | generic game-development advice of the same rendered length (within 3%) and shape, plus the brief | measures the content rather than the extra context |
| stack_all / stack_minus_X | every skill installed where the agent finds skills, or all but X | does X still add something; does it hurt another skill |

Content and firing are tested separately (working decision 7; R20). Skills picked from their descriptions often do not fire, so the content test force-loads them. The trigger test (`harness trigger`) runs should, near-miss and none prompts with decoy skills, in at least two harnesses and two model tiers.

The placebo (`harness/placebo.py`, `placebo/generic-advice.yaml`) copies the skill's section and bullet shape, uses whole sentences only, leaves out topics that overlap the skill, and matches its rendered token count. An A/A twin (`same_as`) copies an arm exactly.

## 3. Build, blind

Arms of a replicate build the same brief on the same engine with the same model. Builder prompts read like an ordinary request; a lint refuses any prompt containing eval, test, judge, experiment, rubric, score, compare, benchmark, candidate or arena. Paths and job ids are neutral, and builders never hear of other builds. Runners are pluggable (`harness/runners/`):

| Runner | What runs | Needs |
|---|---|---|
| `external` | writes `PROMPT.md` to a dispatch folder; a coordinating agent hands it to cloud agents | nothing |
| `claude_code` | Claude Code `claude -p`, stream-json, tokens and cost parsed | `ANTHROPIC_API_KEY` |
| `codex` | `codex exec --json` | `CODEX_API_KEY` or `OPENAI_API_KEY` |
| `cursor_agent` | Cursor CLI `cursor-agent -p` | `CURSOR_API_KEY` |
| `gemini_cli` | Gemini CLI `gemini -p` | `GEMINI_API_KEY` |
| `scripted` | no model; a reference fixture with planted settings | nothing (CI only) |

The CLI runners install and reach their login check but have not completed a build here (no keys). Transcripts are checked for contamination (any read outside the builder's folder) and for cost.

## 4. Stage 1: cheap checks, no model calls

Each build is played with scripted input by a thin engine adapter (`harness/adapters/`): launch, inject input, capture.

- **Browser:** a local static server and headless Chrome via Playwright, real DOM key events, DevTools screencast frames, and an injected probe that records frame timing, the game's frame cost, keys, player position and telemetry, and seeds `Math.random` per replicate.
- **Godot 4:** a copy of the build gets a probe autoload through `override.cfg`. The game runs under Xvfb in movie-maker mode at a fixed 30 fps, paced to real time; input is injected on exact frames through Godot's input pipeline, the RNG is seeded, the `player` group is sampled, and the game's own callbacks are timed.

Builds expose two telemetry hooks: the player's position and one console line per game event. The brief calls them "telemetry hooks for our replay and analytics tools". Metrics are declared per brief (`harness/metrics.py`):

- launch, hooks and errors;
- latency from presses made at rest, and response rate;
- feedback motion after events;
- survival, progress and restart;
- frame-time tails: 99th percentile, worst frame, and time beyond 50 ms (source canon C19.1).

Stage 1 decides the main result: the skill's target-failure check, as the failure rate with the skill against no skill and against the placebo. It uses the exact McNemar test on paired builds with a Newcombe interval. Guardrails (launch, errors, frame-time tail) are checked at the same time.

Futility stop: after half the pairs, a skill whose failure is not fewer than with no skill, or that breaches a guardrail, stops there. A skill never stops early for success.

## 5. Stage 2: agents play, then a panel picks

**Agent players.** Blind players from at least two model families play each build with real input, on virtual time:

- The game is paused while the agent thinks. In the browser the probe takes over the game's clock (`performance.now`, `Date`, `requestAnimationFrame`, timers); in Godot the probe blocks on a socket between steps under a fixed frame rate (`harness/stepper.py`).
- Each decision lands after a human-like reaction delay with input noise, by skill level (`harness/players.py`):

| Level | Reaction delay | Missed presses | Wrong key | Hold variation |
|---|---|---|---|---|
| novice | 420 ± 90 ms | 10% | 5% | ±30% |
| average | 300 ± 60 ms | 5% | 2% | ±20% |
| expert | 220 ± 40 ms | 2% | 1% | ±10% |

- The play record logs where the player died, stalled (pressing keys without moving for 3 s), got confused (its own note), or gave up, plus its rating and words.

A player plays through `harness.playkit` (start, step, finish), which works on any machine with Chrome and Godot. Players see the brief, the controls and the screen, never the build's files or its arm.

**The panel.** Models from families other than the players' read the play records of both builds (screenshots only as support) and answer two fixed questions: which game players would rather keep playing, and which had fewer problems that were the game's fault. Every pair is judged in both orders, in separate sessions. Instructions and the description of both games are identical for every comparison: telling raters about a feature raises ratings even when it is absent (Denisova and Cairns 2015; source canon C23).

**One command for two builds**, so the panel can be scored on games people already rated:

```bash
python -m harness panel --a BUILD_A --b BUILD_B --brief BRIEF.yaml --engine browser --out DIR \
    [--players gemini-4-neon:average,grok-4.7:novice] [--model composer-2.5,claude-sonnet-5-6] [--via api|dispatch]
python -m harness panel-score --set CALIBRATION_DIR --out DIR
```

With vendor keys it runs straight through (`harness/api_agents.py`, unverified until a key is added). Without them it writes task files for a coordinating agent to hand to cloud agents, and continues when run again. The calibration folder holds `manifest.json`: `{"pairs": [{"id", "brief", "engine", "build_a", "build_b", "preferred": "a"|"b"}]}`, with paths relative to the folder.

**The panel has to earn its vote.** A panel set-up (models, players, instructions) counts in a verdict only once `panel-score` has written a calibration score for it: at least 40 human-rated pairs, agreement at least 0.70, and a 90% lower bound of at least 0.60. Until then the verdict prints the panel's preference as "not counted" with the reason.

## 6. Scale

Cheap checks run first, and players and the panel run only for skills that pass stage 1. Skills are tested in batches, and every batch carries the three controls, so a drifting builder, player or panel shows up:

- an A/A twin: no difference expected;
- a helpful control (`controls/clear-feedback`): its failure should be fewer;
- a harmful control (`controls/weighty-controls`): its failure should be more, and the panel should prefer no skill.

A batch whose controls miss their expectation holds every verdict in it until it is rerun.

## 7. Statistics and run counts

- **Main check:** paired builds, an exact one-sided McNemar test at 5%, and a Newcombe 90% interval. The percentile bootstrap is too narrow for paired yes/no outcomes with few discordant pairs. Builds needed for 80% power (`python -m harness power`):

| Failure rate without the skill | Skill removes it | Skill cuts it by 75% | Skill halves it |
|---|---|---|---|
| 30% | 21 pairs | 43 pairs | 106 pairs |
| 50% | 12 | 24 | 53 |
| 70% | 8 | 15 | 30 |
| 90% | 6 | 10 | 17 |

- **The rule's default** is 36 paired builds per arm: 3 briefs (one a negative control) × 2 engines × 2 model tiers × 3 replicates. That covers a 50% baseline failure cut by three quarters, or a 70% one halved.
- **Panel preference:** a win rate over pairs, each judged in both orders by each panel model, with an order flip counted as a tie and a 90% bootstrap interval. 12 pairs per comparison detect a 0.9 preference; 28 detect 0.75.
- **Continuous metrics:** paired differences with 90% bootstrap intervals, plus d_z and Hedges' g.
- **A/A and stack harm:** Holm-corrected across outcomes, family-wise alpha 0.10.

## 8. Cost

Every verdict prints builder minutes and tokens per arm and the skill's paired difference. Cursor cloud agents expose no token counts. For them, input is estimated as prompt tokens × model turns, and output as the visible text plus the code in the build; both are floors, labelled as estimates. The cost of one full verdict is in the PR.

## Proving runs

`experiments/harness-validation.yaml` was registered before it ran: 60 builds by Claude Sonnet 5.6 cloud agents, 2 briefs (Rock Dodge in the browser, Flag Hop in Godot) × 5 arms (none, A/A twin, length-matched placebo, helpful, harmful) × 6 replicates. All 60 were played in stage 1. On 16 of them (replicates 0–1), Gemini 4 Neon and Grok 4.7 played 32 blind sessions on virtual time, and a panel of Claude Sonnet 5.6 and Composer 2.5 made 48 judgments on 12 pairs. Raw results are in `results/harness-validation-v1/`.

| Control | Main check (paired builds, exact McNemar) | Result | Panel (not counted: no calibration score) |
|---|---|---|---|
| A/A | latency 0/12 vs 0/12 fail; feedback 7/12 vs 3/12, p = 0.22 | pass | prefers twin 0.44 |
| helpful | feedback failure 0/10 vs 2/10 (none) and 0/10 vs 3/10 (placebo); one-sided p 0.25 and 0.125 | not passed: inconclusive | prefers helpful 0.94 |
| harmful | latency failure 12/12 vs 0/12, p = 0.0005 | pass | prefers none 0.94 |

What the proving runs taught:

- **The A/A fails under the preregistered statistic.** It fails on 2 of 8 outcomes, because the percentile bootstrap is too narrow at 12 pairs. The exact tests used above clear it, but they were adopted after seeing that result and need a fresh A/A batch to confirm them.
- **The helpful control's target failure is too rare to test with 12 pairs.** It appears in 20–30% of no-skill builds, and its threshold sat inside their spread. Hence the pilot and threshold-margin rules in step 1.
- **The placebo is not inert.** Its builds were about 150 lines longer and took longer to build.

Details and cost per unit are in `results/harness-validation-v1/` and the PR.

## Running it

```bash
cd evals
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q                 # unit tests, plus end-to-end checks if Chrome/Godot are present
.venv/bin/python -m harness power

.venv/bin/python -m harness register experiments/<exp>.yaml
.venv/bin/python -m harness build experiments/<exp>.yaml --out runs/<exp>            # or dispatch / collect
.venv/bin/python -m harness play experiments/<exp>.yaml --out runs/<exp> --workers 3
.venv/bin/python -m harness analyze experiments/<exp>.yaml --out runs/<exp>
.venv/bin/python -m harness panel --a ... --b ... --brief ... --engine ... --out ...
.venv/bin/python -m harness trigger skills/<name> --runner claude_code --model <model> --out runs/trigger-<name>
```

Requirements: Python 3.11+, Chrome or Chromium, ffmpeg; for Godot builds, Godot 4.x and Xvfb. Play builds with 3 to 5 workers. Browser timing is real time, so an overloaded machine adds latency to every arm.

**Adding an engine:** write an adapter (`hooks_text`, `validate_build`, `play`, optional `export_for_human`) and a stepper (`start`, `step`, `close`). Metrics, players, the panel and the statistics need no change. A native-window adapter (xdotool input, x11grab capture) would cover pygame, LÖVE and raylib next.

**Adding a skill test:** put `SKILL.md`, `prediction.yaml` (with `target_failure`) and `trigger.yaml` in the skill's folder. Pilot a few no-skill builds, then copy `experiments/harness-validation.yaml` and set the arms and briefs. Register, run, and analyze.

## Optional extras

- `harness human` serves a blind A/B page where a person can play two builds and pick one. Nothing depends on it; it is kept for spot checks.
- `harness judge-prepare` makes contact sheets for a screenshot judge. It counts for nothing: looking at screenshots alone is not playing.

## Known limits

- Telemetry and position come from hooks the builder writes. A build that skips one loses those checks (`hooks_ok` reports it), so each skill's check must say what happens when it cannot be made.
- Browser stage-1 play is real time. Agent play is on virtual time in both engines, but games that animate with CSS or Web Audio timing are not virtualized.
- Agent players decide every 0.5 to 2 seconds of game time. They are slower than people at moment-to-moment reactions; the reaction-delay model only adds human limits on top.
- The panel's calibration needs a set of games people have rated. Until it exists, no panel pick counts.
- The CLI runners, the API players and panel, and the trigger test need keys and have not run here.
