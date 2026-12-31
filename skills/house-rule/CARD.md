# house-rule

**What it fixes.** Games made of nothing but their genre's defaults. None of our 12 agent-made games has a rule of its own; 9 of 12 top-rated small games do.

**What the player gets.** Something they haven't played before, and levels that keep asking something new of it.

**Seen in.** All 12 of our games, from both model families. The two builds of each request made the same choice on 30 of 37 design choices (81%), against 16 of 37 (43%) for two top-rated games of the same genre, which the study treats as an upper bound on the gap. Top-rated examples: goblins pushed three in a row vanish (The Maze of Space Goblins), and the world wraps at its edges (Edge Not Found).

**Use it for** designing a new game, or levels for one being made. The router loads it.

**Not for** changes or new levels in someone's game. For a request to remake a named game, it builds the game as asked and offers its rule at hand-over.

**Evidence.** Untested: no verdict yet. Prediction: 70% or more of builds have a rule of their own that the levels develop, against close to none without it, and a request to remake a named game is built as asked, with a rule offered at hand-over. The check, written by the harness owner rather than the skill's author, has a labeller watch the first levels and state the rule in one sentence. Sameness: two people who ask the same model for the same game should get the same twist at most one time in ten. Two twists count as the same when someone who had mastered one game would already know what the other asks of them.

**First look.** Sample runs, an illustration rather than a verdict. With an earlier draft, on one model, all four games built with the skill had a rule of their own and none of the four built without it did: pushing a colored block moved every block of that color, and the dead stayed where they fell and blocked zombies, bullets and you. But both puzzles found the same rule, down to its name, which fails the sameness bar above. The current wording crosses out the first idea and lets a random number choose among eight drafts. It has held in two preregistered planning runs, 72 new agents in all, each run judged blind by a model from another family:

- **A block-pushing puzzle and a zombie survival game, planned by Claude:** 11 different rules in 12 puzzle plans and 10 in 12 zombie plans, none more than twice (three times if near-variants count as one), and every plan's levels developed its rule. 4 of the 24 reused a rule from the first sample games.
- **A game-jam game on the theme "The tide is coming in" and a tower defense, planned by Claude and grok-4.7 with the final text:** for each model and request, no rule appeared in more than 3 of 12 plans, and at least 11 of 12 plans' levels developed their rule. On the themed request, 12 of 12 Claude rules and 10 of 12 grok-4.7 rules fit the theme.

These are plans, not finished games. The second run can't show that the theme line itself made a difference: the drafts came from the theme to begin with, and no run left the line out. And the variety comes from the random pick, not from varied drafts: each model's drafts still overlap a lot, and two counts sat exactly on their bars.

**What agent play has to show.** Players meet the rule and use it past the first level, and get through the first level without outside help. To ship, agent players from three model families, playing blind, must prefer the games made with it, and they are also asked which game is more original. Their originality answers matched people's ratings in 13 of 16 pairs; their "which is better" answers count only once they've matched people's ratings on fresh games, so until then it can look promising but can't ship. Agent players may share the builders' taste: in our blind play, one of three preferred our generic zombie game to a top-rated one.

**Playable pair.** None yet. One build without the skill and one with it, from the same request, is published with the verdict.

**Sources.**
- **C8.1 and C8.2:** one concept per level, introduced alone and developed (both sources), then turned and mastered (Hayashida alone). One expert, plus a descriptive study of four puzzle games.
- **C7.4:** don't punish players while they're still learning (one expert, citing unpublished data).
- **C9.3:** changing the task moderately often got the most voluntary play; it backs the new element per level, not the rule (controlled, but one school math game, with novelty confounded with difficulty).
- **Our study of 12 agent-made games beside 12 top-rated jam games:** observational, with its counts checked independently against criteria fixed before looking.
- **Ours, from no source:** the defaults list, swapping exactly one, crossing out the first idea, the eight drafts, the random pick, and a level per beat.

**Credit.** Listing the defaults and swapping one comes from our study of top-rated jam games. Crossing out the first idea and letting chance choose among eight drafts come from our second sample round, where three drafts and an argument let 5 of 12 puzzle plans land on one rule, and drafts from a second agent converged on that agent's favorite.

**What this can't show.** Whether the rule is a good one, or whether people enjoy the game more, beyond how well agent players match people's ratings. A check shows only that the rule is there and the levels develop it.

**Cost of its verdict.** At least 150 builds, each also played by an agent because its check watches recorded play; 5 agent-hours is the harness's floor from smaller games without that play, and the pilot measures the real figure.
