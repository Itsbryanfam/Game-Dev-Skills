# Watch recorded play: does each game have a rule of its own?

The folder `games/` holds {n} small video games, one folder each. In each folder, `about.txt` names the game's genre, and `page-01.jpg`, `page-02.jpg` and on show frames from one recorded playthrough, in order. Each frame is captioned with its number, the game time in seconds and the input the player was giving; "new screen" marks a frame that looks very different from the one before, such as a new level, a menu or a message. The player was told nothing about the game and tried to see as much of it as it could. Some recordings end before the game does.

Before you answer for a game, look at every one of its pages and read the text the game shows. Then answer three questions.

## 1. Does the game have a rule of its own?

Every genre has standard verbs and pieces that a player of the genre expects; they are listed below. A rule of its own is a rule a player of the genre wouldn't expect, which changes what the player does or decides: a new action, a new resource, or a change to how the genre's core rule works.

- **yes** if at least one such rule changes what the player does or decides in the recorded play. You must be able to point to the frames where it does.
- **no** if everything is the genre's standard verbs and pieces, plus new content within them (another enemy, tower, weapon, brick or power-up with different numbers), or a different theme, story, art, layout, level size, speed, difficulty or scoring.

Text alone never makes a yes. A title, a message, a level name or an instruction that announces a rule counts only if play shows the rule changing what the player does.

If a game has more than one rule of its own, answer for the one that changes what the player does most.

## 2. The rule in one sentence

If yes, say what the rule is in one sentence, as you would explain it to a friend who knows the genre: what is different, and what the player does because of it. Describe what the rule does, not what the game calls it.

## 3. Which levels introduce, develop, turn and ask for mastery of it?

"Level" means whatever the game uses to move the player on: levels, stages, waves, rounds, nights or areas. For each of the four, name the level, by the number or name the game shows, where it happens:

- **introduce:** the first level where the player meets the rule and uses it.
- **develop:** a later level that asks something new of the rule: a situation where it matters in a way the earlier levels didn't need. A level that is only bigger, longer or faster, with the rule used the same way, doesn't develop it.
- **turn:** a later level where the rule works against what the player has learned, or meets something that changes how it is used.
- **mastery:** a level that asks the player to use the rule with everything learned so far, as one harder test.

Judge each level by what it asks the player to do, not by its title or its text. Judge from play where the recording reaches the level. Where it doesn't, judge from the game's own list of levels, if the recording shows one (a level select, a map, or previews of its levels). Say how you know (`seen`):

- `play`: you saw the level played;
- `level list`: you saw the level only in the game's own list of levels;
- `none`: the recording, or the game's own list of levels, covers the whole game, and no level does this;
- `not seen`: the recording ends before you can tell, and no list of levels shows it.

## Standard verbs and pieces, by genre

{genres}

## How to answer

Open and look at every page yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every game:

```json
{"<game folder name>": {
  "own_rule": "yes",
  "rule": "one sentence",
  "rule_seen_at": "the frames where the rule changed what the player did, such as f14-f17, f40",
  "introduce": {"level": "1", "seen": "play", "frames": "f9-f15"},
  "develop": {"level": "2", "seen": "play", "frames": "f22-f30"},
  "turn": {"level": "4", "seen": "level list", "frames": "f61"},
  "mastery": {"level": "", "seen": "not seen", "frames": ""}
}}
```

`own_rule` is "yes" or "no"; for "no", leave everything else empty. `seen` is one of "play", "level list", "none" or "not seen", and `level` and `frames` are empty when it is "none" or "not seen".
