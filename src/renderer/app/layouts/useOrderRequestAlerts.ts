import { useEffect, useRef } from "react";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import type { OrderRequestListItem, OrderRequestStatus } from "@shared/types/order-request";
import { orderNeedsAttention as needsMe } from "@shared/lib/order-request-attention";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { showInfoToast } from "@renderer/shared/lib/toast";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { useOrderRequestAlertsStore } from "@renderer/shared/stores/order-request-alerts-store";
import { useUiStore } from "@renderer/shared/stores/ui-store";
import { playBeep } from "./useStockRequestAlerts";

// Orders live on the cloud (one request per poll), so this is gentler than the local-only alerts.
const POLL_INTERVAL_MS = 30 * 1000;

/** The same stage-first, colour-coded headlines the phone's notifications use (SERVER
 * order-request-service.ts HEADLINE). */
function headline(order: OrderRequestListItem): string | null {
  const stage: Partial<Record<OrderRequestStatus, string>> = order.actions.approve
    ? { pending: "🟠 NEW ORDER REQUEST" }
    : order.actions.release
      ? { approved: "🟡 READY TO DISPATCH" }
      : order.actions.deliver
        ? { released: "🔵 ORDER DISPATCHED" }
        : order.actions.complete
          ? { delivered: "🟣 ORDER DELIVERED" }
          : {
            approved: "🟢 ORDER APPROVED",
            rejected: "🔴 ORDER REJECTED",
            released: "🔵 ORDER DISPATCHED",
            delivered: "🟣 ORDER DELIVERED",
            completed: "✅ ORDER COMPLETED"
          };
  const text = stage[order.status];
  return text ? `${text} · ${order.requestNumber}` : null;
}

/**
 * Customer Order Requests on this PC (custom profile "orderApprovals"): keeps the Invoices badge
 * (orders waiting on this employee) fresh and announces an order reaching a new stage that concerns
 * them — one waiting for them, or one they placed moving on. In-app toast + beep always, plus a
 * Windows notification when the app isn't focused; clicking it opens the order. Mounted once in
 * AppShell. The first poll after sign-in only sets the baseline.
 */
export function useOrderRequestAlerts(): void {
  const { session } = usePermissions();
  const employeeId = session?.employee.id ?? null;
  const enabled = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "orderApprovals"));
  const setNeedsMeCount = useOrderRequestAlertsStore((state) => state.setNeedsMeCount);
  const setOpenOrderId = useOrderRequestAlertsStore((state) => state.setOpenOrderId);
  const setActiveNavKey = useUiStore((state) => state.setActiveNavKey);
  const known = useRef<Map<string, OrderRequestStatus> | null>(null);

  useEffect(() => {
    known.current = null;
    if (!enabled || !employeeId) {
      setNeedsMeCount(0);
      return undefined;
    }

    let cancelled = false;
    async function poll(): Promise<void> {
      try {
        const orders = await window.blueLedger.orderRequest.list();
        if (cancelled) return;
        setNeedsMeCount(orders.filter(needsMe).length);

        const previous = known.current;
        known.current = new Map(orders.map((order) => [order.id, order.status]));
        if (previous === null) return;

        const moved = orders.filter((order) => previous.get(order.id) !== order.status);
        const announce = moved
          .filter((order) => needsMe(order) || (order.requestedById === employeeId && order.status !== "pending"))
          .map((order) => ({ order, title: headline(order) }))
          .filter((entry): entry is { order: OrderRequestListItem; title: string } => entry.title !== null);
        if (announce.length === 0) return;

        playBeep();
        for (const { order, title } of announce.slice(0, 3)) {
          showInfoToast(`${title}: ${order.customerName}`);
          if (!document.hasFocus()) {
            try {
              const notification = new Notification(title, { body: order.customerName });
              notification.onclick = () => {
                window.focus();
                setActiveNavKey("invoices");
                setOpenOrderId(order.id);
              };
            } catch {
              // Notifications unavailable — the toast and badge still cover it.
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
  }, [enabled, employeeId, setNeedsMeCount, setOpenOrderId, setActiveNavKey]);
}
