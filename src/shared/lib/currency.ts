/**
 * Dollars next to shillings for suppliers who trade in USD (Supplier.currency "USD"). The books stay
 * in the business's own currency: every amount is stored in its cents, and a purchase / supplier
 * payment / balance entry keeps the rate it was recorded at (exchangeRate = base units per 1 USD), so
 * its dollar figure never changes later. Two copies: APP src/lib and DESKTOP
 * src/shared/lib (keep identical). SERVER keeps its own rate logic in lib/exchange-rates.ts.
 */

export type SupplierCurrency = "KES" | "USD";

/** "Ksh" for shillings, else the currency code ("UGX"). */
export function baseCurrencyLabel(baseCurrency: string): string {
  return baseCurrency === "KES" ? "Ksh" : baseCurrency;
}

/** Dollars for an amount in base cents at a rate (base units per 1 USD); null without a rate. */
export function usdOf(cents: number, rate: number | null | undefined): number | null {
  if (!rate || !Number.isFinite(rate) || rate <= 0) return null;
  return Math.round((cents / 100 / rate) * 100) / 100;
}

/** Base cents for an amount in dollars at a rate. */
export function centsFromUsd(usd: number, rate: number): number {
  return Math.round(usd * rate * 100);
}

export function formatUsd(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatBase(cents: number, baseCurrency: string): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}${baseCurrencyLabel(baseCurrency)} ${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "$100.00 | Ksh 13,000.00" with a rate, else just "Ksh 13,000.00". */
export function formatDual(cents: number, rate: number | null | undefined, baseCurrency: string): string {
  const usd = usdOf(cents, rate);
  return usd === null ? formatBase(cents, baseCurrency) : `${formatUsd(usd)} | ${formatBase(cents, baseCurrency)}`;
}

/** "1 USD = Ksh 130.20". */
export function formatRate(rate: number, baseCurrency: string): string {
  return `1 USD = ${baseCurrencyLabel(baseCurrency)} ${rate.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
}
