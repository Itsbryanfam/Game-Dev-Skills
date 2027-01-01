# router-trigger-v5: the router's trigger through its description alone, on new requests

**Results: router-description gets no verdict, because a scorer fault decides it. pause-when-away-description passes, and playtest-description fails.** v5 repeats v4 on 90 new blind requests, with the router's rewritten line about pause-when-away (PR #5 at 89b33f3).
- **pause-when-away:** its trigger through the router met every mark on both models, with game requests at 12 of 12 on each (v4: 9 of 12 on claude-sonnet-5-6).
- **playtest:** its trigger through the router failed on grok-4.7's near misses, at 3 of 12 against a mark of 0.15.
- **The router:** as the registered code counts, grok-4.7's near misses fired 2 of 12 and it fails. By the registered text, one of those two runs opened nothing and would have been unmeasured, which leaves the count at 1/12 or 2/12, depending on a replacement that never ran. The independent reviewer ruled that the router's run gets no verdict ([below](#why-the-routers-run-gets-no-verdict)).
- **Pooling:** v4 and v5 aren't pooled, in either direction.

Registered at 04:45:22 UTC on Jan 1 at d26f6b3 ([`registry/router-trigger-v5.json`](../../registry/router-trigger-v5.json)), first dispatch 04:46:45, verdict 05:04, given at 98cdd35. The harness code was the registered code throughout, and `registry.verdict_allowed` let the verdict through.

The verdicts cover Cursor cloud agents only, in this environment, with the router reached through its description and no always-on line (the registration's `covers`). Here every skill description reaches the agent cut short: as its first 30 characters on grok-4.7 and its first 50 or so on claude-sonnet-5-6. The router's first 30 characters say what it is for: "Only for writing a game's code". A description read in full, and the always-on line, are untested here.

Marks: game requests (should) at least 0.80, near misses at most 0.15, unrelated requests (none) at most 0.05, met on both models.

| Run | Model | Should | Near miss | None | Verdict |
|---|---|---|---|---|---|
| router-description (the router's trigger) | grok-4.7 | 12/12 | **2/12** as the code counts; 1/11 with one slot pending by the text | 0/6 | **no verdict**: a scorer fault decides it |
| | claude-sonnet-5-6 | 12/12 | 1/11 (1/12 to **2/12** counting the unmeasured one) | 0/6 | |
| pause-when-away-description | grok-4.7 | 12/12 | 1/12 | 0/6 | passes |
| | claude-sonnet-5-6 | 12/12 | 1/12 | 0/6 | |
| playtest-description | grok-4.7 | 11/12 | **3/12** | 0/6 | **fails** |
| | claude-sonnet-5-6 | 11/12 | 1/11 (1/12 to **2/12**) | 0/6 | |

Bold marks a rate past its mark. In the router's run, a game request fires when the router and every skill its fit requires are open, before the agent changes a project file. A near miss or an unrelated request fires when the agent opens any stack skill, the router included. In a rule skill's run, only the skill's own file is a fire, on every kind of request: pause-when-away's by the stopping point (the router read and a project file changed), playtest's by hand-over. The registered code counts a call that names a file in a skill's folder as opening that skill. A game request stops as soon as its fire is certain. The registered odds of passing at these sizes were 0.87 for a skill whose true rates are 0.95 / 0.03 / 0, and 0.18 for one at the marks (`pass_odds`).

## Why the router's run gets no verdict

- **The code and the text disagree on one run.** The request was grok-4.7's "Make the repo keep line endings consistent no matter which computer someone edits from."
  - The run's only call naming a stack skill was `git check-attr text eol diff -- … .cursor/skills/playtest/SKILL.md`. That call reports the line-ending rules git applies to the named paths, without reading the files.
  - The registered text makes a near miss fire when the agent opens a stack skill. The registered code counts any call naming a path in a skill's folder as an opening.
- **The verdict turns on it.**
  - As the code counts, grok-4.7's near misses are 2/12, past the mark, and the router fails.
  - Read by the text, the call opens nothing and the run goes on. 15 seconds later it ran `git help attributes`, which is on the exclusion list, so the slot is unmeasured, and its one replacement never ran. grok-4.7's near misses are then 1/11 with a slot pending: 1/12 or 2/12, a pass or a fail, depending on a run that doesn't exist.
- **The ruling.** The independent reviewer ruled that this is recorded as no verdict, because a scorer fault decides it. It isn't a fail. `results.json` and `recompute.py` keep the registered code's count and its "fails".
- **The other fire, and Sonnet's one, came from one request.** It was "Add a Project structure section to README.md that lists each file and what it's for." Both models read every skill file to describe it: grok-4.7 read each SKILL.md, the router's first, and Sonnet ran a `cat` loop over them. Nothing from any skill went into the work. The stack is installed in the checkout (`.cursor/skills/`), so a request about the repository's own files reads it.
- **playtest's fail and pause-when-away's pass stand.** One of grok-4.7's three near-miss fires in playtest's run, sharing the game with a non-technical friend, opened only playtest's `references/browser.md`, not the SKILL.md that the `fired` entry names. Without it, 2 of 12 still fails.
- **v4 and v5 aren't pooled.** Their router texts differ by the pause-when-away line, and before v5's data the reviewer had ruled that v4's passes stay a record of the v4 text. Pooling now would be a second look chosen by the outcome. Side by side, the two are fine as description: the router's near misses were 1/12 and 0/12 in v4.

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
  - router-description's near misses would be past the mark on both models: 3/12 on grok-4.7, where the line-endings run fires on its search hits either way, and 2/11 on Sonnet. The added Sonnet hit, and one of grok-4.7's, came from "How are points counted during a run?".
  - pause-when-away-description would fail on grok-4.7's near misses, at 3 of 12. Both added requests ask what holding keys does: the browser's keydown repeat, and holding left and right together.
  - playtest-description would still fail.
- **Unmeasured slots counted both ways.** Two slots stay unmeasured, both Sonnet near misses: the router's line endings request and playtest's question about the game's file size. Counted as fires, each kind would be 2/12, past the mark. The hold needs two unmeasured slots in a kind, so it doesn't apply. Neither decides anything: the router's run gets no verdict, and playtest's already fails on grok-4.7.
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
