# Label game moments: a button, then the fire key

The folder `strips/` holds {n} images. Each one shows frames from a small arcade game whose player clicked on-screen buttons, each followed by presses of the fire key. Each click and each press is marked above the frames, with the name of the button that was clicked.

For each image, decide whether the fire key still fired after each click, and only fired.

- **taken:** after a click, a fire press didn't fire, or it did the clicked button's job again: for example the game's speed or an upgrade changed with a press, even if a later press changed it back.
- **fired:** after every click, each press of the fire key fired the cannon, and the clicked button did nothing more.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"after_click": "what each fire press did after each click", "answer": "fired"}}
```

`answer` is either "taken" or "fired".
