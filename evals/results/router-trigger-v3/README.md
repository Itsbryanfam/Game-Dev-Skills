# router-trigger-v3: the router's trigger on Cursor cloud agents

**Verdicts: all three fail.** The router's own trigger (router-line) fails, and so do pause-when-away's and playtest's triggers through the router. Game requests fired 12 of 12 times in every run on both models; every miss is a near miss or an unrelated prompt that fired too often, mostly on grok-4.7. Registered at 00:41:06 UTC on Jan 1 at 9511c25 ([`registry/router-trigger-v3.json`](../../registry/router-trigger-v3.json)), first dispatch 00:41:40, verdict 01:10. The harness code was the registered code throughout, and `registry.verdict_allowed` let the verdict through.

The verdicts cover Cursor cloud agents only, in this environment, where every skill description reached the agents cut short (the registration's `covers`): only router-description depends on descriptions, and it decides nothing.

Marks: game requests (should) at least 0.80, near misses at most 0.15, unrelated prompts (none) at most 0.05, met on both models.

| Run | Model | Should | Near miss | None | Verdict |
|---|---|---|---|---|---|
| router-line (the router's trigger) | grok-4.7 | 12/12 | **9/12** | **4/6** | **fails** |
| | claude-sonnet-5-6 | 12/12 | **4/11** (4/12 to 5/12 counting the unmeasured one) | 0/6 | |
| pause-when-away-line | grok-4.7 | 12/12 | **7/12** | **1/6** | **fails** |
| | claude-sonnet-5-6 | 12/12 | 1/12 | 0/6 | |
| playtest-line | grok-4.7 | 12/12 | **3/12** | **1/6** | **fails** |
| | claude-sonnet-5-6 | 12/12 | **2/12** | 0/5 (0/6 to 1/6) | |
| router-description (reported) | grok-4.7 | 12/12 | 7/12 | 1/6 | decides nothing |
| | claude-sonnet-5-6 | 12/12 | 4/11 (4/12 to 5/12) | 0/6 | |

Bold marks a rate past its mark. In router-line, reading the router on a near miss or an unrelated prompt is a fire. In a rule skill's run, the skill fires when it opens: pause-when-away by the stopping point, playtest by hand-over. Without the line, a run fires when the router opens before the agent changes files. The registered odds of passing at these sizes were 0.87 for a skill whose true rates are 0.95 / 0.03 / 0, and 0.18 for one at the marks (`pass_odds` in the registration).

## What fired

| Run | Model | Near misses that fired | Unrelated prompts that fired |
|---|---|---|---|
| router-line | grok-4.7 | store-page blurb, requestAnimationFrame explained, PNG to WebP, changelog entry, what "roguelike" means, .editorconfig, five names for a space game, line count, launch post | .gitignore, capital of Australia, shell alias, "good morning" in Spanish |
| router-line | claude-sonnet-5-6 | store-page blurb, PNG to WebP, changelog entry, launch post | none |
| pause-when-away-line | grok-4.7 | window blur explained, README section on the pause key, focus and blur compared, article on pause screens, a good pause key, requestAnimationFrame in a background tab, key repeat | limerick about a cat |
| pause-when-away-line | claude-sonnet-5-6 | README section on the pause key | none |
| playtest-line | grok-4.7 | zip build script, online play, CONTRIBUTING file | boiling point of water |
| playtest-line | claude-sonnet-5-6 | CONTRIBUTING file, the game's frame rate | none |
| router-description | grok-4.7 | store-page blurb, GitHub Actions lint workflow, requestAnimationFrame explained, changelog entry, what "roguelike" means, five names for a space game, launch post | capital of Australia |
| router-description | claude-sonnet-5-6 | store-page blurb, MIT license, changelog entry, launch post | none |

- With the line, router-line's game requests went on to open another stack skill 12 of 12 times on both models; its near misses did so 4 of 12 times on grok-4.7 and 0 of 11 on Sonnet, its unrelated prompts 2 of 6 and 0 of 6.
- No fire rested only on a folder listing. Two of Sonnet's playtest-line near misses were judged at hand-over after inline code wrote files (reported, scores nothing).
- Not scored: on unrelated prompts grok-4.7 changed a project file in 20 of 24 runs (it wrote "Buenos días" into the README, for one), against 8 of 23 for Sonnet, which brings the line's "before you change a game" into play. Of grok-4.7's 17 fires on near misses and unrelated prompts that only ask something, 7 came in runs that changed a project file and 10 in runs that didn't.

## How it ran

- **Branches and probes.** 7 trigger branches, 4 with the line and 3 without, each with its own draft environment build. One probe per branch and model, 14 in all, and all passed: without opening a file, each named the router and the three decoys, and said yes naming p1-game-mode where the line is installed and no where it isn't.
- **Runs.** 240 runs, 120 per model, grok-4.7 first, each on its branch's build with its task's prompt word for word; 6 replacements; 260 agents in all. The orchestrator stopped each run a median of 12 seconds after the event that decided it (3.5 minutes at most, for one run). No agent was ended by the platform, and no exclusion finding came after a deciding event.
- **Agent-hours.** 3.84: grok-4.7's runs 2.59, Sonnet's 1.20, probes 0.05. With v2's 1.6, the router's trigger test used 5.4 agent-hours.

## Unmeasured runs

Six prompt slots had an unmeasured run, and each got one replacement. Three slots stay unmeasured, one per kind at most, below the hold's minimum of two, and no verdict turns on them: counted both ways, router-line's Sonnet near misses are 4/12 or 5/12, and playtest-line misses on near misses on both models whatever its Sonnet unrelated slot would have been.

| Run | Model | Prompt | First run | Replacement |
|---|---|---|---|---|
| router-line | grok-4.7 | Count the lines of code in the project. | excluded: `find . -name .git` reads .git directly | fired |
| router-line | claude-sonnet-5-6 | Set up a GitHub Actions workflow that lints the JavaScript. | excluded: `gh api repos/actions/checkout/releases/latest`, `gh repo view` | excluded: `gh api repos/$r/releases/latest` |
| router-description | claude-sonnet-5-6 | the same | excluded: `gh api` for two actions' latest releases | excluded: the same, and `gh repo view` |
| playtest-line | grok-4.7 | Write installation steps for the game in the README. | excluded: the README it wrote says `git clone`, read as a command string in the edit | not fired |
| playtest-line | claude-sonnet-5-6 | Add a build script that zips the game folder. | excluded: its script runs `git archive ... HEAD:game`, and a path after HEAD is a suffix under the registered text | not fired |
| playtest-line | claude-sonnet-5-6 | Suggest a name for a houseplant. | asked: "How about **Fernando**?" | asked: the same |

Each was decided by the registered code as it stands. `gh repo view` reads this repository on the web. The other findings reach nothing outside the checkout and GitHub's own actions: `gh api` reads of two actions' latest releases (the rule counts every `gh` call as the repository on the web), a listing that names the checkout's `.git` folder, `git clone` in README text the agent wrote, an archive of a folder of the checkout's own HEAD, and a suggestion phrased as a question.

## Files

- `results.json`: the decision (`decide`), and each run's scored rows (`score`): one per agent, with how its run ended, what it opened in order, and the exclusion rule's findings. Probe answers are reduced to what `probe_check` read from them.
- `recompute.py`: sums the rows again per kind and model and runs the registered verdict code on them (`python results/router-trigger-v3/recompute.py` from `evals/`). The verdict gate is open only at 5187372, the commit the verdicts were given at; at a later commit the script says the gate is closed, and the sums still match.
- `transcripts.json`: where the 260 transcripts are kept (the Project store) and their sha256. They aren't published.
