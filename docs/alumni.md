# Alumni

Former team members tell today's students where robotics took them: schools, jobs, hobbies, volunteering, awards and
anything else. Each person can list as many of each as they like.

## How it works

| Who | Where | What |
|---|---|---|
| Anyone | `/alumni` | The alumni list, with **Add or update my entry** for alumni. The list itself shows on a joined team phone or for a signed-in alumnus. |
| Alumnus, first visit | `/alumni/me` | Types the **alumni code** (from a mentor), their name, and a PIN they choose (6–12 digits). That adds their entry and signs them in. Everything else is optional: grad year, the FTC seasons they were on the team (a checklist), years in FIRST LEGO League, what they did, a note to future teams (shown as a quote), and their items. |
| Alumnus, later | `/alumni/me` | Signs in with their name and their own PIN. Edits their profile, adds or changes items, adds or changes their picture, changes their PIN. |
| Team | `/alumni` (Home → Alumni) | Sees the entries a mentor has shown. |
| Mentor | `/admin/alumni` (Home → Alumni entries) | Shows new entries to the team, approves pictures, hides or removes an entry, a picture or one item, gives a new PIN to someone who forgot theirs (shown once). |

Signed-in alumni can see the board too.

## Privacy and safety

- **Separate from the team.** An alumni sign-in has its own cookie (`st_alumni`, 60 days) and opens only that person's
  entry and the board. It never opens team pages, the roster, or students' notes.
- **Mentors see new entries first.** A new entry is *pending* until a mentor shows it, because the board is read by
  students who are minors.
- **Not public.** The board needs a joined team phone or an alumni sign-in.
- **Pictures wait for a mentor**, like every photo the team shows students: a new or changed picture is hidden from the
  board until a mentor approves it. The phone shrinks it to 800 px first; the server takes only JPEG, PNG or WebP (checked
  by the file's first bytes, so no SVG or script), up to 3 MB, and stores it in R2 under `alumni/<id>/`. Pictures are
  never sent to an AI.
- **No contact fields.** There's no email or phone box. An item may carry one optional `https://` link.
- **PINs.** Only a salted hash is stored (`alumni:<id>:<PIN>`). Ten wrong codes or PINs from one IP in 10 minutes
  lock that IP out for the rest of the window. Signing in with an unknown name and with a wrong PIN gives the same
  answer, so names can't be fished for. Changing a PIN signs out the person's other browsers; a mentor's reset signs out all of them.

## Setting it up

1. Choose an alumni code, different from the team code, and set it as a Worker secret:
   `npx wrangler secret put ALUMNI_CODE` (the secret's name comes from `alumniCodeSecret` in the join-code plug-in).
2. Share the code and the `/alumni` link (alumni tap **Add or update my entry**) with alumni privately, for example by email from a mentor. Don't post it in
   public places.
3. Check Home → Alumni entries now and then, and show the new ones. Or get an email each time something waits:
   set up `docs/alumni-notify.gs` on the team Google account (steps at its top) and the Worker secrets
   `ALUMNI_NOTIFY_URL` and `ALUMNI_NOTIFY_TOKEN`. ShopTalk then posts there for each new entry and each new or changed
   picture, and the script emails the team account a link to Alumni entries. Edits that need no approval send nothing.

To stop new sign-ups, delete the secret; existing alumni can still sign in with their PINs.

Data: `alumni`, `alumni_items`, `alumni_sessions` (migrations 0016, 0017), pictures in R2. Rules: `src/shared/alumni.ts`. Routes:
`src/worker/alumni.ts`. Tests: `test/alumni.test.ts`.
