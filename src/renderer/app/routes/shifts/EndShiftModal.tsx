import { useEffect, useState } from "react";
import { Button } from "@renderer/shared/components/Button";
import { Modal } from "@renderer/shared/components/Modal";
import type { MyShiftState, ShiftItem, ShiftSummary } from "@shared/types/shift";
import { clockTime, ShiftSummaryView, shiftDayLabel } from "./shift-ui";

export function errorText(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : "";
  // Electron wraps a main-process error as "Error invoking remote method '…': Error: <message>".
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") || fallback;
}

/**
 * Ending a shift (custom profile "shiftTracking"): its summary so far, an "are you sure" (one shift a
 * day), then the final summary. Works offline: the end is recorded on this PC and reaches the cloud
 * later (main shift-service.ts). `late` = an earlier day's shift that was never ended: the employee
 * picks the time they finished that day.
 */
export function EndShiftModal({
  shift,
  late,
  onClose,
  onEnded
}: {
  shift: ShiftItem;
  late: boolean;
  onClose: () => void;
  onEnded: (state: MyShiftState) => void;
}): React.JSX.Element {
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [finishTime, setFinishTime] = useState("");
  const [step, setStep] = useState<"review" | "confirm" | "done">("review");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState<{ shift: ShiftItem; summary: ShiftSummary; state: MyShiftState } | null>(null);

  useEffect(() => {
    void window.blueLedger.shifts
      .mySummary(shift.id)
      .then((r) => setSummary(r.summary))
      .catch(() => undefined);
  }, [shift.id]);

  const finishedAt = late && finishTime ? new Date(`${shift.shiftDate}T${finishTime}:00`) : null;

  function review(): void {
    setError(null);
    if (late) {
      if (!finishedAt || Number.isNaN(finishedAt.getTime())) {
        setError(`Pick the time you finished on ${shiftDayLabel(shift.shiftDate)}.`);
        return;
      }
      if (finishedAt.getTime() <= Date.parse(shift.startedAt)) {
        setError(`Pick a time after you started (${clockTime(shift.startedAt)}).`);
        return;
      }
    }
    setStep("confirm");
  }

  async function end(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const result = await window.blueLedger.shifts.end({ shiftId: shift.id, finishedAt: finishedAt?.toISOString() ?? null });
      setEnded(result);
      setStep("done");
    } catch (err) {
      setError(errorText(err, "Could not end the shift."));
      setStep("review");
    } finally {
      setBusy(false);
    }
  }

  function close(): void {
    if (ended) onEnded(ended.state);
    else onClose();
  }

  return (
    <Modal
      open
      onClose={close}
      title={step === "done" ? "Shift ended" : late ? `End your shift of ${shiftDayLabel(shift.shiftDate)}` : "End shift"}
      description={
        step === "done"
          ? ended?.shift.pendingUpload
            ? "Saved on this PC: your Super Admin is told as soon as it's online."
            : "Your Super Admin has been told."
          : `Started ${clockTime(shift.startedAt)}`
      }
      widthClassName="max-w-md"
    >
      <div className="mt-4 space-y-4">
        {step === "done" && ended ? (
          <>
            <ShiftSummaryView shift={ended.shift} summary={ended.summary} />
            <Button onClick={close} className="w-full cursor-pointer">
              Done
            </Button>
          </>
        ) : (
          <>
            {late && (
              <div className="rounded-lg border border-warning/40 bg-warning/10 p-3">
                <p className="text-sm font-bold text-ink">
                  This shift was never ended. What time did you finish work on {shiftDayLabel(shift.shiftDate)}?
                </p>
                <input
                  type="time"
                  value={finishTime}
                  onChange={(e) => {
                    setFinishTime(e.target.value);
                    setStep("review");
                  }}
                  className="mt-2 h-10 w-full rounded-md border border-line bg-white px-3 text-sm font-semibold"
                />
                <p className="mt-1 text-xs font-semibold text-muted">Your Super Admin sees that this was entered late.</p>
              </div>
            )}
            <ShiftSummaryView shift={finishedAt ? { ...shift, endedAt: finishedAt.toISOString() } : shift} summary={summary} />
            {error && <div className="rounded-md bg-danger-soft px-3 py-2 text-sm font-bold text-danger">{error}</div>}
            {step === "review" ? (
              <Button onClick={review} className="w-full cursor-pointer bg-danger hover:bg-danger">
                End shift
              </Button>
            ) : (
              <div className="rounded-lg border-2 border-danger/40 bg-danger-soft/40 p-3">
                <p className="text-sm font-extrabold text-ink">Are you sure you want to end your shift?</p>
                <p className="mt-1 text-xs font-semibold text-muted">
                  {late
                    ? `It will be recorded as ended at ${finishedAt ? clockTime(finishedAt.toISOString()) : ""} on ${shiftDayLabel(shift.shiftDate)}.`
                    : "You can only start one shift a day: once it's ended you can't start again today unless a Super Admin reopens it."}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button disabled={busy} onClick={() => setStep("review")} className="cursor-pointer bg-white text-ink ring-1 ring-inset ring-line hover:bg-soft">
                    Not yet
                  </Button>
                  <Button disabled={busy} onClick={() => void end()} className="cursor-pointer bg-danger hover:bg-danger disabled:opacity-60">
                    {busy ? "Ending…" : "Yes, end it"}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
