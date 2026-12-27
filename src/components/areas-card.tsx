"use client";

import { setAreasAction } from "@/actions/areas";
import type { Areas } from "@/lib/areas";
import { ChoiceCard, type Choice } from "@/components/choice-card";

const CHOICES: Choice<Areas>[] = [
  { value: "school", title: "School", text: "Courses, exams, assessments, grades and GPA, flashcards, quizzes, study stats." },
  { value: "work", title: "Work", text: "Projects, deadlines and meetings, with no grading. Courses, Cards, Review and Stats are hidden." },
  { value: "both", title: "Both", text: "For a working student. Today can be looked at as School or Work, and nothing is hidden." },
];

/** Which areas of life the account keeps (ROADMAP item 56). Turning an area off hides pages and deletes nothing. */
export function AreasCard({ initial }: { initial: Areas }) {
  return (
    <ChoiceCard
      title="Areas"
      intro="Choose which parts of your life this app keeps. Turning one off only hides its pages: nothing is deleted, and your notes, tasks and projects are the same data."
      choices={CHOICES}
      initial={initial}
      save={setAreasAction}
      footer="A task or event counts as School when it has a course or a University project, and as Work when it is under a Work or Career project. Anything else belongs to neither and is always shown."
      columns="sm:grid-cols-3"
    />
  );
}
