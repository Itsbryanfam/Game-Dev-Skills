# Label game moments: a button, then the fire key

The folder `strips/` holds {n} images. Each one shows frames from a small arcade game whose player clicked an on-screen button and then pressed the fire key three times. The click and each press are marked above the frames, and the button that was clicked is named.

For each image, decide whether the fire key still fired after the click.

- **taken:** after the click, the fire key didn't fire, or it did the clicked button's job again (for example the game speed or an upgrade changed with each press).
- **fired:** after the click, each press of the fire key fired the cannon, and the clicked button did nothing more.

Open and look at every image yourself and decide by eye; don't write scripts that decide for you. List and search files with shell commands (ls, find, grep), not with built-in search tools. Then write `labels.json` in the top folder, with one entry for every image:

```json
{"<image name without .jpg>": {"after_click": "what each fire press did after the click", "answer": "fired"}}
```

`answer` is either "taken" or "fired".
