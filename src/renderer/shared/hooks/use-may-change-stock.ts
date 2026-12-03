import { useAppStore } from "@renderer/shared/stores/app-store";
import { useAuthStore } from "@renderer/shared/stores/auth-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

/**
 * Custom profile feature "receiptApprovals": stock enters only through Goods Received notes a Super
 * Admin approves, so changing stock by hand (record a movement, Main Store receive / distribute /
 * damage, opening stock) is a Super Admin's only. Main's order-approvals-guard.ts refuses the rest
 * anyway; this only hides the buttons.
 */
export function useMayChangeStockByHand(): boolean {
  const isSuperAdmin = useAuthStore((state) => state.session?.role?.isSuperAdmin ?? false);
  const profiles = useAppStore((state) => state.context?.tenant?.customProfiles);
  return isSuperAdmin || !hasProfileFeature(profiles, "receiptApprovals");
}
