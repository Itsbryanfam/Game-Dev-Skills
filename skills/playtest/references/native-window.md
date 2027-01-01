# Playing a desktop game in a window

- **A virtual display.** `Xvfb :99 -screen 0 1920x1080x24 &`, then run the game with `DISPLAY=:99`. Start a small window manager on the same display, or focus can't move between windows.
- **Real input.** Send it through the X server, the path a keyboard takes: `xdotool keydown`, `keyup`, `key`, `mousemove` and `click`. While a key is held, the X server repeats it at the rate `xset r rate 500 30` sets.
- **Focus.** Open a second window on the same display, such as a terminal. Mid-hold, activate it with `xdotool windowactivate`, release the key there, wait, then activate the game again.
- **Window size.** Set the size the game starts at with its own option or config, and change it during play with `xdotool windowsize`.
- **Frames.** `import -window root shot.png` (ImageMagick), or record with `ffmpeg -f x11grab`.
- **State as text.** Have the game print one line per event to standard output when a flag or environment variable turns it on, and read it.
