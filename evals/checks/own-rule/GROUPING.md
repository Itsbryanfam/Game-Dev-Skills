# Group the rules that are the same

The folder `rules/` holds {k} files. Each file names a genre and holds sentences under short ids; each sentence describes a rule that one small video game added to that genre, and all the games in a file were made from the same request. Group each file's sentences on their own, without looking across files.

Put a file's sentences into groups, so that each group holds the sentences that describe the same rule.

- Same rule: a player who had mastered one game would start the other already knowing what its rule asks of them: the same kind of event causes the same kind of change to play. These differences don't make two rules different: which pieces it applies to, how many it links, their colours or look, the numbers (how far, how often, how many turns), the theme and names, and the words used.
- Different rules: the player would still have something to learn: a different kind of cause, a different effect on what they can do, or a different decision it asks of them.

When unsure, ask whether a player of the first game would call the second "the same idea again, with a change". If so, it's the same rule.

If the same kind of event causes the same kind of change in both, they are the same rule, even when they differ in which pieces it touches, in which of the player's moves sets it off, or in a step or exception added to the change that asks for no new kind of decision: a player who mastered one would already know what the other asks of them.

Examples, from genres that aren't in any of the files:

- Same rule: "drifting through a corner fills a boost you can spend" and "long slides charge a speed burst".
- Different rules: "drifting fills a boost" and "drifting leaves a trail that blocks rivals".
- Same rule: "upgrading a tower also upgrades every tower of its colour" and "upgrading a tower also upgrades the towers in its row, and the last tower in the row gets it twice".
- Different rules: "upgrading a tower also upgrades every tower of its colour" and "upgrading a tower makes every tower of its colour aim at the same enemy".
- Different rules: "a destroyed tower leaves a wall that blocks enemies" and "a destroyed tower leaves a patch that slows enemies".

Judge what each rule does to play, not the words used to describe it. A sentence unlike all the others is a group of its own.

Read the sentences yourself and decide; don't write scripts that decide for you. Then write `groups.json` in the top folder, with an entry for every file (its name without `.json`) and every id of the file in exactly one group:

```json
{"<file name>": {"groups": [{"rule": "a short name for the rule", "ids": ["<id>", "<id>"]}, {"rule": "a short name", "ids": ["<id>"]}]}}
```
