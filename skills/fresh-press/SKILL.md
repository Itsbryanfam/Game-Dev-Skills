---
name: fresh-press
description: Use when a game has keys that can be held or repeat, screens that end play, or on-screen buttons beside hotkeys, so that no press acts after the moment it was meant for.
disable-model-invocation: true
---

# Fresh press

A press is the player's decision about one moment. When the moment changes, the press is over. Games break this in three places: a held key keeps taking turns while a monster attacks, the fire button also dismisses the death screen, and a clicked button takes the next hotkey.

These rules cover presses meant for play. A menu may act on a press of its own key made as it opens; end screens still ignore every press during their hold.

## Rules

1. **Repeats stop for danger.** In turn-based games, stop a held or repeating action (move, wait, rest) as soon as a hostile comes into view, attacks, or the player loses HP. The player must let go and press again. This covers repeats the system sends and repeats your own hold timer makes. When danger appears, drop queued keys; if the platform can't tell a repeat from a press, as in most terminals, also ignore keys until none has arrived for 0.15 s.
2. **Screens that end play wait for a new press.** A death, win or level-end screen ignores every press for its first second (half a second when a typical run lasts under a minute), then leaves only on a new press of its own key or a click on its own button. Show which on the screen. Play input (fire, move, wait, place) never leaves it, except in one-key games.
3. **Hotkeys stay with the game.** Give each key to the on-screen buttons or the game, never to both at once. After a mouse click, every hotkey still does what the controls say until the player starts moving through the buttons by keyboard, for example with Tab, so every button stays reachable from the keyboard.

Change nothing else. Add no other confirmations, delays or lockouts, and never slow real-time movement. Losing window focus is a job for `pause-when-away`.

## Check it on your game

After the game works, and again after each fix, run these with real input, through the operating system or the browser, not events made inside the game (the `playtest` skill shows how):

- **Repeats:** in a turn-based game, stand near a hostile's path and hold each key that repeats (move, wait, rest) until it appears. At most one turn passes after it appears or attacks.
- **End screens** (skip with an instant respawn): press the main action ten times a second from 1 s before a death to 2 s after, then hold it down through a second death. The screen outlasts its hold, and only its own key leaves it. Repeat for a win.
- **Buttons:** click each on-screen button except quit or reset, then press every listed hotkey. Each does what the controls say.

## When not to use it

- Real-time movement, even on a grid: a held direction keeps moving when an enemy appears; rule 1 is turn-based only.
- Text fields and menu lists, where repeat is expected.
- A restart key the request wants instant: it skips the hold; give it no other job.
- An instant respawn with no end screen: rule 2 has nothing to hold.
- Multiplayer respawns: rule 2 is for single-player end screens.

## Defaults and sources

- Ours, from no source: held keys as repeated commands, the attack and lost-HP signals, rule 1 outside roguelikes, the own-key rule for end screens, the Tab switch for buttons, the one-minute line, and the 0.15 s gap. The 1 s hold sits inside the range shipped games and browsers use, but nobody measured what players need. It's wrong if mashing players still miss the result, or if players who want to retry notice the wait.
- Sources: C26.1, C27.1, C27.2, C29.1, C15.1 and C21.1 in the stack's SOURCES.md; our baseline of 12 agent-made games, 4 of which failed this way.
