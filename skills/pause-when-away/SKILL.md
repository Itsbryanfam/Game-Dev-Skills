---
name: pause-when-away
description: Use when a game runs while the player is away (anything moves, spawns, counts down or hurts without input) or keys can be held, so that losing window focus costs the player nothing.
disable-model-invocation: true
---

# Pause when away

A player who clicks another window has stopped playing. If the game carries on without them, they come back to a lost life or a car driving itself. Games break this in two ways: they keep running while the window is unfocused, and a key released in another window stays down, because the game never hears the release.

## Rules

1. **Let go of everything held.** When the window or tab loses focus, treat every key, mouse button and touch as released, and ignore input until focus returns. Do this in every game, turn-based ones included: a hold timer that never hears the release keeps taking turns.
2. **Pause whatever runs on its own.** If anything moves, spawns, counts down or deals damage without input, stop it the moment focus goes: the simulation, the timers and the spawns. Treat the game as focused until it first loses focus. Sound the player doesn't react to, such as ambience, may keep going. A death, win or level-end screen isn't play: it stays up, with no paused message over it.
3. **Wait for the player.** When focus returns, stay paused, show that the game is paused, and show which key resumes it. Resume only on a key that does nothing else in play, or a click on a resume button.

Change nothing else. For this skill, add no menus, settings or screens beyond a paused message that names the resume key, and don't change how the game plays while focused. That limits what this skill adds, not what the game has: it can still have any start screen or menu it needs. A game that already pauses on its own keeps its pause screen; add only the parts it's missing.

## Check it on your game

After the game works, and again after each fix, run this with real input, through the operating system or the browser, not events made inside the game (the `playtest` skill shows how):

- Hold a movement key during play, move focus to another window, release the key there, wait 5 s, and come back.
- While you were away, HP, lives, points, timers and positions didn't change.
- After you return, nothing moves until the resume key (in a game that pauses), and no key acts as if it were still held.

Stay away longer than a moment: some engines wait a quarter of a second before they treat focus as lost.

## When not to use it

- Online play: let go of held input, but don't pause; a shared match keeps running for everyone else.
- Idle games the request wants running in the background: let go of held input, but don't pause.
- Turn-based games where nothing happens without input: rule 1 only. Release held keys, but don't pause.

## Defaults and sources

- Ours, from no source: waiting for the resume key (Apple's older guides asked for it, but Meta, Valve, Phaser and Unity resume on their own; conflict 6), pausing when only input focus is lost, the 5 s check, and applying all of it to browser games, for which no browser maker states a rule.
- Sources: C24.1, C24.2, C24.3, C15.1 and C21.1 in the stack's SOURCES.md; our baseline of 12 agent-made games, where 5 of 6 action games kept playing while unfocused.
