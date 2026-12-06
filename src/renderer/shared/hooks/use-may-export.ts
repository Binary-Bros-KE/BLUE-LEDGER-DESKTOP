import { useAppStore } from "@renderer/shared/stores/app-store";
import { useAuthStore } from "@renderer/shared/stores/auth-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

/**
 * Custom profile feature "superAdminExports": only a Super Admin exports files (list and report
 * exports, Excel files). Main's order-approvals-guard.ts assertMayExport refuses the rest anyway; this
 * only hides the buttons. Printing or sharing a single document is not an export.
 */
export function useMayExport(): boolean {
  const isSuperAdmin = useAuthStore((state) => state.session?.role?.isSuperAdmin ?? false);
  const profiles = useAppStore((state) => state.context?.tenant?.customProfiles);
  return isSuperAdmin || !hasProfileFeature(profiles, "superAdminExports");
}
