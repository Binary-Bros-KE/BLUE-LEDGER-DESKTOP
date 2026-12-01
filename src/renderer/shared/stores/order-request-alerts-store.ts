import { create } from "zustand";

type OrderRequestAlertsStore = {
  /** Orders waiting on this employee (approve, dispatch, deliver, complete) — kept fresh by
   * useOrderRequestAlerts (mounted once in AppShell); the sidebar badge on Invoices. */
  needsMeCount: number;
  setNeedsMeCount: (count: number) => void;
  /** An order to open on the Invoices screen (a notification was clicked). */
  openOrderId: string | null;
  setOpenOrderId: (id: string | null) => void;
};

export const useOrderRequestAlertsStore = create<OrderRequestAlertsStore>((set) => ({
  needsMeCount: 0,
  setNeedsMeCount: (needsMeCount) => set({ needsMeCount }),
  openOrderId: null,
  setOpenOrderId: (openOrderId) => set({ openOrderId })
}));
