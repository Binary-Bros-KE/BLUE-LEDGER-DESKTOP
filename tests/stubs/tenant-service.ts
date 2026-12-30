// Stand-in for src/main/services/tenant-service.ts: the one tenant row the test inserted.
import { getDatabase } from "./connection.ts";

export function getCurrentTenant(): { tenantId: string; businessName: string; currency: string; customProfiles: string[]; vatRatePercent: number } {
  const row = getDatabase().prepare("SELECT id, business_name, currency, custom_profiles, vat_rate_percent FROM tenant LIMIT 1").get() as
    | { id: string; business_name: string; currency: string | null; custom_profiles: string | null; vat_rate_percent: number | null }
    | undefined;
  if (!row) throw new Error("Tenant has not been initialized yet");
  let customProfiles: string[] = [];
  try {
    customProfiles = JSON.parse(row.custom_profiles ?? "[]") as string[];
  } catch {
    // none
  }
  return { tenantId: row.id, businessName: row.business_name, currency: row.currency ?? "KES", customProfiles, vatRatePercent: row.vat_rate_percent ?? 16 };
}
