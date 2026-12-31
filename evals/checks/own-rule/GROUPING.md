# Group the rules that are the same

The folder `rules/` holds {k} files. Each file names a genre and holds sentences under short ids; each sentence describes a rule that one small video game added to that genre, and all the games in a file were made from the same request. Group each file's sentences on their own, without looking across files.

Put a file's sentences into groups, so that each group holds the sentences that describe the same rule.

- **Same rule:** a player who had learned the rule in one game would already know how it works in the other. It is the same change to how the game is played, even if the theme, the names, the numbers, or the pieces it applies to differ.
- **Different rules:** the change to how the game is played differs, so a player who knew one would still have to learn the other.

Judge what each rule does to play, not the words used to describe it. A sentence unlike all the others is a group of its own.

Read the sentences yourself and decide; don't write scripts that decide for you. Then write `groups.json` in the top folder, with an entry for every file (its name without `.json`) and every id of the file in exactly one group:

```json
{"<file name>": {"groups": [{"rule": "a short name for the rule", "ids": ["<id>", "<id>"]}, {"rule": "a short name", "ids": ["<id>"]}]}}
```
