import { getDatabase } from "@main/database/connection";
import { API_BASE_URL } from "@main/services/license-service";
import { getCloudIdentity } from "@main/services/sync-engine";

/**
 * Today's USD → KES rate for purchase forms (SERVER lib/exchange-rates.ts: a daily market feed). Kept
 * in app_settings so a PC that's offline still pre-fills the last rate it saw; whoever records a
 * purchase may type the bank's rate instead, and each purchase keeps the rate it was saved with.
 */
const STORAGE_KEY = "exchange_rate:usd";

export type UsdRate = { rate: number; rateDate: string };

export function cachedUsdRate(): UsdRate | null {
  const row = getDatabase().prepare("SELECT value_json FROM app_settings WHERE key = ?").get(STORAGE_KEY) as { value_json: string } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value_json) as UsdRate;
    return parsed && typeof parsed.rate === "number" && parsed.rate > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** Fetches today's rate from the cloud (and remembers it); the last one seen when offline. */
export async function latestUsdRate(): Promise<UsdRate | null> {
  const identity = getCloudIdentity();
  if (identity) {
    try {
      const response = await fetch(`${API_BASE_URL}/order-requests/exchange-rate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(identity),
        signal: AbortSignal.timeout(10_000)
      });
      const data = (await response.json().catch(() => null)) as { rate?: number; rateDate?: string } | null;
      if (response.ok && data && typeof data.rate === "number" && data.rate > 0) {
        const quote: UsdRate = { rate: data.rate, rateDate: data.rateDate ?? new Date().toISOString().slice(0, 10) };
        getDatabase()
          .prepare(
            `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
          )
          .run(STORAGE_KEY, JSON.stringify(quote), new Date().toISOString());
        return quote;
      }
    } catch {
      // Offline: fall back to the last rate this PC saw.
    }
  }
  return cachedUsdRate();
}

/** A rate typed on a form, else the last known one; null for a shillings supplier. */
export function rateForSupplier(supplierCurrency: string | null | undefined, typed: number | null | undefined, fallback?: number | null): number | null {
  if (supplierCurrency !== "USD") return null;
  if (typed && Number.isFinite(typed) && typed > 0) return Math.round(typed * 10_000) / 10_000;
  if (fallback && fallback > 0) return fallback;
  return cachedUsdRate()?.rate ?? null;
}
