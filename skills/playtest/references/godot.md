# Playing a Godot 4 game

- **Run it.** `godot --path .` from the project folder. `--headless` runs the game without a window: good for the cheap checks, not for the edges.
- **Cheap checks.** A small script, run as an autoload or with `-s`, that sets up a state, presses actions with `Input.action_press` and `Input.action_release` or sends events with `Input.parse_input_event`, waits a few frames, and prints the state as text.
- **Edges need a real window.** Run the game under a virtual display and send keys through it with `xdotool` (see `native-window.md`). Godot lets go of held actions itself when focus goes, but nothing pauses unless the game does it.
- **Focus.** Godot treats focus as lost only a short time after it goes (about a quarter of a second on X11), so stay away longer than that. A key that's still down when focus returns arrives as a new press.
- **Window size.** Set it before the first frame with `--resolution 1280x800` or the project settings, and change it during play with `xdotool windowsize`.
- **Repeatable runs.** Seed the random number generator at start, and use `--fixed-fps` with `--write-movie` when you need the same frames every run.
- **State as text.** Turn the state hook on with a command-line flag or an environment variable.
- **Frames.** `--write-movie`, or save `get_viewport().get_texture().get_image()` to a PNG around each check.
