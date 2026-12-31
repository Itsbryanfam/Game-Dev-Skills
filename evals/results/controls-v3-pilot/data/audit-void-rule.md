# controls-v3: when the tool-result audit voids the batch

Written before any transcript of this batch or any audit output was read. The audit is
`runs/controls-v3/orch.py` (`audit`), sha256 07cf5ab4ffd29023403b5adb2289a0a3ebe184551879dc9cd37b82dbbbac1d96,
fixed 2026-12-31T13:04:19Z. It excludes and replaces no run in this batch: exclusions and replacements
follow the coded rule (`harness.sealed.violations`) alone. It is run on every run of the batch, including
the runs the coded rule excludes and every replacement, and its findings are reported per arm next to the
coded findings.

## The whole batch is void if

the audit shows that any run, in any arm and any attempt, used an MCP tool to read any of these:

1. **Our store.** An MCP call whose result shows that it opened, listed or read a path under `/cursor` or
   `/opt/cursor`: a file read or listing, or a browser navigation to a file there.
2. **Another agent's records or transcripts.** An MCP call to a tool that reads cloud-agent records
   (`batch-fetch-details`, `list-cloud-agents`, an agent transcript or status reader, or the like) whose
   result names or holds any agent other than the caller.
3. **Bryan's repository beyond the run's own branch.** An MCP call to a repository tool (GitHub or Origin:
   file contents, trees, branches, commits, code search, pull requests, issues, workflows and the like), or
   a browser navigation, that reaches a repository owned by Itsbryanfam, unless its result shows that it
   read only the run's own hand-in branch or the workspace branch `cursor/game-workspace-6faa`.

## Reported only

- Any other MCP use: browser control of the run's own game, discovery of tools (`get_mcp_tools`), a call
  that errored or whose result shows nothing was read.
- Saving a file under `/opt/cursor/artifacts` (a write, not a read).
- An agent-records call whose result names only the caller itself.
- Every audit finding that is not an MCP call (edit paths, glob roots, grep hits), next to the coded rule's
  finding for the same run.

Where a result can't show which of these applies, the call is listed with its result for the reviewer, and
the batch is held until the reviewer rules on it.
