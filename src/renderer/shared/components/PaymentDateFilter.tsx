"use client";
import { localDateKey, type PaymentDateSelection } from "@shared/lib/payment-date-filter";

export function PaymentDateFilter({ value, onChange }: { value: PaymentDateSelection; onChange: (next: PaymentDateSelection) => void }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label="Filter by recorded payment date">
      {([{ mode: "today", label: "Payment Recorded Today" }, { mode: "custom", label: "Custom date" }] as const).map((option) => (
        <button key={option.mode} type="button" aria-pressed={value.mode === option.mode} onClick={() => onChange({ ...value, mode: value.mode === option.mode ? "all" : option.mode })}
          className={"min-h-9 cursor-pointer rounded-lg border px-3 py-2 text-xs font-bold " + (value.mode === option.mode ? "border-primary bg-primary text-white" : "border-line bg-white text-muted")}>
          {option.label}
        </button>
      ))}
      {value.mode === "custom" && (
        <label className="flex min-w-0 flex-wrap items-center gap-2 text-xs font-semibold text-muted">
          Payment recorded on
          <input type="date" value={value.date} required onChange={(event) => onChange({ ...value, date: event.target.value || localDateKey() })}
            className="min-h-9 min-w-0 max-w-full rounded-lg border bg-white px-2 py-1.5 border-line text-ink" />
        </label>
      )}
    </div>
  );
}
