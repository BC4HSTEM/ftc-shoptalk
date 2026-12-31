# The FLL Challenge kit

FLL teams use ShopTalk the same way as the FTC team, with PARTY, and their kit adds what FLL judging asks for. Set up an FLL
team under **Home → Teams** (see [teams.md](teams.md)).

## Notebooks and topics

A new FLL team starts with three notebooks, each the evidence for one judged area:

| Notebook | Judged area |
| --- | --- |
| Robot | Robot Design |
| Innovation Project | Innovation Project |
| Core Values | Core Values |

Topics start as drive base, attachments, code (SPIKE), missions and runs, research and experts, and teamwork and outreach.
Rename or add them in the team editor.

## Missions

The team editor has the season's robot-game missions. A new 2026-2027 team starts with BIOGLOW's **M01 Drone Survey … M15
Biocentric Architecture** (`FLL_MISSION_NAMES` in `src/shared/kits.ts`, from the building instructions); another season starts
with placeholders "Mission 1…15". A mentor types each mission's most points from the season's **Robot Game Rulebook** (FIRST
Season Materials). ShopTalk doesn't copy the rulebook. A note can name the missions it is about.

## Rubric rows

The BIOGLOW rubrics score the Innovation Project and Robot Design with five rows each: Identify, Design, Create, Iterate and
Communicate. Each PARTY step's notes are evidence for these rows:

| PARTY step | Rubric rows |
| --- | --- |
| P: Pinpoint the Problem | Identify |
| A: Analyze & Brainstorm | Design |
| R: Rapid Prototype & Build | Create |
| T: Test & Measure | Iterate |
| Y: Ask why! Reflect & Iterate | Iterate, Communicate |

In the notebook, each FLL note shows its area, rows and missions. A note sorted into PARTY counts each step's words under that
step's rows.

## Judging summary

**Notebook → Judging: notes by rubric row** opens a page to print or save as PDF before an event: every note in the season,
grouped by area and rubric row, in the students' own words. AI drafts nobody has checked are marked. The official rubric and
the Challenge Updates decide; this is the team's evidence.

The mapping lives in `src/shared/rubric.ts`.

## Rubric rows in Canva

People who can use **Canva export** see one more link under the FLL notebook's exports: **Rubric rows (Bulk Create CSV)**
(`/api/admin/export/judging-canva.csv?season=2026-2027`, with `&from=` and `&to=` like the other exports). It has one row
per judged area and rubric row, plus one for Core Values moments: 11 pages in Canva.

| Column | What it holds |
|---|---|
| `area`, `row`, `row_ref` | Robot Design, Identify, and "Robot Design · Identify" |
| `asks` | what judges look for in that row |
| `evidence` | the students' words, one bullet each, with who and when (cut at 600 characters) |
| `count`, `team_members`, `notebooks`, `missions`, `dates` | how many pieces, first names, notebooks, missions named, date range |

As with the notebook's Canva file, only notes a coach **published** are included, and a PARTY entry only once a student
checked it. Build it the same way as the notebook pages ([canva.md](canva.md)): a separate Canva design, Bulk Create, then
copy the pages you want into the team's presentation.

## Challenge Updates

FIRST posts robot game rule changes during the season as one PDF, **Challenge Updates**, on the
[FLL Challenge resources page](https://www.firstinspires.org/resource-library/fll/challenge/challenge-and-resources).
While any FLL team is active, ShopTalk reads that page every hour and shows the newest link on FLL Home screens, marked
**New** for three weeks after it changes. A mentor can check right away with `POST /api/admin/fll-updates/check`.
Nothing is sent anywhere; if FIRST changes the page so the link can't be found, the last link stays.

## On the team website

Notes a coach publishes appear on the BC4HSTEM website under **Teams** (`/teams/<team id>/`), with each note's judged
area, rubric row and missions, first names only. The site's sync adds a page the first time it sees a new team.
