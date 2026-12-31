---
name: playtest
description: Use before handing over a game, and after changing how it plays or looks, so that its state is checked cheaply first, the edges where builds break get real input, and each fix is rechecked by a fresh agent.
disable-model-invocation: true
---

# Playtest

Running your game is not playing it. Builds break at the edges nobody visits, so play there before anyone else does. After a small requested change to a game already checked, run only the checks it could affect, and skip the fresh checker unless one of them fails. A fix for a failing check gets section 3's full recheck.

## 1. Cheap checks first

- Read the game's state as text after every change: screen, HP or lives, points, position, turn, pause. If it prints nothing, add a hook that prints one line per event, off unless a switch turns it on. Logging the request asks for stays as asked.
- Check each requirement as a small, bounded scenario: set up the state, act, and read the outcome.
- Play to a win or a loss, then restart: the points reset and the controls work at once.
- Run once with input and once idle. If input changes neither points nor progress, the controls don't reach the game; if idling does as well, say so rather than making the game harder.

## 2. Real input at the edges

Send input as a player's arrives: through the operating system or the browser, with holds, releases and key repeat, never by calling the game's code. At least:

- move focus to another window mid-hold, release the key there, and come back;
- hold each key through a change of situation: a hostile appears, the player dies, a level ends;
- press the game's own keys while a screen changes;
- click each on-screen button except quit or reset, then press each hotkey;
- set the window size before the first frame, and change it during play.

After each, ask what it cost the player: a life, a turn, a screen they never saw. A cost they didn't choose is a fault.

Run every loaded skill's checks here too, and look at frames around each check, not just the code.

Make runs repeat: the game's fixed step if it has one (don't rewrite its loop for this), seeded randomness, and a record of each press, release and focus change with its time or frame, replayed after a fix. Keep your checks in the project, so the next change can rerun them. Before trusting a check, break the game once on purpose, see the check catch it, and undo the break.

## 3. A fresh checker after each fix

After each fix, an agent that didn't write it reruns every check from a fresh start. Give it the checks, how to run the game, and your limits, including what it must not read or change, and ask it for faults the checks miss. A checker on the same machine can read your folder. If your host can't start one, rerun them yourself from a fresh start and say so at hand-over.

Stop at one of four exits:

- **Clean pass.**
- **Can't be fixed:** say why.
- **Limit reached:** three rounds of fixing and rechecking.
- **Couldn't check:** say what went unchecked, including a game that won't run on your machine.

## 4. Checks find faults

A pass means no fault was found, not that the game is good. Never change the game just to raise a pass count, or offer one as the reason a change is good.

## Hand-over

List each check, its exit and what you saw, and say how to turn the state hook on, next to how to run the game.

## Engine notes

Read the one that fits: `references/browser.md`, `references/godot.md`, `references/native-window.md` (a desktop window) or `references/terminal.md`.

## When not to use it

- Questions, or changes that don't touch play, such as docs or build scripts.
- It doesn't replace people playing.

## Defaults and sources

- Ours, from no source: real input at the edges, asking what each cost the player, seeing each check fail once, the fresh checker, the three-round limit, the smaller rerun, and the borrowed restart and idle runs.
- Sources: C28.1 to C28.5, C22.1 to C22.3, C18.1, C18.2 and C21.2 in the stack's SOURCES.md; our baseline of 12 agent-made games.
