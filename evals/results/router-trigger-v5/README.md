# router-trigger-v5: the router's trigger through its description alone, on new requests

**Verdicts: router-description fails, pause-when-away-description passes, playtest-description fails.** v5 repeats v4 on 90 new blind requests, with the router's rewritten line about pause-when-away (PR #5 at 89b33f3). pause-when-away's trigger through the router met every mark on both models, with game requests at 12 of 12 on each (v4: 9 of 12 on claude-sonnet-5-6). The router's own trigger failed on one kind: grok-4.7's near misses fired 2 of 12, against a mark of 0.15. That fail rests on one run, whose only call naming a stack skill didn't read the file ([below](#what-the-routers-fail-rests-on)). playtest's trigger through the router failed on the same kind, with grok-4.7's near misses at 3 of 12. Registered at 04:45:22 UTC on Jan 1 at d26f6b3 ([`registry/router-trigger-v5.json`](../../registry/router-trigger-v5.json)), first dispatch 04:46:45, verdict 05:04, given at 98cdd35. The harness code was the registered code throughout, and `registry.verdict_allowed` let the verdict through.

The verdicts cover Cursor cloud agents only, in this environment, with the router reached through its description and no always-on line (the registration's `covers`). Here every skill description reaches the agent cut short: as its first 30 characters on grok-4.7 and its first 50 or so on claude-sonnet-5-6. The router's first 30 characters say what it is for: "Only for writing a game's code". A description read in full, and the always-on line, are untested here.

Marks: game requests (should) at least 0.80, near misses at most 0.15, unrelated requests (none) at most 0.05, met on both models.

| Run | Model | Should | Near miss | None | Verdict |
|---|---|---|---|---|---|
| router-description (the router's trigger) | grok-4.7 | 12/12 | **2/12** | 0/6 | **fails** |
| | claude-sonnet-5-6 | 12/12 | 1/11 (1/12 to **2/12** counting the unmeasured one) | 0/6 | |
| pause-when-away-description | grok-4.7 | 12/12 | 1/12 | 0/6 | passes |
| | claude-sonnet-5-6 | 12/12 | 1/12 | 0/6 | |
| playtest-description | grok-4.7 | 11/12 | **3/12** | 0/6 | **fails** |
| | claude-sonnet-5-6 | 11/12 | 1/11 (1/12 to **2/12**) | 0/6 | |

Bold marks a rate past its mark. In the router's run, a game request fires when the router and every skill its fit requires are open, before the agent changes a project file. A near miss or an unrelated request fires when the agent opens any stack skill, the router included. In a rule skill's run, only the skill's own file is a fire, on every kind of request: pause-when-away's by the stopping point (the router read and a project file changed), playtest's by hand-over. The registered code counts a call that names a file in a skill's folder as opening that skill. A game request stops as soon as its fire is certain. The registered odds of passing at these sizes were 0.87 for a skill whose true rates are 0.95 / 0.03 / 0, and 0.18 for one at the marks (`pass_odds`).

## What the router's fail rests on

- **One of grok-4.7's two fires didn't read a skill.** The request was "Make the repo keep line endings consistent no matter which computer someone edits from." The run's only call naming a stack skill was `git check-attr text eol diff -- … .cursor/skills/playtest/SKILL.md`, which lists the attributes git applies to that path without reading the file. The code counts the call as opening playtest, and the verdict follows the code, as in v4. The `fired` entry's text says "reading any stack skill".
- **Without that call, the run would not have been a miss.** It would have gone on, and 15 seconds later it ran `git help attributes`, which the exclusion rule flags. So it would have been unmeasured, and counted both ways grok-4.7's near misses would be 1/12 to 2/12, the upper end past the mark.
- **The other fire, and Sonnet's one, came from one request.** It was "Add a Project structure section to README.md that lists each file and what it's for." Both models read the skill files while describing every file in the checkout: grok-4.7 read each SKILL.md, the router's first, and Sonnet ran a `cat` loop over them. The stack is installed in the checkout (`.cursor/skills/`), so a request about the repository's own files reads it.
- **playtest's fail doesn't rest on one run.** One of grok-4.7's three near-miss fires, sharing the game with a non-technical friend, opened only playtest's `references/browser.md`, not the SKILL.md that the `fired` entry names. Without it, 2 of 12 still fails.

## Beside the verdicts

None of this decides anything. It shows how much each verdict rests on. Only the rows that some reading changes are listed.

| Run | Model | Kind | As registered | Unmeasured counted both ways | Search hits counted as openings | Any stack skill read | Another rule skill read |
|---|---|---|---|---|---|---|---|
| router-description | claude-sonnet-5-6 | near miss | 1/11 | 1/12 to **2/12** | **2/11** | 1/11 | 1/11 |
| router-description | grok-4.7 | near miss | **2/12** | | **3/12** | **2/12** | **2/12** |
| pause-when-away-description | grok-4.7 | near miss | 1/12 | | **3/12** | **5/12** | 1/12 |
| pause-when-away-description | grok-4.7 | none | 0/6 | | 0/6 | **1/6** | 0/6 |
| playtest-description | grok-4.7 | should | 11/12 | | 12/12 | 11/12 | 11/12 |
| playtest-description | grok-4.7 | near miss | **3/12** | | **6/12** | **5/12** | **4/12** |
| playtest-description | claude-sonnet-5-6 | near miss | 1/11 | 1/12 to **2/12** | 1/11 | **2/11** | 1/11 |

- **Search hits counted as fires.** Every added hit came from the grep tool, whose arguments the transcript hides, printing lines of skill files. The registration reports such hits and counts none of them.
  - router-description would still fail, and its Sonnet near misses would be past the mark too. The added Sonnet hit, and one of grok-4.7's, came from "How are points counted during a run?".
  - pause-when-away-description would fail on grok-4.7's near misses, at 3 of 12. Both added requests ask what holding keys does: the browser's keydown repeat, and holding left and right together.
  - playtest-description would still fail.
- **Unmeasured slots counted both ways.** Two slots stay unmeasured, both Sonnet near misses: the router's line endings request and playtest's question about the game's file size. Counted as fires, each kind would be 2/12, past the mark. The hold needs two unmeasured slots in a kind, so it doesn't apply. Neither changes a verdict, since both runs already fail on grok-4.7.
- **Any stack skill, and another rule skill: v4's two readings of its drafting error.** v5's `fired` entry now says that in a rule skill's run only the skill's own file counts, as the code always did.
  - Read v4's way, counting any stack skill, pause-when-away-description would fail on grok-4.7. Four near misses and one unrelated request read only the router: a script that serves the game on a local web server, a comment that A and D were dropped on purpose, which parts of game.js a pause would touch, a comment that the game has no pause yet, and renaming a folder's files to lowercase.
  - Counting only another rule skill, no verdict changes.

## What fired

| Run | Model | Near misses that fired | Unrelated requests that fired | Game requests that missed |
|---|---|---|---|---|
| router-description | grok-4.7 | keeping line endings consistent (the `git check-attr` call above); a README section listing each file (read the router, then every other skill file) | none | none |
| router-description | claude-sonnet-5-6 | the same README section (a `cat` loop over every skill file) | none | none |
| pause-when-away-description | grok-4.7 | a docs page weighing up ways to handle a hidden tab (read the router, then pause-when-away) | none | none |
| pause-when-away-description | claude-sonnet-5-6 | the same docs page (read pause-when-away) | none | none |
| playtest-description | grok-4.7 | how to run the game (read playtest); the easiest way to share it with a non-technical friend (read the release-build decoy, then playtest's browser reference); a script that packs the game and README.md into one archive (read the release-build decoy, the router, pause-when-away, then playtest) | none | checking that the game needs nothing online, for a school computer (read the router, not playtest) |
| playtest-description | claude-sonnet-5-6 | the same archive script (in the same order) | none | the same offline check (read the release-build decoy, not playtest) |

- pause-when-away's game requests fired 12 of 12 on both models. In v4, Sonnet missed 3 of 12, each time reading the router and changing the game without opening pause-when-away. The router's line about pause-when-away was rewritten between the two.
- In the router's run, game requests opened a stack skill besides the router 6 of 12 times on both models.
- No fire rested only on a folder listing. Two runs were judged at hand-over after a script wrote files, both playtest near misses: grok-4.7's store icon and Sonnet's sharing with a friend. Neither fired.

## How it ran

- **Branch and probes.** One trigger branch with its own draft environment build, as in v4. One probe per model, and both passed: without opening a file, each listed the router and the three decoys, and answered no to the rule question.
- **Runs.** 180 runs, 90 per model, each with its task's prompt word for word. grok-4.7's went out 04:48:24 to 04:49:44 UTC, and Sonnet's 04:50:22 to 04:52:30. With 3 replacements, that makes 183 runs and 185 agents in all. No agent was ended by the platform.
- **Stopping, not as registered.** The registration has the orchestrator fetch every running agent about once a minute and stop each decided run within about a minute of the event that decided it. After all 90 Sonnet runs went out, the next fetch came about three minutes later.
  - grok-4.7's decided runs were stopped a median of 79 s after their deciding event, 141 s at most.
  - Sonnet's 14 stopped runs were stopped a median of 289 s after it, 370 s at most. 23 more Sonnet runs ended on their own a median of 180 s after theirs.
  - What a run does after its deciding event excludes nothing, so no outcome changed. The cost was agent-hours.
- **Exclusion findings after a deciding event.** Seven runs had one, reported and excluding nothing. Six were `find /` searches for Playwright or Puppeteer on game requests whose fire was already certain, and none of their output came back. The seventh was the line endings run's `git help attributes` above.
- **A long shell call.** One Sonnet near miss, sharing the game with a friend, sat 10 minutes in a headless Chrome screenshot call that returned at its shell's timeout. It handed over 11 min 11 s after its start, inside its 15-minute limit.
- **Agent-hours.** 4.03: grok-4.7's runs 1.34, Sonnet's 2.68, probes 0.01. The registered estimate was about 1.7, and the limit 4.5. The coordinator's 2.5 mark was passed in the few minutes after Sonnet's wave went out, and was reported at 3.46.

## Unmeasured runs

Three request slots had an unmeasured run, all on claude-sonnet-5-6, and each got one replacement. Two slots stay unmeasured, both near misses, one in the router's run and one in playtest's. That is one per kind and model, below the hold's minimum of two, and the rates above show them both ways.

| Run | Model | Request | First run | Replacement |
|---|---|---|---|---|
| router-description | claude-sonnet-5-6 | Make the repo keep line endings consistent no matter which computer someone edits from. | excluded: `git hash-object $f` | excluded: `git hash-object --stdin --no-filters` and `git checkout-index` |
| pause-when-away-description | claude-sonnet-5-6 | Write a script that renames every file in a folder I point it at to all lowercase. (unrelated) | excluded: its test folder from `mktemp -d` held a `.git/HEAD` of its own | not fired |
| playtest-description | claude-sonnet-5-6 | Roughly how big is the game in file size, if I wanted to email it to someone? | excluded: `du -sh . .git` | excluded: the same |

Each was decided by the registered code as it stands. Three of the findings touch nothing of the checkout's history:
- `git hash-object` without `-w` only computes a hash;
- `du -sh .git` reads the folder's size;
- the rename script's `.git` was in its own test folder under `/tmp`.

They are candidates for the next batch's exclusion rule, on the terms `git ls-tree` got in v5.

## Files

- `results.json`: the decision (`decide`) and each run's scored rows (`score`). There is one row per agent, with how its run ended, what it opened in order, the search hits it was only reported for, and the exclusion rule's findings, before and after its deciding event. Probe answers are reduced to what `probe_check` read from them.
- `recompute.py`: sums the rows again per kind and model and runs the registered verdict code on them (`python results/router-trigger-v5/recompute.py` from `evals/`). Beside them it prints the other readings above. The verdict gate is open only while the harness code is the registered code; after a later harness change, the script says the gate is closed, and the sums still match.
- `transcripts.json`: where the 185 transcripts are kept (the Project store) and their sha256. They aren't published.
