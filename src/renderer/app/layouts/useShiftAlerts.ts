import { useEffect, useRef } from "react";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import type { ShiftItem } from "@shared/types/shift";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { showInfoToast } from "@renderer/shared/lib/toast";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { useShiftStore } from "@renderer/shared/stores/shift-store";
import { useUiStore } from "@renderer/shared/stores/ui-store";
import { clockTime, hoursLabel } from "@renderer/app/routes/shifts/shift-ui";
import { playBeep } from "./useStockRequestAlerts";

const POLL_INTERVAL_MS = 60 * 1000;

/**
 * Shifts (custom profile "shiftTracking") for a Super Admin signed in on this PC: the same news their
 * phone gets (SERVER shift-service.ts) as a toast + beep, plus a Windows notification when the app
 * isn't focused; clicking it opens the shift. Mounted once in AppShell; the first poll only sets the
 * baseline, and nothing is announced while the cloud can't be reached.
 */
export function useShiftAlerts(): void {
  const { session } = usePermissions();
  const isSuperAdmin = session?.role?.isSuperAdmin ?? false;
  const enabled = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "shiftTracking"));
  const setOpenShiftId = useShiftStore((state) => state.setOpenShiftId);
  const setActiveNavKey = useUiStore((state) => state.setActiveNavKey);
  const known = useRef<Map<string, string | null> | null>(null);

  useEffect(() => {
    known.current = null;
    if (!enabled || !isSuperAdmin) return undefined;

    let cancelled = false;
    async function poll(): Promise<void> {
      try {
        const list = await window.blueLedger.shifts.list();
        if (cancelled || list.offline) return;
        const previous = known.current;
        known.current = new Map(list.items.map((item) => [item.id, item.endedAt]));
        if (previous === null) return;

        const news: Array<{ item: ShiftItem; title: string; body: string }> = [];
        for (const item of list.items) {
          if (!previous.has(item.id)) {
            news.push({ item, title: `🟢 SHIFT STARTED · ${item.employeeName}`, body: `Started ${clockTime(item.startedAt)}${item.startDevice ? ` · ${item.startDevice}` : ""}` });
          } else if (item.endedAt && !previous.get(item.id)) {
            news.push({ item, title: `🔴 SHIFT ENDED · ${item.employeeName}`, body: `${clockTime(item.startedAt)} – ${clockTime(item.endedAt)} (${hoursLabel(item.minutes)})` });
          }
        }
        if (news.length === 0) return;
        playBeep();
        for (const { item, title, body } of news.slice(0, 3)) {
          showInfoToast(`${title}: ${body}`);
          if (!document.hasFocus()) {
            try {
              const notification = new Notification(title, { body });
              notification.onclick = () => {
                window.focus();
                setActiveNavKey("shifts");
                setOpenShiftId(item.id);
              };
            } catch {
              // Notifications unavailable — the toast covers it.
            }
          }
        }
      } catch {
        // Offline or mid-sign-in — try again next tick.
      }
    }

    void poll();
    const interval = setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [enabled, isSuperAdmin, setOpenShiftId, setActiveNavKey]);
}
