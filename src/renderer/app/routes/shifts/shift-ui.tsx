import { useEffect, useState } from "react";
import { formatCents } from "@renderer/shared/lib/money";
import type { ShiftItem, ShiftSummary } from "@shared/types/shift";

/** "8:02 AM" */
export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit", hour12: true });
}

/** "Tue 22 Dec" for a YYYY-MM-DD day. */
export function shiftDayLabel(shiftDate: string): string {
  return new Date(`${shiftDate}T12:00:00.000Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
}

/** "9h 05m" */
export function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

/** "03:14:05" since `fromIso`, ticking every second. */
export function useElapsed(fromIso: string): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }): React.JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className="font-semibold text-muted">{label}</span>
      <span className={strong ? "font-extrabold text-ink" : "font-bold text-ink"}>{value}</span>
    </div>
  );
}

/** Times, hours and what was done during one shift (the same figures as the phone). */
export function ShiftSummaryView({ shift, summary }: { shift: ShiftItem; summary: ShiftSummary | null }): React.JSX.Element {
  const money = (cents: number): string => `${summary?.currency ?? "KES"} ${formatCents(cents)}`;
  return (
    <div className="space-y-3">
      <section className="rounded-lg bg-soft p-3">
        <Row label="Day" value={shiftDayLabel(shift.shiftDate)} />
        <Row label="Started" value={clockTime(shift.startedAt)} />
        <Row label="Ended" value={shift.endedAt ? clockTime(shift.endedAt) : "On shift now"} />
        <Row label="Hours" value={hoursLabel(summary?.minutes ?? shift.minutes)} strong />
        {shift.closedLateAt && (
          <p className="mt-1 text-xs font-bold text-warning">
            Ended late on {new Date(shift.closedLateAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}: end time given by the employee.
          </p>
        )}
        {shift.reopenedAt && (
          <p className="mt-1 text-xs font-semibold text-muted">
            Reopened {clockTime(shift.reopenedAt)}
            {shift.reopenedByName ? ` by ${shift.reopenedByName}` : ""}
          </p>
        )}
        {shift.pendingUpload && <p className="mt-1 text-xs font-semibold text-muted">Recorded on this PC: it reaches the cloud once the PC is online.</p>}
      </section>
      {summary ? (
        <section className="rounded-lg bg-soft p-3">
          <Row label="Sales" value={String(summary.salesCount)} />
          {summary.byMethod.map((m) => (
            <Row key={m.paymentMethodId + m.name} label={`· ${m.name} (${m.count})`} value={money(m.amountCents)} />
          ))}
          <Row label="Money collected" value={money(summary.totalCollectedCents)} strong />
          {summary.refundsCents > 0 && <Row label="Refunds" value={money(summary.refundsCents)} />}
          {summary.voidedCount > 0 && <Row label="Voided sales" value={String(summary.voidedCount)} />}
          {summary.invoicesCount > 0 && <Row label={`Invoices issued (${summary.invoicesCount})`} value={money(summary.invoicesValueCents)} />}
          {summary.expensesCount > 0 && <Row label={`Expenses recorded (${summary.expensesCount})`} value={money(summary.expensesCents)} />}
        </section>
      ) : (
        <p className="text-center text-xs font-semibold text-muted">Loading the summary…</p>
      )}
      {(shift.startDevice || shift.endDevice) && (
        <p className="text-[11px] font-semibold text-muted">
          {shift.startDevice ? `Started on ${shift.startDevice}` : ""}
          {shift.endDevice ? `${shift.startDevice ? " · " : ""}Ended on ${shift.endDevice}` : ""}
        </p>
      )}
    </div>
  );
}
