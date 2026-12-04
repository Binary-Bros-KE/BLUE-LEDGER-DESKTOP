import { useEffect } from "react";
import { AfterSalesPanel } from "./AfterSalesPanel";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import { useAuthStore } from "@renderer/shared/stores/auth-store";
export function AfterSalesRoute() {
  const session = useAuthStore((s) => s.session);
  const hydrate = useAuthStore((s) => s.hydrate);
  useEffect(() => {
    void hydrate();
    const refresh = () => {
      void hydrate();
    };
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [hydrate]);
  const customProfiles = useAppStore((state) => state.context?.tenant?.customProfiles);
  return (
    <AfterSalesPanel
      api={window.blueLedger.afterSales}
      individualFields={hasProfileFeature(customProfiles, "afterSalesIndividual")}
      canCreate={Boolean(session?.role?.isSuperAdmin || session?.employee.afterSalesCrud)}
      canEdit={Boolean(session?.role?.isSuperAdmin || session?.employee.afterSalesCrud)}
    />
  );
}
