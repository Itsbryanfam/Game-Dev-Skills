"""Builder prompt assembly.

Delivery modes:
  inject     the arm's skill text is placed in the prompt, as if the skill had
             triggered. Measures the content. Default for single-skill tests.
  installed  the arm's skills are installed where the agent discovers skills
             and the prompt is the bare brief. Measures real use, including
             whether the skill triggers. Default for stack tests.
The none arm gets the bare brief in both modes.
"""


def guidance_block(skills) -> str:
    if not skills:
        return ""
    noun = "skill is" if len(skills) == 1 else "skills are"
    parts = [f"# Skills\n\nThe following {noun} loaded for the task below. Follow {'it' if len(skills) == 1 else 'them'}.\n"]
    for s in skills:
        parts.append(f"<skill>\n{s.delivered().strip()}\n</skill>\n")
    return "\n".join(parts) + "\n"


def task_text(brief, adapter) -> str:
    controls = "\n".join(f"- {c}" for c in brief.controls)
    return f"""# Task

Make the game described below.

{brief.text}

## Controls

{controls}

{adapter.hooks_text(brief)}
"""


def build_prompt(brief, adapter, arm, delivery="inject") -> str:
    head = guidance_block(arm.skills) if delivery == "inject" else ""
    return head + task_text(brief, adapter)
