import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { useUiStore } from "@renderer/shared/stores/ui-store";
import { DashboardActionCard } from "@renderer/app/routes/dashboard/DashboardActionCard";
import { DashboardShell } from "@renderer/app/routes/dashboard/DashboardShell";
import { SyncStatusCard } from "@renderer/app/routes/dashboard/SyncStatusCard";
import type { TeamDashboard as TeamDashboardData } from "@shared/types/team-dashboard";

/** The dashboard for a custom role (one the business made itself): only the work its own
 * permissions open (SERVER team-dashboard-service.ts), never the business's money figures. */
export function TeamDashboard(): React.JSX.Element {
  const setActiveNavKey = useUiStore((state) => state.setActiveNavKey);
  const [data, setData] = useState<TeamDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.blueLedger.orderRequest
      .teamDashboard()
      .then((result) => !cancelled && setData(result))
      .catch((err) => !cancelled && setError(getErrorMessage(err, "Couldn't load your dashboard")));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <DashboardShell
        main={<p className="rounded-lg border border-line bg-white px-4 py-3 text-sm font-semibold text-muted">{error} Use the menu to open your work.</p>}
        aside={<SyncStatusCard />}
      />
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-[300px] items-center justify-center text-muted">
        <Loader2 className="size-6 animate-spin" aria-hidden="true" />
      </div>
    );
  }

  const cards: React.JSX.Element[] = [];
  if (data.afterSales) {
    const waiting = data.afterSales.received + data.afterSales.repairing;
    cards.push(
      <DashboardActionCard
        key="after-sales"
        tone="primary"
        label="Repairs to work on"
        value={String(waiting)}
        sublabel={`${data.afterSales.received} received · ${data.afterSales.repairing} repairing · ${data.afterSales.repaired} ready for collection`}
        actionLabel="Open After Sales"
        onAction={() => setActiveNavKey("after-sales")}
      />
    );
  }
  if (data.orders) {
    const waiting = data.orders.toApprove + data.orders.toRelease + data.orders.toDeliver + data.orders.toComplete;
    cards.push(
      <DashboardActionCard
        key="orders"
        tone="teal"
        label="Orders waiting on you"
        value={String(waiting)}
        sublabel={`${data.orders.toApprove} to approve · ${data.orders.toRelease} to dispatch · ${data.orders.toDeliver} to deliver · ${data.orders.toComplete} to complete`}
        actionLabel="Open orders"
        onAction={() => setActiveNavKey("invoices")}
      />
    );
  }
  if (data.stock) {
    cards.push(
      <DashboardActionCard
        key="stock"
        tone="warning"
        label="Low stock"
        value={String(data.stock.lowStockCount)}
        sublabel={`${data.stock.outOfStockCount} out of stock`}
        actionLabel="Open Products"
        onAction={() => setActiveNavKey("products")}
      />
    );
  }
  if (data.stockRequestsPending !== null) {
    cards.push(
      <DashboardActionCard
        key="stock-requests"
        tone="success"
        label="Stock requests waiting"
        value={String(data.stockRequestsPending)}
        actionLabel="Open Stock Requests"
        onAction={() => setActiveNavKey("stock-requests")}
      />
    );
  }
  if (data.requisitions) {
    cards.push(
      <DashboardActionCard
        key="requisitions"
        tone="primary"
        label="My purchase requisitions"
        value={String(data.requisitions.pending)}
        sublabel={`waiting · ${data.requisitions.approved} approved · ${data.requisitions.rejected} rejected`}
        actionLabel="Open Purchases"
        onAction={() => setActiveNavKey("purchases")}
      />
    );
  }
  if (data.expenses) {
    cards.push(
      <DashboardActionCard
        key="expenses"
        tone="danger"
        label="My expenses waiting for approval"
        value={String(data.expenses.pending)}
        sublabel={`${data.expenses.rejected} turned down`}
        actionLabel="Open Expenses"
        onAction={() => setActiveNavKey("expenses")}
      />
    );
  }

  const shortList = data.stock ? [...data.stock.outOfStockProducts.map((p) => ({ ...p, note: "Out of stock" })), ...data.stock.lowStockProducts.map((p) => ({ ...p, note: `${p.quantity} left` }))].slice(0, 10) : [];

  return (
    <DashboardShell
      main={
        <>
          {cards.length === 0 ? (
            <p className="rounded-lg border border-line bg-white px-4 py-3 text-sm font-semibold text-muted">
              Nothing waiting on you. Use the menu to open your work.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{cards}</div>
          )}
          {shortList.length > 0 && (
            <div className="rounded-lg border border-line bg-white p-4">
              <h3 className="text-sm font-extrabold text-ink">Running low</h3>
              <ul className="mt-3 space-y-2">
                {shortList.map((product) => (
                  <li key={product.productId} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate font-bold text-ink">{product.productName}</span>
                    <span className="flex-none text-xs font-bold text-warning">{product.note}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      }
      aside={<SyncStatusCard />}
    />
  );
}
