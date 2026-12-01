import { useEffect, useMemo } from "react";
import { softwareRelabeler, type Relabeler } from "@shared/lib/custom-profiles";
import { SOFTWARE_PHRASES } from "@shared/lib/relabel-phrases.generated";
import { startRelabeling } from "@renderer/shared/lib/relabel-dom";
import { useAppStore } from "@renderer/shared/stores/app-store";

/** This business's own wording (shared/lib/custom-profiles.ts) for text the screens can't reach,
 * such as a WhatsApp or email message. Only the software's wording changes, never data; text is
 * unchanged for a business without a profile. */
export function useRelabel(): Relabeler {
  const codes = useAppStore((state) => (state.context?.tenant.customProfiles ?? []).join(","));
  return useMemo(() => softwareRelabeler(codes ? codes.split(",") : [], SOFTWARE_PHRASES), [codes]);
}

/** Mounted once (App.tsx): every screen shows the business's own wording. */
export function useRelabeledScreens(): void {
  const relabel = useRelabel();
  useEffect(() => startRelabeling(relabel), [relabel]);
}
