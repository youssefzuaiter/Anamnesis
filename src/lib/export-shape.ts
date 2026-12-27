// What the JSON export promises. Pure data and one pure function: no Prisma, no React, so the
// promises can be checked against the schema and the payload without a database in the way
// (`tests/integration/export.test.ts` does exactly that). Adding a model, or a column worth
// leaving out, without touching this file fails that test.

/** Version 1 was the export before this field existed. */
export const EXPORT_FORMAT_VERSION = 2;

/** Prisma model name to the key it has in the file, for every model with a `userId` that is exported. */
export const EXPORTED_MODELS: Readonly<Record<string, string>> = {
  UserProfile: "profile",
  Project: "projects",
  Goal: "goals",
  Note: "notes",
  Task: "tasks",
  TaskChecklistItem: "checklistItems",
  Event: "events",
  EntityLink: "links",
  FocusTelemetry: "focusTelemetry",
  StudySession: "studySessions",
  AuditEvent: "auditEvents",
  Course: "courses",
  Assessment: "assessments",
  Flashcard: "flashcards",
  NoteVersion: "noteVersions",
  Conversation: "conversations",
  Message: "messages",
  Attachment: "attachments",
  Reference: "references",
  WeeklyGoal: "weeklyGoals",
  PropertyDefinition: "propertyDefinitions",
  Collection: "collections",
  Canvas: "canvases",
  CanvasCard: "canvasCards",
  CanvasLine: "canvasLines",
  CalendarSubscription: "calendarSubscriptions",
};

/** Models with a `userId` that are deliberately not in the file, and why. */
export const NOT_EXPORTED: Readonly<Record<string, string>> = {
  WorkspaceEmbedding:
    "Derived from the exported text and rebuilt on request (Settings, Rebuild search index); its vector column cannot be written as JSON.",
  NoteSync:
    "Which file in a sync folder on this server each note is paired with: a fact about this machine's folder, meaningless on another server (the folder sync pairs notes again from their titles).",
  NoteResurface:
    "A schedule for when to be shown a note again; it points at note ids that are new after a restore, and a schedule that starts over is no loss (ask again from the note's menu).",
  AuthSession:
    "Which browsers are signed in to this server right now: the server's security state, not the person's data, and meaningless on another server.",
  RecoveryCode:
    "Hashes of the one-time codes for two-factor sign-in: credentials, so they never leave the database.",
  DuplicateDecision:
    "A choice about two notes' ids (\"these are not duplicates\"); ids are new after a restore, so it would mean nothing there. The cleanup page offers a pair again.",
  ActiveTimer:
    "The focus timer running right now, if any: a moment-to-moment state of this server, not the person's data. The study time it saves is exported with the study sessions.",
  CardReview:
    "A log of when each card was reviewed, kept for the stats page. The cards keep their own schedule (and it is exported); a restore starts the log again.",
  Signature:
    "Drawn signatures are PNG files on this server's disk; the table holds only their records, which mean nothing without the files, and the files are not in a JSON export (the same as attachment files). Download each one from the Signature page.",
  Passkey:
    "A passkey's credential id and salt mean something only to this server and the device that made it; a note's wrap under it is in the note's locked text, which a restore skips anyway. Register the device again on the new server.",
  ReminderDelivery:
    "A log of which reminders this server already sent, kept only so a restart does not send them twice; it means nothing to another server and is deleted after 30 days.",
};

/** Columns of an exported model that are deliberately left out, and why. */
export const OMITTED_COLUMNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  User: {
    passwordHash: "A credential: it never leaves the database, in an export or anywhere else.",
    totpSecret: "The sealed key of the account's two-factor sign-in: a credential, so it never leaves the database.",
    totpLastStep: "Bookkeeping that stops an authenticator code being used twice; it means nothing outside this server.",
    totpEnabledAt: "Whether sign-in asks for a second factor is a property of this server's security setup, not of the person's data; a file never turns it on elsewhere.",
  },
  CalendarSubscription: {
    url: "A feed address is a bearer secret (anyone holding it can read the timetable); only its host is exported, as `host`.",
  },
  UserProfile: {
    calendarFeedHash:
      "The stored form of the secret in the account's own calendar feed address; a file that holds it would let anyone who reads the file look the feed up. When the link was made is exported, as `calendarFeedCreatedAt`.",
    guide: "Which first steps were done and whether their list is hidden: the state of one screen on this server.",
    sampleData:
      "Which rows are the sample workspace, by id; ids are new after a restore. The rows themselves are exported like any others, and after a restore they are simply the person's own.",
  },
};

/** The same omissions in plain words, carried inside the file as `notIncluded` so it explains itself. */
export const NOT_INCLUDED: Readonly<Record<string, string>> = {
  attachmentFiles:
    "The files attached to notes are not in this file, only their records (name, type, size). The files themselves are in the backup's attachments archive.",
  calendarFeedUrls:
    "A calendar feed's address is a secret that lets anyone read your timetable, so only its host name is exported. The events it imported are in `events`.",
  calendarFeedLink:
    "The address of your own calendar feed is a secret and only a hash of it is kept, so it is not in this file and cannot be shown again. Make a new link in Settings.",
  searchIndex:
    "The search index is derived from your text and is rebuilt on request (Settings, Rebuild search index).",
  deletedItems:
    "Items in the trash, and everything that belongs to them, are not exported. Restore them from the trash first if you want them in a file.",
  signInPassword: "Your sign-in password is never exported, and neither is the scrambled form it is stored in.",
};

/**
 * One page of a table: `take` rows after `after`, the ordering value and id of the last row of the page
 * before (null for the first page).
 */
export type ExportPage = { take: number; after: { at: Date; id: string } | null };

/**
 * The rows after `after` in (ordering column, id) order, as a comparison of values. This is deliberately
 * not a Prisma `cursor`, which is the last row itself looked up again for each page: if that row is
 * deleted while the download runs, the next page is empty, and an empty page reads as the end of the
 * table. A value comparison needs no row to still exist. Prisma's `DateTime` is `timestamp(3)`, so a
 * JavaScript `Date` compares exactly.
 */
export function afterCreated(after: ExportPage["after"]) {
  return after ? { OR: [{ createdAt: { gt: after.at } }, { createdAt: after.at, id: { gt: after.id } }] } : {};
}

/** The same for the one table ordered by `recordedAt`. */
export function afterRecorded(after: ExportPage["after"]) {
  return after ? { OR: [{ recordedAt: { gt: after.at } }, { recordedAt: after.at, id: { gt: after.id } }] } : {};
}

/**
 * The host of a feed address and nothing else: no scheme, no `user:password@`, no port, no path,
 * query or fragment, which is where a feed keeps its secret. Null when there is no readable host.
 * A secret placed in the host name itself would still show; that is accepted and documented.
 */
export function feedHost(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "" ? null : host;
  } catch {
    return null;
  }
}
