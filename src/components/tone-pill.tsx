import { dueTone, optionTone, toneVars, type Tone } from "@/lib/palette";

const PILL = "inline-flex items-center rounded-full border px-2 py-px text-xs font-semibold";

/** A small coloured label. The word is always there; the colour only helps. */
export function TonePill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span style={toneVars(tone)} className={PILL}>
      {children}
    </span>
  );
}

/** A select value, coloured by its place in the property's options. A value that is not an option stays plain text. */
export function OptionPill({ options, value }: { options: readonly string[]; value: string }) {
  const tone = optionTone(options, value);
  return tone ? <TonePill tone={tone}>{value}</TonePill> : <>{value}</>;
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const todayText = () => new Date().toLocaleDateString("en-CA");

/** A date, with a word for how close it is: "Overdue" (red) or "Soon" (amber, today and the next two days). */
export function DuePill({ date, today = todayText() }: { date: string; today?: string }) {
  const label = DAY.format(new Date(`${date}T00:00:00Z`));
  const due = dueTone(date, today);
  if (due === "none") return <>{label}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {label}
      <TonePill tone={due === "over" ? "red" : "amber"}>{due === "over" ? "Overdue" : "Soon"}</TonePill>
    </span>
  );
}
