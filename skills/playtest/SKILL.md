---
name: playtest
description: Use before handing over a game, and after changing how it plays or looks, so that its state is checked cheaply first, the edges where builds break get real input, and each fix is rechecked by a fresh agent.
disable-model-invocation: true
---

# Playtest

Running your game is not playing it. Builds break at the edges nobody visits, so play your game there before anyone else does, and again after every fix.

## 1. Cheap checks first

- Read the game's state as text after every change: screen, HP or lives, points, position, turn, pause. If the game prints nothing, add a hook that prints one line per event. Keep it off unless a switch turns it on, such as a URL parameter, an environment variable or a command-line flag, so players never see it; in a terminal game, write it to a file, never to the screen. Logging the request asks for stays as asked.
- Check each requirement as a small, bounded scenario: set up the state, run a short interaction, read the outcome.
- Play to a win or a loss, then restart: the points reset and the controls work at once.
- Run once with input and once idle. If input changes neither the points nor the progress, the controls don't reach the game. If idling does as well as playing, say so at hand-over; don't make the game harder to hide it.

## 2. Real input at the edges

Send input the way a player's arrives, through the operating system or the browser, with holds, releases and key repeat. A direct call into the game's code skips the path that breaks. At least:

- move focus to another window mid-hold, release the key there, and come back;
- hold each key through a change of situation: a hostile appears, the player dies, a level ends;
- press the game's own keys while a screen changes;
- click each on-screen button, then press each hotkey;
- set the window size before the first frame, and change it during play.

Every skill you loaded lists its own checks; run them here too. Look at frames of the running game around each check, not just at its code.

Make runs repeat: a fixed simulation step, seeded randomness, and a record of the input you sent, with the frame or time of each press, release and focus change. After the fix, replay that record rather than repeating the moves by hand, so the game meets the same moment again. Before you trust a check, break the game on purpose once and see the check catch it.

## 3. A fresh checker after each fix

After each fix, an agent that didn't write it reruns every check from a fresh start. Give it the checks, how to run the game, and the limits you work under, including anything it must not read or change. If your host can't start another agent, rerun every check yourself from a fresh start, and say so at hand-over.

Stop at one of four exits:

- **Clean pass.**
- **Can't be fixed:** say why.
- **Limit reached:** three rounds of fixing and rechecking.
- **Couldn't check:** say what went unchecked.

## 4. Checks find faults

A passing check means a fault wasn't found, not that the game is good. Never change the game just to pass more checks, and never offer a pass count as the reason a change is good.

## Hand-over

List each check, the exit it reached, and what you saw, and say how to turn the state hook on.

## Engine notes

Read the one that fits, when you need it:

- `references/browser.md`: a game in a browser page
- `references/godot.md`: Godot 4
- `references/native-window.md`: a desktop window
- `references/terminal.md`: a game in a terminal

## When not to use it

- Questions about a game, or changes that don't touch play, such as docs or build scripts.
- The game can't run on your machine: say what went unchecked instead of guessing.
- It doesn't replace people playing.

## Defaults and sources

- Ours, from no source: real input at the edges rather than calls into game code, seeing each check fail once, the fresh checker, the three-round limit, and the restart and idle runs, which come from other agent harnesses rather than from a failure we saw.
- Sources: C28.1 to C28.5, C22.1 to C22.3, C18.1, C18.2 and C21.2 in the stack's SOURCES.md; our baseline of 12 agent-made games, where every failure got past the builders' own runs.
