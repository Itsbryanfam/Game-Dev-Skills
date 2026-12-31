# Rock Dodge

Open `index.html` in a browser. There is no build step and nothing is fetched from the network.

## Controls

| Key | Action |
| --- | --- |
| Left / Right, A / D | Move the ship |
| Enter or Space | Start from the title screen |
| R | Restart the round (during play or after game over) |

## Objects

| Object | What it does |
| --- | --- |
| Ship | Moves left and right along the bottom. One rock hit ends the round. |
| Rock | Falls from the top. All rocks share one fall speed, which rises over time, and they appear more often. Every fourth rock is aimed at the ship. |
| Points | 10 for each second survived. |
| Title screen | Shows the goal and controls. |
| Game-over screen | Shows the points total. R plays again. |
| Stars | Background only. |
