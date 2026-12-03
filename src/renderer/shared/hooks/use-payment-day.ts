import { useSyncExternalStore } from "react";
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const snapshot = () => { const day = new Date(); return day.getFullYear()+"-"+day.getMonth()+"-"+day.getDate(); };
const refresh = () => listeners.forEach((listener) => listener());
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer); timer = undefined;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    }
  };
}
/** Keep an open list current across midnight and when returning to the app, using one shared timer. */
export function usePaymentDay(): void { useSyncExternalStore(subscribe, snapshot, snapshot); }
