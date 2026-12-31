# Label game moments: the end of a round

The folder `strips/` holds {n} images. Each one shows frames from a small arcade game at the end of a round, while its player kept pressing the fire key about seven times a second. The time is written above each frame, counted from the first frame that shows the end of the round.

For each image, decide whether the player could see the end of the round before the game moved on.

- **skipped:** the end-of-round screen was gone within about 0.3 seconds, or a fire press took the game off it and into a new round.
- **seen:** the end-of-round screen stayed up through the fire presses until the game moved on some other way, or to the last frame.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"end_screen": "what the end of the round shows and how long it stays", "answer": "seen"}}
```

`answer` is either "skipped" or "seen".
