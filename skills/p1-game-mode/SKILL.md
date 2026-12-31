---
name: p1-game-mode
description: Use when making, changing, fixing or finishing a game, in any engine or language. Picks the game skills that fit this game and runs their checks before hand-over.
---

# p1 game mode

The entry point to p1stack. It decides which of the stack's skills fit the game in front of you, has you play the game before you hand it over, and makes sure the project says how to run it. It holds no design advice of its own: each rule lives in one skill, and this file only points to it.

The other skills sit next to this one, in the same skills folder. To load one, read its `SKILL.md`.

## 1. Load only the skills that fit

- A new game, or levels for one being made: `house-rule`
- Anything moves, spawns, counts down or hurts without input, or keys can be held: `pause-when-away`
- Keys can be held or repeat, play ends on a screen, or on-screen buttons sit beside hotkeys: `fresh-press`
- Nothing fits: load no rule skill, but still do steps 3 to 5.

## 2. Skip any skill whose "When not to use it" fits

## 3. Before hand-over, load `playtest` and follow it

Run its checks together with every loaded skill's own checks.

## 4. Put how to run the game in the project

A line in the README, or a script: the command, and what to open. Not only in your reply.

## 5. Hand over with playtest's list

Each check, the exit it reached, and what you saw.

## When not to use it

Work next to a game that doesn't change how it plays or looks: store-page copy, engine questions, CI setup, asset conversion. When nothing in the list fits, step aside.
