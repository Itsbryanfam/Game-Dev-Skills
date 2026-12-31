# Every batch

Ship rule v4 reports every batch, held and aborted ones included. Times are UTC.
Agent runs that only probed the platform or labelled frames are listed after the batches.

| Batch | Registered | First dispatch | Builds | Status | What it showed |
|---|---|---|---|---|---|
| pilot-baseline-v1 | not registered (pilot) | 11:12 | 2 no-skill | played | Briefs and telemetry hooks work end to end; failure base rates for planning. |
| harness-validation-v1 | 11:20:10 | 11:20:29 | 60 (5 arms × 2 briefs × 6) | done; void as a verdict under v4 | Reported under ship rule v3 in [harness-validation-v1/results.md](harness-validation-v1/results.md). The registration was amended after its first dispatch (target thresholds set after 3 plays, A/A tests and family chosen after seeing data), so under v4 it can't give a verdict. Under its registered A/A family (4 metrics, exact tests) feedback_motion differs (Holm p 0.081); helpful inconclusive (0/12 vs 3/12, p 0.125, after the telemetry fix); harmful 12/12 vs 0/12. The helpful check itself was later shown not to measure what players see. |
| juice-dose-v1 | 11:20:10 | 11:22 | 36 scripted fixtures | exploratory; void as a verdict under v4 | Not a control. |
| controls-v2 | 12:02:10 | 12:02:52 | 72 | withdrawn: all 72 finished and were discarded unseen | Builders were given store paths and could reach earlier prompts and arm records; the helpful check was then replaced after the independent review. Nothing was collected, played or analysed. |
| controls-v3 | 12:55:35 (hash only until done) | 12:55:41 | 92 (no replacements) | held: the exclusion rule misread ordinary git use and prose | The coded exclusion rule flagged 77 of 92 runs (84%, against the 15% batch cap), so the registered rule holds the batch. Every flag was a false alarm: 30 were builders' own hand-in pushes, where the shell redirection `2>&1` was read as a second branch, and the rest came from their answers to the follow-up, where sentences such as "git updated its own files under `.git` when I committed" were read as commands. Neither a reading of every flagged line nor a tool-result audit fixed before any transcript was read found a real breach, and no builder made an MCP call. The 92 builds serve as a pilot of the rest of the pipeline; its results are reported next to the rerun's and never pooled with it. |

## Other agent runs

| Run | Agents | Purpose | Outcome |
|---|---|---|---|
| Machine and workspace inventories | 5 throwaway agents | What a test agent can reach in each setup | Every agent has the Project store mounted and named in its reminders; no-repository agents can still read the repository with git; a repository checkout carries every branch; transcripts hide grep, glob, browser, web-search and edit arguments. See `harness/sealed.py`. |
| Skill location check | 1 | Where cloud agents load project skills from | `.cursor/skills`, `.claude/skills` and `.agents/skills` all load. |
| controls-v3 pilot labels | 1 labelling agent (gemini-4-neon, the check's registered labeller) | Label the held batch's 91 strips (one build had no qualifying event) as part of its pilot | Labels collected and both label branches deleted; it stood under the new exclusion rule. Results are reported next to the rerun's. |
| Check validation, rounds 1 and 2 | 3, then 4 labelling agents (gemini-4-neon, grok-4.7, composer-2.5, muse-wonder-1.0) | Blind labels on the first batch's 60 builds for the replacement helpful check | Sealed with controls-v3: the check, its question and the labels are published once that batch is in. Round 1's labellers disagreed too much to serve as a reference. |
