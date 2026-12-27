"use client";

import { setCardScheduleAction } from "@/actions/flashcards";
import type { CardSchedule } from "@/lib/fsrs";
import { ChoiceCard, type Choice } from "@/components/choice-card";

const CHOICES: Choice<CardSchedule>[] = [
  { value: "sm2", title: "Classic (SM-2)", text: "Each good answer multiplies the wait by the card's own ease. A card you fail starts over." },
  { value: "fsrs", title: "Adaptive (FSRS)", text: "Estimates how well you remember each card, and asks again when the chance falls to about 90%. Answering late or early counts." },
];

/** How flashcards are scheduled (ROADMAP item 86). */
export function CardScheduleCard({ initial }: { initial: CardSchedule }) {
  return (
    <ChoiceCard
      id="card-schedule"
      title="Flashcard schedule"
      intro="Decides how long a card waits after you grade it."
      choices={CHOICES}
      initial={initial}
      save={setCardScheduleAction}
      footer="Your cards carry over: every due date stays as it is, and a card moves to the new schedule the next time you grade it. You can change back at any time."
      columns="sm:grid-cols-2"
    />
  );
}
