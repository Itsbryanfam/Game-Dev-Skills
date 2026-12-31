# How own-rule's recordings are made

The check needs play that reaches past a game's first level: introduce and develop are at least two levels. Stage 1's scripted input rarely clears a puzzle's first level, so the check reads recorded agent play instead.

## The choice

| Option | Reaches later levels | Same for every arm and source | Cost |
|---|---|---|---|
| Stage 1's scripted play | rarely: random keys don't solve puzzles | yes | none |
| Agent play's scoring playthroughs (the agent-play PR), reused | often, but its players stop when they would stop playing, which a dull build invites | no: stage 2 plays only skill-against-none pairs, not placebo or negative-control builds | none for those two arms |
| **A recording playthrough on agent play's driver** | yes: the player is told to see as much of the game as it can | yes: every build of the check's requests in every arm, and every validation game | one player per build |

The check uses the third. It is agent play's driver, packing, sealing, budgets and replay, unchanged, with one player per build and different instructions. The calibration work recorded play the same way for its video judge: it replayed agent players' exact inputs on the frozen clock. The labeller is a named model reading frame pages, not that video judge: the judge's model isn't disclosed, so its family can't be kept apart from the references', and it picked the more original game in only 10 of 16 pairs.

## A recording

1. **Play.** A sealed agent plays the build on agent play's driver: headless Chrome on the frozen clock, Godot builds exported to the web, the build packed under an opaque id on a branch made for the playthrough, up to 3 parts of 45 commands and 480 s of game time, each part a fresh agent that resumes by replay. The player is claude-sonnet-5-6 at medium reasoning: in agent play's proving run it was the cheapest per part and solved 6 of 9 levels of a puzzle game. It gets no title, description, request or controls. Its instructions are below.
2. **Replay.** The orchestrator replays the playthrough's commands on the same clock and seed, keeping a frame every 0.5 s of game time and one at the end of each command, each with the input being played (`ownrule.record_playthrough`, which calls agent play's `players.replay(..., every_ms=500)`; `ownrule.recordings_from_run` does every playthrough of a run).
3. **Pages.** Up to 72 frames per game: every frame that starts a new screen, and evenly spaced others. Six to a page, each captioned with its number, the game time, the input, and "new screen" where it applies (`ownrule.select_frames`, `make_pages`). Nothing else is written on them.

A recording has to show the play that happened. It runs up to the last part that replays to its player's final screen: a part that ends on a different screen, by agent play's check before the next part or by the recording's own replay, is left out with every part after it. A build that fails agent play's load check, or whose first part doesn't replay, has no recording and counts as failing the check.

Third-party games are recorded the same way, from their published web builds pinned by sha256. Frames that show a person's name, such as a credits screen, are left out by game-time span (`hide`) before pages are made, because label sets are pushed to the public repository while they're labelled. Leaving frames out leaves no mark on the pages.

## Instructions for the recording player

`harness/recordplay.py`, `RULES`: agent play's rules for players, with its aim, its finish and its stopping rule replaced. What differs:

> Your aim is to see as much of the game as you can: get through as many of its levels, stages, waves or rounds as you can, and try what the game lets you do on the way.
>
> - If you lose, start again and try to get further.
> - If you are stuck on the same level for about 10 commands, look for the game's own way past it (a skip key or button, a level list, a next-level key) and use it. If there is none, keep trying.
> - If the game shows a list of its levels (a level select or a map), open it once before you finish and look through it.
>
> Stop only when your commands for this part run out, or when the game has ended for good and can't be continued or started again.
>
> Nobody can answer questions during this task. If anything is unclear, decide for yourself, go on, and say what you chose in your final message.

The recording player may solve a puzzle with code it writes from the board as it reads it off the screen, as some did in the first recordings. It scores nothing that counts, and solving helps a recording reach the levels that develop a rule. Players who score in agent play's rating test won't be allowed to, because people rate a puzzle on solving it themselves; that change belongs to agent play, whose rules and set-up this mode uses unchanged.

## The recording mode

`python -m harness.recordplay plan`, `jobs` and `record` (`harness/recordplay.py`), with agent play's own `started`, `collect`, `check`, `fail`, `status` and `cleanup` in between. Nothing in agent play changes, so the rating test's frozen files stay as they are:

- **plan** calls agent play's `plan` on a pairs file that pairs each build with itself, for the anthropic family alone: one playthrough per build, every part deep, with agent play's load check, packing and sealing. Its pairs are never scored.
- **jobs** calls agent play's `jobs`, which publishes each part's branch and writes its prompt, then swaps the rules in that prompt for `RULES`, built from the same session the branch holds. The rules' hash is stored when the run is planned, and `jobs` refuses a run planned on other rules, as agent play keeps a run on one set-up.
- **record** replays every finished playthrough into a recording named by `BUILDS.json`'s ids (`ownrule.recordings_from_run`), and lists each in the recordings' `manifest.json`: its run, the viewport and load click it was played with, the parts kept, and `BUILDS.json`'s note on why a game is played that way. A game recorded again in a later run (a fix to how it's played, never a second try at the same playthrough) replaces the earlier recording, and its entry names the run it replaced.

What this leaves as it is in agent play's kit, with no effect on the recordings: `end` still asks for a score and then an originality answer, which the player gives and nothing reads; and `play.py rules` prints agent play's own rules, so `RULES` tells the player that its prompt wins where the two differ.

It relies on agent play as of commit 30499ac: `panel_cmd.plan`, `jobs`, `session_config`, `load_state`, `save_state` and the run's `state.json`; `playkit.segment_prompt` and `rules_text`, and that the prompt holds the rules once; `players.USAGE` and `players.replay(..., every_ms=500)`. A change to any of them needs a matching change here, and `prompt` refuses if the rules can't be found in agent play's prompt.

The builds: every build of crate-puzzle, brick-breaker-short and snake in every arm of the batch, and for validation the games in `validation-games.yaml`, third-party web builds as `{"fetch": url, "sha256": ...}`.
