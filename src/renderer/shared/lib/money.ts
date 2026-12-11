/** Converts a decimal amount string (e.g. "250.50") typed by the user into integer cents. Empty/invalid input becomes 0. */
export function toCents(value: string): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

/** Converts cents into a decimal string suitable for a text input, e.g. 25050 -> "250.50", and a 4-decimal
 * price back as it was typed: 22.13 -> "0.2213", 10.5 -> "0.105". */
export function fromCents(cents: number | null): string {
  if (cents === null || !Number.isFinite(cents)) return "";
  return (Math.round(cents * 100) / 10_000).toFixed(4).replace(/0{1,2}$/, "");
}

/** Formats cents for display, e.g. 25050 -> "250.50", no currency symbol. A unit price can carry up to 4
 * decimals (KES 0.2213 a gram = 22.13 cents): shown only when it has them, so totals still read 2 places. */
export function formatCents(cents: number | null): string {
  if (cents === null || !Number.isFinite(cents)) return "—";
  return (Math.round(cents * 100) / 10_000).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

/** A typed PRICE (unit price, cost, selling/buying/minimum price) to cents, keeping up to 4 decimals:
 * "0.2213" -> 22.13. Totals, payments and fees use toCents (whole cents). */
export function toPriceCents(value: string): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 10_000) / 100;
}

/** The "Sourced from another shop" cost field is typed as a per-unit price (matching the "Price"
 * override field right next to it) but stored/reported as the line's TOTAL cost (localCostCents —
 * see SaleItem's own doc comment and local-sourcing-report-service.ts's netLine, which nets it
 * against line_total_cents, a full-line figure). This pair keeps that split at the UI edges only, so
 * the DB/report layer never has to change: multiply by quantity right before it leaves the form,
 * divide by quantity right when an existing total is loaded back into the form. */
export function unitCostToTotalCents(unitCostText: string, quantity: number): number {
  return Math.round(toCents(unitCostText) * quantity);
}

/** Inverse of unitCostToTotalCents — turns a stored TOTAL localCostCents back into the per-unit text
 * this field now expects, e.g. when resuming a held sale or opening an existing draft for edit.
 * Null/non-positive quantity (shouldn't happen — every line always has at least 1) falls back to "". */
export function totalCentsToUnitCostText(totalCents: number | null, quantity: number): string {
  if (totalCents === null || !Number.isFinite(totalCents) || quantity <= 0) return "";
  return fromCents(Math.round(totalCents / quantity));
}
