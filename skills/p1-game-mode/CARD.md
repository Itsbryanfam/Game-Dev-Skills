# p1-game-mode

**What it does.** The entry point to p1stack. A one-line rule that is always on in a game project tells the agent to read it first, and you can also start it by name. It picks only the skills that fit the game, has the agent play the game before hand-over, and makes sure the project says how to run it. It holds no design advice of its own.

**What the player gets.** Nothing directly. It matters through the skills it loads, and through a game that comes with instructions for running it.

**Why it exists.** Skills picked from their descriptions can fail to load. In one public test of pstack's routing, on a small setup of two skills, matching on descriptions picked the pack's own skill 0 of 30 times, while an explicit router picked it 30 of 30 (https://thinhdanggroup.github.io/pstack-skill-router/). pstack's own router is started by hand. And in our baseline, 9 of the 10 games that needed run instructions had them only in the builder's chat reply.

**Use it for** making or finishing a game, or changing how one plays or looks, in any engine or language.

**Not for** work next to a game that doesn't change how it plays or looks: store-page copy, engine questions, CI setup, asset conversion.

**Evidence.** Untested: no verdict yet. It targets no failure in a game, so it gets no content verdict of its own. The trigger test decides it, run twice, once with the always-on line and once with its description alone. It must fire on at least 80% of game requests, at most 15% of near misses and at most 5% of unrelated requests, in two agent harnesses and two model tiers, and load each skill where that skill's situation applies. The stack test then shows whether the skills it loads still help together.

**Sources.** Not a claim about games. Its shape follows how pstack routes its skills: manual-only skills, one owner for each rule, and a router that names each skill.

**Credit.** pstack, whose router names each skill's file.

**What this can't show.** Whether any game is better. That shows only through the skills it loads.

**Cost of its verdict.** The trigger test: 30 prompts in each of two setups, in two agent harnesses and two model tiers, plus its share of the stack test.
