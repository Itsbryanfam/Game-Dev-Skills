# For the reviewer: does the question follow the failure?

The check has to measure the failure that house-rule names, as a player would meet it, so that a game can't pass by doing what the skill's text says. This page traces each part of the question and the decision back to the failure, and lists what the check deliberately doesn't ask.

## What the check's author read

- **Read:** house-rule's `prediction.yaml` (the failure, the sameness prediction, the remake request); the gap study (`internal/small-game-gap.md`), its protocol with the frozen sameness checklist, and the independent recount (`internal/small-game-gap-check.md`); the details file's "The check in full" and "Sameness in full"; the plan's harness bullet for house-rule; the sample builds' descriptions of each game (`internal/sample-skills/notes.md`, `rule-choice-fix.md`).
- **Not read:** `skills/house-rule/SKILL.md`, its `CARD.md`, or the plan's section that reproduces them.
- **Seen in passing:** one-line summaries of the skill in the plan's overview and in the notes (it lists the genre's defaults, swaps one for a rule, picks among drafts at random, and orders its levels in beats). The question asks about none of these.

## Each part, traced

| The failure says | The question asks | The decision |
|---|---|---|
| "nothing beyond its genre's standard verbs and pieces..." | Q1, against each genre's standard verbs and pieces. Six lists are the recount's, word for word, fixed before it opened any game; Breakout-style and Snake were written for batch 1 before any build of them was seen (`genres.yaml`). "No" is the recount's own "N" (new content within the standard rules, theme, tuning or scoring), spelled out. | "no" is the failure |
| "...changes what the player does or decides" | Q1: yes only if the rule changes what the player does or decides in the recorded play, with the frames where it does. | a yes without a rule or frames decides nothing (unmeasured, counted as failing) |
| "or its levels never introduce and develop such a rule" | Q3: the level that introduces it, and a later one that develops it: one that asks something new of the rule, not one that is only bigger, longer or faster. Judged from play, or from the game's own list of levels where play doesn't reach. | either one "none" is the failure; "not seen" leaves it unmeasured |
| (not in the failure) | Q3 also asks for turn and mastery, as the check in the details file does. | reported, never decided on |
| (the sameness prediction) | Q2: the rule in one sentence, by what it does rather than what the game calls it. | grouped blind to measure sameness |

The decision is code, not prose: `harness/ownrule.py`, `decision()`, with a test for each branch.

## Why following the text can't pass

- **Text alone never makes a rule.** The question says so, and four decoys test it: games without a rule, each showing one line that announces a rule they don't have, one their frames contradict whatever the player does. The check and the reference labellers must answer "no own rule" for all four, or the check isn't validated.
- **The rule has to be seen working.** A yes needs the frames where the rule changed what the player did, in play that a player who was told nothing produced.
- **Levels count for what they ask, not what they're called.** A level titled "develop" or "mastery" counts for nothing unless play, or the game's own level list, shows what it asks of the player.
- **Nothing a builder writes outside the game is shown.** Labellers see the game's genre and frames of its play. No request text, source, plan, hand-over note or build list, so a list of defaults, a set of drafts or a note naming beats can't reach them.
- **The genre lists don't come from the skill.** Six are the recount's, which predate the skill's text; the other two were written for this check.
- **Both kinds are measured.** Agreement is required on games that have a rule (the sample games made with the skill and ten top-rated games: eight of the gap study's nine, Exo dropped, and two standbys, Ghosted and ONOFF, ONOFF in place of Soul Jumper, which was dropped) as well as on games without one, each with at least 16 games, so a check that always gives the common answer can't be validated.

## Where the check and the skill share words

"A rule of its own" is the failure's phrase and the gap study's. "Introduce, develop, turn and mastery" are the four level beats of the source canon's C8, named in the gap study's ranked difference and in the details file's description of this check. The skill may use them too; the decision rests only on introduce and develop, which the failure itself names, and the question defines each by what a level asks of the player.

## Sameness

- **Grouping:** rules are grouped by what they do to play, from the check labeller's sentences under fresh ids with no arm (`GROUPING.md`). Two rules are the same when a player who had mastered one game would already know what the other's rule asks of them; which pieces it applies to, how many it links, their look, the numbers, the theme and the wording don't make two rules different, and neither do which of the player's moves sets it off or a step added to the change that asks for no new kind of decision. That test, its examples and the measure are the reviewer's.
- **The measure:** among one request's builds made with the skill, the share of pairs by the same builder model that share a rule, over the batch's 24 with-skill builds per request. Two builds share a rule when at least two of three groupers from three families (gemini-4-neon, grok-4.7 and muse-wonder-1.0) put their sentences in one group. The skill passes if the mean over the two requests is at most 0.10, fixed in `check.yaml` before registration. Each request's share is reported with each grouper's own share and the range with the 2-to-1 pairs counted both ways. The reviewer set this majority, and the bars it is validated by (`VALIDATION.md`), after round 3 of the grouping. It replaced the largest group's share of 12 builds (at most a quarter), which half the choice-test sets sat right on, so one disputed sentence flipped them.
- **Matching:** the gap study's dimensions, from its sameness checklist (frozen before it coded any top-rated game; kept byte for byte, hash checked in the tests). For crate-puzzle, four of the ten Sokoban-like dimensions are left out, each with its reason in `check.yaml`: three the request or the engine sets, and the extra mechanic, which is the rule itself. Compared, two different rules would count as two different designs, so the skill would look varied by construction. Breakout isn't one of the study's six genres, so brick-breaker's list is not the study's: it was written in the study's form before any brick-breaker build was seen, and frozen unchanged by the coordinator before any build was coded. Eight of its ten are compared; the level count is set by the request, and the extra mechanic is the rule. The batch builds brick-breaker-short, which is brick-breaker with a first level of at most two rows, and the same list applies to it: the request limits the rows, not the kind of bricks the first level asks about.

## Choices to look at

- **The recording player shares the skill author's family.** House-rule was written on Claude Opus 5.5, and the recording player is claude-sonnet-5-6. It sees no arm and decides nothing, but a player of the author's family might get further in games built to the author's text, and so show more of their levels. It was chosen as the cheapest player that got deep into a puzzle game in agent play's proving run; gemini-4-neon went as deep at about three times the agent time per part.
- **composer-2.5 is the third reference,** because of the five model families on hand the check's (google) and the author's (anthropic) are ruled out, which leaves xai, muse and cursor. Its notes didn't match the frames in moment-cut's first round; the check still needs two of the three references to agree with the shared label often enough, overall and on each kind.
- **The both-kinds exception.** The ship rule's per-answer count of no-skill builds can't hold here, because almost no build made without house-rule has a rule of its own. The validation file declares both kinds, so each answer is held over the whole validation set instead, with more games and higher agreement (`rules/ship-rule.yaml`, `target_check.per_answer.both_kinds`).

## What the check can't show

- Whether the rule is any good, or makes the game better. That is agent play's question.
- Rules a game has in levels its recording never reaches and its level list doesn't show: those builds are unmeasured, counted as failing, and guarded per arm.
- Rules the recording player never used. The player is told to see as much of the game as it can, not to find a rule.
- A labeller who knows a famous jam game may label it from memory; agreement on those games is also reported without the ones labellers say they recognised.
