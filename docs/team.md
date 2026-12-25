# Our team: member profiles

Current team members tell each other what they do and what they're into. When someone leaves the team, a mentor moves
their profile to the alumni page (docs/alumni.md).

| Who | Where | What |
|---|---|---|
| Team member | `/team/me` (Our team → Edit my profile) | With their own PIN on: what they do on the team, the FTC seasons they've been on the team, years in FIRST LEGO League, interests and hobbies (as many as they like), future plans, and a picture. All optional. |
| Team | `/team` (Home → Our team) | Profiles a mentor has shown. A member also sees their own, marked as waiting, until then. |
| Mentor | `/admin/members` (Home → Team profiles) | Shows or hides profiles, approves, hides or deletes pictures, and moves someone who left to alumni. |

## Names and privacy

Most members are minors.

- **Names come from the roster:** first names or nicknames only, set by mentors (`/admin/roster`). A profile can't
  change the name.
- **No surnames, schools, places, links or contact details.** The editor says so, and there are no fields for them.
- **Team only.** Every route needs a joined team phone. Editing needs that member's own PIN.
- **Mentors first.** A new profile, and every new or changed picture, waits for a mentor, like all photos students see.
  Pictures are never sent to an AI.

## Leaving the team → alumni

People leave for different reasons (graduated, moved away, other), so a mentor decides when, not a date. **Move to
alumni…** on Team profiles:

1. Makes a **pending** alumni entry from the profile: name, the year they finish high school (if the mentor gives it),
   role, seasons, FLL years, interests (as hobbies), future plans (as "Plans when I left the team"), and the picture
   (keeping its approval).
2. Shows the mentor a **one-time alumni PIN** to hand over privately. They sign in at /alumni → Add or update my entry
   with their name and that PIN, and can change it there.
3. Takes them off the active roster and turns off their personal PIN (phones unlocked with it lock). Old notes and
   quests keep their name. The member profile is removed.

The alumni entry shows on the alumni list once a mentor shows it under Alumni entries. If an alumni entry already uses
the same name, ShopTalk asks the mentor to rename them on the roster first (e.g. add a last initial).

Data: `member_profiles`, `member_items`, and `roster.left_at / left_reason / alumni_id` (migration 0019); pictures in
R2 under `members/<roster id>/`. Rules: `src/shared/members.ts`. Routes: `src/worker/members.ts`. Tests:
`test/members.test.ts`.
