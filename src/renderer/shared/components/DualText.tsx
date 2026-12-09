/**
 * An amount from formatDual ("$100.00 | Ksh 13,000.00") with its dollar part in bold blue so it
 * stands out; any other text is shown as is. Copy: APP src/components/DualText.tsx.
 */
export function DualText({ text }: { text: string }): React.JSX.Element {
  const at = text.indexOf(" | ");
  if (at < 0 || !text.slice(0, at).includes("$")) return <>{text}</>;
  return (
    <>
      <span className="font-extrabold text-accent">{text.slice(0, at)}</span>
      {text.slice(at)}
    </>
  );
}
