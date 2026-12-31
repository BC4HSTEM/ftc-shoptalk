# ftc-shoptalk 🎙️📸

**Capture what builders actually did, in the moment.** Builders scan a QR code on the robot cart, pick their design step, *hold to talk*, snap a photo and send it. Every night, ShopTalk turns the day's voice notes, photos and code commits into a tidy engineering-notebook entry for each robot. It delivers them to Google Docs, Discord, Slack or Markdown.

Built by **BC4HSTEM Partytime ^s (FTC #14169)** for our own team, and made so **any club can fork it**. Your design process, robots, timers and plug-ins all live in one config file.

> 🚧 **v1 in progress.**
> - Done: milestone 1 (config, presets, deploy), milestone 2 (capture app: QR deep links, hold-to-talk, photos, offline queue, installable) and milestone 3 (join code, roster, mentor PIN).
> - Also done: PARTY commits from GitHub, robot profiles and the notebook view.
> - Next: on-device transcription.

## Why
End-of-practice write-ups don't happen, or happen badly. Twenty seconds of voice, recorded right after a test, captures far more than a form filled in at 7 pm.

## How it fits together
```
 phone (installable web app)            Cloudflare Worker (free tier)             your notebook
 ┌──────────────────────────┐  upload  ┌───────────────────────────────┐ nightly ┌──────────────┐
 │ QR → robot + subsystem   │ ───────▶ │ API + D1 database             │ ──────▶ │ Google Docs  │
 │ step · hold to talk ·    │          │ transcriber / summarizer      │ digest  │ Discord      │
 │ photos · offline queue   │          │ sources (GitHub commits)      │         │ Slack · BAND │
 │ on-device Whisper (free) │          │ delivery plug-ins             │         │ Markdown     │
 └──────────────────────────┘          └───────────────────────────────┘         └──────────────┘
```

## Make it yours (fork in 5 minutes)
1. **Fork** this repo.
2. **Edit `shoptalk.config.json`.** Set your team name and robots, and either use a built-in process or write your own acronym. Built in: `"ideas"` (IDEAS: Identify the problem, Develop ideas, Engineer a plan, Assemble a prototype, Study the results, then redesign; the five stages in FIRST's FIRST Tech Challenge classroom curriculum, a good place to start), `"party"` (ours) and `"aipci"` (Ask, Imagine, Plan, Create, Improve). If mentors code ahead on a copy of a team robot, give that robot `"mirrors": "<team robot id>"`: it is listed after the team's robots, under **Mentor code**. Your editor autocompletes and checks every field using `shoptalk.schema.json`.
3. **Check it:** `npm install && npm run check-config`. The errors say exactly what to fix.
4. **Deploy:**

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/BC4HSTEM/ftc-shoptalk)

   Or, from your fork: `npx wrangler login && npm run deploy`. The database is created automatically.

### Photos (optional storage)
Photos and short videos are stored in Cloudflare **R2**, which needs a payment method on your Cloudflare account. The free allowance is 10 GB, far more than a team uses in a season (a 30-second video recorded in the app is about 10 MB).

**Each photo and video needs a mentor's approval** (Approve under it in the Notebook) before it is public. The team website shows a published note's approved photos and videos; the Canva exports get approved photos only, never videos. Joined phones can see and play all of the team's media. Add media with 📷 (camera), 🎬 (a short video recorded in the app, up to `capture.maxVideoSeconds`, default 30 s) or 🎞 Library (photos and videos already on the phone, or files such as an FTC Dashboard snapshot on a laptop).
- **To turn it on:** an account owner enables R2 once in the Cloudflare dashboard (R2 object storage → Purchase R2 Plan, $0/month). Then create the bucket. `wrangler.jsonc` already connects it:
```bash
npx wrangler r2 bucket create shoptalk-media
npm run deploy
```
- **Without R2:** delete the `"r2_buckets"` line in `wrangler.jsonc` before deploying. Photos and videos then stay on the builder's phone, and the app marks them "kept on this phone".

### Sign-in: join code, roster and mentor PIN
Set two secrets once. Pick a join code that's easy to type but not guessable (e.g. three words), and a different mentor PIN:
```bash
npx wrangler secret put JOIN_CODE
npx wrangler secret put MENTOR_PIN
```
- Each phone types the **join code** once and stays joined for 120 days. Ten wrong tries in 10 minutes locks that network out for the rest of the 10 minutes.
- On each capture, students tap their name from the **roster**. Mentors manage it at **Home → Team roster** after typing the **mentor PIN** (mentor mode lasts 12 hours). Use first names or nicknames only.
- The roster page also lists joined phones, so a mentor can sign out a lost one.
- **Personal PINs:** each student signs in by tapping their name and typing their own 6-digit PIN. On the roster page a mentor sets the team's **starting PIN** (only its hash is kept) and tells students in person; the first time, a student types it and must then choose their own PIN. Until they do, anyone who knows the starting PIN can sign in as them, so have everyone choose theirs at the first practice. **Reset to starting PIN** signs them out everywhere and makes them choose again. A mentor can also let a student help with some mentor jobs without the mentor PIN: tick what their PIN opens (**Website & approvals**: publish notes, approve photos and videos, redo AI drafts; **Canva export**); it opens only those areas for 12 hours each time they sign in. Unticking an area, hiding the person or resetting their PIN takes effect right away. The roster, phones and the starting PIN stay mentors-only.
- To change the join code, set the secret again. Phones that already joined stay joined; sign them out from the roster page if needed.

### Code commits in the notebook (GitHub)
Commits written in your process format (e.g. `R(intake): widen roller gap`) become the **dev** side of each mechanism's notebook entries.
1. In `shoptalk.config.json`, add `{ "type": "github", "repo": "owner/name" }` to `plugins.sources`. Branches named `bots/<robot id>/...` belong to that robot; other branches are shared. For other layouts, map branches to robots with `branchRobots`, e.g. `{ "bots/mentors/green/**": "mentors-green" }` (first match wins). A renamed robot can keep its old id in `aliases`, so printed QR labels and queued captures still work. The scope in brackets picks the subsystem by `id` or `aliases`.
2. Make a long random token and give it to both sides:
   ```bash
   TOKEN=$(openssl rand -hex 32)
   printf '%s' "$TOKEN" | npx wrangler secret put INGEST_TOKEN
   printf '%s' "$TOKEN" | gh secret set SHOPTALK_INGEST_TOKEN -R owner/name
   gh variable set SHOPTALK_URL -R owner/name --body https://your-shoptalk.workers.dev
   ```
3. Add the workflow from [docs/github-action.yml](docs/github-action.yml) to the robot repo as `.github/workflows/shoptalk.yml`, on every branch that should report.
4. Load older commits once: `SHOPTALK_URL=... SHOPTALK_INGEST_TOKEN=$TOKEN npx tsx scripts/backfill-commits.ts <repo path> owner/name`.

Merges, reverts and commits that don't follow the format are skipped.

The same workflow sends `robot-profiles/<robot>.json` (from the Robot Workbench), which fills each robot's **Mechanism details** page. A robot's own `bots/<robot>/main` copy wins over copies on other branches.

### The notebook
**Home → Notebook** shows a season's entries by practice day, then robot, then mechanism, each split into **Dev (code)** and **Build (hardware)**, with an overview of what the day accomplished. Each robot's **details** link shows its mechanisms from its robot profile.

- **Measurements** (Home → Measurements, or 📏 on the capture screen): numbers for a robot mechanism or the **field build** (game elements checked against the manual). Add a target and tolerance and each one shows pass or fail.
- **New entry** (Home → New entry): type a notebook entry with any date, robot, mechanism, Dev or Build and PARTY step, for work done away from a QR label.
- The capture screen has a **Build / Dev** switch, so code notes land on the dev side.
- **Canva** (mentors): the Notebook's export line adds a **Bulk Create CSV** and a printable **notepad**, built only from reviewed entries. See [docs/canva.md](docs/canva.md).

### QR labels
Open `/admin/qr` on your deployed site (mentor PIN needed) and print. Tape one label to each robot cart and mechanism. See [docs/qr-labels.md](docs/qr-labels.md).

### Secrets
API keys and webhook URLs **never** go in the config file. The config names a secret (for example `"webhookSecret": "DISCORD_WEBHOOK_URL"`), and you set its value once:
```bash
npx wrangler secret put DISCORD_WEBHOOK_URL
```
If someone pastes a real URL or key into the config, the check refuses it.

### Privacy (students are minors)
- Voice is transcribed **on the phone** by default, so audio never leaves the device.
- Cloud AI plug-ins (Workers AI, OpenAI or Groq Whisper, Claude, etc.) stay disabled until you set `privacy.cloudAiAllowed: true`. Get your team's and parents' approval first.
- **PARTY drafts (`summarizer: workers-ai`).** After a capture's words arrive, Cloudflare Workers AI (on the account that already hosts ShopTalk) sorts them into a draft PARTY entry shown under the original words. The phone asks for the draft and it arrives in 10–30 seconds. If the phone closed first, the server drafts the note within 10 minutes. A note without a draft also has a **✨ Sort into PARTY with AI** button in the Notebook. Only the words are sent: never audio, photos, videos or the author's name. Every number in the draft is checked against the words, and any it can't find is highlighted. Students check each draft in the Notebook (Check and edit → pick your name → Save); a checked entry shows "checked by …" and is never redrafted. Without a draft (AI off, or a short note) anyone can write the PARTY entry by hand. Each note uses about 30–45 of the 10,000 free daily neurons. To switch it off, set `cloudAiAllowed` to false; to cut it off at the platform too, remove the `ai` binding from `wrangler.jsonc`.
- Uploaded audio is deleted right after transcription (`audioRetentionHours: 0`), and `photoRetentionDays` says how long photos are kept (this team: 365, a whole season for the notebook). Nothing deletes photos automatically yet, so treat it as the team's promise until that is built.
- Follow your program's youth-protection and media policies.

## Using it at practice
1. Scan the QR label on the robot, or open ShopTalk from the home screen.
2. Tap your name, which is remembered on that phone.
3. Pick the **step** (P, A, R, T or Y). The coaching questions appear.
4. **Hold the mic and talk.** Release to stop. A quick tap switches to tap-to-stop, which is easier with gloves. Add photos, a short video or a typed note if you like.
5. **Save.** It's stored on the phone at once and sends itself when there's Wi-Fi.

**Teams:** one ShopTalk can hold every team in a program (several FLL teams and an FTC team), each with its own roster, notes, colours and logo. Program admins add and edit teams in the app. See [docs/teams.md](docs/teams.md). FLL teams get missions, rubric rows and a judging summary: [docs/fll.md](docs/fll.md).

**🥕 Points** on the home screen show each person's progress: points, a level, badges and what to try next, plus the team's totals by robot and topic. There's no leaderboard. See [docs/points.md](docs/points.md).

## Practice listener to the team's Google Doc
On a mentor-unlocked laptop or iPad, **Listen** turns practice into text every two minutes, on the device. To skip copying it out, each piece can also go to one Google Doc in the team Drive, under a heading for the day. A free Google Apps Script in the team's Google account writes the doc. ShopTalk keeps its address and token as Worker secrets (`LISTEN_DOC_URL`, `LISTEN_DOC_TOKEN`), so the device never sees them. Setup steps are at the top of [docs/listen-to-doc.gs](docs/listen-to-doc.gs). Without the secrets, the text stays on the device. Pieces that can't be sent (no Wi-Fi, mentor mode ended) wait on the device and go out later.

## Game Watch
Set `gameWatch.url` in `shoptalk.config.json` to the page where the game's documents are listed with versions. For FTC, that's `https://ftc-resources.firstinspires.org/ftc/game`. Every hour the Worker reads the page, which is about 16 KB.
- **First check.** It saves the manual, each section and each team update as the starting point. Nothing counts as new yet.
- **Later checks.** A new team update, or a section whose version or date changed, does three things:
  - shows a yellow banner on every phone until someone opens **Game manual**;
  - is listed on that screen with a link to the official document;
  - is posted to any Discord or Slack delivery whose webhook secret is set (`npx wrangler secret put DISCORD_WEBHOOK_URL`).
  - is emailed from the team's Gmail account by a free Google Apps Script. No domain is needed; see the setup steps at the top of [docs/game-watch-email.gs](docs/game-watch-email.gs).
- **If the page changes shape.** If fewer than 5 documents can be read, the check is saved as failed and nothing is marked as changed.
- **Check now.** Mentors can run a check from the Game manual screen.

## Plug-ins
| Kind | Built in (✅ ready · 🚧 planned) |
|---|---|
| Sign-in | 🚧 Google (domain-restricted) · 🚧 join code + roster · 🚧 BAND (investigating) |
| Transcribe | 🚧 on-device Whisper · 🚧 OpenAI / Groq with your own key |
| Summarize | ✅ none (raw transcript) · ✅ Cloudflare Workers AI PARTY drafts (free allowance, numbers checked) · 🚧 Claude / OpenAI with your own key |
| Sources | 🚧 GitHub commits (PARTY-formatted) |
| Deliver | 🚧 Google Docs (tab per robot) · 🚧 Discord · 🚧 Slack · 🚧 BAND · 🚧 Markdown |
| Photo storage | ✅ Cloudflare R2 (optional) · ✅ on the phone |

## Status
| Milestone | What | State |
|---|---|---|
| 1 | Team config, presets, deploy button | ✅ |
| 2 | Capture app: QR deep links, hold-to-talk, photos, offline queue, installable | ✅ |
| 3 | Sign-in: join code + roster + mentor PIN (Google sign-in later) | ✅ |
| 4 | On-device Whisper, plus your-own-key fallback | 🚧 |
| 5 | AI summarizer → PARTY draft per capture (Workers AI) | ✅ |
| 5a | Claude summarizer | 🚧 |
| 6 | Nightly digest → Google Docs, Discord | 🚧 |
| 7 | GitHub commits as a source | ✅ |
| 7a | Notebook by season, day, robot and mechanism, with a calendar, measurements and Markdown/CSV export | ✅ |
| 7b | Game Watch: manual and team-update changes | ✅ |
| 8 | Checkpoint timers | 🚧 |
| 9 | BAND sign-in and posting (spike) | 🚧 |
| 10 | **Station mode** | 🚧 planned |

### Planned: Station mode
For catching what nobody stopped to record:
- **A station phone per table.** An old phone or tablet sits at each robot or subsystem table and records in short chunks tagged with that station.
- **Anonymous speaker labels.** Transcripts say "Speaker 1" and "Speaker 2", never who someone is by voice. Names appear only from sign-in or when people say them out loud.
- **A shop-hub transcriber.** An old laptop or Mac mini on the shop network runs Whisper and speaker separation for free, so audio never leaves the building. Cloud transcription is used only when `cloudAiAllowed` is on.
- **No voiceprints.** ShopTalk will never build voice profiles of students.
- **Short retention, with consent.** Raw audio is deleted after transcription, and transcripts expire within days. Recording-in-progress signs and parent consent are required.

## Develop
```bash
npm install
npm run db:migrate:local   # first time only
npm run dev                # app on http://localhost:5173, API on :8787
npm test && npm run typecheck
```

## Contributing
We use the PARTY process for code too. See [CONTRIBUTING.md](CONTRIBUTING.md). MIT licensed.
