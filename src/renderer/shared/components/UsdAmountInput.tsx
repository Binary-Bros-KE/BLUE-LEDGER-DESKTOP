import { useEffect, useRef, useState } from "react";
import { cn } from "@renderer/shared/lib/cn";

/**
 * The dollar twin of a shillings amount field, for a supplier who trades in USD (shared/lib/currency.ts):
 * typing dollars fills the shillings field at `rate` (shillings per $1), and typing shillings there
 * refreshes this one. The shillings text stays the real value; this box only converts.
 */
export function UsdAmountInput({
  kesText,
  onKesChange,
  rate,
  className,
  ariaLabel
}: {
  kesText: string;
  onKesChange: (kesText: string) => void;
  rate: number;
  className?: string;
  ariaLabel?: string;
}): React.JSX.Element {
  const toUsdText = (kes: string): string => {
    const value = Number(kes);
    return kes.trim() && Number.isFinite(value) && rate > 0 ? String(Math.round((value / rate) * 100) / 100) : "";
  };
  const [usdText, setUsdText] = useState(() => toUsdText(kesText));
  const typing = useRef(false);

  // Follow the shillings field (and a changed rate) unless this box is the one being typed in.
  useEffect(() => {
    if (!typing.current) setUsdText(toUsdText(kesText));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kesText, rate]);

  return (
    <span className={cn("relative inline-flex items-center", className)}>
      <span className="pointer-events-none absolute left-1.5 text-[11px] font-bold text-muted">$</span>
      <input
        type="number"
        min={0}
        step="0.01"
        aria-label={ariaLabel ?? "Amount in US dollars"}
        value={usdText}
        onFocus={() => (typing.current = true)}
        onBlur={() => {
          typing.current = false;
          setUsdText(toUsdText(kesText));
        }}
        onChange={(event) => {
          const text = event.target.value;
          setUsdText(text);
          const usd = Number(text);
          onKesChange(text.trim() && Number.isFinite(usd) && rate > 0 ? String(Math.round(usd * rate * 100) / 100) : "");
        }}
        placeholder="0.00"
        className="h-7 w-full rounded-md border border-line bg-soft/40 pl-4 pr-1.5 text-right text-xs font-semibold outline-none focus:border-accent"
      />
    </span>
  );
}
