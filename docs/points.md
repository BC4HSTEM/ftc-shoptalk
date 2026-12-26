# Team points

Team members earn points for what they do in ShopTalk and in the season repo. Each person sees their own points, a level, badges and tips on what to try next. Team pages show totals by robot and by topic. There is no leaderboard.

## Who sees what

| Where | What it shows |
|---|---|
| **🥕 Points** in ShopTalk, with your own PIN on | Your points, level, badges, where your points come from, your points by robot and topic, and up to three things to try next. |
| **🥕 Points** in ShopTalk, any joined phone | Team total, and each robot's total split by topic. Contributors are listed alphabetically, with no numbers next to their names. |
| Same page, mentor PIN on | Also each person's total and level, alphabetical, so a mentor can spot who might like a nudge or a hand. |
| `GET /api/public/points` (the team website) | Team and robot totals with topics. No names, no people. |

## Points

| What you did | Points |
|---|---|
| A note, photo or video from the shop | 5 |
| …and a mentor publishes it on the team website | +5 |
| A measurement | 3 |
| A PARTY commit in the season repo | 5 |
| A quest task done | 10 |
| Taking a role on a quest (coder, tester, reviewer, media) | 2 |
| Each part of your team profile (role, seasons, FLL years, plans, picture, something you're proud of) | 2 |

Points count for one season at a time; profile points count every season. Nothing new is stored. Points are worked out from the notes, measurements, commits, quests and profiles ShopTalk already has, so there's no button to tap for points.

Levels, after Garrett: Seed (0), Sprout (20), Seedling (50), Leafy (100), Deep Root (175), Carrot (275), Golden Carrot (400).

Badges: First note, On the website, First commit, Measurer (3 measurements), Build and dev (a note and a commit), Full PARTY (an entry for every step), Quester (a quest task done), Profile done.

## Rolled up by person, topic and robot

Every point belongs to a person, a topic (a subsystem such as intake, from the note or the commit's PARTY scope `R(intake): …`) and a robot (from the note, or from the commit's branch). Commits on `main` are listed under "Shared and team-wide". Work that isn't about a topic is under "General".

## Commits: matching them to a student

The season repo's GitHub Action sends each commit's GitHub username (`login: .author.username`, see [github-action.yml](github-action.yml)). A commit counts for the student whose GitHub username a mentor has put on the roster. When GitHub doesn't know the account (the commit email isn't on any GitHub account), or for commits sent before this, ShopTalk matches the git author name to a roster name, or the first word of the name. A commit nobody matches still counts for the team and its robot.

So that commits count for them, each student needs their GitHub username on the roster (**Team roster** → **Add GitHub username**) and their own commit name and email in their clone.
