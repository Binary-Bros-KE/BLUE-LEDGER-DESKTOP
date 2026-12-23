import { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, Timer, UserX, WifiOff } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Modal } from "@renderer/shared/components/Modal";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { useConfirm } from "@renderer/shared/components/ConfirmModal";
import { showSuccessToast } from "@renderer/shared/lib/toast";
import { useShiftStore } from "@renderer/shared/stores/shift-store";
import type { ShiftItem, ShiftList, ShiftSummary } from "@shared/types/shift";
import { errorText } from "./shifts/EndShiftModal";
import { clockTime, hoursLabel, ShiftSummaryView, shiftDayLabel } from "./shifts/shift-ui";

const RANGES = [7, 30, 90] as const;

function daysBefore(day: string, days: number): string {
  return new Date(Date.parse(`${day}T12:00:00.000Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Shifts (custom profile "shiftTracking"). A Super Admin sees everyone's from the cloud: who hasn't
 * started today, hours per person, every shift by day with its summary, and Reopen for a shift ended
 * by mistake today. Everyone else sees their own. Offline: this PC's records only.
 */
export function ShiftsRoute(): React.JSX.Element {
  const { session } = usePermissions();
  const isSuperAdmin = session?.role?.isSuperAdmin ?? false;
  const openShiftId = useShiftStore((s) => s.openShiftId);
  const setOpenShiftId = useShiftStore((s) => s.setOpenShiftId);
  const [days, setDays] = useState<number>(7);
  const [list, setList] = useState<ShiftList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(() => {
    const today = list?.today;
    void window.blueLedger.shifts
      .list(today && days !== 7 ? { from: daysBefore(today, days), to: today } : {})
      .then((result) => {
        setList(result);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err, "Could not load shifts.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on range change only
  }, [days]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!openShiftId) return;
    setSelectedId(openShiftId);
    setOpenShiftId(null);
  }, [openShiftId, setOpenShiftId]);

  const byDay = useMemo(() => {
    const groups = new Map<string, ShiftItem[]>();
    for (const item of list?.items ?? []) groups.set(item.shiftDate, [...(groups.get(item.shiftDate) ?? []), item]);
    return [...groups.entries()];
  }, [list]);

  const totals = useMemo(() => {
    const people = new Map<string, { name: string; minutes: number; shifts: number }>();
    for (const item of list?.items ?? []) {
      const row = people.get(item.employeeId) ?? { name: item.employeeName, minutes: 0, shifts: 0 };
      row.minutes += item.minutes;
      row.shifts += 1;
      people.set(item.employeeId, row);
    }
    return [...people.values()].sort((a, b) => b.minutes - a.minutes);
  }, [list]);

  return (
    <div className="mt-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <Timer className="size-5" aria-hidden="true" />
            Shifts
          </h1>
          <p className="text-xs font-semibold text-muted">
            {isSuperAdmin ? "When each employee started and ended work, and what they did." : "Your shifts."}
          </p>
        </div>
        <div className="flex gap-1.5">
          {RANGES.map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => setDays(range)}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-extrabold ${days === range ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-inset ring-line"}`}
            >
              Last {range} days
            </button>
          ))}
        </div>
      </div>

      {list?.offline && (
        <p className="flex items-center gap-1.5 rounded-md bg-soft px-3 py-2 text-xs font-bold text-muted">
          <WifiOff className="size-3.5" aria-hidden="true" />
          Offline: only the shifts recorded on this PC are shown.
        </p>
      )}
      {error && <div className="rounded-md bg-danger-soft px-3 py-2 text-sm font-bold text-danger">{error}</div>}
      {!list && !error && <p className="py-10 text-center text-sm font-semibold text-muted">Loading…</p>}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          {list && list.items.length === 0 && <p className="rounded-lg bg-white p-6 text-center text-sm font-semibold text-muted shadow-soft">No shifts in this period.</p>}
          {byDay.map(([day, items]) => (
            <section key={day}>
              <p className="mb-2 text-xs font-extrabold uppercase tracking-wide text-muted">{day === list?.today ? "Today" : shiftDayLabel(day)}</p>
              <div className="overflow-hidden rounded-lg border border-line bg-white shadow-soft">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className="flex w-full cursor-pointer items-center gap-3 border-b border-line px-4 py-3 text-left last:border-b-0 hover:bg-soft"
                  >
                    <span className={`size-2.5 flex-none rounded-full ${item.endedAt ? "bg-line" : "bg-success"}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-extrabold text-ink">{item.employeeName}</span>
                      <span className="block text-xs font-semibold text-muted">
                        {clockTime(item.startedAt)} – {item.endedAt ? clockTime(item.endedAt) : "on shift"}
                        {item.closedLateAt ? " · ended late" : ""}
                        {item.reopenedAt ? " · reopened" : ""}
                        {item.pendingUpload ? " · not on the cloud yet" : ""}
                      </span>
                    </span>
                    <span className="text-sm font-extrabold text-ink">{hoursLabel(item.minutes)}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>

        <aside className="space-y-4">
          {list?.notStartedToday && list.notStartedToday.length > 0 && (
            <section className="rounded-lg border border-line bg-white p-4 shadow-soft">
              <p className="flex items-center gap-2 text-sm font-extrabold text-ink">
                <UserX className="size-4 text-warning" aria-hidden="true" />
                Not started today
              </p>
              <p className="mt-1 text-sm font-semibold text-muted">{list.notStartedToday.map((e) => e.employeeName).join(", ")}</p>
            </section>
          )}
          {isSuperAdmin && totals.length > 0 && (
            <section className="rounded-lg border border-line bg-white p-4 shadow-soft">
              <p className="text-sm font-extrabold text-ink">Hours worked</p>
              {totals.map((t) => (
                <div key={t.name} className="flex justify-between py-1 text-sm">
                  <span className="font-semibold text-muted">
                    {t.name} · {t.shifts} shift{t.shifts === 1 ? "" : "s"}
                  </span>
                  <span className="font-extrabold text-ink">{hoursLabel(t.minutes)}</span>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>

      {selectedId && (
        <ShiftDetailModal shiftId={selectedId} today={list?.today ?? null} canReopen={isSuperAdmin} onClose={() => setSelectedId(null)} onChanged={load} />
      )}
    </div>
  );
}

function ShiftDetailModal({
  shiftId,
  today,
  canReopen,
  onClose,
  onChanged
}: {
  shiftId: string;
  today: string | null;
  canReopen: boolean;
  onClose: () => void;
  onChanged: () => void;
}): React.JSX.Element {
  const confirm = useConfirm();
  const [detail, setDetail] = useState<{ shift: ShiftItem; summary: ShiftSummary } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void window.blueLedger.shifts
      .get(shiftId)
      .then(setDetail)
      .catch((err: unknown) => setError(errorText(err, "Could not load this shift.")));
  }, [shiftId]);

  async function reopen(): Promise<void> {
    if (!detail) return;
    const ok = await confirm({
      title: "Reopen shift?",
      message: `${detail.shift.employeeName} carries on in the same shift and must end it again when they finish.`,
      confirmLabel: "Reopen",
      tone: "primary"
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const shift = await window.blueLedger.shifts.reopen(detail.shift.id);
      setDetail({ ...detail, shift });
      showSuccessToast(`${shift.employeeName}'s shift is open again`);
      onChanged();
    } catch (err) {
      setError(errorText(err, "Could not reopen this shift."));
    } finally {
      setBusy(false);
    }
  }

  const shift = detail?.shift;
  const reopenable = canReopen && shift?.endedAt && shift.shiftDate === today;

  return (
    <Modal open onClose={onClose} title={shift?.employeeName ?? "Shift"} description={shift ? shiftDayLabel(shift.shiftDate) : ""} widthClassName="max-w-md">
      <div className="mt-4 space-y-4">
        {error && <div className="rounded-md bg-danger-soft px-3 py-2 text-sm font-bold text-danger">{error}</div>}
        {!detail && !error && <p className="py-6 text-center text-sm font-semibold text-muted">Loading…</p>}
        {detail && <ShiftSummaryView shift={detail.shift} summary={detail.summary} />}
        {reopenable && (
          <Button disabled={busy} onClick={() => void reopen()} className="w-full cursor-pointer bg-white text-ink ring-1 ring-inset ring-line hover:bg-soft">
            <RotateCcw className="mr-2 size-4" aria-hidden="true" />
            {busy ? "Reopening…" : "Reopen shift"}
          </Button>
        )}
      </div>
    </Modal>
  );
}
