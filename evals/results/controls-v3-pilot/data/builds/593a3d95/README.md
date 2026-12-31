# Rock Dodge

Open `index.html` in a browser. There is no build step and nothing to install.

## Controls

- Left / Right arrows or A / D: move
- Enter or Space: start from the title screen
- R: start a new round at any time

## Objects

| Object | What it does |
| --- | --- |
| Ship | Moves left and right along the bottom. A rock touching it ends the round. |
| Rock | Falls from the top. Later rocks fall faster and arrive more often; every fourth one is dropped on the ship. |
| Points | 10 for every second survived. |
| Stars | Background only. |
| Title and game-over screens | Start a round; show the final points. |

## Telemetry

`window.getPlayer()` returns the ship's center in the 960x540 playfield. Events are logged as `TELEMETRY {...}`: `start`, `points`, `hit`, `game_over`. Restarting after scoring also logs `points` with `v: 0`.
