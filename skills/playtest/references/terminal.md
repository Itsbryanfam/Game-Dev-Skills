# Playing a terminal game

- **A real terminal.** Run the game inside tmux, which gives it a terminal you can size and read: `tmux new-session -d -s game -x 80 -y 24 './game'`.
- **Input.** `tmux send-keys -t game` with named keys such as `Left`, `Up`, `Enter` and `Escape`. Terminals send no key releases, and a held key arrives as repeats the game can't tell from presses.
- **Reading the screen.** `tmux capture-pane -p -t game` after each step, and check what the player would see. A state hook writes to a file, never to the screen.
- **Window size.** Start it small and large with `-x` and `-y`, and change it during play with `tmux resize-window`. A terminal too small for the board should get a message asking for a bigger window, not a broken board.
