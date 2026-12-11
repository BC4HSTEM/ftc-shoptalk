# ftc-shoptalk 🎙️📸

**Capture what builders actually did, in the moment.** Builders scan a QR code on the robot cart, pick their design step, *hold to talk*, snap a photo and send it. Every night, ShopTalk turns the day's voice notes, photos and code commits into a tidy engineering-notebook entry for each robot. It delivers them to Google Docs, Discord, Slack or Markdown.

Built by **Partytime ^s (FTC #14169)** for our own team, and made so **any club can fork it**. Your design process, robots, timers and plug-ins all live in one config file.

> 🚧 **v1 in progress.** Milestone 1 (config, presets, app shell, deploy) is done. Next: the capture screen.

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
2. **Edit `shoptalk.config.json`.** Set your team name and robots, and either use a built-in process (`"party"` or `"aipci"`, for Ask-Imagine-Plan-Create-Improve) or write your own acronym. Your editor autocompletes and checks every field using `shoptalk.schema.json`.
3. **Check it:** `npm install && npm run check-config`. The errors say exactly what to fix.
4. **Deploy:**

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/BC4HSTEM/ftc-shoptalk)

   Or, from your fork: `npx wrangler login && npm run deploy`. The database is created automatically.

### Secrets
API keys and webhook URLs **never** go in the config file. The config names a secret (for example `"webhookSecret": "DISCORD_WEBHOOK_URL"`), and you set its value once:
```bash
npx wrangler secret put DISCORD_WEBHOOK_URL
```
If someone pastes a real URL or key into the config, the check refuses it.

### Privacy (students are minors)
- Voice is transcribed **on the phone** by default, so audio never leaves the device.
- Cloud AI plug-ins (OpenAI or Groq Whisper, Claude, etc.) stay disabled until you set `privacy.cloudAiAllowed: true`. Get your team's and parents' approval first.
- Uploaded audio is deleted right after transcription (`audioRetentionHours: 0`), and photos expire after `photoRetentionDays`.
- Follow your program's youth-protection and media policies.

## Plug-ins
| Kind | Built in (✅ ready · 🚧 planned) |
|---|---|
| Sign-in | 🚧 Google (domain-restricted) · 🚧 join code + roster · 🚧 BAND (investigating) |
| Transcribe | 🚧 on-device Whisper · 🚧 OpenAI / Groq with your own key |
| Summarize | ✅ none (raw transcript) · 🚧 Claude / OpenAI with your own key |
| Sources | 🚧 GitHub commits (PARTY-formatted) |
| Deliver | 🚧 Google Docs (tab per robot) · 🚧 Discord · 🚧 Slack · 🚧 BAND · 🚧 Markdown |

## Develop
```bash
npm install
npm run db:migrate:local   # first time only
npm run dev                # app on http://localhost:5173, API on :8787
npm test && npm run typecheck
```

## Contributing
We use the PARTY process for code too. See [CONTRIBUTING.md](CONTRIBUTING.md). MIT licensed.
