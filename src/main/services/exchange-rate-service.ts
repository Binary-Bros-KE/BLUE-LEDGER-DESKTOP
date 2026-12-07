import { getDatabase } from "@main/database/connection";
import { API_BASE_URL } from "@main/services/license-service";
import { getCloudIdentity } from "@main/services/sync-engine";
import { cachedUsdRate, USD_RATE_STORAGE_KEY, type UsdRate } from "@main/services/exchange-rate-cache";

export type { UsdRate };

/**
 * Today's USD → KES rate for purchase forms (SERVER lib/exchange-rates.ts: a daily market feed). Kept
 * in app_settings so a PC that's offline still pre-fills the last rate it saw; whoever records a
 * purchase may type the bank's rate instead, and each purchase keeps the rate it was saved with.
 */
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
          .run(USD_RATE_STORAGE_KEY, JSON.stringify(quote), new Date().toISOString());
        return quote;
      }
    } catch {
      // Offline: fall back to the last rate this PC saw.
    }
  }
  return cachedUsdRate();
}
