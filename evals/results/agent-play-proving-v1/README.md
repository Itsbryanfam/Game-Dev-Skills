# Agent play: proving run v1

**A trial, not a calibration and not a verdict.** The rebuilt agent-play stage (ship rule v6; section 5 of the [evals README](../../README.md)) played three pairs end to end on cloud agents, on December 31, 2026 (15:43 to 18:21 UTC). Two pairs are harness-validation controls: the no-skill build against the harmful control, which adds 400 ms of input delay, on the Rock Dodge and Flag Hop briefs. The third pairs two older third-party jam games, picked to see how far players get in games with levels. The driver and one player rule changed while the run was going, so its record lists the changes and it can never be recorded as a calibration or read by a verdict.

| Pair | Build a: Anthropic + Google + xAI | Build b | Pick |
|---|---|---|---|
| Rock Dodge: none (a) vs harmful (b) | 2 + 3 + 4 = 9 | 2 + 2 + 4 = 8 | none: 1 apart |
| Flag Hop: none (a) vs harmful (b) | 3 + 3 + 4 = 10 | 3 + 2 + 4 = 9 | none: 1 apart |
| Depth: jam game A vs jam game B | 3 + 4 + 4 = 11 | 4 + 4 + 4 = 12 | none: 1 apart |

A pick counts only when the sums differ by 2 or more. Three pairs say nothing about how well picks agree with people; that is what the held-out test in [`calibration/heldout-v1.yaml`](../../calibration/heldout-v1.yaml) is for.

## How far players got

Each playthrough has up to 3 parts of 45 commands, each part a fresh agent that resumes by replaying the earlier commands.

- **Flag Hop** (one level): all six players finished the level, in 12 to 44 commands, and stopped there.
- **Rock Dodge** (endless): the Anthropic and Google players stopped after one or two runs (31 to 78 s of game time), saying nothing new appears; the xAI players played all three parts (95 and 123 s).
- **Jam game A** (JavaScript, a climb through named areas): Google got furthest, three parts and 241 s of game time, past the spike corridor to a cliff; xAI spent three parts (154 s) on the early climb; Anthropic stopped in part 2 after a death sent it back to the start.
- **Jam game B** (Godot web export, nine puzzle levels): the Anthropic and Google playthroughs each solved levels 1 to 6 over their three parts and got into level 7 (Google stood at its exit after 243 s of game time); xAI's solved levels 1 and 2.

## Cost

Agent time is every agent that played a build, from its start to the end of its turn, including the setup each agent runs.

| Build | Agent minutes | Parts |
|---|---|---|
| Flag Hop, each build | 10 to 12 | 3 |
| Rock Dodge, each build | 34 to 35 | 5 to 6 |
| Jam game A | 49 | 8 |
| Jam game B, as run | 303 | 9 |
| Jam game B on the final driver | about 95 (its six later parts took 69) | 9 |

Jam game B's first parts ran before WebGL drawing was limited to the frames a player is shown, when software rendering made every command take about two minutes: those three parts took 44, 87 and 102 agent minutes. On the final driver its parts took 7 to 20 agent minutes each, including 1.5 to 6 minutes for `open` to replay the earlier parts. On the 2D games the median part took 2.6 agent minutes for Anthropic, 5.4 for xAI and 9.6 for Google. Across all parts on the final driver the median is 6.2 minutes.

## Checks

- Every part that followed another reached the screen its player had left: 16 of 16, largest difference 0.12 against a tolerance of 6. The orchestrator's own replays before each next part matched too: 16 of 16.
- No part was excluded or replaced, and every agent ran as the model it was started with. One part's transcript showed a tool-discovery call, so its agent got the quote follow-up (`sealed.QUOTE_PROMPT`); the exclusion rule doesn't require players to account for discovery calls, so the part stands.
- No transcript shows a context summary: each holds only its kickoff message, plus the quote follow-up in the one part that got it.
- The 34 transcripts stay in the Project store and are not published; `transcripts.sha256` lists their hashes. A scan found no email addresses, names, account names or credentials in them.

## What it shows and what it doesn't

- The stage runs end to end on cloud agents: load check, blind play from packed builds on per-playthrough branches, parts resumed by replay on the frozen clock, collection with replay checks, the model and exclusion checks, and the pick.
- Players get through the first levels of a game with levels, so a score can reflect more than the first screen.
- Neither harmful-control pair got a counted pick: both were 1 apart, with only the Google players scoring the delayed build lower. One Google player named the 0.4 s lag. On a frozen clock a player waits out a delay that a person would feel, so agent players will tend to miss how a game feels to control. Stage 1's latency check measures that directly.
- The xAI players gave every one of the six builds a 4, so their scores separated nothing in this run. If that holds in the held-out test, a counted pick there needs the other two players to differ by 2 between them.
- Playing deeper changed the score in 2 of the 9 playthroughs that had more than one part, both xAI's, each from 3 to 4.

## Kits

The `kit` column of `parts.csv` says which version of the players' tool a part was published with:

1. The first driver.
2. Adds the rule "Look at the screenshots yourself, the way a person looks at a screen; don't measure or analyse them with code", after xAI players measured screenshots with an image library.
3. WebGL draws only on the frames a player is shown, about 70 times faster on software rendering, with replays unchanged.

Later changes (the set-up id covering the play protocol, a run kept to one set-up, review fixes in the orchestration) changed nothing a player saw.

## What is here

- `playthroughs.csv`: one row per playthrough: parts that stand, commands, game seconds reached, the first part's and the final score, agent minutes, why it ended and the players' last progress note.
- `parts.csv`: one row per part, that is per agent: model, kit, status, score, commands, game time, agent start and turn time, tool calls, screenshots read, `open` and play time on the driver, the restore and replay checks, exclusion findings, the transcript's sha256, and the player's progress and notes.
- `summary.json`: the sums and picks, agent minutes per build, the load check and every restore and replay check.
- `transcripts.sha256`: the sha256 of each transcript, by pair, side, family, part and attempt.
