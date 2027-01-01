"""Builder prompt assembly.

Delivery modes:
  inject     the arm's skill text is placed in the prompt, as if the skill had
             triggered. Measures the content. Default for single-skill tests.
  branch     as inject, and the arm's files are also in the builder's checkout,
             on a start branch made for each attempt (harness/sealed.py), so
             every file the skill names exists where it says.
  installed  the arm's skills are installed where the agent discovers skills
             and the prompt is the bare brief. Measures real use, including
             whether the skill triggers. Default for stack tests.
The none arm gets the bare brief in every mode.
"""

# The same words for every arm that carries files: a checkout holds one arm's
# folder under .cursor/skills/, so "its folder" names no skill.
IN_CHECKOUT = ("Its files are also in the checkout, in its folder under `.cursor/skills/`, and the paths it names "
               "are relative to that folder.")


def guidance_block(skills, in_checkout=False) -> str:
    if not skills:
        return ""
    noun = "skill is" if len(skills) == 1 else "skills are"
    head = f"# Skills\n\nThe following {noun} loaded for the task below. Follow {'it' if len(skills) == 1 else 'them'}."
    if in_checkout:
        if len(skills) != 1:
            raise ValueError("delivery: branch carries one skill per arm")
        head += " " + IN_CHECKOUT
    parts = [head + "\n"]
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
    head = guidance_block(arm.skills, in_checkout=delivery == "branch") if delivery in ("inject", "branch") else ""
    return head + task_text(brief, adapter)
