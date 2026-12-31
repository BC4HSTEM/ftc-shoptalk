# Teams: one ShopTalk for a whole program

One ShopTalk can hold every team in a program, such as several FIRST LEGO League teams and an FTC team. Each team has its own:

- name, number, colours and logo (the ShopTalk logo stays too);
- roster and starting PIN;
- notes, measurements and points;
- robots (or notebooks) and topics.

## How a device joins

A new phone, iPad or laptop first asks **Which team?**, then the program's join code. It stays on that team. To move a team
device to another team, sign it out and join again.

There is one join code for the program, kept as a Worker secret. Each team has its own starting PIN, and every student chooses
their own PIN the first time they sign in, as before.

## Program admins and the team editor

Anyone unlocked with the **mentor PIN** is a program admin. Under **Home → Teams** they can:

- **Add a team**: a name and a kit (FTC or FLL Challenge). The team starts with its kit's notebooks and topics.
- **Edit** a team in a form: name, number, colours, season, robots or notebooks, topics, and whether AI drafts and the
  practice listener are on. Settings are checked with the same rules as `shoptalk.config.json` before they are saved.
  Nobody edits JSON.
- **Upload a logo**: PNG, JPEG, WebP or SVG, up to 1 MB. Needs photo storage (the `MEDIA` R2 bucket). The editor shows the current logo; pick another file to **replace** it, or **Remove logo**. Each upload gets a new link, so phones and the website show the new logo right away.
- **Hide** a team from the team picker. Its notes and roster are kept.
- **Work on this team**: switch this device to another team, to set up its roster and starting PIN.

## Team mentors

A coach or mentor of one team doesn't need the program's mentor PIN:

1. A program admin (or another mentor of that team) adds them to the team's roster as a **mentor**.
2. On **Team roster**, tap **Give mentor PIN**. Their own 6-digit PIN is shown once: give it to them privately.
3. They sign in at **Home › Sign in with my PIN**: tap their name under Mentors, then type the PIN.

That opens every mentor page of their team (roster, starting PIN, publishing, exports) for 12 hours, never another team's
and never the program pages (Teams, Alumni entries). Mentors never use the students' starting PIN. **New mentor PIN** replaces
a lost one and signs out devices that used the old one.

## Parent consent for AI drafts

Each person on the roster has an **AI consent** tick. AI drafts of PARTY notes are made only for notes by someone ticked; a
mentor ticks it once a parent has agreed. The home team's people started ticked, because their parents agreed before this
existed. New people start unticked.

## The home team

The team in `shoptalk.config.json` is the **home** team (id `home`). Its settings stay in that file, and it keeps the
features that need GitHub: PARTY commits, quests, robot profiles and Game Watch. Other teams don't have those yet.

## Kits

A kit decides the words and starting settings (`src/shared/kits.ts`):

| | FTC | FLL Challenge |
| --- | --- | --- |
| A note is filed under | Robot › subsystem | Notebook (Robot, Innovation Project, Core Values) › attachment or topic |
| Design process | PARTY | PARTY |

## For the website

Open endpoints take `?team=<id>` and default to the home team: `/api/public/notebook?team=glow-getters`,
`/api/public/points?team=glow-getters`. `/api/teams` lists the active teams' names, colours and logos.
