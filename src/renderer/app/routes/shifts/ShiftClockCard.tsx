import { useState } from "react";
import { Timer } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { useShiftStore } from "@renderer/shared/stores/shift-store";
import type { ShiftItem } from "@shared/types/shift";
import { EndShiftModal } from "./EndShiftModal";
import { clockTime, useElapsed } from "./shift-ui";

function Clock({ shift }: { shift: ShiftItem }): React.JSX.Element {
  const elapsed = useElapsed(shift.startedAt);
  return <p className="font-mono text-3xl font-extrabold tabular-nums text-white">{elapsed}</p>;
}

/** The dashboard's running shift clock (custom profile "shiftTracking") with End Shift. */
export function ShiftClockCard(): React.JSX.Element | null {
  const state = useShiftStore((s) => s.state);
  const setState = useShiftStore((s) => s.setState);
  const [ending, setEnding] = useState(false);
  const shift = state?.required && state.current && !state.current.endedAt ? state.current : null;
  if (!shift) return null;
  return (
    <section className="flex items-center gap-4 rounded-lg bg-sidebar p-5 shadow-soft">
      <span className="grid size-12 flex-none place-items-center rounded-full bg-success/20 text-success">
        <Timer className="size-6" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-white/60">
          On shift since {clockTime(shift.startedAt)}
          {state?.offline ? " · offline, saved on this PC" : ""}
        </p>
        <Clock shift={shift} />
      </div>
      <Button onClick={() => setEnding(true)} className="cursor-pointer bg-danger hover:bg-danger">
        End shift
      </Button>
      {ending && (
        <EndShiftModal
          shift={shift}
          late={false}
          onClose={() => setEnding(false)}
          onEnded={(next) => {
            setEnding(false);
            setState(next);
          }}
        />
      )}
    </section>
  );
}
