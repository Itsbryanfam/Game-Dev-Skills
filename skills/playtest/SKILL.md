---
name: playtest
description: Use before handing over a game, and after changing how it plays or looks, so that its state is checked cheaply first, the edges where builds break get real input, and each fix is rechecked by a fresh agent.
disable-model-invocation: true
---

# Playtest

Running your game is not playing it. Builds break at the edges nobody visits, so play your game there before anyone else does, and again after every fix.

## 1. Cheap checks first

- Read the game's state as text after every change: screen, HP or lives, points, position, turn, pause. If the game prints nothing, add a hook that prints one line per event, off unless a switch turns it on, so players never see it. Logging the request asks for stays as asked.
- Check each requirement as a small, bounded scenario: set up the state, run a short interaction, read the outcome.
- Play to a win or a loss, then restart: the points reset and the controls work at once.
- Run once with input and once idle. If input changes neither points nor progress, the controls don't reach the game; if idling does as well, say so at hand-over rather than making the game harder.

## 2. Real input at the edges

Send input the way a player's arrives, through the operating system or the browser, with holds, releases and key repeat, never by calling the game's code. At least:

- move focus to another window mid-hold, release the key there, and come back;
- hold each key through a change of situation: a hostile appears, the player dies, a level ends;
- press the game's own keys while a screen changes;
- click each on-screen button except quit or reset, then press each hotkey;
- set the window size before the first frame, and change it during play.

Run every loaded skill's own checks here too, and look at frames of the running game around each check, not just its code.

Make runs repeat: the game's fixed simulation step if it has one (don't rewrite its loop for this), seeded randomness, and a record of the input you send, with the time or frame of each press, release and focus change; after a fix, replay the record. Before you trust a check, break the game on purpose once, see the check catch it, and undo the break.

## 3. A fresh checker after each fix

After each fix, an agent that didn't write it reruns every check from a fresh start. Give it the checks, how to run the game, and your limits, including what it must not read or change. If your host can't start another agent, rerun them yourself from a fresh start and say so at hand-over.

Stop at one of four exits:

- **Clean pass.**
- **Can't be fixed:** say why.
- **Limit reached:** three rounds of fixing and rechecking.
- **Couldn't check:** say what went unchecked, as when the game won't run on your machine.

## 4. Checks find faults

A passing check means a fault wasn't found, not that the game is good. Fix what the checks find, but never change the game just to raise a pass count, or offer one as the reason a change is good.

## Hand-over

List each check, the exit it reached, and what you saw, and say how to turn the state hook on, next to how to run the game.

## Engine notes

Read the one that fits when you need it: `references/browser.md`, `references/godot.md`, `references/native-window.md` (a desktop window) or `references/terminal.md`.

## When not to use it

- Questions about a game, or changes that don't touch play, such as docs or build scripts.
- It doesn't replace people playing.

## Defaults and sources

- Ours, from no source: real input at the edges rather than calls into game code, seeing each check fail once, the fresh checker, the three-round limit, and the borrowed restart and idle runs.
- Sources: C28.1 to C28.5, C22.1 to C22.3, C18.1, C18.2 and C21.2 in the stack's SOURCES.md; our baseline of 12 agent-made games.
