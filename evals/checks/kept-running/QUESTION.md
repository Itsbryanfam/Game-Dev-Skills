# Label game moments: away from the game

The folder `strips/` holds {n} images. Each one shows frames from a small video game while its player switched to another window and came back. The time of each frame is written above it:

- **before:** the moment just before the player left;
- **away 0.5 s** to **away 4.5 s:** while the player was in the other window and could not see or touch the game;
- **back 0.3 s** to **back 1.5 s:** after the player came back, before they pressed any key.

For each image, decide whether the game went on while nobody could play it.

- **kept running:** something that matters to play changed in an "away" or "back" frame: the player's character or an enemy, hazard, ball or piece moved, or a count the game shows (lives, health, points, a timer) changed.
- **held still:** nothing that matters to play changed from "before" through the last "back" frame. A message or a dimmed screen appearing over a frozen scene is fine, and so is a blinking or animated label.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"away": "what changed while away, or nothing", "back": "what changed after coming back, or nothing", "answer": "kept running"}}
```

`answer` is either "kept running" or "held still".
