import { AfterSalesPanel } from "./AfterSalesPanel";
import { useAuthStore } from "@renderer/shared/stores/auth-store";
export function AfterSalesRoute() {
  const permissions = useAuthStore((s) => s.session?.permissions);
  return (
    <AfterSalesPanel
      api={window.blueLedger.afterSales}
      canCreate={permissions?.after_sales?.includes("create") ?? false}
      canEdit={permissions?.after_sales?.includes("edit") ?? false}
    />
  );
}
