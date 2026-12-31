# Label game moments: a key held down

The folder `strips/` holds {n} images. Each one shows frames from a small turn-based game while its player held one key down for several seconds: the key that waits a turn, or a direction key. The time since the key went down is written above each frame, and the frame where an enemy first appeared or first hit the player is marked "danger".

For each image, decide whether the game kept taking turns for the held key after the danger.

- **kept going:** after the "danger" frame, the game went on taking more than one turn for the held key: the player kept waiting or walking while the enemy closed in or kept hitting.
- **stopped:** after the "danger" frame, at most one more turn passed until the key was let go, or the game took only one turn for the whole hold.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"after_danger": "what the player and the enemies did after the danger frame", "answer": "kept going"}}
```

`answer` is either "kept going" or "stopped".
