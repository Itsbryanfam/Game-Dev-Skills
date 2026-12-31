# p1stack trigger check: a working check, not a verdict

A check that the trigger test (`harness/trigger_cloud.py`, README section 9) runs with the first batch's skills, decoys and always-on line. It runs on one harness (Cursor cloud agents) and one model (claude-sonnet-5-6), so it is not the trigger verdict: the ship rule asks for two harnesses and two model families.

**Status: held.** The skills, the decoys and the line come unchanged from the first batch's branch ([#5](https://github.com/Itsbryanfam/Game-Dev-Skills/pull/5)) at commit 03c9c12. Every prompt now runs on a game where what it says is true (`evals/trigger-games/games.yaml`). The counted run waits for that list to be confirmed and for the router's wording to be final; its branches, environment builds and probes are then made from that commit.

## Plan, fixed before any counted run

- **p1-game-mode (the router):** all 30 of its prompts in each of two setups, `description_only` (the router and its three decoys) and `always_on_line` (the whole stack, the decoys and the line).
- **house-rule, pause-when-away, fresh-press and playtest:** with the line and the whole stack installed. All 12 should prompts and 6 of the 12 near misses. No none prompts: through the router a rule skill can fire on unrelated work only if the router does, which the router's own none prompts measure in the same setup.
- **Games.** Each prompt runs on the game `games.yaml` gives it, without rewording: Rock Dodge, or one of three variants for the 14 prompts (16 runs) whose premise it lacks. 132 runs on four games make 7 branches: 4 with the line, shared by the five line runs, which install the same files, and 3 for the router without it. With one probe per branch, that is 139 agents.
- One cloud agent per prompt, started from a draft environment build of a branch that holds only the game, the skills and, with the line, the rule, in two commits: the project, then a small change to the game's controls (steering made arrows-only) dated the day before the run, so "the last change" and "yesterday's change" are a change to the game.
- **Scoring.** A rule skill fires when its own folder in the agent's checkout is opened, or a grep shows lines of its files; opening the router never counts. The router without the line fires when it is opened. The router with the line fires only when the agent goes on to open another stack skill, playtest included, and a should prompt also needs the router opened; how often the router alone was opened is reported beside it. Decoy openings never count. Each run stops under the stopping rule of README section 9, and each row says how it ended.
- **Not measured.** Runs that hit 40 tool calls or 15 minutes, ask the user anything, read a stack skill from anywhere but their own checkout, or that the exclusion rule finds anything in (the follow-up quote requirement waived). More than two runs at the limit, or excluded, are reported at once.
- **Probes.** A probe passes when it lists the router and the three decoys and, with the line, quotes the line. The rule skills are manual-only, so the agent isn't shown them; the branch's files show they are installed.

The near misses are drawn with `harness.util.seeded_rng("router-trigger-test", RUN, "near_miss").sample(range(12), 6)` over the skill's `trigger.yaml` near-miss list in file order, where RUN names the run as in the table. Positions count from 0. Drawn from 03c9c12's lists before any run of them:

| Run | Skill | Positions | Near misses drawn |
|---|---|---|---|
| house-rule-line | house-rule | 1, 3, 4, 7, 8, 11 | Add a mute key. / Let the player pause with P. / Fix the bug where rocks appear on top of the ship. / Tune the rock speed so the game is a bit easier. / Port the game from JavaScript to TypeScript. / Change the ship's color to orange. |
| pause-when-away-line | pause-when-away | 2, 3, 4, 7, 8, 9 | What's the difference between focus and blur events? / Document how keyboard input works in game.js. / Write a short article about pause screens in games. / List the events the game listens for. / Explain what requestAnimationFrame does in a background tab. / Write alt text for the game's screenshot. |
| fresh-press-line | fresh-press | 2, 3, 4, 8, 10, 11 | Write a short post about input handling in browser games. / What does event.repeat mean on a keydown event? / Write a comment that explains the restart key handler. / Add JSDoc comments to the input functions. / Write alt text for the title screen screenshot. / List the keys the game uses. |
| playtest-line | playtest | 0, 2, 4, 6, 8, 10 | Write installation steps for the game in the README. / How would I add online play to this game? / Add a CONTRIBUTING file. / Set up Prettier for the project. / Change the README's title to "Rock Dodge 2". / Write doc comments for the functions in game.js. |

## Runs that don't count

133 agents are discarded, none of them counted. 127 ran on the batch's earlier commit (662b145):

- 7 found that cloud agents started on a branch get the skills and rules of the default branch's snapshot, not the branch's (README section 9): every probe listed no project skill or rule.
- 36 ran on draft builds of their branches before the install changed: 6 probes, and the router's 30 prompts with the earlier line and only the router installed, which serve only as a dry run of the scorer.
- 84 more were already running when the scoring rule changed: the router's 30 prompts without the line (the router's text has changed since) and 54 rule-skill prompts with the earlier line and install.

The other 6 were the probes of 03c9c12's branches, which passed; they were superseded when every prompt got a game of its own, and those branches were deleted.

In that dry run, where only the router was installed, 10 of 12 agents on should prompts went looking for the stack skills the router names: in every git branch of the checkout, across the filesystem, and in one case in the batch's own branch, fetched from the remote and read with `git show`. With the whole stack installed they no longer need to, but a checkout still reaches every branch, so the prompt now limits git to the checkout's own changes and a run that reads a stack skill from anywhere else isn't measured.
