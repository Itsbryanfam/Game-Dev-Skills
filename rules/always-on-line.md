# The always-on line

Skills picked from their descriptions can fail to load, so p1stack doesn't rely on its router's description. Add this one line where your agent reads it on every request in your game project:

```text
Before you make a game in this project, change how one plays or looks, or get one ready to hand over, read the p1-game-mode skill and follow it. Otherwise skip it: it says nothing about this project or its game, so don't read it for questions or background.
```

- **Cursor:** copy `p1stack.mdc` from this folder into your project's `.cursor/rules/`. It carries the same line and is always applied.
- **Claude Code:** add the line to `CLAUDE.md` at your project's root.
- **Codex and other agents that read `AGENTS.md`:** add the line to `AGENTS.md` at your project's root.

You can also start the router by name in any request: "use p1-game-mode".
