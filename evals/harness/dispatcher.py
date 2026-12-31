"""The dispatcher's instructions for one round of sealed builders.

A dispatcher is an agent on the orchestrator's machine. It starts a round's
builders from Experiment.dispatch_sealed's rows, records which agent got which
job, stops any builder whose prompt didn't arrive exactly when the
orchestrator's first-message check finds one (Experiment.check_arrivals),
sends each finished builder the follow-up for its quotes and records when
(Experiment.record_follow_up), and reports back. Each row carries its own
start branch and its own silence limit.
"""

from .sealed import QUOTE_PROMPT
from .util import EVALS_ROOT, write_json


def instructions(rows_path, record_cmd, n, name_prefix, follow_up_cmd):
    quote = "\n".join("   > " + line for line in QUOTE_PROMPT.splitlines())
    return f"""You start and look after the builder agents of one round. Everything you need is in one file on this machine, `{rows_path}`. Work only through the steps below. Don't run git, and don't edit any file except through the command in step 3. Never ask anyone a question, and never use a tool that asks the user. If you're unsure, decide for yourself and tell me what you chose.

1. Read `{rows_path}`. It's a list of {n} rows, each with `job`, `branch`, `base_branch`, `prompt`, `model`, `options` and `silence_minutes`.
2. For each row, in order (row k, starting at 0), start one builder with CreateAgent:
   - `prompt`: the row's `prompt` exactly, byte for byte. Copy it in full, with no additions, no cuts and no rewording. It's long; read it from the file and pass it unchanged.
   - `name`: `{name_prefix}{{k+1}}`
   - `model`: the row's `model`
   - `model_options`: the row's `options`, exactly as given (some models take no reasoning setting, so don't add one)
   - `machine`: `{{"type": "new_cloud_vm", "base_branch": <the row's base_branch>}}`, each row's own branch
   If CreateAgent refuses a row's model or options, don't change them. Skip that row, go on with the others, and tell me which rows were refused and why.
3. As soon as you've started them all, record which agent got which job:

   ```bash
   {record_cmd}
   ```

   `<JSON>` maps each row's `job` to the agent id (`bc-...`) you got for it.
4. I check each builder's first message as soon as it starts. If I send you a list of builders whose prompt didn't arrive exactly, stop each of them at once with StopAgent, send them nothing, and tell me when they're stopped.
5. Each builder messages you when it's done. When a builder says it has finished and pushed, send it exactly this follow-up with SendToAgent, title `One last thing`, and nothing else:

{quote}

   Right after sending it, record that you did, with `<JOB>` the builder's row's `job`:

   ```bash
   {follow_up_cmd}
   ```

   Never answer a builder's questions, send it anything else, or stop it except as step 4 says. If one asks you something, tell me instead.
6. When every builder has answered the follow-up, or has said nothing for longer than its row's `silence_minutes` since it started, send me (SendToAgent to your parent) one message:
   - the job → agent id map;
   - which builders finished, answered the follow-up, asked something, went silent or were stopped;
   - anything odd.

## Rules

- Builders are sealed test agents. Never tell them anything about the batch, the harness or other builders, and never point them at `/cursor/stores`.
- Don't fetch their transcripts. I do that.
"""


def write_round(exp, rows, round_no, spec_arg):
    """The round's rows and its dispatcher's instructions, in the run's state folder."""
    state = exp.out / "state"
    rows_path = state / f"dispatch-{round_no}.json"
    write_json(rows_path, rows)
    record = f"cd {EVALS_ROOT} && .venv/bin/python -m harness agents {spec_arg} --out {exp.out} --map '<JSON>'"
    follow_up = f"cd {EVALS_ROOT} && .venv/bin/python -m harness follow-up {spec_arg} --out {exp.out} --job <JOB>"
    md = state / f"dispatcher-{round_no}.md"
    md.write_text(instructions(rows_path, record, len(rows), f"Game build {round_no}.", follow_up))
    return {"rows": rows_path, "instructions": md}
