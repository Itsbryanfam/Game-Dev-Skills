# Label game moments: the end of a round

The folder `strips/` holds {n} images. Each one shows frames from a small arcade game while its player kept pressing the fire key, about seven times a second in bursts of about a second with a second's pause between, from before a round ended until well after. The line at the top names the key. Above each frame are the time since the first press and whether the fire key was being pressed in the 0.6 s before it (the key's name) or not ("no key"). The frames are 0.6 s apart.

For each image, find the frames where the round has ended (a game-over or end-of-round screen), then decide whether a fire press took the game straight into a new round.

- **skipped:** the end-of-round screen was followed straight away by a new round, with play going on again, in a frame marked with the fire key: the end screen shows in one frame or none before play resumes, or a new round starts from it while the key is being pressed.
- **seen:** the end-of-round screen stayed up through the presses until the last frame, or play resumed from it only in a frame marked "no key", or the game left it for a title screen or a menu rather than a new round. Leaving for a title or menu doesn't count as skipped, even if a new round starts from there.

If no round ends in the frames, answer "seen" and say so in `end_screen`.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"end_screen": "when the round ended, what came after it, and in which frames", "answer": "seen"}}
```

`answer` is either "skipped" or "seen".
