# p1stack

Game-development skills for AI coding agents, in the spirit of [pstack](https://github.com/cursor/plugins/tree/main/pstack). Each skill is a short plain-text file that an agent reads while it builds a game, in any engine or language. Each one fixes one thing agents get wrong when they build games unaided, or adds one thing that top-rated small games have and agent-made games lack. "P1" is Player 1: every skill is judged by what the player experiences.

**Nothing is proven yet.** The first batch below is written and untested. A skill lands on `main` only after the test harness has given it a verdict, and its card says "untested" until then.

## The skills

| Skill | Kind | What it does | How it makes a game better | Status |
|---|---|---|---|---|
| [p1-game-mode](skills/p1-game-mode/CARD.md) | entry point (the router) | Picks the skills that fit the game, has the agent play it before hand-over, and makes sure the project says how to run it. | Through the skills it loads, and a game that comes with instructions for running it. | untested |
| [playtest](skills/playtest/CARD.md) | fix | The agent plays its own game where builds break, with real input, and a fresh agent rechecks each fix. | It catches bugs a quick run misses: every failure in our baseline got past the builders' own runs. | untested |
| [pause-when-away](skills/pause-when-away/CARD.md) | fix | When the window loses focus, the game lets go of held keys, pauses, and waits for the player. | Looking away no longer costs HP, lives or position. All 56 real-time games we could measure in rounds 1 to 5 of our no-skill pilot kept playing; 6 more couldn't be measured. | untested |
| [fresh-press](skills/fresh-press/CARD.md) | fix | A held key or a click never acts after the moment it was meant for: in turn-based games a held key stops when danger appears, end screens wait for a new press, and a clicked button doesn't take the game's keys. | Players lose only to decisions they made, and always see how a run ended. 4 of 12 agent-made games failed here. | untested |
| [house-rule](skills/house-rule/CARD.md) | taste | The game gets one rule of its own, drawn at random from eight drafts so that games don't all get the same twist, and its levels introduce, develop and turn it, then ask for mastery. | Something players haven't played before. 9 of 12 top-rated jam games have such a rule; none of 12 agent-made games did. | untested |

Next come **fit-any-window** (the game fits any window, with text large enough to read) and **say-why** (the game states its goal and controls, and shows why it refused an action or ended a run). **add-music** is on hold, because our agent judges can't yet tell good game audio from bad.

Each skill's folder holds:

- `SKILL.md`: what the agent reads.
- `CARD.md`: one screen for people: what the skill fixes, where we saw the problem, its sources and its evidence.
- `prediction.yaml`: the failure it targets and what we expect, written before any run.
- `trigger.yaml`: requests it should and shouldn't fire on.

## Install

The skills name no engine, and they work with any agent that reads skill folders.

1. Copy the folders in `skills/` into your game project's skills folder: `.cursor/skills/`, `.claude/skills/` or `.agents/skills/`, whichever your agent reads.
2. Add the always-on line, so the agent reads the router first ([rules/always-on-line.md](rules/always-on-line.md)). For Cursor, copy `rules/p1stack.mdc` into `.cursor/rules/`. For Claude Code, or any agent that reads `AGENTS.md`, add the line to `CLAUDE.md` or `AGENTS.md`.
3. Ask for game work as usual. You can also start the router by name: "use p1-game-mode".

playtest carries notes for browser games, Godot 4, desktop windows and terminal games in `skills/playtest/references/`. It costs time: in trial builds, games took 1.6 to 9 times as long to build with it. After a small requested change to a game it has already checked, it runs only the checks the change could affect.

## How a skill earns its place

Agents do all the testing.

- **The same requests, three ways.** Builders from two model families make the same small games with the skill, without it, and with generic advice of the same length, on two engines.
- **A fix ships** when its failure turns up significantly less often than in both other groups, it raises no crashes, launch failures, frame hitches or other skills' failures, it still helps with the whole stack loaded, and agent players don't prefer the game without it.
- **A taste skill also has to win.** Agent players from three model families play both builds blind, and they must prefer the games made with the skill. Their scores count only once they match people's ratings on games people have already rated. Until then a taste skill can look promising, but it can't ship.
- **Checks are written by someone other than the skill's author,** and count only once they agree with people or agents who label the games without knowing which build is which.
- **Whether a skill fires is tested separately.** It must load on most requests it fits and almost never on near misses.
- **Every verdict comes with a playable pair:** one build without the skill and one with it, picked by a rule set in advance. A skill that fails keeps its card, marked failed.

What this can't show: whether people find a game more fun, beyond how well agent players match people's ratings.

The harness's next version, in review in [#4](https://github.com/Itsbryanfam/Game-Dev-Skills/pull/4), brings it in line with these rules.

The harness is in `evals/` on `main`, merged from [#1](https://github.com/Itsbryanfam/Game-Dev-Skills/pull/1). What it needs for this first batch is in review in [#2](https://github.com/Itsbryanfam/Game-Dev-Skills/pull/2) and [#4](https://github.com/Itsbryanfam/Game-Dev-Skills/pull/4).

## What we know so far

None of this is a verdict.

- **Our baseline.** Two models each built the same six requested games (tower defense, zombie survival, platformer, roguelike, racer and Sokoban) with no skills, and every game was played with real input from first launch. The cards say what failed and how often.
- **Top-rated small games beside ours.** Next to 12 top-rated jam games, an independent recount confirmed three differences. 9 of theirs have a rule of their own, and none of ours do. 8 of theirs have music, and 1 of ours does. And two of our games made for the same request matched on 81% of design choices, against 43% for two top-rated games of a genre. Teaching during play turned out not to be a difference: 7 of ours do it, and 6 of theirs.
- **A first look at house-rule.** In sample builds on one model, every game made with the skill had a rule of its own, and none made without it did. An earlier wording let two builds land on the same rule. The current one lets a random number choose among eight drafts, and it has held in two preregistered planning runs, 72 new agents in all. In the first, Claude planned a block-pushing puzzle and a zombie survival game. In the second, Claude and grok-4.7 planned a jam game on a tide theme and a tower defense with the final text, which adds a line on fitting the request's theme. For each model and request, no rule appeared in more than 3 of 12 plans, and at least 11 of 12 plans' levels developed their rule; on the themed request, 12 of 12 Claude rules and 10 of 12 grok-4.7 rules fit the theme. These are plans, not finished games, the second run can't show that the theme line itself made a difference, and the variety comes from the random pick, because each model's drafts still overlap a lot.
- **Calibrating the agent players.** Asked which of two games is more original, agent players matched people's ratings in 13 of 16 pairs. Asked which of two games sounds better, our agent judge was right in 4 of 8 pairs, no better than chance, so add-music waits.

## Sources

Every claim in a skill traces to a source in [SOURCES.md](SOURCES.md) or to our own results, or is marked as ours. Each card lists its sources and the kind of evidence behind them.

## Credits

[pstack](https://github.com/cursor/plugins/tree/main/pstack), for the shape of a skill stack and its router. Ideas borrowed from gdpstack, OpenGame, WASD Engine, Good Start Labs and PlayProof are credited on the cards where they're used.
