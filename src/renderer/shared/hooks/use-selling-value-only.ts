import { useAppStore } from "@renderer/shared/stores/app-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

/**
 * Custom profile feature "sellingValueOnly": the business makes its own goods and keeps no buying
 * prices, so the Inventory Report (screen and export) values stock at selling price only — no
 * buying values, unit costs or margins.
 */
export function useSellingValueOnly(): boolean {
  const profiles = useAppStore((state) => state.context?.tenant?.customProfiles);
  return hasProfileFeature(profiles, "sellingValueOnly");
}
