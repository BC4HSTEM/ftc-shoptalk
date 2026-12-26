# ShopTalk Quest

Coding challenges for every skill level, worked the PARTY way:

- **P:** Pinpoint the Problem
- **A:** Analyze & Brainstorm
- **R:** Rapid Prototype & Build
- **T:** Test & Measure
- **Y:** Ask why! Reflect & Iterate

A quest starts as plain words, before any code. A local companion then walks a student through it step by step:

1. making the branch;
2. finding the right file in Android Studio;
3. checking that it compiles;
4. checking it in the simulator;
5. committing it the PARTY way.

The checks give the verdicts and the AI coaches. Git, the compiler and the simulator say whether a step is done, and
they answer the same way every time. The AI explains, gives hints and asks questions, but it never decides that a step
passed.

## Who does what

| Who | Can |
|---|---|
| Mentor (mentor PIN) | post team challenges; split them into tasks (Garrett can suggest a split); approve or decline proposals; finish or archive quests; line quests up in a series |
| Student (their own PIN) | accept a team quest in a role; claim a task, or add their own (it's theirs at once); fix the files on their task; propose a team challenge; start a side quest |

**A task never stops a quest.** Students don't wait for a mentor's breakdown: on an open team challenge they add the
piece they're about to do, and it's claimed for them with its own branch. A task's coder can add or change its files
once they know them; only a planner (a mentor, or the owner of a side quest) changes its status.

**Plan with Garrett.** On the quest page, Garrett (Workers AI, when the team's summarizer is on) suggests 2–5 tasks in
plain words. Each one says why, the steps, how a mentor who doesn't code can see it worked, and questions to ask the
student. Files are guesses from the public repo's file names (GitHub's API; Garrett plans without them if GitHub
doesn't answer), and any name not in the repo is dropped. Only the quest's words, its task titles and file names are
sent: no names, notes or code. Nothing is saved until someone taps "Add this task".

**Who's at the keyboard.** Dev computers are shared, so a student taps their name and types their own PIN to sign in as
themselves on that computer. It lasts 12 hours, or until they lock it or someone else signs in. The first time, every
student types the team's starting PIN (a mentor sets it on the roster page and tells students in person), then must
choose their own 6-digit PIN. A mentor can reset a student back to the starting PIN. A PIN with no mentor areas ticked
just says who you are.

**Whose GitHub account did the work.** Each student should have their own GitHub account (a plus address on the team
Gmail, e.g. `ftc14169alpha+rae@gmail.com`, with "Keep my email address private" on). A mentor saves each student's
GitHub username on the roster page (**Add GitHub username**). The quest page then marks any push to, or pull request
opened from, a student's task branch by a different GitHub account: "from GitHub account …, not Rae's (…)". Merges,
reviews and checks are not marked, since mentors and GitHub do those. A commit's author name and email are just text
on the computer; the account that pushed or opened the pull request is what GitHub records.

### Roles on a quest

Every role earns credit, and one person can hold several.

| Role | Does |
|---|---|
| Coder | claims a task and writes it on that task's own branch |
| Tester / driver | drives it in the simulator, then on the robot, and checks it against "done when" |
| Reviewer | reviews teammates' pull requests |
| Media | films and photographs it working, for the notebook (mentor approval as for all media) |

## How a quest moves

```
mentor posts ───────────────────────────────► open ──► done ──► archived
student proposes ──► proposed ──approve──────► open
                        └──decline (note)──► declined ──edit, propose again──► proposed
student side quest ──► self ──propose──► proposed ──approve──► open (now a team quest)
                                                └──decline (note)──► self (still theirs)
```

**Side quests** (a quest a mentor hasn't approved; `self` in the data and the branch name) are for exploring. Only the author and mentors can see one, and its work stays on its own branch.
It reaches team branches only after a mentor approves bringing it to the team. Students never need permission to
explore.

## Branches

Branch names come from the title and never include a student's name, because the season repo is public. Git already
records who committed.

| What | Branch | Merged into |
|---|---|---|
| Team quest | `bots/<robot>/quest/<quest>` | `bots/<robot>/main`, by a mentor |
| Task | `bots/<robot>/task/<quest>-<task>` | the quest branch, by pull request |
| Side quest | `bots/<robot>/self/<quest>` | nothing, until approved; then into the quest branch |

Mentor bots use `bots/mentors/<robot>/…`. Quest and task branches are in separate folders on purpose: git can't have a
branch `x` and a branch `x/y` at the same time.

**Quest branches make themselves.** The season repo's Action asks `GET /api/ingest/quest-branches` (ingest token)
every 15 minutes and makes any missing quest branch from its robot's main. The quest page still shows the one-line
command, for when someone is waiting.

**Not trampling each other.** Each task can list the files it expects to change (optional: often nobody knows yet). If two unfinished tasks on the same robot
list the same file, the quest page shows it before anyone starts, so the team can split the work differently or agree
who goes first.

## Milestones

| | What | Status |
|---|---|---|
| Q1 | Who's at the keyboard; quests, tasks, roles, proposals and approvals (API, tested) | done |
| Q1b | Quest board screens: browse, accept, claim, propose, mentor review; branch layout and role names in the config | done |
| Q2 | GitHub moves the steps: branch pushed, PR opened, CI green, reviewed, merged. A check on PRs from `self/` branches into team branches | done (see below) |
| Q3 | Quest companion on the dev computers: `./gradlew quest` checks with Garrett the Carrot as guide (`GET /api/quests/for-branch`), then SourceTree and Android Studio one-click actions, AI coach through the team Claude account's CLI (`claude -p`, read-only) | |
| Q4 | Profiles: personal themes (Pit Crew, Studio, Garden, Hive), carrots, badges, skill tree; quests linked to notebook entries | |
| Q5 | AI drafts the task split and checks from a mentor's PARTY prose; the mentor edits and posts | started: Plan with Garrett |

## GitHub moves the steps (Q2)

The season repo's GitHub Action (`.github/workflows/shoptalk.yml`) tells ShopTalk what happens on quest branches, with
the same ingest token it uses for commits:

| On GitHub | On the quest page | The task |
|---|---|---|
| A push (the first one makes the branch) | "Branch made and pushed 2 commits" | stays as it is |
| A pull request opened from a task branch | "Pull request #14 opened" | **In review** |
| Robot checks finish on that branch | "Robot checks passed" or "failed" | stays |
| A review | "Review: approved" or "changes asked for" | stays |
| The pull request merged | "Pull request #14 merged" | **Done** |
| The pull request closed without merging | "… closed without merging" | back to **Being coded** |

ShopTalk matches a branch to its quest or task by name (`placeBranch` and `taskOf` in `src/shared/questEvents.ts`) and
ignores branches it doesn't know. Done never goes backwards on its own, and a mentor can still set any task's status by
hand. A quest is finished by a mentor, not by a merge.

**The side quest check.** A pull request from a side quest branch (`…/self/…`) into a team branch gets a check called
**Side quest check**. It passes once a mentor has approved the side quest for the team, and until then it says how to
propose it. It is advisory: branch protection is unchanged, so it shows red but doesn't block the merge. Making it
required is a mentor decision (see Open questions).

Each event keeps the GitHub login of whoever did it. GitHub already shows that publicly; ShopTalk only shows it on the
quest page. Matching logins to roster names is for Q4 profiles.

## The student is the hero, the coach is the guide

From Donald Miller's *Building a StoryBrand*: the hero of the story is never the guide. On a quest the **student is
the hero** and **Garrett the Carrot, the team mascot, is the guide**. Whatever helps a student on a quest (the
`./gradlew quest` check, and later the AI coach) speaks as Garrett and follows the guide's job:

| StoryBrand | On a quest | What Garrett says |
|---|---|---|
| A hero who wants something | The student and their task | Names them: "Rae, you're on *Aim math*." |
| Has a problem | The quest's problem (step 1 of the process) | Says it back in one line. |
| Meets a guide with empathy and authority | Garrett | "Branch mix-ups happen to everyone." Then a fact, not an opinion: what git or the compiler said. |
| Who gives them a plan | The checks, in order | A short checklist, each line passed or still to do. |
| And calls them to action | One next step | Exactly one `Next:` line, something they can do now. |
| That helps them avoid failure | What goes wrong if they skip it | Said once, plainly ("Theo's task changes this file too, so talk first"). |
| And ends in success | Done when | The quest's "Done when", and what it looks like when they get there. |

Rules for the guide's voice: kind, short, never childish, and never a judge. It never says "wrong", it never grades,
and it never writes the code. It explains, points, and hands the keyboard back.

## Decisions

- **Deadlines** are stored but off for now (`DEADLINES_ON` in `src/shared/quest.ts`).
- **Students can't post on mentor bots.** Mentors code ahead there.
- **Per-student GitHub accounts** (with their own PATs) are the plan from now on, so Q2 can credit pull requests and
  reviews to the right person. Until then ShopTalk records who claimed what.
- **The AI is read-only.** The companion suggests and explains; the student types. It sends code and first names only:
  no audio, no photos.

## For other teams

ShopTalk, and Quest with it, is built so other teams can use it too. They can either fork our repos or use a hosted
ShopTalk for some parts. So anything specific to our team belongs in `shoptalk.config.json` (checked by
`shoptalk.schema.json`), never in code.

| Team-specific | Where it lives | Status |
|---|---|---|
| Team name, robots, mentor bots (`mirrors`), design process (a preset such as `party` or `aipci`, or the team's own acronym; Quest uses its first two steps for the problem and the ideas) | config | done |
| Branch layout | config: `quest.branchRoot` (default `bots/{robot}`), or a robot's own `branchRoot` (ours: `bots/mentors/green`) | done |
| Quest role names | config: `quest.roleLabels`, e.g. `{ "media": "Storyteller" }` | done |
| Themes, carrots and badges | config, with ours as presets | Q4 |
| Coach skill: FTC tools the AI knows (FTC Dashboard, Panels, PedroPathing, Ivy, our lab simulator) | a skill file in the repo, with a team section | Q3 |
| Season repo, simulator lab | their own forks of the season template and lab | done (0BSD and MIT licenses) |

**Forking** works today: fork, edit the config, deploy to your own free Cloudflare account. Every new Quest feature
has to keep that true.

**Hosted, in part.** Many teams' data in one shared service is a bigger step. Every table would need a team id, and
each team would need its own secrets and sign-up. The privacy rules for minors would also have to hold across teams.
Parts that hold no student data could be hosted first, such as challenge templates teams share, or a public library
of quests. This is planned after Q5; not started.

## Open questions

- **Side quest merge check (Q2).** Built and advisory: a failing check is visible to everyone. Making it block the
  merge needs "Side quest check" as a required status check in branch protection, which needs a mentor decision.
