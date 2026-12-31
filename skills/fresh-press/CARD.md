# fresh-press

**What it fixes.** Input that keeps acting after the moment it was meant for: a held key that keeps taking turns while a monster attacks, a fire button that also skips the death screen, a clicked button that swallows the next hotkey. It covers presses meant for play, not presses meant for a menu that just opened.

**What the player gets.** They lose HP, lives and runs only to decisions they made. They always see how a run ended. Hotkeys do what the controls say.

**Seen in.** 4 of the 12 games agents built unaided in our baseline, in three genres (tower defense, zombie survival, roguelike) and from both model families. In one roguelike, holding the wait key took the player from 37/37 HP to dead in about 3 s with 5 potions unused. In one zombie shooter, the death screen was up for 49 ms. In a tower defense game, a clicked speed button took the key that calls the next wave.

**Use it for** games with held or repeating keys, screens that end play, or on-screen buttons beside hotkeys. The router loads it.

**Not for** real-time movement, even on a grid (a held direction should keep moving when an enemy appears), text fields and menu lists, a restart key the request wants instant, or multiplayer respawns.

**Evidence.** Untested: no verdict yet. Prediction: on game requests where it applies, the failure drops from at least half of builds without the skill to 15% or fewer, and on a real-time request, held movement and the requested restart key work as before. The check, written by the harness owner rather than the skill's author, holds repeating keys as a hostile appears, mashes the main action across a death, and presses every hotkey after clicking each button; each of the three is also reported on its own.

**Playable pair.** None yet. One build without the skill and one with it, from the same request, is published with the verdict.

**Sources.**
- **C26.1:** three shipped roguelikes stop running, resting and repeated commands when a hostile comes into view (practitioner agreement).
- **C27.1 and C27.2:** end screens ignore input for a short, fixed time, then leave only on a new press (one studio's code comments plus a browser analogy).
- **C29.1:** decide which keys drive on-screen buttons and which drive the game (Unity's rule, one engine).
- **C15.1 and C21.1:** inconsistent response to input is the most common usability problem across 108 reviewed games; explicit game states (a systematic study of game reviews; one expert).
- **Our baseline:** 12 games agents built unaided, played with real input from first launch.
- **Ours, from no source:** held keys as repeated commands, the attack and lost-HP signals, rule 1 outside roguelikes, the own-key rule for end screens, keeping hotkeys with the game until the player starts keyboard navigation, the shorter hold for runs under a minute, and the 0.15 s gap. The 1 s hold sits inside the range shipped code uses (C27.1), but nobody measured what players need.

**Credit.** The line on menus follows OpenGame's front-end rules, which keep a press made just before a menu appears and act on it. End screens don't get that exception, because of C27.

**What this can't show.** Whether people find the game more fun, beyond how well agent players match people's ratings.

**Cost of its verdict.** At least 150 builds and 5 agent-hours, the harness's floor from smaller games; the pilot measures the real figure, and agent play comes on top.
