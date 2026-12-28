---
name: save-data
description: Save and load player progress. Use when adding saves, checkpoints or stored preferences.
---

# Save data

- Store progress under one key with a version number, and read older versions forward.
- Save at checkpoints and on quit, never in the middle of a move.
- If saved data can't be read, start fresh and say so instead of crashing.
