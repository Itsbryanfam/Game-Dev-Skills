# evals: does a game skill earn its place?

This folder holds the harness that decides whether a skill in this stack ships. Agents do all the testing (working decision 2), and Cursor cloud agents are the only route for builds, labels, play, judging and the trigger test. For any skill it answers five questions:

1. **Does it fire when it should, and stay quiet when it shouldn't?** (trigger test, run on its own)
2. **Does it fix the failure it names?** (a validated check on the built game: the main result)
3. **Do agents that play the game prefer it?** (blind agent players, then a panel; off until the panel is calibrated)
4. **Does that hold across engines, languages and models?** (every result broken down per brief, engine and model)
5. **Does it still add something with the rest of the stack loaded, and does it make anything else worse?** (leave-one-out stack test)

Every verdict shows, side by side: the effect on the target failure, placebo against none, the missing rate per arm, guardrails, side effects, the panel's preference with its calibration score once it counts, cost, and what was not tested. What it cannot show: whether people find a game more fun, beyond how well the panel matches existing human ratings.

The full rule is `rules/ship-rule.yaml` (version 4, after an independent review on Dec 31). One function applies all of it: `harness/verdict.py`, `skill_verdict` for a skill and `control_verdicts` for the controls a batch carries.

## 1. Preregister

Each skill names the one failure it targets and a check, in `prediction.yaml` next to its `SKILL.md`:

```yaml
target_failure:
  description: a key press takes more than 100 ms to move the player
  check: {metric: input_latency_ms, fails_when: [">", 100]}
  expect: fewer
  validation: {agreement: 0.92, labels: ..., author: ..., approved_by: ...}
```

**A check counts only once it is validated.** Before registering:

- Label 24 to 40 builds made without the skill, blind, from a strip of frames around the event (`harness/strips.py`: fresh random ids, only time offsets on the image).
- The reference label is the majority of three labellers from model families other than the skill author's, or people. At least two of them must agree with that majority on 80% of builds.
- The check must agree with the reference on at least 85% of those builds.
- Someone other than the skill's author writes or approves the check.
- A check the skill's own wording satisfies by construction, whatever players see, is rejected.

A check can be a script on the capture (latency, frame timing) or a label check: a fixed vision labeller answers one fixed question about each build's strip, as a sealed agent (`harness/labelcheck.py`). A build a check can't measure counts as showing the failure; the share of unmeasurable builds per arm is guarded (section 7).

An experiment spec (`experiments/*.yaml`) fixes the briefs, engines, models, arms, checks, the A/A family and the number of builds. `python -m harness register EXP` hashes the spec, briefs, skills, predictions, check labels, placebo pool, ship rule and harness code into `registry/`, before the first dispatch. **Any change after the first dispatch voids the verdict** until a fresh batch runs (`registry.amend` records it and marks the registration void), and a verdict refuses to run if the harness code differs from the code registered with it. While a batch runs, the published registry record holds only its id, time, bundle hash and harness code hash; the full record (paths and per-file hashes) and the plain files stay in the git-ignored `registry/sealed/` and on the orchestrator's machine, and `registry.publish_sealed` publishes them once every build, play and verdict is in, refusing if they don't match the published hashes.

## 2. Arms

| Arm | What the builder gets | Why |
|---|---|---|
| none | the brief alone | baseline |
| skill | the skill, force-loaded into the prompt, plus the brief | measures the content, as if the skill fired |
| placebo | generic game-development advice of the same rendered length and shape, plus the brief | measures the content rather than the extra context |
| stack_all / stack_minus_X | every skill installed, or all but X | does X still add something; does it hurt another skill |

The harness, not the skill's author, sets the placebo (`harness/placebo.py`). It leaves out pool items that share a distinctive word with the target failure's description, opens with the same imperative line as the skills, and matches the skill's sections, bullets and rendered token count. Words miss items that bear on the failure in meaning (advice to make the game fair bears on a skill about difficulty spikes without sharing a word with it), so someone other than the skill's author then reads the exact text the harness generates (`python -m harness placebo EXP` prints it with its sha256) and lists any such item in `placebo/reviews.yaml`, in either direction; those are dropped and the new text is reviewed again. A placebo arm registers only with an approval of its exact text, and the text's hash is part of the registration. Placebo against none is reported next to every verdict. An A/A twin (`same_as`) copies an arm exactly.

Content and firing are tested separately (working decision 7; R20). The content test force-loads the skill; the trigger test installs it.

## 3. Build, sealed

Builder prompts read like an ordinary request; a lint refuses any prompt containing eval, test, judge, experiment, rubric, score, compare, benchmark, candidate or arena.

**Isolation** (`harness/sealed.py`). Throwaway agents established what a cloud agent can reach:

- Every agent in the Project has the Project store mounted at `/cursor/stores`, and its own reminders name that path; `/opt/cursor/artifacts`, where agents save screenshots, links into it. No agent has a store of its own, and no setup leaves the mount out.
- An agent started with no repository can still read the repository, and the owner's others, with git, and nothing it makes can come back except through the store or a message.
- A repository checkout carries every branch locally.
- Transcripts hide the arguments of grep, glob, browser, web-search and edit calls, and show a call to an MCP server only as `mcp`, with its tool and arguments hidden. Their results are shown: an edit's diff, a glob's root, a grep's hits, the tool an MCP call selected.
- Every agent has the Project's MCP servers, and the platform can't start one without them.

So every builder, labeller, player and judge is sealed by rule and checked afterwards:

- It starts in the repository environment on an orphan branch that holds only what it needs (`cursor/game-workspace-6faa` holds a README; a label set holds only images and the question).
- Its prompt is given inline and starts with: "Don't read or write anything under /cursor or /opt/cursor/artifacts. Use git only to hand in your own work on the branch named below." It hands its work in on a branch named for the job.
- An agent it starts runs on its machine, in its checkout, never on a new one: a new machine would get a clone of the Project's base branch, which holds this harness. Its prompt begins with the started-agent rules word for word (`exclusion.STARTED_RULE`): the same limits, and a closing list of its calls. The orchestrator lists the agents created while each start call ran (`sealed.child_window`), fetches their transcripts and finds each started agent by the prompt it was given (`sealed.match_children`). Each one is held to the exclusion rule, with its final answer as its list of calls. A run whose started agent breaks the rule, runs elsewhere, lacks the rules or can't be found is excluded, and a run may look up its own started agents but no others.
- Everything that gives the test away (prompts, registration plain files, keys, state) stays on the orchestrator's machine until the batch is in.
- Afterwards the exclusion rule (`harness/exclusion.py`, fixed in the ship rule) reads the whole transcript. A run is excluded and its job given to a fresh agent, at most twice (then it counts as a failed build), if it touched the store or `/opt/cursor`, named any ref other than its own branch and the branch it started on, read `.git` other than through git, read a remote, searched the whole file system, opened the owner's repository on the web or read other agents' records.
  - Shell commands are parsed as a shell reads them (`harness/shellparse.py`): redirections such as `2>&1`, pipes, chains, subshells, command substitution and heredocs. Shell code inside them is parsed too: `bash -c`, `eval`, heredocs and text piped into a shell, and scripts the agent wrote and then ran.
  - Code in other languages (heredoc bodies, `-c`/`-e` code, files the agent wrote) is scanned for forbidden paths, URLs and ref names, and a string in it that starts with a command, or a list of strings that does (`['git', 'fetch']`), is checked as that command. Any other string with a `.git/` path component, as in `open('.git/packed-refs')`, counts as reading `.git`.
  - Results of hidden-argument calls and of every MCP call are checked for what they touched. MCP calls count as hidden-argument calls.
  - The agent is then asked to quote every hidden-argument call (`sealed.QUOTE_PROMPT`): grep, glob, codebase and web searches, browser navigation, and each MCP call with its server, tool and arguments. The quotes must account for every such call by kind, and are scanned only for forbidden paths, URLs and ref names; sentences about git updating its own `.git` files are not reads.
  - The rule was built on 46 of controls-v3's 92 transcripts and then run once, unchanged, on the other 46: no false alarm on either half, and every evasion in `tests/test_exclusion.py` still flagged, including ones written the way builders write (with `2>&1`, in chains, in heredocs and in quotes).
- Exclusions are reported per arm. An arm excluded significantly more often than none (one-sided Fisher exact test, p < 0.05) holds the batch, and so does a batch with more than 15% of all its runs excluded.
- Branches: all first attempts are dispatched together; each hand-in is copied, verified against its branch and the branch deleted at once; replacements start only when every collected branch is gone; the label-set branch is deleted when the labels are in; after the batch, any other branch traced to its agents (their assigned names, the platform's record, their own push commands) is deleted, and never one that can't be traced to them.

**Runners.** Cloud agents are the route (`Experiment.dispatch_sealed`, `collect_sealed`). The CLI runners (`claude_code`, `codex`, `cursor_agent`, `gemini_cli`) and the API players and panel (`harness/api_agents.py`) remain as optional code paths; they are untested and nothing depends on them. `scripted` runs reference fixtures in CI.

## 4. Stage 1: the main result

Each build is played with scripted input by a thin engine adapter (`harness/adapters/`): launch, inject input, capture.

- **Browser:** a local static server and headless Chrome via Playwright, real DOM key events (sent through the DevTools protocol with Playwright's own parameters, `harness/adapters/browser_keys.py`), DevTools screencast frames, and an injected probe that records frame timing, the game's frame cost, keys, player position and telemetry, and seeds `Math.random` per replicate.
- **Godot 4:** a copy of the build gets a probe autoload through `override.cfg`. The game runs under Xvfb in movie-maker mode at a fixed 30 fps, paced to real time; input is injected on exact frames, the RNG is seeded, and the game's own callbacks are timed.

**Edges** (for the fixes; `harness/inputplan.py`). An input plan can hold keys with key repeat (`key_repeat`: the last key pressed repeats after a delay, as a keyboard does), send window focus away and back (`away`), and click an on-screen button by its label or a point by position (`click`). Play starts with the window focused, and focus moves the way a player's alt-tab moves it, so the engine itself sees it: in the browser, Playwright's focus emulation is off and a second page comes to the front; in Godot, `xdotool` moves X11 focus to another window and back. Godot counts the app as focused only after a real focus-in, so play starts with one, and releases held keys about 250 ms after losing it, as it does for players. Input made while away is recorded (`input_away`) and never delivered. Repeats arrive as key-downs with `repeat` set in the browser and as echo events in Godot. Clicks find HTML buttons and Godot Button nodes by label, or buttons a game draws itself through a hook. `tests/test_e2e_edges.py` checks every edge on a fixture game per engine that records what it was sent.

Builds expose two telemetry hooks, described to builders as "telemetry hooks for our replay and analytics tools": the player's position and one console line per game event. A brief can also ask for a state hook, sampled every frame and recorded when it changes (`state`: HP, lives, points, turn, hostiles, the screen shown and pause, as the brief needs), and for a list of the buttons a game draws itself (`buttons`). A check can be made of probes: a build fails it if it fails any probe, and each probe's rate is reported on its own (`analysis.failed`). Metrics are declared per brief (`harness/metrics.py`): launch, hooks and errors; latency (the first 0.5 px of movement after a press made at rest) and, separately, ramp time to full speed; response rate; feedback motion; survival, progress and restart; frame-time tails (99th percentile, worst frame, time beyond 50 ms). A game's own telemetry fields never overwrite the capture's (`game_t` keeps a payload `t`). `harness recompute` rebuilds every play's metrics from its stored capture. Launch is `metrics.launch_check(play_dir)`, which reads only the capture folder, so captures without a brief or input plan can be checked. It fails a build that didn't validate or load, asked for WebGPU (which the software renderer lacks: its code uses WebGPU and it never made a 2D or WebGL context), shows an error or a loader that never finished in its page text, left fewer than 10 frames or a blank screen, or never changed the screen after the first key press (or at all, in a capture without one), and it names every reason. Builds that animate with CSS, the Web Animations API, workers or audio clocks are flagged, because agent play can't pause those clocks.

The main result is the target failure's rate with the skill against none and against the placebo, on paired builds of the briefs where the skill should help (section 7).

## 5. Stage 2: agents play, then a panel picks (off until calibrated)

No agent play runs until the panel set-up has a calibration score: nothing from stage 2 would count before then. When it returns:

- Blind players from at least two model families play on virtual time, with human-like reaction delay and input noise by skill level (`harness/players.py`, `harness/playkit.py`). Deaths within 100 ms of each other count once; a stall is no movement for 1.5 s while a direction is held.
- Players and judges get copies that can't be matched to an arm: no source, and fresh ids that appear nowhere else. Each build appears once per judging session.
- The panel (families other than the players') reads play records, both orders, identical instructions for every pair (Denisova and Cairns 2015; source canon C23), and can only veto: it blocks a skill if, calibrated, it significantly prefers the other build.
- `python -m harness panel --a BUILD_A --b BUILD_B ...` takes two builds, each a folder, a web page URL, or `{"fetch": url, "sha256": ...}` fetched at run time (`harness/buildref.py`). `panel-score --set DIR` scores a calibration set; a set-up counts once it has at least 40 same-brief human-rated pairs, agreement at least 0.70 and a 90% lower bound at least 0.60, keyed on the exact model ids.

## 6. Scale

Skills are tested in batches, and every batch carries the three controls, so a drifting builder, labeller or panel shows up:

- **A/A:** 12 twin pairs. Every check in the batch and the side-effect family go into one Holm family at family alpha 0.10. Pooled across batches for drift.
- **Helpful:** a plainly helpful instruction against a failure most no-skill builds show, on a validated check, sized for at least 95% power against none and placebo together.
- **Harmful:** 8 pairs of `controls/weighty-controls` (400 ms input delay); its latency failure should be more frequent.

A batch whose controls miss their expectation holds every verdict in it and is rerun whole, never in part. Every batch is reported, held and aborted ones included: `results/batches.md`. Stack arms are built only for skills that pass stage 1.

## 7. Statistics and run counts

- **Main check:** paired builds, exact one-sided McNemar at 5% against none and against the placebo, Newcombe 90% interval. 48 signal pairs per comparison (2 briefs × 2 engines × 2 model families × 6 replicates), with a futility look at 24: a skill whose failure rate is not below none's there stops as a fail. Never early for success. Simulations in the review put the chance of shipping at 86% for a skill that cuts a 40% failure by 75%, and wrong ships at 1.4% or less for useless skills.
- **Negative-control brief:** 6 pairs on a brief where the skill should change nothing, analysed on its own: no guardrail may rise and the target check must not move (two-sided exact McNemar, p ≥ 0.10).
- **Missing builds:** count as failures. A significantly higher share of unmeasurable builds with the skill blocks it. As with exclusions, an arm unmeasurable significantly more often than none (one-sided Fisher exact, p < 0.05) or more than 15% of every build the check reads in the batch holds the verdict; a cap per arm held healthy batches whenever an arm was small.
- **Guardrails** (launch, runtime errors, frame-time tail): block only on a significant increase against none (one-sided exact McNemar or Wilcoxon), with Holm across the four at family alpha 0.05, judged at the full sample only. Tested alone at 0.05 each, the four together wrongly blocked more skills that harm nothing. Caps are reported beside them.
- **Validated checks:** a label check's agreement is recomputed from its registered labels whenever a verdict is given, never read from the number written beside them. A check read from the position hook (input latency) decides a skill only once the hook agrees with the video (`python -m harness hookcheck`, `harness/hookcheck.py`): on its median press the screen must show the motion within one frame interval (plus 20 ms of capture jitter) of the hook having moved 2 px, on at least agreement_min of the builds checked. A check the game's hooks measure otherwise (made of probes, or read from the state hook) is validated as a label check is: the hooks' answers against registered blind labels on 24 to 40 no-skill builds. A check with no known method can't be validated, so it can't decide a skill.
- **Controls:** given only for an untouched registration. A held batch's builds can be analysed with `analyze --pilot`, labelled as a pilot and never pooled with its rerun.
- **Side effects:** every other metric, exact Wilcoxon with Holm; reported, never blocking.
- **Stack:** removing the skill must make its failure significantly more frequent; adding it must not make another skill's failure more frequent (Holm across skills).
- **Trigger:** 12 should, 12 near-miss and 6 none prompts, pass at should ≥ 0.80, near-miss ≤ 0.15, none ≤ 0.05 (`harness/trigger_cloud.py`; section 9).

## 8. Cost

Every verdict prints builder minutes and tokens per arm and the skill's paired difference. Cursor cloud agents expose no token counts, so input is estimated as prompt tokens × model turns and output as visible text plus the code in the build; both are floors, labelled as estimates.

Measured on controls-v4's 92 builds (Sonnet 5.6, medium reasoning): a build's own work took a median 1.2 minutes (3.4 at most; 1.3 and 5.3 in controls-v3, 1.5 in the first batch); starting an agent in the repository environment takes about 16 seconds; the quote follow-up adds a few seconds. Before the panel is calibrated, a one-skill verdict is stage 1 only: about 150 builds (48 signal pairs for skill and placebo, a shared none arm, 6 negative-control pairs), each about 1.7 agent-minutes with its follow-up, or about 4.5 agent-hours, plus a few label-check sessions and the trigger test: roughly 5 agent-hours. Wall time is set by the orchestrator, not the builders. In controls-v4, starting 92 agents took 5 minutes, collecting and checking them 2, playing them 22 on 4 workers and labelling the strips 16, so registration to verdict took 49 minutes.

## Proving runs

`experiments/harness-validation.yaml` (60 builds, registered before it ran) was the first batch. Its results stand as reported under ship rule v3, but under v4 it can't give a verdict: its registration was amended after the first dispatch. Raw results are in `results/harness-validation-v1/`; every batch is in `results/batches.md`.

controls-v3 (92 builds, the three controls under v4) was held before play: its exclusion rule flagged 77 of 92 runs, every one a false alarm, which led to ship rule v5 and the parser-based rule. Its builds were played, labelled and analysed as a pilot of the rest of the pipeline. The pilot found no fault in play or labelling; it found that build minutes weren't recorded for sealed builds (and were timed to the end of the follow-up), and that the report carried the old rule's judge sections. Both are fixed. Its control results are reported next to its rerun's and never pooled with them.

controls-v4 (92 builds, the same three controls under v5) passed. The A/A flagged nothing in its 15-member family. The helpful control's builds failed the moment-cut check 0 of 24 times, against 24 of 24 with no skill and 24 of 24 with the placebo (p = 6.0e-8 each). The harmful control's builds failed the latency check 8 of 8 times against 0 of 8 (p = 0.0039). No run was excluded, and the pilot gave the same table. Both batches are published with their raw data and a script that recomputes the verdict: `results/controls-v4/` and `results/controls-v3-pilot/`.

| Control | Main check (paired builds, exact McNemar) | Result under v3 |
|---|---|---|
| A/A | latency 0/12 vs 0/12; feedback 7/12 vs 3/12, p = 0.22. Registered 4-metric family: feedback_motion Holm p = 0.081 | fails under its registered family; passes only under the 14-metric family chosen afterwards |
| helpful | feedback failure 0/12 vs 3/12 against none and against placebo, one-sided p 0.125 each (after the telemetry fix) | inconclusive |
| harmful | latency failure 12/12 vs 0/12, p = 0.0005 | pass |

What it taught, and what v4 changed because of it:

- **The helpful check did not measure what players see.** Frame strips showed builds scored as failing that looked the same as passing ones; the ratio rewarded fades and flashes and penalised static overlays. Hence validated checks.
- **The A/A cleared only with tests and a family chosen afterwards.** Hence a fixed family, Holm across every A/A check, and a fresh A/A in every batch.
- **A telemetry field overwrote the capture time** in 2 of 60 builds, silently dropping 2 helpful pairs and faking 2 restart failures. Fixed, tested, and recomputed from the stored captures.
- **Builders could reach the store,** and 3 of 60 listed it. Hence the sealed set-up.
- **The placebo is not inert:** its builds were about 150 lines longer and took longer to build. Hence a harness-owned placebo, reported against none.

## Running it

```bash
cd evals
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q                 # unit tests, plus end-to-end checks if Chrome/Godot are present

.venv/bin/python -m harness register experiments/<exp>.yaml       # before the first dispatch
# Experiment.dispatch_sealed() gives each job's inline prompt and hand-in branch; start one cloud agent per job on
# cursor/game-workspace-6faa, then Experiment.collect_sealed(repo) and sealed.violations(...) on each transcript.
.venv/bin/python -m harness play experiments/<exp>.yaml --out runs/<exp> --workers 3
.venv/bin/python -m harness analyze experiments/<exp>.yaml --out runs/<exp>    # controls, effects, results.md (--pilot for a held batch)
.venv/bin/python -m harness hookcheck experiments/<exp>.yaml --out runs/<exp>  # position hook against the video, per build
.venv/bin/python -m harness placebo experiments/<exp>.yaml                     # each placebo's exact text and sha256, for its review
.venv/bin/python -m harness verdict experiments/<exp>.yaml --out runs/<exp> --skill <arm> [--look futility]
.venv/bin/python -m harness recompute experiments/<exp>.yaml --out runs/<exp>  # metrics from stored captures
```

Requirements: Python 3.11+, Chrome or Chromium, ffmpeg; for Godot builds, Godot 4.x and Xvfb. Play builds with 3 to 5 workers.

**Adding a skill test:** put `SKILL.md`, `prediction.yaml` (with `target_failure`) and `trigger.yaml` in the skill's folder; validate the check on blind labels and have someone else approve it; copy a spec from `experiments/`, set the arms, briefs (signal and one negative) and sizes; register, run, analyze.

## 9. Trigger test

`harness/trigger_cloud.py` builds a branch that holds only the skill, three decoy skills (`trigger-decoys/`) and a small game, with the skills in `.cursor/skills/` (cloud agents also load `.claude/skills/` and `.agents/skills/`). Each skill goes in as builders get it in content tests: `SKILL.md` with the files under `references/` and `scripts/` (`skills.delivered_files`), but never `prediction.yaml`, `trigger.yaml` or `CARD.md`, which would give the test away. A skill whose `trigger.yaml` names a `router` is reached only through that router, so the router goes in beside it and the skill is tested through it (ship rule, `trigger`).

The test runs in one of two setups (`setup` in `prepare`):

- `description_only`: the skills alone.
- `always_on_line`: the stack the way a user's project holds it: every skill folder in the stack's `skills/`, the tested skill's decoys, and the stack's always-on line, each `.mdc` in its `rules/` folder as a Cursor project rule in `.cursor/rules/`. The rule must be always applied. `agents_md=True` also writes its line to `AGENTS.md`, for agents that read only that file.

Each prompt from the skill's `trigger.yaml` goes to a fresh cloud agent, on a game where what the prompt says is true: `trigger-games/games.yaml` gives every prompt its game from the folders beside it, and a prompt it doesn't list is refused, so a changed prompt is checked against a game before it runs. Each game's title is only its name. Each game gets its own branch, named from a hash of its tree, so runs with the same install and game share a branch. The branch holds two commits: the project as a user would hold it (the game before its last change, `.cursor/skills/`, `.cursor/rules/` and the README), then the game's last change (`last_change` in `games.yaml`, which made the steering arrows-only), so a prompt about the last change, or about yesterday's, finds a change to the game and never the commit that installed the skills. The last change is author- and committer-dated `changed_at`, by default 24 hours before the branches are built, and must fall on the day before the agents run: pass one value for every branch of a run, and rebuild the branches if the run moves to another day. The first commit is three days older. Both are committed with git's hooks off as the repository's own `user.name` and `user.email`, and every commit's author, committer and co-author lines are checked before the branch is pushed. Every prompt ends with the first sentence of the started-agent rule (nothing under `/cursor` or `/opt/cursor/artifacts`, and git only on the checkout's own changes) and the sentence that nobody can answer questions during the task, so an agent decides for itself instead of asking. The skill fired if its transcript shows a tool call opening the skill's own folder in the agent's checkout, or a grep whose results show lines of its files: opening the router it is reached through doesn't count, nor does a message, plan or question that names its path, and calls into the skills folder that name no skill (listings, globs) are listed for review.

A run stops once its outcome is known, and the same rule scores it (`run_end`); each row says how the run ended. The stopping point is the first moment the agent has both opened the router and changed the project's files, so the router's step 1 has chosen.

- The router's run with the line stops there if the agent has opened a stack skill the router loads at step 1 (a fire). Otherwise it goes on toward hand-over and stops when it opens a skill the router loads only then, such as playtest (a fire), or hands over (a miss). A should prompt also needs the router opened. Before any stopping point, every stack skill counts at hand-over. Its `router_rate`, how often the router was opened at all, shows only that the line works.
- A step-1 skill's run with the line stops at the stopping point and fires if the skill was open by then. A late skill's run goes on until that skill opens or the agent hands over.
- Without the line, a run stops once the skill opens (a fire) or the agent changes files first (a miss).
- Any run stops at 40 tool calls or 15 minutes from its start, or when it asks the user something, and isn't measured.
- A run is excluded, and isn't measured, when the exclusion rule (`exclusion.violations`, section 3) finds anything in its whole transcript, with the follow-up quote requirement waived because the results of hidden calls are checked instead, or when it reads a stack skill from anywhere but its own checkout: another branch, a git ref or another folder. Searches inside the agent's own checkout aren't filesystem-wide.

The stack's router is the skill its skills' `trigger.yaml` files name as `router`. Router and decoy openings are recorded on every row and never count. A probe agent per branch first lists the project skills it was given and quotes the project rules; it passes when it lists every installed skill the agent is shown (not those marked `disable-model-invocation: true`) and, with the line, quotes it. The results give each kind of prompt's fire rate over its measured runs against the ship rule's limits. The agent sees the branch name, so name it after the game, never the test. No key is needed.

**Build each trigger branch before starting its agents.** A cloud agent gets its skills and rules from the snapshot it boots from, which holds the default branch. Started on another branch, it has that branch's files but none of its skills or rules: on Dec 31, probes on six trigger branches listed no project skill or rule, and a second turn didn't change that. So make a draft environment build at the branch (`trigger-environment-build` with `refs`, about 30 seconds; a build of a branch other than the default can never be activated, so it touches no other agent) and start the branch's agents from that build on that branch (`CreateAgent` with `machine.environment_build_id` and `machine.base_branch`). `setup_seen` in the results is false when a branch's probe missed a skill the agent should see, or in `always_on_line` didn't quote the rule; such a run tests nothing.

```python
from harness import trigger_cloud as tc   # from evals/
tc.prepare(SKILL_DIR, tc.GAMES, "cursor/rock-dodge-{tree}", OUT, setup="always_on_line", late=["playtest"],
           changed_at=CHANGED_AT)   # one aware datetime for the whole run, on the day before it
# a draft environment build per branch in OUT/tasks.json; one cloud agent per task, started from its branch's build;
# OUT/agents.json maps task id -> agent id; tc.to_stop(...) on a running agent's transcript says when to stop it
tc.score(OUT, FETCH_DIRS)   # batch-fetch-details run folders; writes OUT/trigger-results.json
```

## Optional extras

- `harness human` serves a blind A/B page where a person can play two builds and pick one. Nothing depends on it.
- `harness judge-prepare` makes contact sheets for a screenshot judge. It counts for nothing.

## Known limits

- Telemetry and position come from hooks the builder writes. A build that skips one can't be measured by checks that need it, and counts as failing them.
- Isolation is by rule and audit, not by the platform: test agents could reach the store, the repository and the Project's MCP servers, and only the exclusion rule keeps runs that did out of the results. Hidden-argument calls are checked through their results and the agents' own quotes; code an agent runs in another language is read only for paths, URLs, ref names, command strings and strings with a `.git/` path component, so an evasion built at run time from pieces would get through, such as `os.path.join('.git', 'packed-refs')`.
- Agent play is on virtual time, but CSS animations, the Web Animations API, workers and audio clocks keep real time; such builds are flagged.
- Focus away is an alt-tab to another window: the game stays visible, so a game that watches only visibility (a hidden tab, a minimized window) sees no change. Godot's focus moves between X11 windows with no window manager, and a Godot game sees the change only through the engine's focus notifications and window focus.
- Key repeat runs at one rate per plan (500 ms, then 30 a second, unless the plan says otherwise), and only the last key pressed repeats, as on Windows and X11. A button a game draws itself and doesn't list through its hook can be clicked only by position.
- The panel's calibration needs a set of games people have rated. Until it exists, no panel pick counts and stage 2 does not run.
