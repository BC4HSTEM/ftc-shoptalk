# The notebook in Canva

ShopTalk can hand the documentation notebook to Canva in two ways. Both are for mentors (unlock with the
mentor PIN), or a team member whose personal PIN opens **Canva export**, and both leave the team's engineering portfolio alone: you build pages in a **separate** Canva
design, then copy the pages you want into the portfolio yourself.

Open **Home → Notebook**, pick the season, and use the line under **Export**:

- **Bulk Create CSV** downloads `notebook-canva-<season>.csv`.
- **Notepad to print as PDF** opens the engineering notepad in a new tab.

Add `&from=YYYY-MM-DD&to=YYYY-MM-DD` to either link to export a date range, such as one competition's prep.

## What goes in

Only reviewed entries:

| Entry | Included when |
|---|---|
| Notes (voice or typed) | a mentor **published** it (the Publish button in the notebook) |
| A note's PARTY entry | a student **checked** it. An unchecked AI draft is never exported; the note's own words are used instead |
| PARTY commits | always (GitHub already checked their format) |
| Measurements | always (numbers, with pass or fail) |

Photos a mentor **approved** (the Approve button under each photo in the notebook) of published notes are
included as links: the same public links the team website's notebook uses, so the export shares nothing new.
A photo link stops working if a mentor hides the photo or unpublishes the note. Photos need ShopTalk's photo
storage (R2); photos not approved, or kept only on a phone, are counted but not included.

**Videos never go to Canva.** Approved videos of published notes are only on the team website.

No audio, no join code and no PIN. Names are roster names, which are first names only.

## 1. Notebook pages with Bulk Create

The CSV has **one row per notebook page**: one practice day, one robot, one mechanism (plus one page per day
for the field build). Its columns become Canva's data fields:

| Column | What it holds |
|---|---|
| `page`, `page_ref` | page number, and "2026-12-13 · Green Bot · Intake" |
| `date`, `date_long` | 2026-12-13, and "Sunday, December 13, 2026" |
| `session_summary` | what the whole practice did |
| `bot`, `mechanism` | the robot and mechanism on this page |
| `party_steps`, `party_step`, `party_step_name` | the PARTY letters on this page ("R · T · Y"), and the step with the most work |
| `summary` | how many notes, commits and measurements, by whom |
| `p_notes` … `y_notes` | the words for each PARTY step: one tab per step in your design |
| `dev_notes`, `build_notes` | code work and hardware work, one bullet each, with who did it |
| `measurements` | each measurement with its target and pass or fail |
| `next_steps`, `root_cause` | from PARTY commits |
| `team_members`, `photos` | first names; how many photos the page has ("6 photos, 2 more in ShopTalk, 1 not approved or not uploaded") |
| `photo_1` … `photo_4` | links to the page's first four approved photos, oldest first (empty when there are fewer) |

Long text is cut at a word with "…" so it fits a text box: 600 characters for the notes columns, 220 for the
summaries. The full words stay in ShopTalk and in the Markdown export.

In Canva:

1. Make a new design, for example **Engineering notebook page (ShopTalk)**. Do this once. Don't use the portfolio
   design itself.
2. Lay out one page: a title for `bot` and `mechanism`, the date, five tabs for P A R T Y, boxes for Dev and
   Build, measurements and next steps.
3. **Apps → Bulk create → Upload data** and choose the CSV.
4. Right-click each text box → **Connect data** → pick its column. For photos, add up to four image frames and
   connect them to `photo_1` … `photo_4`. If Canva won't take image links, open a link, save the photo and
   drag it into the page, or use the notepad below, which already shows the photos.
5. **Continue → Generate**. Canva makes one page per row in a new design.
6. Check the pages, then copy the ones you want into the portfolio (select a page, **Copy**, paste it into the
   portfolio). The portfolio itself is never changed by the export.

Each new export makes a new set of pages, so re-export after a practice and generate again; the template design
stays the same.

## 2. The engineering notepad (PDF)

The notepad is a printable page on graph paper in the team colours, with PARTY tabs down the side. The tabs
for the steps worked on that day are lit. There is one sheet per practice day: the day's overview, then each
robot and mechanism with its PARTY steps, Dev and Build, measurements, root cause, next steps and photos.
Let the photos load before you print.

1. Open **Notepad to print as PDF**.
2. Print, choose **Save as PDF**, paper size **Letter**, margins **None**, and turn on **Background graphics**.
3. In Canva, **Upload** the PDF. Each sheet becomes an editable page in its own design.
4. Copy the pages you want into the portfolio, as above.

A long practice day may run onto a second printed page; a mechanism's block never splits across two.
