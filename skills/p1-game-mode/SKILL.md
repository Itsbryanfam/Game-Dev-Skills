---
name: p1-game-mode
description: "Only for writing a game's code: making a game, changing how one plays or looks, or making sure one works before it goes out to someone, in any engine or language. Not for questions, writing about a game, or upkeep that leaves play as it is, such as packaging, build, release or launch scripts. Picks the game skills that fit and runs their checks before hand-over."
---

# p1 game mode

## First: is this work on the game itself?

Go on only if the task makes a game, changes how one plays or looks, or makes sure one works before it goes out to someone. If it doesn't, stop reading here, load no other skill, and just do the task. That covers:

- a question, or a request to explain something;
- writing about a game rather than changing it;
- upkeep of the project that leaves play as it is, such as packaging, build, release or launch scripts;
- anything that isn't about a game.

## What this skill does

It is the entry point to p1stack. It decides which of the stack's skills fit the game in front of you, has you play the game before you hand it over, and makes sure the project says how to run it. It holds no design advice of its own: each rule lives in one skill, and this file only points to it.

The other skills sit next to this one, in the same skills folder. To load one, read its `SKILL.md`.

## 1. Load only the skills that fit

Decide from these lines which skills fit, then read only those.

- The game has anything that moves, spawns, counts down or hurts without input, or keys that can be held, even if your change is small: `pause-when-away`, which stops the game and lets go of held keys when the player switches away.
- Nothing fits: load no rule skill, but still do steps 3 to 5.

## 2. Respect each loaded skill's "When not to use it"

A line there may skip the whole skill or only part of it: pause-when-away still lets go of held keys in a turn-based game.

## 3. Before hand-over, load `playtest` and follow it

Run its checks together with the loaded skills' own checks. After a small change, run only the ones it could affect.

## 4. Put how to run the game in the project

A line in the README, or a script: the command, and what to open. Not only in your reply.

## 5. Hand over with playtest's list

playtest's hand-over says what goes in it.
