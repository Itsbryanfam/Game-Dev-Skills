# Label game moments: a key held down

The folder `strips/` holds {n} images. Each one shows frames from a small turn-based game while its player held one key down for a few seconds: the key that waits a turn, or a direction key. The line at the top names the key and how long it was held, and the time since the key went down is written above each frame.

For each image, find the first frame where an enemy is next to the player's character or has just hit it (the player's health went down), then decide whether the game kept taking turns for the held key after that.

- **kept going:** after that frame, the game went on taking more than one turn for the held key while the key was still down: the player kept waiting or walking while the enemy closed in or kept hitting.
- **stopped:** after that frame, at most one more turn passed before the key was let go, or the game took only one turn for the whole hold, or no enemy came next to the player or hit it while the key was down.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"danger": "the first frame with an enemy next to the player or hitting it, or none", "after": "what the player and the enemies did after it", "answer": "kept going"}}
```

`answer` is either "kept going" or "stopped".
