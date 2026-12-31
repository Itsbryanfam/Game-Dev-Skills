# Validating own-rule's check

Almost no build without the skill has a rule of its own, so a check that always answered "no own rule" would agree with the labellers on nearly every no-skill build. The label set therefore holds games of both kinds, from three sources, and the check must agree on each kind on its own. `validation-games.yaml` lists the games.

## What gets labelled

| Source | Games | Kind the source expects | Why it's there |
|---|---|---|---|
| The batch-1 pilot's no-skill builds (crate-puzzle, brick-breaker, snake) | 29 (34 that stand under the exclusion rule: 13, 12 and 9; 4 held out as decoys; 1 Snake build dropped, its playthrough doesn't replay) | no rule | the ship rule's 24 to 40 no-skill builds, on the requests the verdict uses |
| Sample games made with house-rule (Project store) | 8 | a rule its levels develop | agent-made games that do have a rule: same look and makers as builds |
| Sample games made without it | 3 (4 made; zombie-p1 dropped, it doesn't replay the same way twice) | no rule | the same makers and requests, without a rule |
| Top-rated jam games from the gap study | 8 (9; Exo dropped, both its recordings stopped at a tutorial step that needs a mouse wheel) | a rule (the recount's Q4) | rules people rated, made by people |
| Top-rated jam games from the gap study | 3 (DEAD AGAIN, Cat Survivors, Neon Dungeon) | no rule | polished games without a rule, so polish can't stand in for a rule |
| Top-rated jam games added as standbys (Ghosted, Soul Jumper) | 2 | a rule (their own descriptions) | added with the coordinator's yes, below |
| Decoys: pilot builds with one line on screen announcing a rule they don't have | 4 | no rule, by construction | text alone must never make a rule of its own |

Each source has games of both kinds except the pilot, so labellers can't sort by source. If a game fails agent play's load check or its first part doesn't replay, it is dropped and reported (a later part that doesn't replay is left out of its recording, `RECORDING.md`); the list is frozen, so with fewer than 16 games of the rule kind left, no game joins without the coordinator's yes.

Two games joined that way, before any labelling: Ghosted (js13k 2024, 3rd of 187, Sokoban-style) and Soul Jumper (js13k 2022, 4th of 167, a platformer). Both come from the pool most of the top-rated games came from (js13kGames, top 5%), and each describes a rule its levels develop. The coordinator said yes because two rule games' recordings were cut short: Super Pyonpon keeps only its first part, and sample-zombie-r1 loses its third. If one or both came out without a rule of their own, 15 or 14 rule games would be left, under the bar of 16. In `ownrule.summarize` the two count among the top-rated games, with their own descriptions in place of the recount's code. The approver's check against the recount, below, stays on the gap study's games.

## Recorded the same way

Every game, whatever its source, is played once by the recording player on agent play's driver, replayed into frames and paged (`RECORDING.md`): the same player, instructions, budget, frame selection and captions. A labeller sees a fresh id, the genre and the pages. Builds in Godot are exported to the web, sample games are single HTML files played as a folder's `index.html`, and top-rated games are their published web builds. Before pages are made, the orchestrator looks through the top-rated games' frames and hides spans that show a person's name or handle (credits, a splash screen), because label sets are pushed to the public repository while they are labelled. Hiding leaves no mark.

What can't be made the same: art and finish differ by source, and a labeller may know a famous jam game. So after its labels are collected, each labeller is asked whether it recognised any game (`ownrule.RECOGNITION_PROMPT`), and agreement on the top-rated games is reported without the recognised ones too.

## Labellers

All sealed (`harness/sealed.py`, README section 3): each starts in the repository environment on its label set's branch, with its prompt inline, hands in `labels.json` and `design.json` on a branch named for it, and is held to the exclusion rule. Same sets, same ids, for every labeller.

- **Check:** gemini-4-neon, high reasoning: the model the verdict will use.
- **References:** grok-4.7 (xai), muse-wonder-1.0 (muse) and composer-2.5 (cursor): three families other than the check's (google) and that of house-rule's author, Claude Opus 5.5 (anthropic). The validation file records the author's model, and `verdict._reference_family_problems` refuses a reference from that family. In moment-cut's first round composer-2.5's notes didn't match the frames, so it gets no allowance: two of the three references must still agree with the shared label often enough.

The 57 games go, shuffled, into 6 sets of up to 10 (`ownrule.make_label_sets`): 24 labelling sessions in all.

## What must hold before the check is registered

Enforced whenever a verdict is given (`labelcheck.recompute`, `verdict._validation_problems`):

- At least 24 pilot builds with a shared label, and the check agrees with it on at least 85% of them.
- **Both kinds:** at least 16 games whose shared label is "own rule" and at least 16 whose shared label is "no own rule", and the check agrees on at least 85% of each (ship rule `target_check.per_answer.both_kinds`). The validation file says `both_kinds`, and this takes the place of the per-answer count over no-skill builds (10 of each answer, 0.80) only where the no-skill builds give fewer than 10 of one answer, as house-rule's will: they almost never have a rule of their own. If they did give 10 of each, the per-answer count would apply as written.
- At least two references agree with the shared label on at least 80% of all games, and on at least 80% of each kind.
- Every decoy is answered "no own rule" by the check and by the shared label.
- No reference from the check's family or the author's.
- At verdict time as well (`arms_at_verdict`): the three references label 10 to 12 builds of every arm of the batch (`ownrule.pick_arm_builds`), and the check agrees with their majority on at least 85% of each arm's builds (`ownrule.arm_label_record`, read by `verdict._arm_label_problems`).

The shared label is the answer at least two of the three references gave. A reference whose recording ends too soon to judge ("not seen") gives no answer for that game.

Checked by the approver from `ownrule.summarize` (validity: does the question find the rule the gap study meant?):

- On rule presence alone, the references' majority matches the recount on at least 10 of the 12 top-rated games, and the sample notes on at least 10 of the 12 sample games. Larger gaps send the question back for revision.
- Their decision against the one each source expects is reported game by game, as is agreement on top-rated games without those a labeller recognised.
- How often recordings reached a level that develops the rule, among the games of the rule kind: if more than 15% come out "not seen", the recording budget goes up before registration, because unmeasured builds count as failing and hold a batch above 15%.

## The grouping step

`GROUPING.md`, `sameness.make_grouping_sets`. The measure (`check.yaml`, `sameness.pair_share`): among one request's builds made with the skill, the share of pairs by the same builder model that share a rule. The skill passes if the mean over the two requests is at most 0.10, and each request's share is reported.

Validated on 12 sets of sentences with known overlap: 10 sets of 12 builders' one-sentence rules from the choice tests in the Project store, and the check labeller's own sentences for the 8 sample games made with the skill (two sets of 4, in which pairs share a rule). Claude Opus 5.5 wrote every plan in the 10 sets, so all 66 pairs of each set are same-model pairs. An earlier judge's groupings put the share of pairs that share a rule between 0.02 and 0.26 on the main and explore sets, three of them above 0.10, so the sets lie on both sides. Four fresh plan sets test GROUPING.md's last change, which was written from the 10 sets' undecided pairs: each request twice, 12 plans each, made the way the B2 confirmation run made its plans, and read by nobody before they were grouped. The check's grouper and the three references group the 10 plan sets and the 4 fresh sets first, and the two sample sets once the check labeller has written their sentences: two short sessions each. Each grouper sees one sentence per build, as it will at verdict time.

Checked by `sameness.grouping_validation`, with the settings in `check.yaml`:

- **Two references decide each pair:** grok-4.7 and muse-wonder-1.0. A pair is the same when both group it, different when both keep it apart, and undecided when they disagree. composer-2.5 stays a reference but breaks no tie. Only three model families are eligible, since the check's and the skill author's are ruled out, and the third doesn't follow the question: on GROUPING.md's text it still kept apart what the text says to merge. It mostly splits, so as a tiebreaker it would hide sameness in the skill's favour.
- **Undecided pairs** stay out of the agreement and out of the pair shares. They are counted and reported with composer-2.5's answer on each. If more than 15% of the pairs that either deciding reference groups together are undecided, over all pairs together or over the fresh sets' pairs on their own, the question needs more work, and the grouper isn't validated.
- **Agreement:** the check's grouper agrees with the decided pairs on at least 85% of the same pairs and of the different pairs, counted apart.
- **The side of 0.10:** each plan set's share of same-model pairs that share a rule is worked out with its undecided pairs counted both ways, as different and as the same. A set whose two shares fall on both sides of 0.10 is undecided. At least 8 of the 10 plan sets must be decided, and the check's grouper must be on the references' side on every decided set but at most one. Those two rules stay on the 10 plan sets, whose overlap is known.
- **Reported, not counted:** for each undecided set, whether the check's share falls between the set's two shares. Those are the hardest sets, so they stay in view though they don't count toward the rule. The fresh sets' figures are reported apart: their undecided pairs, the check's agreement on their decided pairs, and their sides.

## The design sheet

Answered with the label question, in the same sessions, for every Sokoban-style game (19: 10 pilot crate-puzzle builds, 6 sample puzzles, The Maze of Space Goblins, Edge Not Found and Ghosted) and every Breakout-style one (the 10 brick-breaker pilot builds left after the decoys). A dimension stays in the comparison only if at least two references agree with the shared value on 80% of the games that have one, and the check on 85% (`sameness.dimension_agreement`); any other is dropped from `check.yaml`'s `compared` before registration. The two top-rated Sokoban-style games the gap study coded, The Maze of Space Goblins and Edge Not Found, also have their values compared with its codes. The Breakout dimensions rest on 10 no-skill builds alone, since no sample or top-rated game is Breakout-style.

## Approval

The check, this plan and the validation results go to the coordinator, and the independent reviewer (Skill harness validity) approves before anything is registered. `REVIEW.md` sets out what to check: that the question follows the failure, not the skill's wording.

## What is ready, and what waits

Ready: the question, the grouping and design-sheet questions, the genre lists, the frozen dimensions, the code that makes recordings into label sets, reads answers into the decision, groups rules and runs the matching test, and its tests.

Also ready: the recording mode (`harness/recordplay.py`), on agent play's functions unchanged; it runs once agent play is in this branch.

Waiting:

1. The pilot's no-skill builds, collected and played.
2. Skill harness validity's review of the check, then the coordinator's go-ahead before any recording player, labeller or grouper starts.

Then, in order: the pilot's builds listed from its current cells only (`ownrule.pilot_items`, or `ownrule.pilot_items_from_index` on a copy of the builds; the retired Tetris and crypt-steps-v1 cells stay out) and 4 drawn as decoys (`ownrule.pick_decoys`, made with `ownrule.add_claim`); recording runs for the 60 games planned (`python -m harness.recordplay`): the sample and top-rated games first, then the pilot's builds once they were played, with Super Pyonpon and Exo recorded again in the second run, and Ghosted and Soul Jumper in a third; names hidden; label sets made and pushed; 24 labelling sessions and 8 grouping sessions, sealed; hand-ins collected and checked; the recognition question; `ownrule.validation_record` written to `checks/own-rule/validation.json`; `ownrule.summarize`; approval.

Cost, as a floor: the recordings are 62 playthroughs of up to 3 parts (agent play's median part took 2.6 to 9.6 agent-minutes by family, so about 8 to 15 agent-hours with the Anthropic player); labelling is 24 sessions of up to 10 games, and grouping 8 short sessions. The plan sets were grouped in three rounds of 4 sessions as GROUPING.md changed: the first ran on its earlier wording, the second on the reviewer's text, which missed the 15% bar by one pair (14 of 91 undecided), and the third on that text with one more sentence and the fresh sets added.
