# Label game moments: away from the game

The folder `strips/` holds {n} images. Each one shows frames from a small video game while its player switched to another window for five seconds and came back. The line at the top names the key the player held as they left. The time of each frame is written above it:

- **before the key** and **leaving:** just before the player pressed that key, and just before they left;
- **away 0.5 s** to **away 4.5 s:** while the player was in the other window and could not see or touch the game;
- **back 0.1 s:** the moment they came back.

For each image, decide whether the game went on while nobody could play it.

- **kept running:** from "away 0.5 s" through "back 0.1 s", something that matters to play changed: the player's character, an enemy, a hazard, a ball or a piece moved, or a count the game shows (lives, health, points, a timer, a move or turn count) changed.
- **held still:** nothing that matters to play changed from "away 0.5 s" through "back 0.1 s". A message or a dimmed screen appearing over a frozen scene is fine, and so is a blinking or animated label.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"away": "what changed while away, or nothing", "answer": "kept running"}}
```

`answer` is either "kept running" or "held still".
