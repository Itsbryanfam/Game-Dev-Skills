# playtest

**What it fixes.** Games handed over after the builder ran them but never played them where they break. In our baseline, every builder ran its game, most with a bot, a solver or scripted input, and every failure we found got past those runs. None moved focus away, held a key through a change of situation, pressed the game's own keys during a transition, or changed the window size.

**What the player gets.** Fewer of the bugs that show up in the first minutes of real play: a game that keeps running while you're away, a held key that walks you into a monster, a death screen you never get to see.

**Seen in.** All 12 builders in our baseline, from both model families. 8 of the 12 games showed at least one of the two failures that pause-when-away and fresh-press target.

**Use it for** every game before hand-over, and after any change to how it plays or looks. The router loads it.

**Not for** questions about a game, or changes that don't touch play, such as docs or build scripts. It doesn't replace people playing.

**What it costs.** Time. In trial builds, games took 1.6 to 9 times as long to build with it (one went from 4 minutes to 38), mostly for its own checks and the fresh checker's rounds. After a small requested change to a game already checked, it runs only the checks the change could affect and skips the fresh checker unless one of them fails; in one trial, such a change took about 2.5 minutes.

**Evidence.** Untested: no verdict yet. This batch judges it only on games that keep running while the player is away; fresh-press's failures are too rare on these requests to judge it on them now. Prediction: loaded alone, builds that keep running while the player is away drop from about 90% on real-time requests to 40% or fewer, and in the whole stack, leaving it out makes that failure more frequent. The restart and idle runs don't count toward this. The check, written by the harness owner rather than the skill's author, is pause-when-away's: a build fails if HP, lives, points, timers or positions change while the player is away.

**Playable pair.** None yet. One build without the skill and one with it, from the same request, is published with the verdict.

**Sources.**
- **C28.1 to C28.5:** gates catch broken builds, but checklist totals don't track player ratings; don't revise a game to raise your own checklist count; check each requirement as a small bounded scenario; look at the running game; run the platform reviewers' edge checks during play. Agent studies (two of them preprints) and a platform rule.
- **C22.1 to C22.3:** fix clear problems between players, then confirm each fix with later players; 6 of 36 fixes in the case study needed fixing again. One case study.
- **C18.1 and C18.2:** a fixed simulation step makes a run repeat exactly from the same inputs (one expert plus a derivation).
- **C21.2:** input routed through commands can be recorded and replayed (one expert).
- **Our baseline:** what the builders' own runs missed.
- **Ours, from no source:** real input at the edges rather than calls into game code, asking what each edge cost the player, seeing each check fail once before trusting it, the fresh checker, the three-round limit, and running only the checks a small change could affect.

**Credit.** The fresh checker and the named exits come from gdpstack's fix loop, which closes a task as "cannot playtest, unfixable, or a declared cap"; from OpenGame, where "The builder never grades its own work"; and from pstack, where only a verdict from an agent that didn't write the code counts. Cheap checks before real windows come from gdpstack. The restart run comes from Good Start Labs, whose benchmark found that only 19 of 40 of its games' check files tried a restart, and playing against doing nothing comes from PlayProof.

**What this can't show.** Whether the games are more fun. A passing check means a fault wasn't found, not that the game is good: in one agent study, a fixed sequence of prompts that included a browser playtest step left player ratings flat (C28.2), so playtest's case rests on the failures it finds.

**Cost of its verdict.** At least 150 builds and 5 agent-hours at the harness's floor. playtest adds play and a fresh checker to every build, so its real figure is higher, and the pilot measures it.
