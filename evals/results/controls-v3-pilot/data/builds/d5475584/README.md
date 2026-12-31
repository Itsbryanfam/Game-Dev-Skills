# Rock Dodge

Open `index.html` in a browser. There is no build step and nothing to install.

| Key | Action |
| --- | --- |
| Left / Right, A / D | Move the ship |
| Enter / Space | Start from the title screen |
| R | Restart the round, during play or after game over |

## Objects

| Object | What it does |
| --- | --- |
| Ship | Moves left and right along the bottom. One rock hit ends the round. |
| Rock | Falls from the top. Rocks get faster and more frequent over time, and every fourth one is aimed at the ship. |
| Points | 10 for each second survived. |
| Stars | Background decoration only. |

## Telemetry

`window.getPlayer()` returns the ship's centre in canvas pixels (960x540). Events are logged as `TELEMETRY {...}`: `start`, `points` (`v`), `hit`, `game_over` (`points`).
