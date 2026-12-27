import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { deleteAttachment } from "@/lib/attachment-store";
import { AREA_SETTINGS, parseAreas, type Areas } from "@/lib/areas";
import { askIdeas, guideSteps, onlyPractice, parseGuide, practiceDone, tidyDue, type Guide, type Step } from "@/lib/guide";
import { PRACTICE_NOTES, sampleSet, sampleWords, type SampleSet } from "@/lib/sample-data";
import * as guideRepository from "@/repositories/guide-repository";
import { SAMPLE_KINDS, type SampleKind, type SampleRow, type Tx } from "@/repositories/guide-repository";
import { setAreasSetting } from "@/repositories/profile-repository";
import { recalculateGoalProgress } from "@/services/goal-service";
import { recalculateProgress } from "@/services/project-service";
import { reindexEverything } from "@/services/reindex-service";

/**
 * Which rows are the sample workspace. `area` is null while there are only the two practice notes of someone who started empty. `mark` is a hash
 * of a row's words as they were written, so a row the person changed can be told from one they did not.
 */
const storedSample = z.object({
  addedAt: z.coerce.date(),
  area: z.enum(AREA_SETTINGS).nullable(),
  kept: z.boolean(),
  practiceId: z.string().nullable(),
  items: z.array(z.object({ kind: z.enum(SAMPLE_KINDS), id: z.string(), mark: z.string() })),
});
export type Sample = z.infer<typeof storedSample>;

/** Unreadable is the same as none: the rows are then simply the person's own. */
export function parseSample(raw: unknown): Sample | null {
  return storedSample.safeParse(raw).data ?? null;
}
const toJson = (sample: Sample) => ({ ...sample, addedAt: sample.addedAt.toISOString() });

const idsOf = (sample: Sample | null) => sample?.items.map((item) => item.id) ?? [];
const markOf = (row: SampleRow) => createHash("sha256").update(JSON.stringify(row.parts)).digest("base64url").slice(0, 16);

function isEdited(row: SampleRow, sample: Sample): boolean {
  if (row.touched) return true;
  // Doing the exercise is what the practice note is for; it becomes the person's own once it says something else.
  if (row.id === sample.practiceId) return !onlyPractice(row.parts[1]);
  return sample.items.find((item) => item.id === row.id)?.mark !== markOf(row);
}

const started = (raw: unknown): Guide => parseGuide(raw) ?? { hidden: false, done: [] };

/** What the pages need to mark sample rows. One read. */
export async function getGuideState(userId: string): Promise<{ areas: Areas; guide: Guide | null; sample: Sample | null; sampleIds: Set<string> }> {
  const row = await guideRepository.getGuideRow(userId);
  const sample = parseSample(row.sampleData);
  return { areas: parseAreas(row.areas), guide: parseGuide(row.guide), sample, sampleIds: new Set(idsOf(sample)) };
}

async function currentSteps(userId: string, areas: Areas, guide: Guide, sample: Sample | null): Promise<Step[]> {
  const ids = idsOf(sample);
  const [facts, practice] = await Promise.all([
    // The study samples come with one planned task; the work samples leave planning to the person, so planning one of those counts.
    guideRepository.stepFacts(userId, ids, sample?.area === "work" ? [] : ids),
    sample?.practiceId ? guideRepository.readNoteText(userId, sample.practiceId) : null,
  ]);
  return guideSteps(areas, { ...facts, practice: practice !== null && practiceDone(practice) }, guide.done);
}

const KIND_WORDS: Record<SampleKind, string> = { note: "note", task: "task", event: "event", course: "course", assessment: "exam", project: "project", card: "flashcard" };

/** `editedOne` names the edited row when there is exactly one. */
export type SampleView = { words: string; edited: number; editedOne: { kind: string; title: string } | null; area: Areas | null; ask: boolean };

/** What there is of the sample data now, or null when none of it is left. */
export async function getSampleView(userId: string, sample: Sample | null, now = new Date()): Promise<SampleView | null> {
  if (!sample) return null;
  const rows = (await guideRepository.sampleRows(userId, idsOf(sample))).filter((row) => row.live);
  if (rows.length === 0) return null;
  const words = sample.area === null ? `${rows.length} practice ${rows.length === 1 ? "note" : "notes"}` : sampleWords(guideRepository.countLive(rows));
  const edited = rows.filter((row) => isEdited(row, sample));
  const editedOne = edited.length === 1 ? { kind: KIND_WORDS[edited[0].kind], title: edited[0].parts[0] } : null;
  return { words, edited: edited.length, editedOne, area: sample.area, ask: tidyDue(sample, now) };
}

export type TodayGuide = { welcome: boolean; steps: Step[] | null; sample: SampleView | null; sampleIds: Set<string> };

/** The guide's part of Today. `empty` is whether the page has nothing else to show, so that an account with content is not looked through. */
export async function getTodayGuide(userId: string, empty: boolean, now = new Date()): Promise<TodayGuide> {
  const { areas, guide, sample, sampleIds } = await getGuideState(userId);
  const [welcome, steps, view] = await Promise.all([
    guide === null && empty ? guideRepository.hasNothing(userId) : false,
    guide && !guide.hidden ? currentSteps(userId, areas, guide, sample) : null,
    getSampleView(userId, sample, now),
  ]);
  return { welcome, steps, sample: view, sampleIds };
}

/** What the assistant offers to be asked; empty when there is no note to answer from. */
export async function getAskIdeas(userId: string, sample: Sample | null): Promise<string[]> {
  const ids = idsOf(sample);
  if (sample?.area && (await guideRepository.anyNote(userId, ids))) return askIdeas({ sampleArea: sample.area, practice: false, titles: [] });
  const [titles, practice] = await Promise.all([
    guideRepository.newestTitles(userId, ids, 3),
    sample?.practiceId ? guideRepository.readNoteText(userId, sample.practiceId) : null,
  ]);
  return askIdeas({ sampleArea: null, practice: practice !== null, titles });
}

/** Writes a set and returns the record of it. */
async function write(tx: Tx, userId: string, set: Parameters<typeof guideRepository.insertSample>[2], now: Date): Promise<Sample["items"]> {
  const made = await guideRepository.insertSample(tx, userId, set, now);
  const marks = new Map((await guideRepository.sampleRows(userId, made.map((m) => m.id), tx)).map((row) => [row.id, markOf(row)]));
  return made.map((m) => ({ ...m, mark: marks.get(m.id) ?? "" }));
}

/** The sample rows that are still there, and the practice note only while it can be opened. */
async function present(tx: Tx, userId: string, sample: Sample | null): Promise<{ items: Sample["items"]; practiceId: string | null }> {
  if (!sample) return { items: [], practiceId: null };
  const live = new Set((await guideRepository.sampleRows(userId, idsOf(sample), tx)).filter((row) => row.live).map((row) => row.id));
  const open = sample.practiceId !== null && (await guideRepository.readNoteText(userId, sample.practiceId, tx)) !== null;
  return { items: sample.items.filter((item) => live.has(item.id)), practiceId: open ? sample.practiceId : null };
}

/** Adds the sample workspace for `area`, once: asked again while it is there, it changes nothing. Returns the new rows' ids, to be indexed. */
export async function addSample(userId: string, area: Areas, now = new Date()): Promise<string[]> {
  return guideRepository.withGuide(userId, async (tx, stored) => {
    const guide = started(stored.guide);
    const before = parseSample(stored.sampleData);
    const { items, practiceId } = await present(tx, userId, before);
    if (before?.area && items.length > 0) return { guide, result: [] };

    const set: SampleSet = sampleSet(area, now);
    const notes = practiceId ? set.notes.slice(0, -1) : set.notes;
    const added = await write(tx, userId, { ...set, notes }, now);
    const practice = practiceId ?? added.filter((item) => item.kind === "note").at(-1)?.id ?? null;
    return {
      guide,
      sampleData: toJson({ addedAt: now, area, kept: false, practiceId: practice, items: [...items, ...added] }),
      result: added.map((item) => item.id),
    };
  });
}

/** Records how a new account starts. `sample` also adds the sample workspace; its new ids come back to be indexed. */
export async function startGuide(userId: string, area: Areas, withSample: boolean, now = new Date()): Promise<string[]> {
  await setAreasSetting(userId, area);
  if (withSample) return addSample(userId, area, now);
  return guideRepository.withGuide(userId, async (_tx, stored) => ({ guide: started(stored.guide), result: [] }));
}

/** The practice note to open, made (with a second note to link to) if there is none. */
export async function openPractice(userId: string, now = new Date()): Promise<{ noteId: string; added: string[] }> {
  return guideRepository.withGuide(userId, async (tx, stored) => {
    const before = parseSample(stored.sampleData);
    const { items, practiceId } = await present(tx, userId, before);
    if (practiceId) return { result: { noteId: practiceId, added: [] } };

    // With other sample notes there is already something to link to.
    const notes = items.some((item) => item.kind === "note") ? PRACTICE_NOTES.slice(0, 1) : PRACTICE_NOTES;
    const added = await write(tx, userId, { notes: [...notes].reverse(), tasks: [], events: [], cards: [] }, now);
    const noteId = added[added.length - 1].id;
    const base = before ?? { addedAt: now, area: null, kept: false };
    return {
      guide: started(stored.guide),
      sampleData: toJson({ ...base, practiceId: noteId, items: [...items, ...added] }),
      result: { noteId, added: added.map((item) => item.id) },
    };
  });
}

/** Hides the first steps, or shows them again. What is done stays done, whatever happens to the rows later. */
export async function setGuideHidden(userId: string, hidden: boolean): Promise<void> {
  const { areas, guide, sample } = await getGuideState(userId);
  const done = (await currentSteps(userId, areas, guide ?? { hidden, done: [] }, sample)).filter((step) => step.done).map((step) => step.id);
  await guideRepository.withGuide(userId, async (_tx, stored) => ({
    guide: { hidden, done: [...new Set([...started(stored.guide).done, ...done])] },
    result: null,
  }));
}

/** "Keep it": the sample data is not asked about again. */
export async function keepSample(userId: string): Promise<void> {
  await guideRepository.withGuide(userId, async (_tx, stored) => {
    const sample = parseSample(stored.sampleData);
    return { ...(sample ? { sampleData: toJson({ ...sample, kept: true }) } : {}), result: null };
  });
}

/**
 * Takes the sample workspace away for good. Only the rows recorded as sample, and only the caller's. What the person made is never deleted: with
 * `keepEdited` a sample row they changed stays and becomes theirs, and a sample course or project that holds something of theirs always stays.
 */
export async function removeSample(userId: string, keepEdited: boolean, now = new Date()): Promise<{ removed: string; kept: number }> {
  const { areas, guide, sample: seen } = await getGuideState(userId);
  // Read before the rows go: a step done with a sample row must not come undone.
  const done = guide ? (await currentSteps(userId, areas, guide, seen)).filter((step) => step.done).map((step) => step.id) : [];

  const { files, goals, projects, ...result } = await guideRepository.withGuide(userId, async (tx, stored) => {
    const sample = parseSample(stored.sampleData);
    const before = parseGuide(stored.guide);
    const rows = sample ? await guideRepository.sampleRows(userId, idsOf(sample), tx) : [];
    const places = rows.filter((row) => row.kind === "course" || row.kind === "project").map((row) => row.id);
    const inUse = await guideRepository.placesInUse(tx, userId, places, idsOf(sample));
    const stays = (row: SampleRow) => row.live && sample !== null && (inUse.has(row.id) || (keepEdited && isEdited(row, sample)));

    const gone = Object.fromEntries(SAMPLE_KINDS.map((kind) => [kind, rows.filter((row) => row.kind === kind && !stays(row)).map((row) => row.id)])) as Record<SampleKind, string[]>;
    const left = await guideRepository.deleteSample(tx, userId, gone, now);
    return {
      ...(before ? { guide: { ...before, done: [...new Set([...before.done, ...done])] } } : {}),
      sampleData: null,
      result: { ...left, removed: sampleWords(guideRepository.countLive(rows.filter((row) => !stays(row)))), kept: rows.filter((row) => row.kind !== "assessment" && stays(row)).length },
    };
  });

  await Promise.all(files.map((key) => deleteAttachment(key).catch(() => undefined)));
  for (const id of projects) await recalculateProgress(userId, id);
  for (const id of goals) await recalculateGoalProgress(userId, id);
  return result;
}

/** Makes new sample rows searchable. Run after the answer is sent: the model is slow, and the rows are there without it. */
export async function indexSample(userId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await reindexEverything(userId, ids);
  await guideRepository.dropStrayVectors(userId, ids);
}
