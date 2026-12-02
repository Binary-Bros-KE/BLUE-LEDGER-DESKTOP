import { useEffect } from "react";
import { AfterSalesPanel } from "./AfterSalesPanel";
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
  return (
    <AfterSalesPanel
      api={window.blueLedger.afterSales}
      canCreate={Boolean(session?.role?.isSuperAdmin || session?.employee.afterSalesCrud)}
      canEdit={Boolean(session?.role?.isSuperAdmin || session?.employee.afterSalesCrud)}
    />
  );
}
