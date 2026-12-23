import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CalendarCheck, Clock, LogOut, PlayCircle, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Modal } from "@renderer/shared/components/Modal";
import { useAuthStore } from "@renderer/shared/stores/auth-store";
import type { MyShiftState, ShiftSummary } from "@shared/types/shift";
import { EndShiftModal, errorText } from "./shifts/EndShiftModal";
import { clockTime, hoursLabel, ShiftSummaryView, shiftDayLabel } from "./shifts/shift-ui";

/**
 * Shown instead of the app (App.tsx) to an employee who must be on shift (custom profile
 * "shiftTracking") and isn't: start today's shift after an "are you sure", end an earlier day's open
 * shift first, or, once today's has ended, wait for tomorrow (a Super Admin can reopen it). Works
 * offline: the shift is recorded on this PC and reported to the cloud once it's online.
 */
export function ShiftGateRoute({
  state,
  firstName,
  onChanged,
  onRefresh
}: {
  state: MyShiftState;
  firstName: string;
  onChanged: (state: MyShiftState) => void;
  onRefresh: () => void;
}): React.JSX.Element {
  const logout = useAuthStore((s) => s.logout);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const endedToday = state.current?.endedAt ? state.current : null;

  useEffect(() => {
    if (!viewing || !endedToday) return;
    void window.blueLedger.shifts
      .mySummary(endedToday.id)
      .then((r) => setSummary(r.summary))
      .catch(() => undefined);
  }, [viewing, endedToday]);

  async function start(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      onChanged(await window.blueLedger.shifts.start());
    } catch (err) {
      setError(errorText(err, "Could not start your shift."));
      setConfirming(false);
      onRefresh();
    } finally {
      setBusy(false);
    }
  }

  const greeting = now.getHours() < 12 ? "Good morning" : now.getHours() < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="flex h-screen w-full items-center justify-center bg-sidebar px-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-md rounded-2xl bg-white p-8 shadow-soft"
      >
        <p className="text-sm font-semibold text-muted">
          {greeting}
          {firstName ? `, ${firstName}` : ""}
        </p>
        <p className="mt-0.5 text-xs font-semibold text-muted">
          {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · {clockTime(now.toISOString())}
        </p>

        <div className="mt-6">
          {state.unclosed ? (
            <>
              <div className="flex items-center gap-2 text-warning">
                <Clock className="size-5" aria-hidden="true" />
                <h1 className="text-lg font-extrabold text-ink">A shift is still open</h1>
              </div>
              <p className="mt-2 text-sm font-semibold text-muted">
                Your shift of {shiftDayLabel(state.unclosed.shiftDate)} (started {clockTime(state.unclosed.startedAt)}) was never ended. End it before you start today&apos;s.
              </p>
              <Button onClick={() => setEnding(true)} className="mt-5 w-full cursor-pointer bg-danger hover:bg-danger">
                End that shift
              </Button>
            </>
          ) : endedToday ? (
            <>
              <div className="flex items-center gap-2 text-success">
                <CalendarCheck className="size-5" aria-hidden="true" />
                <h1 className="text-lg font-extrabold text-ink">Today&apos;s shift has ended</h1>
              </div>
              <p className="mt-2 text-sm font-semibold text-muted">
                {clockTime(endedToday.startedAt)} – {clockTime(endedToday.endedAt!)} ({hoursLabel(endedToday.minutes)}). You can start your next shift tomorrow. Ended it by mistake? Ask a Super Admin to reopen it.
              </p>
              <Button onClick={() => setViewing(true)} className="mt-5 w-full cursor-pointer bg-white text-ink ring-1 ring-inset ring-line hover:bg-soft">
                View shift summary
              </Button>
            </>
          ) : confirming ? (
            <>
              <h1 className="text-lg font-extrabold text-ink">Start your shift now?</h1>
              <p className="mt-2 text-sm font-semibold text-muted">
                Your Super Admin will be told you started at {clockTime(now.toISOString())}. You can only start one shift a day.
              </p>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <Button disabled={busy} onClick={() => setConfirming(false)} className="cursor-pointer bg-white text-ink ring-1 ring-inset ring-line hover:bg-soft">
                  Not yet
                </Button>
                <Button disabled={busy} onClick={() => void start()} className="cursor-pointer bg-success hover:bg-success disabled:opacity-60">
                  {busy ? "Starting…" : "Yes, start"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-lg font-extrabold text-ink">Start your shift to use the system</h1>
              <p className="mt-2 text-sm font-semibold text-muted">Your hours are counted from the moment you start until you end your shift.</p>
              <Button onClick={() => setConfirming(true)} className="mt-5 h-12 w-full cursor-pointer bg-success text-sm hover:bg-success">
                <PlayCircle className="mr-2 size-5" aria-hidden="true" />
                Start shift
              </Button>
            </>
          )}
          {error && <div className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-sm font-bold text-danger">{error}</div>}
          {state.offline && (
            <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-muted">
              <WifiOff className="size-3.5" aria-hidden="true" />
              Offline: your shift is saved on this PC and reaches the cloud once it&apos;s online.
            </p>
          )}
        </div>

        <div className="mt-6 flex justify-center gap-2">
          <Button onClick={onRefresh} className="cursor-pointer bg-white text-ink ring-1 ring-inset ring-line hover:bg-soft">
            <RefreshCw className="mr-2 size-4" aria-hidden="true" />
            Check again
          </Button>
          <Button onClick={() => void logout()} className="cursor-pointer bg-white text-ink ring-1 ring-inset ring-line hover:bg-soft">
            <LogOut className="mr-2 size-4" aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </motion.div>

      {ending && state.unclosed && (
        <EndShiftModal
          shift={state.unclosed}
          late
          onClose={() => setEnding(false)}
          onEnded={(next) => {
            setEnding(false);
            onChanged(next);
          }}
        />
      )}
      {endedToday && (
        <Modal open={viewing} onClose={() => setViewing(false)} title="Today's shift" widthClassName="max-w-md">
          <div className="mt-4">
            <ShiftSummaryView shift={endedToday} summary={summary} />
          </div>
        </Modal>
      )}
    </div>
  );
}
