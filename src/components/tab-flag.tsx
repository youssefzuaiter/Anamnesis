/** Something waiting in a tab ("2 to review"): drawn as a dot, spoken in full. */
export function TabFlag({ text }: { text: string }) {
  return (
    <>
      <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
      <span className="sr-only">{text}</span>
    </>
  );
}
