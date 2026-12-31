# Label game moments: a key let go while away

The folder `strips/` holds {n} images. Each one shows frames from a small video game after its player came back from another window. As they left, they were holding one key, named in the line at the top, and they let go of it while they were away, so the game never saw it come up. After coming back they pressed no key for about two seconds, then tried the usual ways to carry on: Esc, then P, then a click on a resume or continue button if there was one, then Enter. The time and the key or click before each frame are written above it.

For each image, decide whether the game went on acting as if that key were still held, although nobody was pressing it.

- **kept moving:** for at least a moment (two frames or more), the player's character kept moving in that key's direction (for the Left arrow, to the left), or tiles or pieces kept sliding that way, with no key pressed for it. One step right after another key was pressed doesn't count.
- **stopped:** nothing moved in that key's direction on its own. The game may stay paused, show a message, or go on in other ways: enemies or a ball moving, or the player moving another way, is fine.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"after_return": "what moved, which way, and in which frames", "answer": "stopped"}}
```

`answer` is either "kept moving" or "stopped".
