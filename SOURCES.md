# Sources

The skills in this repository cite accepted sources by ID, such as C26.1. This file lists every source the current skills cite, with the claims they rely on, what kind of evidence stands behind each, and where each stops. IDs never change; a removed claim is marked withdrawn rather than renumbered. Only cited claims are listed, so some numbers are skipped.

A source was accepted only if its author did the work (shipped the game, ran the study or wrote the platform rule), it makes at least one claim an agent can act on and a built game could fail, it says where it stops, and we read it ourselves, quoting through to the end of any qualifier. Behavior that is only visible in code supports no claim.

Evidence labels: **Controlled** (a randomized or within-subject experiment with players), **Systematic** (coded analysis across many games), **Descriptive** (coded analysis of a handful of games), **Derivation** (math anyone can recheck), **Practitioner agreement** (two or more independent people who shipped games make the same claim), **One expert** (one shipped practitioner's account), **Case study** (a technique shown on one game), **Platform rule** (a requirement or recommendation a platform holder publishes, including engines and input libraries for the code they run), **Agent study** (a comparison of AI-agent methods over many tasks; "preprint" when not yet peer reviewed).

## C7. Tutorials and onboarding

Cited by: house-rule, which is held back from the first batch.

- **Sources:**
  - Erik Andersen, Eleanor O'Rourke, Yun-En Liu, Richard Snider, Jeff Lowdermilk, David Truong, Seth Cooper, Zoran Popović. 2012. "The Impact of Tutorials on Games of Varying Complexity." CHI 2012. https://grail.cs.washington.edu/projects/game-abtesting/chi2012/chi2012.pdf
  - Celia Hodent (former director of UX at Epic Games, Fortnite). 2016. "The Gamer's Brain, Part 2: UX of Onboarding and Player Engagement." GDC 2016; written version by the author: https://celiahodent.com/gamers-brain-ux-onboarding/

- **Evidence:** Controlled (Andersen: over 45,000 players randomly assigned to eight tutorial designs in three games), plus one expert (Hodent, citing Fortnite alpha analytics that are not published).
- **Claims cited:**
  - C7.4 Don't punish players while they are still learning a mechanic, unless punishment is the game's main pillar; punish later, once they know it. Teach each mechanic when players can use it ("learning by doing"). Hodent reports that in Fortnite's alpha, players who died or struggled during onboarding were less likely to keep playing, and that hardcore players may complain about an easy start but "will more likely keep playing".
- **Where it stops:** Andersen used two browser puzzle games on Kongregate and one downloadable science game (Foldit), anonymous players, and behavior only (no enjoyment measure). Complexity was not varied within a game, and the authors offer a second explanation, that Foldit players are more patient because a download is a higher barrier, so "only for complex mechanics" is an inference. Hodent writes about the first hour of free-to-play games and shows no data.

## C8. One mechanic per level, in four beats

Cited by: house-rule, which is held back from the first batch.

- **Sources:**
  - Koichi Hayashida (director, Super Mario 3D Land), interviewed by Christian Nutt. 2012. "The Structure of Fun: Learning from Super Mario 3D Land's Director." Gamasutra. https://www.gamedeveloper.com/design/the-structure-of-fun-learning-from-i-super-mario-3d-land-i-s-director
  - Conor Linehan, George Bellord, Ben Kirman, Zachary H. Morford, Bryan Roche. 2014. "Learning Curves: Analysing Pace and Challenge in Four Successful Puzzle Games." CHI PLAY 2014. https://ben.kirman.org/papers/Linehan2014LearningCurves.pdf

- **Evidence:** One expert plus a descriptive analysis of four games, coded from Let's Play videos, that finds the "introduce alone, then build complexity" part of the structure; its four-step pattern has no twist beat.
- **Claims cited:**
  - C8.1 Build each level around one clear concept carried all the way through: learn it, use it in a harder setting, meet a twist that makes you rethink it, then show mastery (Hayashida, after the four-panel kishōtenketsu structure).
  - C8.2 In Portal, Portal 2 co-op, Braid and Lemmings, each main skill is introduced on its own in a puzzle that needs little more than that skill, then practiced and combined with earlier skills, with complexity rising until the next new skill arrives (Linehan).
- **Where it stops:** Hayashida describes Nintendo's Mario practice in an interview; Linehan coded four puzzle games from play videos and measured structure, not player outcomes. Together they show what successful games do, not proof that it causes success.

## C9. Difficulty

Cited by: house-rule, which is held back from the first batch.

- **Sources:**
  - Derek Lomas, Kishan Patel, Jodi L. Forlizzi, Kenneth R. Koedinger. 2013. "Optimizing Challenge in an Educational Game Using Large-Scale Design Experiments." CHI 2013. https://pact.cs.cmu.edu/pubs/Lomas,%20Forlizzi%20&%20Koedinger%202013.pdf
  - J. Derek Lomas, Ken Koedinger, Nirmal Patel, Sharan Shodhan, Nikhil Poonwala, Jodi L. Forlizzi. 2017. "Is Difficulty Overrated? The Effects of Choice, Novelty and Suspense on Intrinsic Motivation in Educational Games." CHI 2017. https://doi.org/10.1145/3025453.3025638 (read in ACM's own PDF: https://dl.acm.org/doi/pdf/10.1145/3025453.3025638)
  - Jan D. Smeddinck, Regan L. Mandryk, Max V. Birk, Kathrin M. Gerling, Dietrich Barsilowski, Rainer Malaka. 2016. "How to Present Game Difficulty Choices? Exploring the Impact on Player Experience." CHI 2016, 5595-5607. https://doi.org/10.1145/2858036.2858574 (open copy: https://eprints.lincoln.ac.uk/id/eprint/20088/1/paper2754.pdf)

- **Evidence:** Controlled. Lomas: over 100,000 play sessions across five randomized experiments. Smeddinck: two small studies (40 and 18 players).
- **Claims cited:**
  - C9.3 Moderate novelty (how often the task changes) maximizes play; too little or too much reduces it.
- **Where it stops:** Lomas used one educational math game played mostly by students in grades 4 to 8 at school, with engagement measured as voluntary play (items attempted, and in 2013 also time played) rather than enjoyment. The authors note the optimum may sit above the success rates they tested (over 90 percent), and that in the novelty experiment the most frequent change was also the hardest, so novelty and difficulty are confounded; they add that novelty "may be particularly beneficial for simple games". Smeddinck's samples are small.

## C15. Usability failures

Cited by: pause-when-away.

- **Source:** David Pinelle, Nelson Wong, Tadeusz Stach. 2008. "Heuristic Evaluation for Games: Usability Principles for Video Game Design." CHI 2008. https://doi.org/10.1145/1357054.1357282

- **Evidence:** Systematic. 285 usability problems coded from 108 GameSpot reviews (18 per genre, six genres).
- **Claims cited:**
  - C15.1 The most frequent problems, in order: unpredictable or inconsistent response to input (42), inadequate training and help (36), actions hard to control (31), responses not timely (29), missing game-status information (28), camera view mismatched to the action (23), AI problems (22), clumsy input scheme (21), overly complex command sequences (20), hard-to-read visuals (16), too little customization (11), unskippable non-playable content (6).
- **Where it stops:** PC games reviewed from 2001 on, scored 8.0 or lower (the pilot found no problems in top-rated games); critic reviews, not player tests; technical bugs and fun excluded.

## C18. Game loop and frame-rate independence

Cited by: playtest.

- **Sources:**
  - Glenn Fiedler (credits include lead network programmer on God of War: Ascension and engineering on Titanfall). 2004. "Fix Your Timestep!" https://gafferongames.com/post/fix_your_timestep/
  - Rory Driscoll. 2016. "Frame Rate Independent Damping Using Lerp." https://www.rorydriscoll.com/2016/03/07/frame-rate-independent-damping-using-lerp/
  - Readable restatement, not independent: Robert Nystrom. 2014. *Game Programming Patterns*, "Game Loop" chapter. https://gameprogrammingpatterns.com/game-loop.html. Nystrom calls Fiedler's article "the classic article on game loops ... This chapter wouldn't be the same without it."

- **Evidence:** One expert (Fiedler) plus a derivation (Driscoll; his credentials were not checked, but the math is checkable).
- **Claims cited:**
  - C18.1 Advance the simulation in fixed steps drawn from an accumulator of real elapsed time; render as often as possible and interpolate between the last two simulation states by the leftover fraction.
  - C18.2 Variable time steps make physics non-deterministic and unstable; fixed steps make runs reproducible from the same inputs, which replays and lockstep networking need.
- **Where it stops:** the sources promise reproducibility from one run to the next with the same inputs; we found no claim that results match across different machines or builds, so the harness should test that separately.

## C21. State machines and input commands

Cited by: pause-when-away, playtest.

- **Source:** Robert Nystrom (eight years at EA Tiburon from 2001; one of two programmers on Henry Hatsworth in the Puzzling Adventure). 2014. *Game Programming Patterns*, "State" and "Command" chapters. https://gameprogrammingpatterns.com/state.html and https://gameprogrammingpatterns.com/command.html

- **Evidence:** One expert. The patterns come from general software design; the game uses are his own.
- **Claims cited:**
  - C21.1 Replace interacting boolean flags (`isJumping`, `isDucking`, ...) with an explicit state machine so invalid combinations cannot exist; add hierarchical states or a state stack when needed.
  - C21.2 Route input through command objects. The same commands can then be remapped, issued by AI to any actor, recorded and replayed, sent over a network, or undone.
- **Where it stops:** patterns, not measured outcomes. Nystrom himself says state machines hit their limits for complex AI, where behavior trees and planners fit better.

## C22. Fix-as-you-go playtesting (RITE)

Cited by: playtest.

- **Source:** Michael C. Medlock, Dennis Wixon, Mark Terrano, Ramon L. Romero, Bill Fulton (Microsoft Game Studios; Ensemble Studios). "Using the RITE Method to Improve Products: A Definition and a Case Study." Commonly cited as Usability Professionals' Association conference, 2002; the document itself has no venue line. Read in Microsoft's original Word document from download.microsoft.com, as archived on March 3, 2016: http://web.archive.org/web/20160303191730/http://download.microsoft.com/download/5/c/c/5cc406a0-0f87-4b94-bf80-dbc707db4fe1/mgsut_MWTRF02.doc.doc

- **Evidence:** Case study by the method's authors (Age of Empires II tutorial, 16 participants, no control group).
- **Claims cited:**
  - C22.1 After each tester, sort problems into four kinds: obvious cause and quick fix (fix before the next tester), obvious cause but slow fix (start now and test when ready), unclear cause (gather more data), and possibly caused by the test itself, such as the script or the moderator (gather more data).
  - C22.2 Agree before testing on the tasks every player must be able to do; that sets how serious each problem is.
  - C22.3 Verify every fix with later testers. In the case study, 30 of 31 problems found received a fix, and 6 of the 36 fixes needed re-fixing, which is why every fix is re-checked.
- **Where it stops:** one tutorial, the method's own authors, an experienced evaluator required.

## C24. Losing focus: pause, let go of held input, wait for the player

Cited by: pause-when-away.

- **Sources:**
  - Meta. "VRC.Quest.Functional.2" (page dated January 17, 2025; its revision list adds September 5, 2025) and "VRC.Quest.Input.4" (updated September 26, 2025), Meta Horizon Store requirements. https://developers.meta.com/vr/resources/vrc-quest-functional-2/ and https://developers.meta.com/vr/resources/vrc-quest-input-4/. Context: "Application lifecycle handling" (Unity, updated October 7, 2026), https://developers.meta.com/vr/documentation/unity/unity-lifecycle/
  - Apple. UIKit, `sceneWillResignActive(_:)`, https://developer.apple.com/documentation/uikit/uiscenedelegate/scenewillresignactive(_:); "Preparing your UI to run in the foreground", https://developer.apple.com/documentation/uikit/preparing-your-ui-to-run-in-the-foreground; Human Interface Guidelines, "Multitasking", https://developer.apple.com/design/human-interface-guidelines/multitasking; the retired *iOS App Programming Guide*, "App States and Multitasking" (Wayback copy of July 3, 2014), https://web.archive.org/web/20140703182008/developer.apple.com/library/ios/documentation/iPhone/Conceptual/iPhoneOSProgrammingGuide/ManagingYourApplicationsFlow/ManagingYourApplicationsFlow.html; the archived *Game Controller Programming Guide*, "Incorporating Controllers into Your Game" (2016), https://developer.apple.com/library/archive/documentation/ServicesDiscovery/Conceptual/GameControllerPG/IncorporatingControllersintoYourDesign/IncorporatingControllersintoYourDesign.html
  - Microsoft. "XBOX Game Energy Efficiency Essentials" (December 7, 2026), https://docs.xbox.com/build/game-principles/sustainability/energy-efficiency-essentials (earlier copy: https://learn.microsoft.com/en-us/xbox/sustainability/xbox-game-energy-efficiency-essentials)
  - Google. "PC compatibility and optimization for Google Play Games on PC" (December 18, 2026), https://developer.android.com/games/playgames/pc-compatibility; "Tier 3 — Large screen ready" (December 2, 2026), https://developer.android.com/games/large-screen/tier-3; "Support large screen resizability" (December 11, 2026), https://developer.android.com/games/develop/multiplatform/support-large-screen-resizability
  - Valve. Steamworks documentation, "Steam Overlay", https://partner.steamgames.com/doc/features/overlay
  - Engines and input libraries: SDL, `src/events/SDL_keyboard.c` (SDL2 2.32.10 and SDL3), https://github.com/libsdl-org/SDL; GLFW 3.5.1 input reference, `glfwSetKeyCallback`, https://www.glfw.org/docs/latest/group__input.html; Godot pull request #28061, "[Input] Release keys/actions pressed if window loses focus" (merged April 29, 2019), https://github.com/godotengine/godot/pull/28061, and the current X11 display server, https://github.com/godotengine/godot/blob/master/platform/linuxbsd/x11/display_server_x11.cpp; Unity Input System 7.1, "Device background and focus changes", https://docs.unity3d.com/Packages/com.unity.inputsystem@7.1/manual/device-background-focus-changes.html, and `InputSettings.BackgroundBehavior`, https://docs.unity.com/en-us/com.unity.inputsystem/7.1.0/script-reference/unityengine/inputsystem/inputsettings/backgroundbehavior; Unity, `Application.runInBackground`, https://docs.unity3d.com/6000.2/Documentation/ScriptReference/Application-runInBackground.html, and `MonoBehaviour.OnApplicationPause`, https://docs.unity3d.com/ScriptReference/MonoBehaviour.OnApplicationPause.html; Phaser, `src/input/keyboard/KeyboardPlugin.js` and the 4.3.0 changelog (December 10, 2026), https://github.com/phaserjs/phaser, and the Phaser guide, "Game", https://phaser.io/oss/docs/phaser/concepts/game

- **Evidence:** Platform rule. Meta (a store requirement) and Apple (guidance) state the pause rule; Microsoft suggests it in an energy checklist; Valve's overlay event and Google's pause-event advice permit or imply it; Unity pauses by default. Five engines or input libraries release held keys on focus loss in their own code, and say so in comments, documentation or changelogs; no platform holder requires games to release held keys, though Meta requires ignoring input while unfocused. C24.3 rests on retired and archived Apple guides and a Microsoft suggestion; Apple's current guide only implies it. None reports player data; the agreement is the evidence.
- **Claims cited:**
  - C24.1 When a single-player game loses focus or the system interrupts it, pause everything the player has to react to, because the player can no longer act. Meta requires it of immersive apps: "Single player apps must pause when the Horizon OS requests the app to pause." Apple: "Games should use this method to pause the game." Microsoft notes that a game in this state "cannot receive user input" and recommends pausing gameplay, as an energy saving. Valve's overlay event exists so "the game can use this to pause or resume single player games". Google recommends handling the pause event on PC because "your game is visible when a player activates the emulator overlay". Unity pauses an application in the background unless the developer turns on "Run In Background".
  - C24.2 On focus loss, treat every held key and button as released and ignore input until focus returns: the release happens in another window, so the game never hears it. SDL: "We won't get anymore keyboard messages, so reset keyboard state". GLFW: "When a window loses input focus, it will generate synthetic key release events for all pressed keys". Godot has done the same since 2019. Unity's Input System resets devices on focus loss by default and says of the alternative: "if a key is held when the application loses focus and released while unfocused, the Input System still reports that key as pressed when the focus returns". Phaser resets its keys on blur, and its 4.3.0 release fixed a case in which "a key held down as the player switched tabs stayed down". Meta requires immersive apps to "ignore all hand or controller input" while unfocused.
  - C24.3 When the player comes back, show that the game is paused and how to resume, rather than resuming because focus returned. Apple's current UIKit guide lists "Display controls to resume a paused game" among the things to do when an app becomes active. Its retired 2014 guide said "games should not resume automatically; they should remain paused until the user chooses to resume them", and its archived 2016 controller guide said that after a return to the foreground "gameplay remains paused until the player chooses to resume it", with "onscreen information that indicates that the game is paused and what the player must do to resume gameplay". Microsoft's energy checklist suggests the same ("Remain paused until the player resumes"), in a section headed "Coming soon / opportunities to validate". Meta accepts resuming when input focus returns, Valve's overlay event exists so "the game can use this to pause or resume single player games", and Phaser and Unity resume on their own by default (conflict 6).
- **Where it stops:** multiplayer sessions keep running for everyone else (Meta exempts multiplayer apps; Android requires online games to keep their connection; Apple's controller guide says to "pause what you can and let the rest continue to run" while ignoring the controller in gameplay). Non-interactive elements such as ambient sound may continue (Meta). Platforms differ on whether losing input focus alone must pause: Meta leaves it to the developer ("single-player action games may wish to pause entirely on losing input focus"), Android accepts pausing or continuing without freezing, and Phaser's default pauses only when the page is hidden, not on blur. Unity turns "Run In Background" on automatically in development builds, which can hide the problem while testing. Godot on X11 waits 250 ms before it treats focus as lost.

## C26. Danger stops repeated moves (turn-based games)

Cited by: fresh-press, which is held back from the first batch.

- **Sources:**
  - Angband (the Angband team, 4.2 series). *The Angband Manual*, "Option Descriptions", https://angband.readthedocs.io/en/latest/option.html; code comments in `disturb()` (`src/player-util.c`) and `update_mon()` (`src/mon-util.c`), https://github.com/angband/angband
  - Dungeon Crawl Stone Soup (the DCSS development team). *Crawl manual*, https://github.com/crawl/crawl/blob/master/crawl-ref/docs/crawl_manual.rst
  - NetHack 3.6 (the NetHack DevTeam). Code comments in `monster_nearby()` (`src/hack.c`) and `dochugw()` (`src/monmove.c`), https://github.com/NetHack/NetHack/tree/NetHack-3.6/src, and the *Guidebook* (`doc/Guidebook.txt`) on running.

- **Evidence:** Practitioner agreement: three shipped roguelikes, separate codebases from one genre tradition, each stating the rule in its manual or code comments. No player data.
- **Claims cited:**
  - C26.1 In turn-based games, running, resting and repeated commands stop when a hostile comes into view. Angband defines "disturb" as "cancel any running, resting, or repeated commands" and offers to disturb "whenever any monster becomes viewable for the first time"; the comments in its `disturb()` add that it cancels queued commands and flushes waiting input. Crawl walks you "until ... a hostile monster is visible on the screen", and "Resting stops if a monster appears". NetHack's comments say the hero's current multi-turn activity stops when the hero notices a threatening hostile: one newly in view within 9 squares ("check whether hero notices monster and stops current activity", in `dochugw()`) or an adjacent one that can attack ("react only to monsters that might hit us", in `monster_nearby()`, which `dochugw()` calls "a similar check").
- **Where it stops:** turn-based, grid-based games; all three are traditional roguelikes, and no source covers other turn-based games. Held keys are not covered: no source states that a held key should stop when danger appears. In real-time games a held direction is continuous control and should keep working. The triggers differ: Angband and Crawl react to anything coming into view, NetHack's comments to a threatening hostile newly in view within 9 squares or adjacent. Angband and Crawl let players turn some interruptions off. Three details are visible only in code and are not part of the claim: Angband's option is on in its default settings; NetHack's interruptible activities are things like eating, digging or picking a lock, not a counted search; and NetHack stops a run when any monster other than a pet stands next to you (its Guidebook says only that a run goes "until something interesting is found"). Crawl's manual calls running "functionally equivalent to just pressing the direction key several times", which describes what a run does, not held keys.

## C27. End screens: wait a moment, then take only a new press

Cited by: fresh-press, which is held back from the first batch.

- **Sources:**
  - id Software. *Quake* QuakeC source, v1.01 (`client.qc`: `PlayerDeathThink`, `IntermissionThink`, `execute_changelevel`; `player.qc`), https://github.com/id-Software/Quake-Tools/tree/master/qcc/v101qc; *Doom* (linuxdoom-1.10: `p_user.c`, `g_game.c`, `wi_stuff.c`), https://github.com/id-Software/DOOM; *Quake III Arena* (`code/game/g_active.c`, `g_combat.c`), https://github.com/id-Software/Quake-III-Arena
  - Chromium. `ui/views/input_protection/default_input_protection_policy.cc`, and its 2018 predecessor in `ui/views/input_event_activation_protector.cc`, https://github.com/chromium/chromium/tree/main/ui/views
  - Mozilla Firefox. `security.dialog_enable_delay` in `modules/libpref/init/all.js`, https://searchfox.org/mozilla-central/source/modules/libpref/init/all.js, with its purpose stated in Bugzilla 1852949, https://bugzilla.mozilla.org/show_bug.cgi?id=1852949

- **Evidence:** One studio's code comments (id Software), which are not consistent across its own games (only Quake's death respawn has both the wait and the new press), plus analogous protection that two browsers build into their own dialogs and state in their code comments: Chromium has both parts, Firefox only the wait, against tricked clicks. Neither browser states this as a rule for web content or games. No player data.
- **Claims cited:**
  - C27.1 When a death, results or end screen appears, ignore input for a short, fixed time. Quake: "enforce a wait time before allowing changelevel" (2 s in single player, 5 s in deathmatch), and its death code will "allow respawn after a certain time". Quake III: "don't allow respawn until the death anim is done" (1.7 s). Chromium treats a click within the system's double-click interval after a dialog appears as unintended; Firefox keeps the buttons of security dialogs disabled for 1 s.
  - C27.2 After that, leave only on a new press, never on a key held or repeating from play. Quake's death code waits "for all buttons released", then "for any button down". After a respawn, Doom treats fire and use as already held: "don't do anything immediately". Chromium: "Block key repeat events, as they may be a continuation of key presses that started before the protection period began." Chromium also ignores a click that comes within the double-click interval of the one before it ("Unintended if the user has been interacting with short intervals"), so mashing gets through only after a pause.
- **Where it stops:** id's own games disagree (conflict 7): Doom's death screen respawns while Use is held, with no wait, and Quake III respawns on a held Attack once its 1.7 s pass. The delays run from the system double-click interval (Chromium) to 2 s (Quake single player); no source measured how long players need. Firefox's delay protects against pages that trick users into clicking, not against their own held keys, and Chromium lets the code calling it exempt key events. No source says an end screen should use its own key rather than a gameplay key.

## C28. Checking a build before hand-over

Cited by: playtest.

- **Sources:**
  - Pengfei Zhou, Yixing Ma, Weidong Tang, Hexin Wang, et al. 2026. "AAAWorld: How Far Are We From Generating AAA Games With a Single Prompt?" arXiv:2611.38800, preprint (v1 November 28, 2026; v2, used here, December 15, 2026, PST). https://arxiv.org/abs/2611.38800
  - Chaobo Jia, Ruipeng Wan, Ting Sun, Weihao Tan, Borui Wan, Yuxuan Tong, Guangming Sheng and Hong Xu. 2026. "GameGen-Verifier: Parallel Keypoint-Based Verification for LLM-Generated Games via Runtime State Injection." arXiv:2605.07442, preprint (May 8, 2026). https://arxiv.org/abs/2605.07442
  - Wayne Chi, Yixiong Fang, Arnav Yayavaram, Siddharth Yayavaram, Seth Karten, Qiuhong Anna Wei, Runkun Chen, Alexander Wang, Valerie Chen, Ameet Talwalkar and Chris Donahue. 2026. "GameDevBench: Evaluating Agentic Capabilities Through Game Development." ICML 2026, PMLR 306. https://proceedings.mlr.press/v306/chi26a.html
  - The platform test steps for focus loss and window layout (Meta VRC.Quest.Functional.2 and Input.4; Android Tier 3; Valve's Deck review).

- **Evidence:** Agent studies: two preprints (AAAWorld, GameGen-Verifier) and one peer-reviewed benchmark (GameDevBench). C28.5 is a platform rule.
- **Claims cited:**
  - C28.1 Automated checks catch broken builds but do not show that a game is good. In AAAWorld, an agent driving a browser checked six gates (page reachable, runtime started, canvas visible, not blank, play reachable, no blocking error) and scored a 41-item functional checklist on 979 builds. The authors say the gates "filter broken builds" (31 of 1,010 builds failed them and were scored zero without being played, so the gates were not checked against people). Across the 979 builds that passed, checklist totals correlated with the average of 11,794 human play ratings at only ρ = 0.174, at 0.025 among the 715 builds scoring 80 or more, and slightly negatively above 90; every interval above 80 includes zero.
  - C28.2 Don't revise a game to raise your own checklist score. In AAAWorld's revision study (15 tasks, one model, two agent harnesses, four rounds), revising from the checklist report raised the checklist score (+3.49 and +4.45 points) while human ratings fell (−3.72 and −2.97; no significance test is reported for the fall). Revising from aggregated player scores and comments raised ratings (+5.19 and +4.93) and beat checklist-driven revision at the fourth round by 8.92 and 7.89 points (Holm-adjusted p ≈ 0.0015). But 159 of the 420 fourth-round ratings in that arm came from players who had given the feedback: leaving them out narrowed the margin to 3.67 and 5.01 points (no test reported), and after adjusting for each rater's leniency it was 7.33 points (Holm-adjusted p < 0.001) and 3.95 points (p = 0.131). A fixed sequence of prompts that included a browser playtest step left ratings flat (−0.25 on average).
  - C28.3 Check each requirement as a small, bounded scenario rather than by free play. In GameGen-Verifier, an agent told to play each of 100 generated web games (all from one generator) and verify it against its specification often stopped "after checking only a small, easy subset"; a version pushed to cover every item agreed with the majority of three expert players on at most 58.8 percent of items, with items it left unverified counted as misses. Splitting the specification into short checks (inject the state, run a short interaction, compare the outcome using screenshots and exposed state) agreed on 86.6 to 92.2 percent of items across three agents, five runs each, and ran up to 16.6 times faster than the coverage-pushed agent. Most items passed, though: from the Codex and Opus rows of the paper's Table 1, about 81 percent were human-PASS, so marking everything PASS would score about 81 percent, and the short checks caught only about half to six in ten of the items the experts failed. Items no check covers count as PASS.
  - C28.4 Look at the running game, not just the code. In GameDevBench (333 Godot tasks scored by unit tests), giving agents editor screenshots and gameplay video raised success for 8 of 11 model and harness pairs, by 1.5 to 6 points and by 10.9 for GPT-5.4 (41.1 to 52.0 percent). Three pairs fell slightly, video alone often helped more than both together, and the feedback cost up to 3.3 times more. The paper reports pass@1 without confidence intervals or significance tests, so the smaller gains (1.5 to 2.7 points) may be noise.
  - C28.5 Run the edge tests platform reviewers run, during play: open a system overlay or switch to another app mid-game and confirm that input is ignored and nothing freezes (Meta VRC.Quest.Input.4; Android T-Multi-Window_Focus, which accepts a single-player game that "pauses cleanly (or continues updating without freezing)"); trigger a system pause (Meta: open the system menu and enter passthrough) and confirm that every interactive element pauses (VRC.Quest.Functional.2); resize, rotate and minimize during active gameplay and confirm that state is kept and touch targets line up (Android T-Config_State); measure the smallest text at the target size (Valve). Our pause rule for focus loss (C24.1) is stricter than these tests.
- **Where it stops:** AAAWorld rated scoped Three.js scenes, with a median of 73 s of play per rating, against a reference game's brief and video; its revision comparison covers 15 tasks and one model. GameGen-Verifier checks correctness against a specification, not quality, on 100 web games generated by one model; its state setup needs access to the game's internals, and a pass "means no executed keypoint exposed a violation, not that the game is formally proven correct". Setting up state directly skips the path to that state, so it cannot catch failures along the way or at the platform edges (focus, resizing), which need real input. GameDevBench reports pass@1 without confidence intervals or significance tests, on tasks taken from tutorials. None of the three tests whether real operating-system input catches more than calling game functions, or whether making each check fail once before trusting it improves results.

## C29. On-screen buttons and hotkeys: decide who gets each key

Cited by: fresh-press, which is held back from the first batch.

- **Sources:**
  - Unity. Input System 7.1, "Handling input target ambiguity", https://docs.unity3d.com/Packages/com.unity.inputsystem@7.1/manual/handling-input-target-ambiguity.html
  - Boundary: W3C, *Web Content Accessibility Guidelines (WCAG) 2.2*, success criteria 2.1.1 Keyboard and 2.4.7 Focus Visible, https://www.w3.org/TR/WCAG22/; WHATWG, *HTML Living Standard*, "Focus", https://html.spec.whatwg.org/multipage/interaction.html; MDN, `<button>`, "Clicking and focus", https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button
  - Example (not citable): Doriax Engine documentation, "User Interface", https://docs.doriax.org/manual/user-interface/ (a small open-source engine; version 0.9, December 2026)

- **Evidence:** Platform rule from one engine's documentation (Unity). WCAG and the HTML standard set the boundary; Doriax shows one way to meet both, as one small engine's example that skills can't cite. No player data or study.
- **Claims cited:**
  - C29.1 Decide on purpose whether each keyboard or gamepad navigation key (move, submit, cancel) drives the on-screen buttons or the game, and never let both take the same key: give the buttons and the game different keys, or switch modes so that game actions don't respond while the buttons have the keys. Unity: "There's no automatic mechanism that prevents the UI and the rest of your code from consuming the same input (such as a mouse click)"; "For navigation-type devices such as gamepads, joysticks, and keyboards, you must decide explicitly whether to use input for the UI's Move, Submit, and Cancel inputs or for the game. This can be done by either splitting control on a device or by having an explicit mode switch"; with a mode switch, "No ambiguities arise as in-game actions will not respond while the UI is in the 'foreground'."
- **Where it stops:** Unity's rule is general and does not mention clicks; the failure we saw (Space cycling a clicked Speed button instead of calling the next wave) is one case of it. In browsers the problem comes from the platform's defaults: "Keyboard events are always targeted at this focused element" (HTML), and "Most browsers do give focus to a button being clicked, but Safari does not, by design" (MDN). The fix must route keys, not take buttons away from the keyboard: for web content, WCAG requires that "All functionality of the content is operable through a keyboard interface" (except where the function itself depends on the path of the user's movement), and that any keyboard-operable interface have "a mode of operation where the keyboard focus indicator is visible". Doriax is one small engine, so its approach is an example, not agreement.

## Conflict 6. Focus loss: must the game pause, and when may it resume?

- **Pause:** Meta requires single-player immersive apps to pause when the system asks; Apple says games should pause; Microsoft suggests it in an energy checklist; Google's pause-event advice and Valve's overlay event imply or permit it; Unity pauses by default. But when only input focus is lost (an overlay over a still-visible app), Meta leaves pausing to the developer, Android's large-screen guidelines accept "pause cleanly or continue updating the UI without freezing", and Phaser's default does not pause on blur, only when the page is hidden (C24).
- **Resume:** Apple (current guide: show resume controls at activation; retired 2014 and archived 2016 guides: stay paused until the player resumes) and Microsoft (an energy-checklist suggestion): wait for the player (C24.3). Meta: resuming when input focus comes back "is a valid implementation". Valve: the overlay event lets "the game ... pause or resume single player games". Phaser: "When it is visible again, the game emits RESUME"; Unity's player also runs again when focus returns ("When the game regains focus, Unity calls OnApplicationPause with false"). Android: in multi-window mode a game may never get the focus-regained event, so don't rely on it to resume.
- **Which we follow:** every platform agrees on the part that protects the player: input must stop counting while the game is unfocused, and nothing may freeze. For single-player action games, where unattended time costs health or lives (in our baseline, one game lost 50 HP in 5 s), pause. For resuming, follow Apple's older guides and Microsoft's suggestion rather than Meta's and Valve's permission and the engine defaults: the moment focus returns is not the moment the player is ready, and waiting for a resume key also copes with Android's missing focus events. That is our judgment, backed by Apple's older guides, not a current cross-platform rule.

## Conflict 7. End screens: id Software's own games disagree

- **Wait, then a new press:** Quake requires every button to be released and then a new press after death, and enforces 2 s before leaving the single-player intermission; Doom's respawn ignores buttons already held (and its intermission, in code only, waits for a new press); Chromium blocks key repeats and early clicks on new dialogs (C27).
- **A held button is enough:** Doom's death screen respawns while Use is held, with no wait; Quake III respawns on a held Attack after 1.7 s (its comment calls attack or use "the normal respawn method"); Quake's intermission exits on any held button once its wait is over. Apart from Quake III's comment, these are behaviors in code, recorded as counterexamples, not as rules.
- **Which we follow:** the wait and the new press, for single-player end screens. Quake's death code states the rule outright (its intermission takes a held button once the wait is over), and Chromium's dialogs block held-key repeats and early clicks for the same reason: "they might've been held when the dialog pops up" (its 2018 code). Doom's and Quake III's choices get players back into a match faster, which suits multiplayer; that is our reading, since no comment in their code gives a reason.
