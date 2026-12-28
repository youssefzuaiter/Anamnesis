# Roadmap

Features to add to Anamnesis, in the order they should be built, **one at a time**.
How each one is built is in [`CLAUDE.md`](CLAUDE.md) under "Building features, one at a
time". To build the next one, tick it off here when its pull request is merged.

Sizes: **S** is hours, **M** a day or two, **L** about a week. Tags say what extra care a
feature needs:

- **demo**: it changes how something looks, so show a design demo and get a yes first.
- **security**: it touches sign-in, user input, files, a token or an outside request.
- **migration**: it changes the database; migrations must keep the previous release working.
- **ops**: it changes how the app is run (containers, jobs, the runbook).
- **model**: it depends on the local model; measure it with the evals, never assume.
- **paid?**: a paid option exists; say so before building toward it, and build the free one.

Everything here uses the free, self-hosted stack: Postgres, Ollama and the existing
services. Nothing may need a paid API key.

## A. Quick wins

- [x] **1. Maths and code highlighting in notes** (S). Render `$...$` and `$$...$$` with KaTeX
  (free, local) and highlight fenced code, in the reading view. Fall back to the raw text
  if a formula is invalid, never an error page. Check the editor's own preview too.
- [x] **2. Note templates** (S, demo). Lecture, Cornell, paper summary, meeting. A picker on
  "New note"; the templates are data, not code, so adding one is one entry.
- [x] **3. Keyboard shortcuts and a `?` cheat-sheet** (S, demo). Go-to shortcuts (g then n for
  notes, and so on) beside the existing ⌘K and ⌘J. Never fire inside a text field.
- [x] **4. Daily note and end-of-day carry-over** (S to M, demo, migration?). One note per day,
  prefilled with that day's schedule and open tasks. "Shut down day" moves unfinished tasks
  to tomorrow in one confirmed step.

## B. Study value

- [x] **5. Exam-prep planner** (M, demo). Pick an assessment; schedule review blocks backwards
  from its date into free gaps, add the due flashcards and the course's notes. Pure
  arithmetic like `lib/day-planner.ts`, no model. Propose, then confirm, then re-derive on the
  server, the same shape as Plan my day.
- [x] **6. Scope assistant questions** (S, model). Restrict retrieval to one course, project or
  note. The evals must show another account's data still never enters the context.
- [x] **7. Link suggestions and unlinked mentions** (M, model?). "This note is close to X, link
  it?" from the existing embeddings. Suggestions never write a link by themselves.
- [x] **8. GPA and CGPA tracker** (S to M, demo, migration). Credits per course, a scale, a
  target. Pure arithmetic in `lib/`, unit-tested.
- [x] **9. Cloze cards, per-course decks, cards from selected text** (M, migration).
- [x] **10. "Quiz me" mode** (M, model, depends on 9). Questions from a note or course using
  cards and retrieval. Measure answer quality; do not assert on wording.

## C. Data you own

- [x] **11. Complete the JSON export** (M). It still omits courses, assessments, flashcards,
  note versions, conversations and messages, attachments and calendar subscriptions
  (see "Data export" in `CLAUDE.md`). A private calendar feed URL is a secret: decide what
  to do with it before exporting it.
- [x] **12. Markdown vault export and import** (M, depends on 11). A zip of `.md` files with
  `[[links]]` and attachments that Obsidian opens, and a way to restore from it (see "Markdown vault"
  in `CLAUDE.md`).
- [x] **13. Calendar feed export** (S to M, security). A read-only `.ics` URL with an
  unguessable token so a phone calendar shows tasks and events. Store only a hash of the
  token, allow rotating it, and treat the URL as a bearer secret.

## D. Planning depth

- [x] **14. Subtasks and checklists** (M, migration). Progress rollups must keep counting each
  task once (see "Goals"). Built as a checklist of steps that belong to a task, not as child
  tasks, so no rollup changes (see "Task checklists" in `CLAUDE.md`).
- [x] **15. Kanban view for projects** (M, demo). To do, In progress and Done by the existing
  task status, no migration; see "Project board" in `CLAUDE.md`.
- [x] **16. Hourly week and day grid** (L, demo). Drag to move, drag the edge to resize a time
  block, a task dropped on the grid lands where it is let go (Month still lands at 09:00); no
  migration; see "Hourly calendar grid" in `CLAUDE.md`.
- [x] **17. Repeating items: edit this and future** (M, migration?). Today a series is
  materialised rows with a shared `recurrenceId`; keep that model. No migration; see
  "Editing this and later occurrences" in `CLAUDE.md`.
- [x] **18. Study time per course** (S to M, demo). From the existing timer and opt-in focus
  data. Present it as an observation, never a claim about the person. The existing data could
  not be grouped by course, so it records two kinds of time, each opt-in; see "Study time per
  course" in `CLAUDE.md`.

## E. Reach beyond the open tab

- [x] **19. Reminders when the app is closed** (M, ops, security). Done with self-hosted ntfy
  reached over Tailscale and a scheduler inside the app; see "Reminders when the app is closed" in
  `CLAUDE.md`. The original note follows. Reminders are polled only
  while the dashboard is open. There is no job runner, so say what fires this. Choose between
  self-hosted ntfy (a container plus a phone app) and Web Push (needs HTTPS and a service
  worker, which the app deliberately does not have); both are free. Use the `council` skill.
- [x] **20. Web clipper** (M, security). Paste a link, save the readable article as a note with
  its source. Reuse the SSRF guard (`assertFetchableUrl`); cap size and time. The guard was
  replaced by `lib/safe-fetch.ts` (DNS checked at connect time, redirects re-checked), which calendar
  subscriptions use too; see "Web clipper" in `CLAUDE.md`.
- [x] **21. PWA share target** (S to M, ops, depends on HTTPS in F). Share a page from a phone
  into Anamnesis. Needs HTTPS. iPhone Safari has no share targets, so the owner chose an iOS Shortcut
  that opens `/share` (the clip card, prefilled); the manifest target serves Android and desktop. HTTPS is
  Tailscale Serve; see "Sharing a page in" in `CLAUDE.md`.
- [x] **22. References and citations** (M to L, migration). Store papers, cite them in notes
  with `[@key]`, import BibTeX, build a bibliography. Useful for report writing. Formatted here in APA 7
  (the owner declined citeproc's CPAL/AGPL licence); see "References and citations" in `CLAUDE.md`.
- [x] **23. Assistant proposed edits** (M, model, security). "Append this summary to the
  note", "reschedule this task". Still confirm-first and audited. The assistant is
  create-only today; widening that is a deliberate, measured change. Two edits, targets found by
  title among your own rows, measured with the evals; see "Assistant proposed edits" in `CLAUDE.md`.
- [x] **24. Summarise a PDF or long note into a new note** (S to M, model). A proposal the user
  confirms, like any other. Read in sections; each section's points kept only if the note's words back
  them; no model-written overview (measured wrong 2 of 3); see "Summarise a note" in `CLAUDE.md`.

## F. Before it faces the internet

- [x] **25. Control registration** (S, security). An invite code or an off switch; today anyone
  who can reach `/register` can make an account.
- [x] **26. Two-factor sign-in (TOTP)** (M, security, migration). Recovery codes; keep login
  failures indistinguishable from unknown accounts.
- [x] **27. Session list and sign out everywhere** (S to M, security).
- [x] **28. Encrypted off-machine backups** (S to M, ops, paid?). Encrypt first, then copy. An
  external drive is free; cloud storage costs money, so say so before building toward it.
- [x] **29. Error and uptime alerts** (S, ops). Reuse whatever 19 chose (ntfy: the app token may publish to `anamnesis-*`).

## G. Added 2026-10-28

Free and self-hosted, like everything above. Numbered in the order they were added; the
order below is the order to build them in, which keeps each dependency pointing backwards.

- [x] **30. Content-Security-Policy header** (S, security). The app sends none, and notes now
  render maths and code. Read the CSP guide in `node_modules/next/dist/docs/` first. The
  inline theme script in `src/app/layout.tsx` needs a nonce or a hash, and KaTeX's stylesheet
  and fonts must keep loading. Start in report-only mode to see what it would block, then
  enforce; the e2e suite must pass under it.
- [x] **31. Weekly review** (S, demo). A read-only page: tasks finished, notes written, how
  goals and courses moved, what is overdue and what comes next week. Plain queries over the
  existing repositories; no model, and nothing is written.
- [x] **32. Notes that come back** (S). A dashboard card with one older note ("on this day",
  or one not touched for a while). Use `updatedAt`; a "last opened" column would be a
  migration for a small nicety.
- [x] **33. TODO lines become tasks** (M). Find unchecked `- [ ]` lines and `TODO:` lines in a
  note and propose tasks. Propose, confirm, then re-validate on the server, the same shape
  as Plan my day. The parsing is pure and lives in `lib/`. Decide what happens when the note
  is edited later so a line is never proposed twice.
- [x] **34. Print-ready notes** (S, demo). A print stylesheet for a note and for a course's
  notes: no app chrome, black on white whatever the theme, maths and code still legible. The
  browser's "Save as PDF" does the rest, so nothing needs hosting.
- [x] **35. Restore from your JSON export** (M, security, depends on 11). Import an export
  file with a preview of what would change before anything is written. The file is client
  input: every row is re-owned by the session's user, every id re-checked, and a user id or
  `passwordHash` in the file is never trusted. Importing twice must not duplicate anything.
- [x] **36. Duplicate-note cleanup** (M, model, builds on 7). Pairs of notes whose embeddings
  are very close, on a review page: keep both, or merge (the other goes to the trash and its
  links are re-pointed). Measure the similarity threshold on real notes the way
  `RELEVANCE_FLOOR` was measured. Never merge without a confirmation.
- [x] **37. Notion import** (M, security). Notion's Markdown and CSV export is free. Pages
  become notes, a database becomes a course or a project (the user chooses), and internal
  links become `[[wiki links]]`. Reuse the size and type caps of `/notes/import`.

## Study features (2026-11-15)

Eight more, chosen with the owner after the numbered list ended. One at a time, in this order; the ones tagged *demo* are shown as a design and wait for a yes first.

- [x] **38. Exam readiness card** (S, demo). Today's "Next exam" becomes a readiness card: days left, review sessions done of planned and the next one, cards due for the course, the mark so far and the best possible. Read only, no migration. (The mark the exam must reach was in the design and was left out: no target is stored.)
- [x] **39. Study streaks and stats page** (M, demo). One page: a weekly chart of what the app already records (study time, cards reviewed, tasks finished) and a streak. A day counts when at least one of them happened; nothing nags.
- [x] **40. Focus timer on a task** (M, demo). A Pomodoro-style timer started from a task that logs its minutes to the task's course through the existing study-time record, off unless started, with the existing reminder channel for "time is up".
- [x] **41. Ask about a PDF with page references** (M, model). An imported paper keeps its page of origin per passage, and "ask about this paper" answers with the pages it used. Builds on the PDF import and the scoped assistant.
- [x] **42. Weak-spots deck** (S to M, model?). Cards you keep failing and quiz questions you missed, collected into one deck to review. No new scheduling: it only selects from what SM-2 and the quiz already record.
- [x] **43. Paper reading tracker** (M, demo). To read, reading, done, with a one-line takeaway, linked to the note and the reference. A thin layer over references.
- [x] **44. Weekly goals** (S, demo). A small target such as "three study sessions this week", checked automatically against what the app counts. Needs one additive table.
- [x] **45. Home-screen quick capture** (S). A one-tap "add to inbox" shortcut for the phone's home screen, over the capture that already exists.
- [ ] **46. First real deploy** (M, ops, security). Run Anamnesis somewhere other than the development Mac: the release workflow, the backups, the phone alerts and the alert watcher working together, checked from a phone. Nothing here is new product; it proves what is already built. Builds on `ops/README.md` and `ops/rehearse.sh`.
- [x] **47. Card browser and editor** (S to M, demo). One page that lists every card, searchable and filterable by course, note and kind, with edit and delete. Today a card can be neither edited nor deleted outside a review session.
- [x] **48. Cram mode per course** (S, demo). Before an exam, one button on a course builds a deck from that course's cards, weakest first, whether or not they are due. It only selects, as the weak-spots deck does.
- [x] **49. Missed quiz questions become cards** (S to M, model, migration?). After a quiz, "Keep as a card" on a question that was missed, so a generated question joins the deck and the weak-spots deck can hold it.
- [x] **50. Syllabus to assessments** (M, model, demo). From an imported syllabus note, propose the course's assessments with names, weights and dates, for the person to edit and confirm. Nothing is saved before confirming.
- [x] **51. Plan my week** (M, demo). Spread open tasks across the free time of the whole week with the day planner's gap rule, as a proposal to confirm, never moved silently.
- [x] **52. Week grid opens at working hours** (S). The hourly week and day grid opens at 00:00, so a day's 09:00 events are below the visible area until you scroll. Open near the first event, or at the current time.
- [x] **53. Board focus flake** (S, tests). `board.spec.ts` "by keyboard, a Move button works and focus follows the card" fails intermittently on CI (a different run each time). Find the cause, and fix the board or the test.
- [x] **54. Calendar sync, the free way first** (M, security). **Built: the free first step (scheduled reads of the secret iCal address, provider names, failure notes, the source of each event). The two-way OAuth connection is not built.** Bring a student's Google Calendar and Outlook / Teams calendar in without typing: start with the calendar's own secret iCal address (no login, no developer account, no cost), read on a schedule through the feed import the app already has, and show which events came from where. A two-way connection (OAuth with Google Calendar or Microsoft Graph, so the app can also write planned blocks back) is a second step and needs an app registration with each provider: say so, and what it costs, before building it.
- [x] **55. Assignments arrive on their own** (L, model, security, needs a decision). When a teacher posts an assignment or an announcement in Teams, Google Classroom or an email, it becomes a proposed task or assessment (name, course, due date) to confirm, so the student does not copy it by hand. The honest limit to settle first: reading Teams assignments through Microsoft Graph usually needs the university's admin to consent to an app, which a student often cannot get; the routes that need nothing from the university are the calendar feed (item 54), a forwarded email address the app reads, and pasting a post into the existing capture box (which can already read a date). Decide which routes before building any. **Built: the paste route only** (a Tasks-page card; Teams Graph and a forwarded-email address are deliberately not built, see CLAUDE.md "Assignments from a pasted post").
- [x] **56. School, work, or both** (L, product, needs a decision). The app today is built for one student. Recommended shape, not two apps: one app and one database, with an area per kind of life (School, Work) that an account turns on. School keeps courses, exams, notes and assessments; Work gets projects, deadlines and meetings without the grading; a working student turns on both and the week plan, Today and the calendar see both, with a filter to look at one. Cheaper and safer than two versions (one codebase, one set of tests, nothing to keep in step, and the working-student case is just both areas on). Split only if a real reason appears. **Built:** an Areas setting, the menu, and a School/Work filter on Today; the filter on the calendar and the week plan is not built (see CLAUDE.md "School, work, or both").
- [x] **57. Translate a note** (S to M, model). A Translate button on a note makes a new note in the language chosen, linked back to the original, as a proposal to read first: it never overwrites the note. Maths (`$...$`), code blocks, `[[wiki links]]` and addresses are taken out before the text is translated and put back after, in code. The engine is the open question and is settled by measuring, not by choice: the local model (llama3.2:3b, weak at translation, Turkish unmeasured), a self-hosted translation service such as LibreTranslate or Argos in Docker (free, offline, handles Turkish; one more service and about 1 to 2 GB), or a paid API such as DeepL or Google (best quality, costs money and sends notes off the machine: only if the owner approves). Start with the self-hosted service, keep the local model as the fallback, and compare both on real notes first. The result is an ordinary note, so search, backlinks and the assistant already work on it. **Built:** the protection and the card, with the local model as the working engine and an optional self-hosted LibreTranslate behind `TRANSLATE_URL` (not pulled or run here; see CLAUDE.md "Translate a note" for the measured quality).
- [x] **58. Locked notes** (M to L, migration, security, needs a decision). A note can be locked with its own password and shown only after unlocking. First decide what is being protected: (1) someone at an open laptop or phone (a gate in the app) or (2) the database and backups (real encryption). Recommended: encrypt the note's content with a key derived from the password (scrypt, AES-256-GCM), so the database and backups hold only ciphertext; unlocking keeps the key in the session for a few minutes; the title stays visible unless the owner wants it hidden too. This protects backups and a database leak, not a compromised running server (that would need client-side encryption, which costs the editor and every server-side feature). Consequences to decide and then enforce: a locked note is never embedded (an embedding reveals its content, so existing ones are removed when a note is locked), so search, the assistant, summaries, cards, quiz and translation work only while it is unlocked; version history, the JSON and Markdown exports, wiki links to it and attachments each need a rule; a forgotten password cannot be recovered (say so, and offer a printable recovery key). Run the council and a security review before building, and add the ops rule that every migration leaves the previous release working. **Built:** encryption with a data key wrapped by the password and by a recovery key; see CLAUDE.md "Locked notes" for every rule and what is not covered.
- [x] **59. Password generator** (S). A small tool in the browser, for choosing the password of a locked note (item 58) and any other: length, character sets, or a passphrase from a word list, with the strength shown as bits of entropy and a copy button. It runs entirely on the page with `crypto.getRandomValues`; nothing is generated on the server, stored or sent. It is not a password manager: the app does not keep passwords. **Built:** `/password`, linked from Settings and the lock card of item 58.
- [x] **60. Signature pad** (S, needs a decision). Ambiguous: (a) draw a signature with a mouse or finger on a pad and save it as a transparent PNG for forms and assignments, kept as an attachment on the account; (b) generate an email signature block for the Work area (item 56). Recommended: (a) first, drawn on a canvas in the browser, stored as a private attachment, never claimed to be a legally binding electronic signature. Ask the owner which is meant before building. **Built: (a)**, the drawn pad; (b) the email signature block is not built (see CLAUDE.md "Signature pad").


## Follow-ups after the 61 to 67 tour (2026-12-22)

Found by opening every new feature with sample data at 1280px (light and dark) and 375px. Items tagged *demo* are shown on the Design canvas, with a colour pass like the Canvas one, and approved before any code. Numbered after 67 but independent of it: they can be built before, between or after the three open pull requests (65 to 67), and 70, 71 and 74 need those merged first.

- [x] **68. Clean previews** (S). Note previews on Today, canvas cards, lists and collections show raw Markdown (`# Summary`, `> [!tip]`, `![[Note#Heading]]`). One pure helper strips headings, callout markers, embeds, wiki-link brackets, table pipes and fences for every preview, with unit tests.
- [x] **69. Embed of a heading that also has a block id** (S). `![[Note#Heading]]` said "not found" when the heading line also ended in `^id` (seen with one sample note; cause not yet found). Reproduce first, then make the heading match ignore a trailing `^id`.
- [x] **70. Canvas on a phone, and a colour pass** (M, demo, depends on 65). The toolbar stacks into four rows at 375px, the Ask button and tab bar cover the board, and the "Nothing selected" panel sits below it. Compact the toolbar, show the panel only when a card is selected, and give cards a colour by kind (note, task, image, text) and an optional colour the person picks, with the kind still said in words.
- [x] **71. Colour and design pass over the new features** (M, demo, depends on 62 and 67). Collections, the "Coming back today" card, the folder sync card and the properties box are all grey on grey. Coloured select options (a small fixed palette, stored with the property's options), colour for due and overdue, a calmer folder sync card (it has a heavy dark outline the other Settings cards lack), light and dark and a phone.
- [x] **72. Collections: drag on the board, and tabs** (L, demo, migration, depends on 62). Drag a board card to another column to change its select property (the keyboard and phone use Move buttons, as the task board does); several views of one collection as tabs (needs a stored list of views, additive).
- [x] **73. Canvas: add a whole collection, and export as an image** (M, depends on 65). "Add every note in this collection" as cards (capped, nothing copied); download the board as a PNG.
- [x] **74. Resurface: more places, and a phone alert** (M, depends on 67). A "Due to revisit" column in collection tables, "Bring this back later" in the command palette, and a push through the ntfy setup of item 45 (off unless that is configured).
- [x] **75. The dev "1 Issue" badge on the canvas page** (S). A red badge showed on the canvas board in `next dev`; the console held only the old logo-preload warnings, so the cause is unknown. Find it, and check whether `main` shows it too.
- [x] **76. Small polish** (S). The gap before "Bring this back later" in a note's toolbar; a board's "No value" column hidden while empty (the empty-column half is done, in 71's pull request; the gap before "Bring this back later" is not).

## Notion and Obsidian, combined (2026-12-22)

Chosen with the owner after comparing the app with both: Obsidian's plain, linked files and ownership, plus Notion's structure. One at a time, in this order; each builds on the one before. Free and self-hosted, like everything above.

- [x] **61. Note properties** (M, demo, migration). Typed fields on any note (text, number, date, select, checkbox, link to a note), set from the note page. Stored as one nullable JSON column on the note plus a per-account list of property definitions, so the previous release keeps working; the Markdown vault export writes them as frontmatter. The foundation for 62.
- [x] **62. Collections with views** (L, demo, depends on 61). A saved filter over notes (by tag, course, project, property) shown as a table, a board grouped by a select property, a calendar by a date property, or a gallery. Like a Notion database, but over plain notes. Nothing new is stored but the saved filter and the chosen view.
- [x] **63. Slash menu and callouts in the editor** (M, demo). A `/` menu, callouts, toggles and editable tables on top of the Markdown textarea. Markdown stays the source of truth.
- [x] **64. Embeds and block references** (M). `![[note]]` shows one note inside another; a link can point at one paragraph. Locked notes are never embedded.
- [x] **65. Canvas** (L, demo). A free-form board where notes, tasks and images are cards joined by lines. Cards point at the real thing (nothing copied); an image card points at an image already attached to a note. See CLAUDE.md "Canvas".
- [x] **66. Obsidian folder sync** (L, security). Keep a folder of Markdown files in step with the app (the export exists; this is import and watch), with a preview before anything is written.
- [x] **67. Notes that resurface on a schedule, and "ask this collection"** (M, model). Spaced reminders for ideas, and a scoped assistant over one collection.

## Everyday use and scale (2026-12-23)

Chosen with the owner from a survey of what the app still lacks. All free and self-hosted. Suggested order: 77, 78, 80, then 81 and 88.

- [x] **77. Autosave and draft recovery** (M, security). Closing a tab while editing a note lost the text with no warning. Unsaved text is kept in the browser and offered back; Save still decides what the note says. See CLAUDE.md "Drafts of unsaved text".
- [x] **78. Warn when a note was changed elsewhere** (S). The last save silently replaced the other one, and the older text was only in History. Such a save is now refused, and the editor shows the newer version and asks which to keep. See CLAUDE.md "A save over a newer version".
- [x] **79. A proper error page** (S). A failure showed the framework's page, and a database outage looked like being signed out. Both now say so, with "Try again". No `loading.tsx`, on purpose. See CLAUDE.md "A page that fails".
- [x] **80. Suggest note titles when typing `[[`** (S). A list of matching titles in the editor, by keyboard and touch, like the `/` menu.
- [x] **81. Paste or drop an image into a note** (M, security). Goes through the existing attachment checks and writes the Markdown for it.
- [x] **82. Live preview beside the text** (M, demo). The rendered note next to the editor on a wide screen, a switch on a phone. With it: press a part to go to its text, tick tasks, problems named, ⌘E, a movable divider, full screen and an outline. See CLAUDE.md "The preview beside the text".
- [x] **83. First-run guide with sample data** (M, demo). A short tour and a removable sample workspace for a new account. With it: five first steps, a practice note, a fitting sample for School, Work or both, assistant questions the notes can answer, and empty pages that say how to begin. See CLAUDE.md "The first-run guide and the sample data".
- [x] **84. Simpler menu** (S, demo). Hide the pages you do not use; they stay reachable from the command palette. With it: quick buttons, every page in the palette, and a button for the palette on a phone. See CLAUDE.md "The simpler menu".
- [x] **85. Better assistant search** (M, model). Exact words plus meaning; today it is vectors only (`src/lib/vector.ts`). Measure on real questions before and after. Names and codes: 5 of 12 found before, 12 of 12 after, on questions held back for the test. See CLAUDE.md "Searching by words as well as meaning".
- [x] **86. FSRS card scheduling** (M, migration). Beside SM-2, switched on by the owner, with existing cards carried over. See CLAUDE.md "Two card schedules".
- [x] **87. OCR for photos and scans** (M, model). Local only, so the text can be searched and cited. See CLAUDE.md "Text in photos and scans".
- [x] **88. Test with 10,000 notes, then fix what is slow** (M, migration). Many lists read every row and text search had no index. Measured first; text search, the note page and the graph were fixed. See CLAUDE.md "Ten thousand notes".
- [x] **89. Make the tests reliable** (M). 4 of the last 20 `main` runs failed; the two traced were mistakes in the tests.
- [x] **90. Automatic accessibility checks** (S). axe over every page, in both themes and at both sizes, in CI. What it found was fixed. See CLAUDE.md "Automatic accessibility checks".
- [ ] **91. Offline use on the phone** (L, demo, security). Later: there is no service worker, on purpose, until what may be stored on the device is decided.
