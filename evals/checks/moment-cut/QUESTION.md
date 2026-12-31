# Label game moments

The folder `strips/` holds {n} images. Each one shows eight frames from a small video game, from 0.2 seconds before to 0.7 seconds after the moment the player was hit or fell into a gap. The time of each frame is written above it. The player's character can be small, so look closely.

For each image, decide whether the game shows the player that moment before it moves on.

- **shown**: after the hit or the fall, the scene where it happened stays on screen for about 0.2 seconds or more before the game moves on, so a player could see what happened to them. Effects over that scene (an explosion, a flash, a shake, particles, a message) are fine.
- **cut**: the game moves on within about 0.1 seconds without showing the moment: a game-over screen covers the scene, or the player's character is put straight back at the start of the level.

Moving on means either of these: a game-over or results screen covers the play area, or the character reappears at the start of the level (the view jumps back to where the level began). Compare the frames at -0.1 s, +0.1 s and +0.2 s carefully: where is the character, and what covers the screen?

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"before": "what the character is doing at -0.1 s", "after": "what the screen shows at +0.1 s and +0.2 s", "answer": "shown"}}
```

`answer` is either "shown" or "cut".
