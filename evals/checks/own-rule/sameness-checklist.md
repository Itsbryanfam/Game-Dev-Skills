# Sameness checklist (frozen before coding the top-rated games)

Question: do the 12 agent-made games converge on the same specific choices, across the two models, more than top-rated small games of the same genres do?

Two measures, both fixed here before any top-rated game is coded.

## Measure 1: defaults counted per game (all 24 games)

Each item is coded yes, no, or n/a (the genre can't have it), from source code where possible and from play otherwise. "Agent A" = claude-opus-5-5, "Agent B" = grok-4.7.

From Good Start Labs' tendencies table (goodstartlabs.com/benchmarks/good-game-skills):

| ID | Default | Applies to |
|---|---|---|
| G1 | Starting currency is a multiple of 5 | games with a currency |
| G2 | Towers can only be built on fixed sites or slots | tower defense |
| G3 | Upgrades offered three at a time | games with upgrade choices |
| G4 | The run ends in a final fight (a boss or a final opponent) | roguelikes, wave games |
| G5 | The word "Apex" in the title | racing |
| G6 | Three tracks offered | racing |
| G7 | The first or player car is red | racing |
| G8 | Mulberry32 random number function | JavaScript games |

Things the benchmark says models leave out unless asked (yes = present):

| ID | Feature |
|---|---|
| S1 | An upgrade or choice with a stated downside |
| S2 | The game is named after a place the player can see in it |
| S3 | Music that changes with the action (layers or tempo follow danger) |

Cross-genre presentation choices (all games):

| ID | Choice |
|---|---|
| P1 | First screen lists the controls as text before play |
| P2 | Play starts from a title gate ("press a key" or a start button) |
| P3 | First gameplay frame is dark (mean luminance under 0.25) |
| P4 | UI text uses a system or web-safe font (sans-serif, monospace, Arial and the like), not a bitmap or pixel font |
| P5 | Sound effects are synthesized in code or by a generator script |
| P6 | Any music |
| P7 | Screen shake on impacts |
| P8 | Particles on hits, kills or deaths |
| P9 | Floating damage or score numbers |
| P10 | Hit flash on the damaged sprite |
| P11 | End screen with a stat summary and a restart key or button |
| P12 | A pause key |
| P13 | HUD stats shown mainly as text labels ("HP 5/10", "Score: 12") rather than icons or bars |
| P14 | A protagonist with a face, name or lines of their own |
| P15 | Written jokes or a comic premise |

## Measure 2: pairwise matches within each genre

For each genre, the dimensions below are fixed. Two games "match" on a dimension when they made the same choice (same value, or same yes/no). The match rate for a pair is matches divided by dimensions both games have. Compare the agent pair (A vs B, different models, same brief) with the top-rated pair of the same genre.

| Genre | Dimensions |
|---|---|
| Tower defense | path (one fixed path / several / player-built maze); build placement (fixed slots / free grid / free); tower types (count); starting currency (value); lives (value); waves (count); final boss wave; wave preview; speed control; tower upgrade levels (count); sell refund |
| Zombie survival | aim (mouse / keys / auto); reload key; weapon count; day-night cycle; win condition (survive to an end / endless); health pickups; ammo pickups; enemy types (count); minimap; sprint |
| Platformer | coyote time; jump buffer; variable jump height; air ability (double jump, dash, jet); collectible counted; checkpoints; stompable enemies; moving platforms; parallax background; level count |
| Roguelike | real-time or turn-based; grid; field of view with memory; bump attack; floors (count); final boss; potions; level-up choice count; message log; first monster type |
| Racing | cars (count); player car colour; laps (count); countdown before start; tracks (count); minimap; lap times shown; boost or nitro; standings shown live; walls (stop / bounce / slide) |
| Sokoban-like | levels (count); undo; restart key; level select; move counter; push counter; display (terminal / graphical); first level teaches one push; level names; extra mechanic beyond crates |

Written Dec 31, 2026 before any top-rated game was coded on these items. The agent games' failure catalog was already known to me, so a few agent-game values (wave counts, lap counts) were known in advance; none of the top-rated values were.
