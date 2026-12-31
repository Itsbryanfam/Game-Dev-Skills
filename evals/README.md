# evals: does a game skill earn its place?

This folder holds the harness that decides whether a skill in this stack ships. For any skill it answers five questions:

1. **Does it fire when it should, and stay quiet when it shouldn't?** (trigger test)
2. **Does it change the agent's work the way the skill predicts?** (artifact checks)
3. **Is the resulting game better to play in that way, judged blind?** (automated play, model judge, human picks)
4. **Does that hold across engines, languages and models?** (every result is broken down per engine and model)
5. **Does it still add something when the rest of the stack is loaded, and does it make anything else worse?** (leave-one-out stack test)

People playing blind make the final call. A model judge filters and diagnoses, but it decides nothing until its agreement with human picks has been measured (working decision 2; reference study R19). The method follows pstack's Eval playbook (preregister, pair against an unmodified control, blind the builder, judge cross-vendor in both orders, check transcripts), adapted to games.

## How a skill is tested

### 1. Preregister

Before any run, the skill states its predicted effect in `prediction.yaml` next to its `SKILL.md`:

```yaml
primary:
  judge: {dimension: clarity, direction: win}           # which judge question it should win
  metric: {name: feedback_motion, direction: increase}  # which measured number it should move
secondary: ...
artifact_checks:                                         # how it should change the code the agent writes
  - {id: feedback_code, any_regex: ["(?i)particle", "(?i)shake"], direction: increase}
guardrails:
  - {name: launch_ok, direction: increase, margin: -0.2}
placebo:
  exclude_tags: [feedback, ui, art]                      # generic advice that would overlap the skill
```

An experiment spec (`experiments/*.yaml`) fixes the briefs, engines, arms, comparisons and the number of runs. `python -m harness register EXP` hashes the spec, briefs, skills, predictions, placebo pool and ship rule into `registry/`, and the analysis reports any file that changed after registration. An experiment is registered once; changing it means a new id. A deviation after registration is recorded with `registry.amend` (file, new hash, reason, time) and shown in every results header; an undeclared change fails CI.

### 2. Arms

| Arm | What the builder gets | Why |
|---|---|---|
| none | the brief alone | the baseline |
| skill | the skill, force-loaded into the prompt, plus the brief | measures the content, assuming the skill fired |
| placebo | generic game-development advice of the same length (within 3% of the rendered skill) and the same shape, plus the brief | measures the content rather than the extra context |
| stack_all / stack_minus_X | every skill installed where the agent discovers skills, or all but X | does X still add something, and does it hurt any other skill |

Content and firing are tested separately (working decision 7; R20). Skills picked from their descriptions often do not fire, so the content test force-loads the skill (`delivery: inject`) and the trigger test runs on its own. The stack test installs skills normally (`delivery: installed`), because that is how the stack is used.

The placebo is built by `harness/placebo.py` from `placebo/generic-advice.yaml`. It copies the skill's section and bullet shape, uses whole sentences only, leaves out topics tagged as overlapping the skill, and matches the rendered token count. An A/A twin (`same_as`) copies an arm exactly.

### 3. Build, blind

Every arm of a replicate builds the same brief on the same engine with the same model, so arms are compared pairwise. Builder prompts read like an ordinary request. A lint in `harness/experiment.py` refuses to write any builder prompt containing eval, test, judge, experiment, rubric, score, compare, benchmark, candidate or arena, and paths and job ids are neutral. Builders are never told other builds exist and are never asked which skills they used.

Runners are pluggable (`harness/runners/`):

| Runner | What runs | Needs |
|---|---|---|
| `external` | writes `PROMPT.md` into a dispatch folder; another agent (for example a Cursor cloud agent) or a person builds into it | nothing |
| `claude_code` | Claude Code `claude -p`, stream-json, tokens and cost parsed | `ANTHROPIC_API_KEY` |
| `codex` | OpenAI Codex `codex exec --json`, tokens parsed | `CODEX_API_KEY` or `OPENAI_API_KEY` |
| `cursor_agent` | Cursor CLI `cursor-agent -p`, stream-json | `CURSOR_API_KEY` |
| `gemini_cli` | Gemini CLI `gemini -p`, stream-json | `GEMINI_API_KEY` |
| `scripted` | no model; copies a reference fixture with planted settings | nothing (CI and dose controls only) |

The four CLI runners are installed and reach their login check on the harness machine, but none has completed a build yet because no key was available. Treat their parsing as unverified until a first run with a key.

### 4. Play: automated input and measurement

Each build is played by a thin engine adapter (`harness/adapters/`) that does three things: launch, inject input, capture. Everything else is engine-neutral.

- **Browser** (`browser.py`): a local static server and headless Chrome through Playwright. Input is real DOM key events. Frames come from the DevTools screencast, timestamped by the browser. An injected probe records frame timing, the time the game spends per frame, key events, player position and telemetry lines, and seeds `Math.random` per replicate.
- **Godot 4** (`godot.py`): the build is copied and a probe autoload is added through `override.cfg`, so the game's own files are untouched. Resources are imported headlessly, then the game runs under Xvfb in movie-maker mode at a fixed 30 fps, paced to real time. The probe injects key events on exact frames through Godot's input pipeline, seeds the global RNG, samples the node in group `player`, and times the game's own process and physics callbacks.

Every brief asks the builder for a few telemetry hooks: the player's position (`window.getPlayer()` or the `player` group) and one console line per game event (`TELEMETRY {"e": "hit"}`). The brief calls them "telemetry hooks for our replay and analytics tools".

Every brief has a scripted input plan (`input_plan` in `brief.yaml`): timed taps, isolated presses from rest that measure latency, and seeded random play that is identical for every arm of a replicate. Keys use DOM `code` names. Metrics are declared per brief by function name (`harness/metrics.py`):

| Metric | How it is measured |
|---|---|
| `launch_ok`, `hooks_ok`, `runtime_errors` | frames captured and not blank; hooks present; distinct errors in the console or engine output |
| `input_latency_ms` | median time from a key press made at rest to the first frame where the player has moved 2 px in the expected direction |
| `input_response_rate` | share of presses from rest that moved the player within 1.5 s |
| `feedback_motion` | how much the screen changes in the 0.6 s after a hit or death, relative to the 0.6 s before |
| `survival_s`, `progress_screens`, `restart_ok`, `deaths`, `goal_reached` | from telemetry under the scripted play |
| `frame_time_p99_ms`, `frame_time_max_ms`, `time_beyond_50ms_ms` | real frame times: the 99th percentile for consistency, plus the worst frame and the total time frames spent beyond 50 ms, because the 99th percentile ignores the rarest hitches (source canon C19.1) |
| `frame_cost_p99_ms`, `fps_mean` | time the game's own code takes per frame; browser frame rate |
| `colorfulness`, `motion_mean` | image statistics of the recording |

Each play also produces `video.mp4` with a bar under every frame showing which keys were held, and `sheet.jpg`: 12 moments from the session, frames around three isolated key presses, and frames around two game events.

### 5. Model judge: filter and diagnose

`python -m harness judge-prepare` turns every pair into two blind items, one per order, and puts the two orders in different judge sessions so the judge cannot remember its first answer. Every item, for every skill, gets the same instructions, the same brief text for both games, and the same four questions: overall, responsiveness, clarity, polish. Telling raters about a feature raises their ratings even when it is absent (Denisova and Cairns 2015; source canon C23), so nothing shown to the judge or to players ever hints at what differs. File names are random ids.

The judge must come from a different model family than the builder (`judge.check_families`). Pairs judged in both orders score 1 if the same build wins both times, 0 if it loses both, and 0.5 on an order flip or a tie, so a position preference cancels. The report also gives the judge's overall rate of picking Game A, and the correlation between winning and having more code (a length bias check).

Judging runs through an `external` session (an agent reads `INSTRUCTIONS.md` and `items.json` and writes `verdicts.json`) or through an API (`judge-api --backend anthropic|openai|gemini|xai`, which needs that vendor's key and is unverified until run).

### 6. Human picks: the deciding layer

`python -m harness human EXP --out DIR --comparisons a,b --serve` builds a session and serves a page at `http://127.0.0.1:8765/`. A person enters their initials, then for each pair plays Game 1 and Game 2 in the page, at least 20 seconds each, and picks the one they enjoyed more. The choice is forced, and there are optional "it was close" and note fields.

- **No setup.** It runs in any browser. Browser builds are copied as they are. Godot builds are web-exported, which needs Godot's web export templates on the machine that builds the session.
- **Blind.** Both games get the identical title, description and controls. Which build is Game 1 is random per pair, pair order is random, and build URLs are random tokens.
- **Every pick recorded.** Each pick is appended to `human/<session>/picks.jsonl` on the server, with play and decision times, and is kept in the browser until the server confirms it. "Download my picks" is a fallback.

The page is not published anywhere yet.

### 7. Analyze and decide

`python -m harness analyze EXP --out DIR [--human SESSION]` writes `analysis/results.json` and `results.md`. For each comparison it reports:

- judge win rates per question with 90% intervals (bootstrap over pairs, within each brief and engine);
- paired metric differences with 90% intervals and standardized effects (d_z, Hedges' g_av);
- artifact-check rates, so you can see whether the skill changed the code the way it predicted;
- human win rates with an exact one-sided binomial p;
- cost next to gain: builder minutes and tokens per arm, and the paired difference with its interval;
- every pre-registered check, marked pass, wrong way, inconclusive or no data.

Intention to treat: every assigned build counts. A build that failed keeps `launch_ok = 0`, and its blank recording is still judged.

## The ship rule

`rules/ship-rule.yaml` is fixed before any skill is tested. In short, a skill ships only if all of the following hold:

- **People prefer it.** Blind human picks prefer skill games over none, over placebo, and stack_all over stack_minus_skill, each by at least 19 of 28 picks.
- **It does what it predicted.** Its predicted metric moves the predicted way against none and against placebo, with an interval that excludes zero.
- **It breaks nothing.** No guardrail is breached: launch rate, errors, 99th-percentile frame time and time beyond 50 ms. The negative-control brief, where the skill should do nothing, shows no harm.
- **It fires correctly.** It fires on at least 80% of should prompts, at most 15% of near-miss prompts and at most 5% of unrelated prompts, in at least two harnesses and two model tiers.
- **It holds everywhere.** No engine and model stratum with at least 6 pairs has an interval wholly on the wrong side.
- **It hurts no other skill.** No other skill's predicted metric gets worse when the skill is added to the stack.

The model judge only filters: a skill goes to human picks if the judge's win rate on its predicted question is above 0.5 against none and against placebo. The judge may decide a question only after at least 40 pairs that have both a human pick and a consistent judge verdict show at least 75% agreement, with a lower bound of 65%. Even then it never decides "overall": people decide whether a game is better to play.

Cost has no automatic cap. Every verdict shows what the skill costs in builder tokens and minutes next to what it gains, and that call is Bryan's.

### Run counts, fixed in advance

- **Builds.** 3 briefs (one a negative control) × 2 engines × 2 model tiers × 2 replicates = 24 paired builds per arm. That gives at least two trials per cell, as R21 requires.
- **Human picks.** 28 per comparison. With an exact one-sided binomial test at 5%, that gives 86% power when players prefer the skill 75% of the time. Run `python -m harness power` for other effect sizes:

| If players prefer the skill this often | Picks per comparison | Wins needed |
|---|---|---|
| 65% | 76 | 46 |
| 70% | 42 | 27 |
| 75% | 28 | 19 |
| 80% | 18 | 13 |

A pick takes about 2.5 minutes: up to a minute of play per game (players in AAAWorld rated after a median of 73 s) plus the choice. A full verdict is 3 comparisons × 28 = 84 picks, about 3.5 hours of one person's time. Without the stack comparison it is 56 picks, about 2.3 hours. The first sessions also calibrate the model judge, because every pick lands on a pair the judge has scored.

## Proving the harness

Before anyone relies on it, the harness must pass three controls on real agent builds. Each was registered in `registry/` before it ran.

- **A/A.** Two arms with identical prompts must show no difference in any of 8 outcomes (Holm-corrected, family-wise alpha 0.10).
- **Helpful.** A plainly helpful instruction (`controls/clear-feedback`) must win its predicted judge question (clarity) and move its predicted metric (`feedback_motion`), against none and against a length-matched placebo.
- **Harmful.** A plainly harmful instruction (`controls/weighty-controls`: a 400 ms input delay and 1.5 s acceleration) must lose its predicted judge question (responsiveness) and raise `input_latency_ms`.

Results are in [Proving-run results](#proving-run-results). A juice-dose comparison (`experiments/juice-dose.yaml`, after Kao 2020) was registered as a fourth control and then dropped before any judging: the source audit found its effects too small (partial η² at most 0.01 with 3,018 players) for a small replication to say anything about the judge. Its partial plays are exploratory only; the amendment is in `registry/juice-dose-v1.json`. The CI known-answer test (`experiments/selftest.yaml`) also plants a delay and extra feedback in a reference build and checks the analysis finds exactly those.

## Running it

```bash
cd evals
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q                 # unit tests, plus e2e if Chrome/Godot are present
.venv/bin/python -m harness power             # human picks needed per comparison

# A real experiment with an API-keyed runner (set the key first)
.venv/bin/python -m harness register experiments/<exp>.yaml
.venv/bin/python -m harness build experiments/<exp>.yaml --out runs/<exp>
.venv/bin/python -m harness play experiments/<exp>.yaml --out runs/<exp> --workers 2
.venv/bin/python -m harness judge-prepare experiments/<exp>.yaml --out runs/<exp>
.venv/bin/python -m harness judge-api experiments/<exp>.yaml --out runs/<exp> --backend gemini --model <model>
.venv/bin/python -m harness judge-collect experiments/<exp>.yaml --out runs/<exp>
.venv/bin/python -m harness human experiments/<exp>.yaml --out runs/<exp> --comparisons skill_vs_none,skill_vs_placebo --serve
.venv/bin/python -m harness analyze experiments/<exp>.yaml --out runs/<exp> --human <session>

# Firing, separately
.venv/bin/python -m harness trigger skills/<name> --runner claude_code --model <model> --out runs/trigger-<name>
```

Requirements: Python 3.11+, Chrome or Chromium, ffmpeg. For Godot builds, Godot 4.x and Xvfb; the human page also needs Godot's web export templates. Play builds with at most 2 or 3 workers: browser timing is real time, and an overloaded machine adds latency to every arm.

### Adding an engine

Write an adapter with four methods (`harness/adapters/base.py`): `hooks_text` (how to expose the player's position and print telemetry in that engine), `validate_build`, `play` (launch, inject the compiled input plan, write frames and events), and `export_for_human`. The metrics, media, judge, statistics and human page need no change. A native-window adapter (xdotool for input, ffmpeg x11grab for capture) covers pygame, LÖVE, raylib and similar stacks, and is the next one to add.

### Adding a skill test

Put `SKILL.md`, `prediction.yaml` and `trigger.yaml` (should, near_miss and none prompts, plus decoy skills) in the skill's folder. Copy `experiments/harness-validation.yaml`, set the arms to `none`, `skill` and `placebo_of`, and set the briefs and engines. Then register it, run it, and analyze it.

## Known limits

- Browser play is real time: latency and frame rate depend on machine load (keep workers low). Godot play is frame-exact; game code that reads the wall clock still works because the probe paces movie-maker mode to real time.
- Telemetry and position come from hooks the builder writes. A build that skips or breaks a hook loses those metrics (`hooks_ok` reports it), and its recording is still judged.
- Contact sheets are stills. A model judge sees responsiveness only through the key-press rows; people playing the build feel it directly.
- The `external` runner cannot read token counts from Cursor cloud agents. For those runs, tokens are estimated from transcripts and labelled as estimates.
- Trigger tests need a CLI runner with a key and have not run yet.

## Proving-run results

Filled in from `runs/` by `harness analyze`; see the PR for the current table.
