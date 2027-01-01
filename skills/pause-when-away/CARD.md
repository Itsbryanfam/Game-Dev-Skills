# pause-when-away

**What it fixes.** Games that keep playing while their window is in the background, and keys that stay down after they were released in another window.

**What the player gets.** They can look away without losing HP, lives or position, and never come back to a car driving itself.

**Seen in.** All 56 real-time games we could measure in rounds 1 to 5 of our pilot of games built without any skill, in the browser and in Godot (six more couldn't be measured: three rounds ended before the check could see them, two games were already on game over when the player left, and one build's state hook never reported), and 5 of the 6 action games in our baseline, from both model families. One zombie game lost 50 of 100 HP in 5 s while the player stood still and looked at another window. In both racers the throttle stayed down after it was released elsewhere: one car went from 94 to 197 km/h and was still doing 215 km/h after focus came back. The one action game that got it right unaided paused, let go of held keys and waited for a key.

**Use it for** games where anything moves, spawns, counts down or hurts without input, or where keys can be held. The router loads it.

**Not for** pausing turn-based games where nothing happens without input (they only let go of held keys), online play, or idle games meant to run in the background.

**Evidence.** Untested: no verdict yet. Prediction: on real-time requests, the failure drops from about 90% of builds without the skill to 10% or fewer, and on a turn-based request nothing changes. The check, written by the harness owner rather than the skill's author, holds a movement key, moves focus to another window for 5 s, releases the key there and comes back. A build fails if HP, lives, points, timers or positions change while the player is away. A game that resumes on its own when focus returns doesn't fail: Meta, Valve, Phaser and Unity all do that, so waiting for the resume key is our choice, not the fault this fixes. A key that still acts as if it were held after the return, and whether the game waited for the player, are reported separately and don't decide the verdict.

**Playable pair.** None yet. One build without the skill and one with it, from the same request, is published with the verdict.

**Sources.**
- **C24.1:** pause single-player play when focus is lost. Meta requires it for immersive apps, Apple recommends it, Microsoft suggests it, and Unity does it by default (platform rules).
- **C24.2:** treat every held key as released and ignore input until focus returns. SDL, GLFW, Godot, Unity's Input System and Phaser do this in their own code (platform rules).
- **C24.3:** on return, show that the game is paused and how to resume. This rests on Apple's retired and archived guides and a Microsoft suggestion.
- **C15.1 and C21.1:** inconsistent response to input is the most common usability problem across 108 reviewed games; explicit game states (a systematic study of game reviews; one expert).
- **Our baseline:** 12 games agents built unaided, played with real input from first launch.
- **Ours, from no source:** waiting for the resume key, which Meta, Valve, Phaser and Unity don't do (conflict 6); pausing when only input focus is lost, which is stricter than the platforms' own reviews; the 5 s check; and applying all of it to browser games, for which no browser maker states a rule.

**Credit.** Letting go of held keys in turn-based games too follows OpenGame's rule to time out wait-for-release latches.

**What this can't show.** Whether people find the game more fun, beyond how well agent players match people's ratings. The first runs can't show key release either: the harness can see a stuck key in the browser and in Godot, but none of 66 games in the pilot kept one, because most browser games clear held keys on their own and Godot does it by itself. The two Rust games in our baseline did.

**Cost of its verdict.** At least 150 builds and 5 agent-hours, the harness's floor from smaller games; the pilot measures the real figure, and agent play comes on top.
