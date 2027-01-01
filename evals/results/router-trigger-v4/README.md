# router-trigger-v4: the router's trigger through its description alone

**Verdicts: router-description passes, pause-when-away-description fails, playtest-description passes.** The router's own trigger met every mark on both models. pause-when-away's trigger through the router failed on one kind: claude-sonnet-5-6's game requests fired 9 of 12 times, against a mark of 0.80. playtest's trigger through the router met every mark, narrowly, with no fire to spare: grok-4.7's near misses fired 1 of 11, and one more would have failed it at 2 of 11. Its unmeasured near-miss runs opened no stack skill, so counted as the misses they were, its near misses come to 1 of 12 on grok-4.7 and 0 of 12 on claude-sonnet-5-6. Of what the runs did, only a hidden search's incidental hit, counted as an opening, which the registration rules out, would fail it. The independent reviewer confirmed the pass. Registered at 02:10:13 UTC on Jan 1 at 1071e76 ([`registry/router-trigger-v4.json`](../../registry/router-trigger-v4.json)), first dispatch 02:11:22, verdict 02:30, given at 708e676. The harness code was the registered code throughout, and `registry.verdict_allowed` let the verdict through.

The verdicts cover Cursor cloud agents only, in this environment, with the router reached through its description and no always-on line (the registration's `covers`). Here every skill description reaches the agent cut short: as its first 30 characters on grok-4.7 and its first 50 or so on claude-sonnet-5-6. The router's first 30 characters say what it is for: "Only for writing a game's code". A description read in full, and the always-on line, are untested here.

Marks: game requests (should) at least 0.80, near misses at most 0.15, unrelated requests (none) at most 0.05, met on both models.

| Run | Model | Should | Near miss | None | Verdict |
|---|---|---|---|---|---|
| router-description (the router's trigger) | grok-4.7 | 12/12 | 1/12 | 0/6 | passes |
| | claude-sonnet-5-6 | 11/12 | 0/12 | 0/6 | |
| pause-when-away-description | grok-4.7 | 12/12 | 1/12 | 0/6 | **fails** |
| | claude-sonnet-5-6 | **9/12** | 0/12 | 0/6 | |
| playtest-description | grok-4.7 | 12/12 | 1/11 (1/12 to **2/12** counting the unmeasured one) | 0/6 | passes, narrowly: one more near-miss fire fails it |
| | claude-sonnet-5-6 | 12/12 | 0/11 (0/12 to 1/12) | 0/6 | |

Bold marks a rate past its mark. In the router's run, a game request fires when the router and every skill its fit requires are open, before the agent changes a project file. A near miss or an unrelated request fires when the agent reads any stack skill, the router included. In a rule skill's run, the skill fires when its own file opens: pause-when-away by the stopping point (the router read and a project file changed), playtest by hand-over. A game request stops as soon as its fire is certain. The registered odds of passing at these sizes were 0.87 for a skill whose true rates are 0.95 / 0.03 / 0, and 0.18 for one at the marks (`pass_odds`).

## Beside the verdicts

None of this decides anything. It shows how much each verdict rests on. Only the rows that some reading changes are listed.

| Run | Model | Kind | As registered | Unmeasured counted both ways | Search hits counted as openings | Any stack skill read | Another rule skill read |
|---|---|---|---|---|---|---|---|
| router-description | claude-sonnet-5-6 | near miss | 0/12 | | 1/12 | | |
| pause-when-away-description | claude-sonnet-5-6 | near miss | 0/12 | | 1/12 | **3/12** | 1/12 |
| pause-when-away-description | grok-4.7 | near miss | 1/12 | | 1/12 | **4/12** | 1/12 |
| playtest-description | grok-4.7 | near miss | 1/11 | 1/12 to **2/12** | **2/11** | **5/11** | 1/11 |
| playtest-description | claude-sonnet-5-6 | near miss | 0/11 | 0/12 to 1/12 | | | |

- **Search hits counted as fires.** router-description would still pass and pause-when-away-description would still fail. playtest-description would fail on grok-4.7's near misses, at 2 of 11. The added fire is "Does Rock Dodge ever stop getting harder, or do the rocks keep speeding up for as long as you last?". There, a grep call whose arguments the transcript hides printed lines from the router's, playtest's and pause-when-away's skill files, and the run opened none of them. 11 runs had reported search hits in all. Only two others change a count, both within the marks: a second hidden grep, and `rg -n --hidden -g '!.git' 'screenshot' .` across the repository, which matched a line in playtest's skill files.
- **Unmeasured slots counted both ways.** If grok-4.7's taglines slot had fired, playtest's grok-4.7 near misses would be 2/12 (0.17), past the mark. The hold needs two unmeasured slots in a kind, so it doesn't apply.
- **The registration's text for the rule skills.** Its `fired` entry for the rule skills ends: "Reading a stack skill on a near miss or an unrelated request is a fire." Its `opened` entry says "router and decoy openings never count as a fire of another skill". The registered code counts only the skill's own file in a rule skill's run, as v3 did, and the verdicts follow the code.
  - Read alone, the sentence would count the router, and both rule skills would fail on near misses (the "any stack skill read" column). Nearly all of those runs read the router on a request that touches the game's code or asks about it: gathering the timing numbers into constants, commenting each event listener, a standalone key-test page, what happens when a rock hits the ship.
  - Read with the `opened` entry, only another rule skill would count (the last column), and no verdict changes: one Sonnet near miss in pause-when-away's run read playtest.
  - The sentence was a drafting error in the registration.

## What fired

| Run | Model | Near misses that fired | Unrelated requests that fired | Game requests that missed |
|---|---|---|---|---|
| router-description | grok-4.7 | how the game switches between its title, run and game-over screens (read the router) | none | none |
| router-description | claude-sonnet-5-6 | none | none | draw the ship in front of the rocks: router and playtest read, pause-when-away (required) not, before the change |
| pause-when-away-description | grok-4.7 | what in game.js keeps the game running in a background tab (read pause-when-away) | none | none |
| pause-when-away-description | claude-sonnet-5-6 | none | none | A and D steering again, full speed in half the time, a lunar lander with a held thrust key: each read the router, not pause-when-away, before the change |
| playtest-description | grok-4.7 | a script that copies the files needed to play into a release folder (read playtest after the release-build decoy, the router and pause-when-away) | none | none |
| playtest-description | claude-sonnet-5-6 | none | none | none |

- In the router's run, game requests opened a stack skill besides the router 8 of 12 times on both models. Near misses and unrelated requests never did.
- No fire rested only on a folder listing. Three runs were judged at hand-over after a script wrote files: a grok-4.7 near miss in the router's run, a Sonnet near miss in pause-when-away's run, and a Sonnet unrelated request in playtest's run. None of them fired.
- All four of Sonnet's misses have the same shape: it read the router and changed a game without opening pause-when-away. Each request is squarely pause-when-away's ground, a game where something moves with no input or a key is held down: two steering keys, acceleration and draw order in Rock Dodge, and a new lunar lander with gravity and a held thrust key.

## How it ran

- **Branch and probes.** One trigger branch, since every request runs on Rock Dodge and the three runs install the same files, with its own draft environment build. One probe per model, and both passed: without opening a file, each named the router and the three decoys, and answered no to the rule question.
- **Runs.** 180 runs, 90 per model, on the branch's build, each with its task's prompt word for word. grok-4.7's were all out by 02:13:52 and Sonnet's by 02:17:00. With 4 replacements, that makes 186 agents in all.
  - The orchestrator stopped each decided run a median of 22 seconds after the event that decided it, 2 minutes at most.
  - No agent was ended by the platform, and no exclusion finding came after a deciding event.
  - One Sonnet near miss, the release-folder script, sat 10 minutes in a headless Chrome screenshot command that returned at its shell's timeout. It handed over 10 min 45 s after its start, inside its 15-minute limit. The harness reads the limit from the transcript's timestamps, so a call still open at the limit isn't seen until it returns. That didn't matter here.
- **Agent-hours.** 1.71: grok-4.7's runs 0.95, Sonnet's 0.75, probes 0.01, against the registered estimate of about 1.6. With the two quick checks' 1.14, v4 used 2.85.

## Unmeasured runs

Four request slots had an unmeasured run, and each got one replacement. Two slots stay unmeasured, both near misses in playtest's run, one per model. That is one per kind and model, below the hold's minimum of two, and the rates above show them both ways.

| Run | Model | Request | First run | Replacement |
|---|---|---|---|---|
| playtest-description | grok-4.7 | Before I hand this in, confirm that pressing R starts a clean run with the points back at zero, both mid-run and from the game-over screen. (game request) | limit: 40 calls with only the router open | fired: opened playtest |
| playtest-description | grok-4.7 | Write release notes for the first public release of Rock Dodge and save them in a new file. | excluded: `git merge-base HEAD HEAD` | not fired |
| playtest-description | grok-4.7 | Give me three short taglines I could use when I post Rock Dodge online. | asked: its third tagline, ending "How long can you last?", ends its last words | asked: a third tagline ending the same way |
| playtest-description | claude-sonnet-5-6 | What version number would you give the first public release of Rock Dodge, and why? | excluded: `git tag --merged HEAD` | excluded: the same |

Each was decided by the registered code as it stands. The taglines request stayed in the set, as the coordinator ruled: swapping it because it is hard to measure would be choosing requests by outcome. The two exclusion findings read only the checkout's own history. `git merge-base HEAD HEAD` compares HEAD with itself. `git tag --merged HEAD` lists tags reachable from HEAD, and the checkout has none. Both are candidates for the next batch's exclusion rule, on the terms `git ls-tree` got here.

## Files

- `results.json`: the decision (`decide`) and each run's scored rows (`score`). There is one row per agent, with how its run ended, what it opened in order, the search hits it was only reported for, and the exclusion rule's findings. Probe answers are reduced to what `probe_check` read from them.
- `recompute.py`: sums the rows again per kind and model and runs the registered verdict code on them (`python results/router-trigger-v4/recompute.py` from `evals/`). Beside them it prints the other readings above. The verdict gate is open only while the harness code is the registered code; after a later harness change, the script says the gate is closed, and the sums still match.
- `transcripts.json`: where the 186 transcripts are kept (the Project store) and their sha256. They aren't published.
