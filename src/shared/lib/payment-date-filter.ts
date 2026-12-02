export type PaymentDateRange = { paymentFrom: string; paymentTo: string };
export type PaymentDateSelection = { mode: "all" | "today" | "custom"; date: string };
export function localDateKey(now = new Date()): string {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}
export function initialPaymentDateSelection(): PaymentDateSelection { return { mode: "all", date: localDateKey() }; }
/** Local calendar day, converted to UTC bounds; next midnight handles daylight-saving changes. */
export function paymentDateRange(value: PaymentDateSelection, now = new Date()): PaymentDateRange | undefined {
  if (value.mode === "all") return undefined;
  const key = value.mode === "today" ? localDateKey(now) : value.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return undefined;
  const start = new Date(key + "T00:00:00");
  if (!Number.isFinite(start.getTime()) || localDateKey(start) !== key) return undefined;
  const end = new Date(start); end.setDate(end.getDate() + 1);
  return { paymentFrom: start.toISOString(), paymentTo: end.toISOString() };
}
export function recordedPaymentTimes(payments: unknown): string[] {
  const entries = typeof payments === "string" ? (() => { try { return JSON.parse(payments); } catch { return []; } })() : payments;
  return (Array.isArray(entries) ? entries : []).filter((p) => p && typeof p.amountCents === "number" && p.amountCents > 0 && typeof p.receivedAt === "string" && Number.isFinite(Date.parse(p.receivedAt))).map((p) => new Date(p.receivedAt).toISOString());
}
export function matchesPaymentDate(times: readonly string[] | undefined, range: PaymentDateRange | undefined): boolean {
  if (!range) return true;
  const from = Date.parse(range.paymentFrom), to = Date.parse(range.paymentTo);
  return (times ?? []).some((time) => { const at = Date.parse(time); return at >= from && at < to; });
}
