import { useAppStore } from "@renderer/shared/stores/app-store";
import { useAuthStore } from "@renderer/shared/stores/auth-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

/**
 * Custom profile feature "superAdminPayments": only a Super Admin records a payment on an existing
 * invoice (Record Payment, Mark as Paid, statement payments). Main's order-approvals-guard.ts
 * assertMayRecordPayment refuses the rest anyway; this only hides the buttons.
 */
export function useRecordsPayments(): boolean {
  const isSuperAdmin = useAuthStore((state) => state.session?.role?.isSuperAdmin ?? false);
  const profiles = useAppStore((state) => state.context?.tenant?.customProfiles);
  return isSuperAdmin || !hasProfileFeature(profiles, "superAdminPayments");
}
