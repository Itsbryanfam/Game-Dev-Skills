# controls-v3: held, analysed as a pilot

**Not a verdict.** controls-v3 (registered 12:55:35 UTC by hash only, full record now in [`registry/controls-v3.json`](../../registry/controls-v3.json)) was held before play: its exclusion rule flagged 77 of 92 runs, against a 15% batch cap, and every flag was a false alarm on ordinary git use or prose. Ship rule v5 and the parser-based exclusion rule were written after that, so its registration is void. Its 92 builds were played, labelled and analysed as a pilot of the pipeline. Its results are reported next to its rerun, [controls-v4](../controls-v4/README.md), and never pooled with it.

| Check | Pairs | Pilot result |
|---|---|---|
| A/A, moment cut (none twin vs none) | 12 | 12/12 vs 12/12 fail, p = 1, pass |
| A/A, latency | 12 | 0/12 vs 0/12, p = 1, pass |
| Helpful vs none | 24 | 0/24 vs 24/24, p = 6.0e-8, pass |
| Helpful vs placebo | 24 | 0/24 vs 24/24, p = 6.0e-8, pass |
| Harmful vs none | 8 | 8/8 vs 0/8, p = 0.0039, pass |
| A/A family (15, Holm at 0.10) | 12 | nothing flagged |
| Builds a check can't measure | | moment cut 0/84, latency 0/44; one harmful build had no qualifying hit |

The same table comes out of the code frozen with the batch (`data/controls-frozen-code.json`) and of the ship rule v5 code (`controls.json`).

## What is here

The same files as [controls-v4](../controls-v4/README.md), plus the record of why the batch was held:

- `data/exclusion-checks-held.json`: the registered rule's findings that held the batch, with the tool-result audit's findings next to them.
- `data/exclusion-checks.json`: the current rule's findings on the same transcripts: none flagged.
- `data/audit-fixed.json` and `data/audit-void-rule.md`: the audit, fixed before any transcript was read, and the rule written beforehand for when it would void the batch. The rule's text is published as recorded, so its sha256 still matches.
- `data/labeller.json` and `data/labeller-exclusion.json`: the pilot labeller (gemini-4-neon) and its check under the new rule.
- `data/transcripts.json`: the sha256 and Project-store path of the 93 transcripts, which are not published.

## Recompute it

```bash
.venv/bin/python results/recompute.py results/controls-v3-pilot --exclusions
```

The registration is void, so it recomputes as a pilot. With `--exclusions` it applies the current exclusion rule to all 92 builders' transcripts and the labeller's, from the Project store or `--transcripts PATH`, and compares the findings with `data/exclusion-checks.json`; none is flagged.
