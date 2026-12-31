# evals: does a game skill earn its place?

This folder holds the harness that decides whether a skill in this stack ships. Agents do all the testing (working decision 2), and Cursor cloud agents are the only route for builds, labels, play, judging and the trigger test. For any skill it answers five questions:

1. **Does it fire when it should, and stay quiet when it shouldn't?** (trigger test, run on its own)
2. **Does it fix the failure it names?** (a validated check on the built game: the main result)
3. **Do agents that play the game prefer it?** (three blind agent players, one per model family, score each build; their scores count only once their set-up has passed a held-out test on games people rated)
4. **Does that hold across engines, languages and models?** (every result broken down per brief, engine and model)
5. **Does it still add something with the rest of the stack loaded, and does it make anything else worse?** (leave-one-out stack test)

Every verdict shows, side by side: the effect on the target failure, placebo against none, the missing rate per arm, guardrails, side effects, the agent players' preference with their match rate, cost, and what was not tested. What it cannot show: whether people find a game more fun, beyond how well agent players match existing human ratings.

The full rule is `rules/ship-rule.yaml` (version 6: version 4 followed an independent review on Dec 31, version 6 rebuilt agent play from the calibration pilot). One function applies all of it: `harness/verdict.py`, `skill_verdict` for a skill and `control_verdicts` for the controls a batch carries.

## 1. Preregister

Each skill names the one failure it targets and a check, in `prediction.yaml` next to its `SKILL.md`, and says which kind of skill it is: `fix` (it removes a failure; agent players can only block it) or `taste` (it adds a quality top-rated games have; agent players must prefer its games, so it can't ship before they are calibrated). A prediction without a kind gets no verdict.

```yaml
kind: fix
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

**Runners.** Cloud agents are the route (`Experiment.dispatch_sealed`, `collect_sealed`; for agent players, `harness/panel_cmd.py`). The CLI runners (`claude_code`, `codex`, `cursor_agent`, `gemini_cli`) remain as optional code paths; they are untested and nothing depends on them. `scripted` runs reference fixtures in CI.

## 4. Stage 1: the main result

Each build is played with scripted input by a thin engine adapter (`harness/adapters/`): launch, inject input, capture.

- **Browser:** a local static server and headless Chrome via Playwright, real DOM key events (sent through the DevTools protocol with Playwright's own parameters, `harness/adapters/browser_keys.py`), DevTools screencast frames, and an injected probe that records frame timing, the game's frame cost, keys, player position and telemetry, and seeds `Math.random` per replicate.
- **Godot 4:** a copy of the build gets a probe autoload through `override.cfg`. The game runs under Xvfb in movie-maker mode at a fixed 30 fps, paced to real time; input is injected on exact frames, the RNG is seeded, and the game's own callbacks are timed.

**Edges** (for the fixes; `harness/inputplan.py`). An input plan can hold keys with key repeat (`key_repeat`: the last key pressed repeats after a delay, as a keyboard does), send window focus away and back (`away`), and click an on-screen button by its label or a point by position (`click`). Play starts with the window focused, and focus moves the way a player's alt-tab moves it, so the engine itself sees it: in the browser, Playwright's focus emulation is off and a second page comes to the front; in Godot, `xdotool` moves X11 focus to another window and back. Godot counts the app as focused only after a real focus-in, so play starts with one, and releases held keys about 250 ms after losing it, as it does for players. Input made while away is recorded (`input_away`) and never delivered. Repeats arrive as key-downs with `repeat` set in the browser and as echo events in Godot. Clicks find HTML buttons and Godot Button nodes by label, or buttons a game draws itself through a hook. `tests/test_e2e_edges.py` checks every edge on a fixture game per engine that records what it was sent.

Builds expose two telemetry hooks, described to builders as "telemetry hooks for our replay and analytics tools": the player's position and one console line per game event. A brief can also ask for a state hook, sampled every frame and recorded when it changes (`state`: HP, lives, points, turn, hostiles, the screen shown and pause, as the brief needs), and for a list of the buttons a game draws itself (`buttons`). A check can be made of probes: a build fails it if it fails any probe, and each probe's rate is reported on its own (`analysis.failed`). Metrics are declared per brief (`harness/metrics.py`): launch, hooks and errors; latency (the first 0.5 px of movement after a press made at rest) and, separately, ramp time to full speed; response rate; feedback motion; survival, progress and restart; frame-time tails (99th percentile, worst frame, time beyond 50 ms). A game's own telemetry fields never overwrite the capture's (`game_t` keeps a payload `t`). `harness recompute` rebuilds every play's metrics from its stored capture. Launch is `metrics.launch_check(play_dir)`, which reads only the capture folder, so captures without a brief or input plan can be checked. It fails a build that didn't validate or load, asked for WebGPU (which the software renderer lacks: its code uses WebGPU and it never made a 2D or WebGL context), shows an error or a loader that never finished in its page text, left fewer than 10 frames or a blank screen, or never changed the screen after the first key press (or at all, in a capture without one), and it names every reason. With `respond=False` it leaves out that last test, for agent play's load check. Builds that animate with CSS, the Web Animations API, workers or audio clocks are flagged, because agent play can't pause those clocks.

The main result is the target failure's rate with the skill against none and against the placebo, on paired builds of the briefs where the skill should help (section 7).

## 5. Stage 2: agent players compare the two builds of a pair

Set from the calibration pilot (`internal/calibration/report.md` and its independent check in the Project store), where one agent playing both games of a pair tracked people's ratings best and a panel reading players' notes added nothing. A first design that scored each build in its own playthrough, over parts resumed by replay, tied too often and replayed badly; it stays as a tested fallback (below).

- **Three players,** one per model family: `claude-sonnet-5-6`, `gemini-4-neon`, `grok-4.7`, medium reasoning, with each model's context named in the set-up (`grok-4.7` at 500k, since a session holds two games; `harness/panel.py`). Each family's player plays both builds of a pair in one session, 45 commands each, one game open at a time. There is no panel and no video judge.
- **The pilot's questions, asked by `play.py` at the end.** With its own notes and each game's last screen in front of it, the player says how players would rate each game overall, from 1 (poor) to 5 (excellent), with no anchor in the middle, and which game players would rate higher overall, forced, by a little or by a lot. A pick of the game it rated lower is asked back once, naming each game by the player's own notes; both answers are kept and the second counts. Then, in a question the prompt never mentions, which game is more original: reported, never counted.
- **A pair's result** is the three families' preferences summed toward one build, 1 for a little and 2 for a lot. The score sums are reported beside it.
- **Nothing about the games.** Players get no title, description, brief, controls or theme, and are told only that the two games may be alike, never that one is a version of the other or better. Nobody answers their questions: the prompt tells them to decide for themselves. Builds reach them packed under slot names (`game1.pak`, `game2.pak`) on a branch made for one session, so nothing shows which build or arm a game is. Before play, a pair whose builds' own files name the skill or an arm label is held for the experiment's owner (`panel_cmd.arm_words`, the pairs file's `scan`).
- **The order.** Which build is Game 1 is seeded from the run's secret and balanced: in each pair two families play one order and the third the other; the two-family order alternates from pair to pair and the third family rotates, so over each six pairs every family plays each build first three times (`panel_cmd._first`). It never follows a and b, so never the arm.
- **Slots checked.** Each game's process hashes what it loaded (`playkit.loaded_hash`), and `collect` fails a hand-in whose slots don't hold the builds the harness packed into them, so a swapped or stale game is redone.
- **One driver** (`harness/stepper.py`, `players.py`, `playkit.py`, `player_probe.js`, `webexport.py`) for calibration games and harness builds alike, because a calibration carries over only to an identical set-up. It has its own probe, server and browser lookup, apart from the stage-1 adapter, so harness work on stage 1 can't change what players see. Every build plays in headless Chrome; Godot builds are exported to the web first (`harness/webexport.py`). Each game's page loads on the real clock: a fake clock installed before navigation broke one pilot game's loader. Once the page has settled, the harness takes over the clock at a fixed game time and reseeds `Math.random`. From then on the game moves only while a command runs. Each command plays at most 3 s of game time, with real keyboard and mouse input as typed. A frame that runs for a minute marks a game that can't run with its clock paused (seen with a multi-threaded Godot build, whose worker threads keep real time).
- **Load check first.** Every build runs for 8 s of game time on this driver, with Enter, Space and a click, and its capture goes through `metrics`' launch check without its response test (`panel_cmd._launch`). A build fails when it doesn't load, stays blank, shows an error or loading text, asks for WebGPU or can't run on the frozen clock, and when its screen never changes after the first keys while the page throws an uncaught error. A screen that only doesn't react to the first keys, such as a title screen waiting for a click on its button, is played and marked. A build that fails is never shown to a player.
- **A game that never started.** A player whose game never got past a loading, blank or error screen, or froze, closes it with `--never-started`, and its session has no answer. Once a game's sessions are in, `never-started` lists what that calls for and `recheck --build B` does it, before any look or verdict: one or two families' sessions are played again once with a 60 s load for that game; when all three said it, the game is loaded again with that load and played again if it passes; a game that every player still can't start fails.
- **Sealed like builders,** plus rules of their own: a session whose transcript opens, decodes or searches a game's files is excluded and redone (`panel_cmd.game_access`), and so is one whose player writes or runs code of its own (`panel_cmd.own_code`). People rate a puzzle on solving it themselves, so the prompt tells players to play the game themselves, as a person would, with no code that works out moves or solves it for them, and not to measure or analyse screenshots with code. The check reads the shell as `harness/exclusion.py` does: another language than `python3 play.py` (inline, in a heredoc, piped in or in a script), a program file it writes, shell logic (`if`, `while`, `until`, `case`, `test`) or `play.py`'s output read by the shell breaks the rule; chained `play.py` commands, loops that repeat them and helpers that only spell out their arguments don't. A session whose context was compacted (its transcript doesn't start with its prompt, or holds a message besides the quote follow-up) is excluded and redone too (`panel_cmd.compacted`). `score` reports code use by family and genre (a pair's optional `genre` in the pairs file), and `own-code --fetch` counts it from the transcripts of a run played before the rule.
- **What counts.** A skill's comparison takes an exact one-sided sign-flip test on each pair's summed preference toward the skill's build (p < 0.05); a pair whose preferences cancel to 0 adds nothing, and the score sums are reported beside it. A fix skill is blocked when calibrated players significantly prefer the builds without it. A taste skill ships only when calibrated players significantly prefer the builds with it. Either way the answers count only for the exact set-up (`panel.setup_config`: the models and their options, the budgets, the driver files, the rendered player prompt and the play protocol in `panel_cmd`) that passed the held-out test in `calibration/heldout-v1.yaml`: games people rated, in pairs, judged by a sequential rule on 25 to 50 decisive pairs, where a summed preference of 0 counts half. After 25, 30, 35, 40 and 45 pairs, a set-up passes with 0.6n + 8 agreement points or more and fails with 0.6n + 0.5 or fewer (15 at 25); at 50, 36 points pass. The match rate and the look at which the set-up passed are printed next to every verdict. A run is played on the set-up it was planned on: `jobs` refuses to start sessions once the set-up has changed. A trial run may go on with `--allow-setup-change`, and it is then never recorded as a calibration nor read by a verdict.
- **The fallback.** `plan --parts 3` or `--parts 1` plans the single-build set-ups instead: each build played on its own by each family and scored 1 to 5 on an anchored scale, over up to three parts by fresh agents that resume by replay, or one part. They stay in the harness and its tests, and would need their own held-out test to count.

Running it (the harness can't start cloud agents itself, so the orchestrating agent starts each job it lists):

```bash
python -m harness.panel_cmd plan --pairs PAIRS.json --run RUN --suffix=-xxxx  # load checks, packed builds, sessions
python -m harness.panel_cmd jobs --run RUN          # RUN/jobs.json: model, options, branch, prompt per session; refuses a changed set-up
python -m harness.panel_cmd started --run RUN --job J --agent bc-...
python -m harness.panel_cmd collect --run RUN       # hand-ins copied, slots checked, branches deleted; late answers picked up
python -m harness.panel_cmd check --run RUN --fetch FETCH_DIR   # model, exclusion rule and compaction on transcripts
python -m harness.panel_cmd score --run RUN [--truth T.json --criteria calibration/heldout-v1.yaml --record]
python -m harness.panel_cmd cleanup --run RUN
```

The held-out test plans with `--heldout calibration/heldout-v1.yaml`: its pairs come in a seeded random order fixed before the load check, each marked decisive or close, and in each group the first pairs whose games pass are played (up to 50 decisive, 6 close), with the rest waiting as replacements. The first 25 decisive pairs go out with the close ones, then blocks of 5. After each block, whoever holds the ratings runs `look --scores RUN/score.json --truth T.json --criteria calibration/heldout-v1.yaml` and passes on only its continue, pass or fail; `decide --run RUN --session D` records it and sends out the next block. Games that players said never started are settled with `recheck` before each look, and a game that fails is replaced by the next pair waiting in its group.

Each session is one cloud agent started by the orchestrating agent, so a large run such as the held-out test can be split: each orchestrating agent plans and plays its share of the pairs in its own run folder, and `score --run R1 --run R2 ...` scores them as one, provided they were all planned on the same set-up.

For a skill, `panel_cmd.pairs_from_experiment(exp, skill, "none", PAIRS)` writes the pairs, and a run in `<out>/agent-play/<skill>-vs-none/` is what `verdict` reads. `python -m harness panel --a BUILD --b BUILD` and `panel-score --set DIR` drive the same steps for one pair or a calibration set.

## 6. Scale

Skills are tested in batches, and every batch carries the three controls, so a drifting builder, labeller or player shows up:

- **A/A:** 12 twin pairs. Every check in the batch and the side-effect family go into one Holm family at family alpha 0.10. Pooled across batches for drift.
- **Helpful:** a plainly helpful instruction against a failure most no-skill builds show, on a validated check, sized for at least 95% power against none and placebo together.
- **Harmful:** 8 pairs of `controls/weighty-controls` (400 ms input delay); its latency failure should be more frequent.

A batch whose controls miss their expectation holds every verdict in it and is rerun whole, never in part. Every batch is reported, held and aborted ones included: `results/batches.md`. Stack arms are built only for skills that pass stage 1.

## 7. Statistics and run counts

- **Main check:** paired builds, exact one-sided McNemar at 5% against none and against the placebo, Newcombe 90% interval. 48 signal pairs per comparison (2 briefs × 2 engines × 2 model tiers × 6 replicates), with a futility look at 24: a skill whose failure rate is not below none's there stops as a fail. Never early for success. Simulations in the review put the chance of shipping at 86% for a skill that cuts a 40% failure by 75%, and wrong ships at 1.4% or less for useless skills.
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

Measured on controls-v4's 92 builds (Sonnet 5.6, medium reasoning): a build's own work took a median 1.2 minutes (3.4 at most; 1.3 and 5.3 in controls-v3, 1.5 in the first batch); starting an agent in the repository environment takes about 16 seconds; the quote follow-up adds a few seconds. Before agent players are calibrated, a one-skill verdict for a fix skill is stage 1 only: about 150 builds (48 signal pairs for skill and placebo, a shared none arm, 6 negative-control pairs), each about 1.7 agent-minutes with its follow-up, or about 4.5 agent-hours, plus a few label-check sessions and the trigger test: roughly 5 agent-hours. Wall time is set by the orchestrator, not the builders. In controls-v4, starting 92 agents took 5 minutes, collecting and checking them 2, playing them 22 on 4 workers and labelling the strips 16, so registration to verdict took 49 minutes.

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

Requirements: Python 3.11+, Chrome or Chromium, ffmpeg; for Godot builds, Godot 4.x and Xvfb, and for agent play its web export templates (`webexport.ensure_templates()` fetches them once). Play builds with 3 to 5 workers.

**Adding a skill test:** put `SKILL.md`, `prediction.yaml` (with `kind` and `target_failure`) and `trigger.yaml` in the skill's folder; validate the check on blind labels and have someone else approve it; copy a spec from `experiments/`, set the arms, briefs (signal and one negative) and sizes; register, run, analyze.

## 9. Trigger test

`harness/trigger_cloud.py` builds a branch that holds only the skill, three decoy skills (`trigger-decoys/`) and a small game, with the skills in `.cursor/skills/` (cloud agents also load `.claude/skills/` and `.agents/skills/`). Each prompt from the skill's `trigger.yaml` goes to a fresh cloud agent started on that branch; the skill fired if its transcript shows a tool call opening the skill's `SKILL.md`. A probe agent first confirms the skills were installed. No key is needed.

## Optional extras

- `harness human` serves a blind A/B page where a person can play two builds and pick one. Nothing depends on it.
- `harness judge-prepare` makes contact sheets for a screenshot judge. It counts for nothing.

## Known limits

- Telemetry and position come from hooks the builder writes. A build that skips one can't be measured by checks that need it, and counts as failing them.
- Isolation is by rule and audit, not by the platform: test agents could reach the store, the repository and the Project's MCP servers, and only the exclusion rule keeps runs that did out of the results. Hidden-argument calls are checked through their results and the agents' own quotes; code an agent runs in another language is read only for paths, URLs, ref names, command strings and strings with a `.git/` path component, so an evasion built at run time from pieces would get through, such as `os.path.join('.git', 'packed-refs')`.
- Agent play is on virtual time, but CSS animations, the Web Animations API, workers and audio clocks keep real time; such builds are flagged. A game whose logic waits on a worker thread can stall with its clock paused; the driver detects that and the load check fails such a build.
- On a frozen clock players wait out input lag that a person would feel: in the proving run neither 400 ms harmful control was scored clearly lower. How a game feels to control is stage 1's latency check, not the players'.
- Focus away is an alt-tab to another window: the game stays visible, so a game that watches only visibility (a hidden tab, a minimized window) sees no change. Godot's focus moves between X11 windows with no window manager, and a Godot game sees the change only through the engine's focus notifications and window focus.
- Key repeat runs at one rate per plan (500 ms, then 30 a second, unless the plan says otherwise), and only the last key pressed repeats, as on Windows and X11. A button a game draws itself and doesn't list through its hook can be clicked only by position.
- Agent players' scores count only once their exact set-up has passed the held-out test (`calibration/heldout-v1.yaml`). That test uses pairs of different games on one theme, so it can't show how well picks between two builds of one brief match people.
