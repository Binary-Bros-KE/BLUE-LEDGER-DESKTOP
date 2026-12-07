import { getDatabase } from "@main/database/connection";

/**
 * The last USD → KES rate this PC saw (exchange-rate-service.ts fetches it from the cloud). Kept apart
 * from that fetch so purchase/supplier services can read it without pulling in the sync engine.
 */
export const USD_RATE_STORAGE_KEY = "exchange_rate:usd";

export type UsdRate = { rate: number; rateDate: string };

export function cachedUsdRate(): UsdRate | null {
  const row = getDatabase().prepare("SELECT value_json FROM app_settings WHERE key = ?").get(USD_RATE_STORAGE_KEY) as { value_json: string } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value_json) as UsdRate;
    return parsed && typeof parsed.rate === "number" && parsed.rate > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** A rate typed on a form, else the purchase's own, else the last known one; null for a shillings supplier. */
export function rateForSupplier(supplierCurrency: string | null | undefined, typed: number | null | undefined, fallback?: number | null): number | null {
  if (supplierCurrency !== "USD") return null;
  if (typed && Number.isFinite(typed) && typed > 0) return Math.round(typed * 10_000) / 10_000;
  if (fallback && fallback > 0) return fallback;
  return cachedUsdRate()?.rate ?? null;
}
