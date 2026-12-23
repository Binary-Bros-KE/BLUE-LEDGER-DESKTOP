import { AfterSalesRoute } from "@renderer/app/routes/AfterSalesRoute";
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { AppShell } from "@renderer/app/layouts/AppShell";
import { canViewNavItem, HIDDEN_WITH_EXPENSE_APPROVALS, HIDDEN_WITH_ORDER_APPROVALS, navItemsByKey, SHIFTS_ONLY } from "@renderer/app/layouts/navigation";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import { AccessDeniedRoute } from "@renderer/app/routes/AccessDeniedRoute";
import { ActivationRoute } from "@renderer/app/routes/ActivationRoute";
import { ApprovalsRoute } from "@renderer/app/routes/ApprovalsRoute";
import { BorrowsRoute } from "@renderer/app/routes/BorrowsRoute";
import { BusinessProfileRoute } from "@renderer/app/routes/BusinessProfileRoute";
import { CategoriesRoute } from "@renderer/app/routes/CategoriesRoute";
import { CheckoutRoute } from "@renderer/app/routes/CheckoutRoute";
import { CloudSyncRoute } from "@renderer/app/routes/CloudSyncRoute";
import { CustomersRoute } from "@renderer/app/routes/CustomersRoute";
import { SubscriptionsRoute } from "@renderer/app/routes/SubscriptionsRoute";
import { DashboardRoute } from "@renderer/app/routes/DashboardRoute";
import { EmployeesRoute } from "@renderer/app/routes/EmployeesRoute";
import { ExpensesRoute } from "@renderer/app/routes/ExpensesRoute";
import { GoodsReceivedRoute } from "@renderer/app/routes/GoodsReceivedRoute";
import { ImportRoute } from "@renderer/app/routes/ImportRoute";
import { InvoicesRoute } from "@renderer/app/routes/InvoicesRoute";
import { LicenseBlockedRoute } from "@renderer/app/routes/LicenseBlockedRoute";
import { LocalPurchasesRoute } from "@renderer/app/routes/LocalPurchasesRoute";
import { LoginRoute } from "@renderer/app/routes/LoginRoute";
import { MainStoreRoute } from "@renderer/app/routes/MainStoreRoute";
import { PaymentMethodsRoute } from "@renderer/app/routes/PaymentMethodsRoute";
import { PaymentsRoute } from "@renderer/app/routes/PaymentsRoute";
import { PlaceholderRoute } from "@renderer/app/routes/PlaceholderRoute";
import { SalesReportRoute } from "@renderer/app/routes/SalesReportRoute";
import { InventoryReportRoute } from "@renderer/app/routes/InventoryReportRoute";
import { ProductsReportRoute } from "@renderer/app/routes/ProductsReportRoute";
import { CustomersReportRoute } from "@renderer/app/routes/CustomersReportRoute";
import { SuppliersReportRoute } from "@renderer/app/routes/SuppliersReportRoute";
import { DropshipPricesReportRoute } from "@renderer/app/routes/DropshipPricesReportRoute";
import { TaxReportRoute } from "@renderer/app/routes/TaxReportRoute";
import { ProductsRoute } from "@renderer/app/routes/ProductsRoute";
import { OnlineOrdersRoute } from "@renderer/app/routes/OnlineOrdersRoute";
import { OnlineStoreRoute } from "@renderer/app/routes/OnlineStoreRoute";
import { PurchasesRoute } from "@renderer/app/routes/PurchasesRoute";
import { QuotationsRoute } from "@renderer/app/routes/QuotationsRoute";
import { ReceiptsRoute } from "@renderer/app/routes/ReceiptsRoute";
import { RidersRoute } from "@renderer/app/routes/RidersRoute";
import { RolesRoute } from "@renderer/app/routes/RolesRoute";
import { SalariesRoute } from "@renderer/app/routes/SalariesRoute";
import { SettingsRoute } from "@renderer/app/routes/SettingsRoute";
import { StockLedgerRoute } from "@renderer/app/routes/StockLedgerRoute";
import { StockRequestsRoute } from "@renderer/app/routes/StockRequestsRoute";
import { StorefrontsRoute } from "@renderer/app/routes/StorefrontsRoute";
import { SuppliersRoute } from "@renderer/app/routes/SuppliersRoute";
import { TransactionsRoute } from "@renderer/app/routes/TransactionsRoute";
import { WorkingHoursBlockedRoute } from "@renderer/app/routes/WorkingHoursBlockedRoute";
import { ShiftGateRoute } from "@renderer/app/routes/ShiftGateRoute";
import { ShiftsRoute } from "@renderer/app/routes/ShiftsRoute";
import { useShiftStore } from "@renderer/shared/stores/shift-store";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { useRelabeledScreens } from "@renderer/shared/hooks/use-relabel";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { useAuthStore } from "@renderer/shared/stores/auth-store";
import { useUiStore } from "@renderer/shared/stores/ui-store";
import { computeGraceStatus } from "@shared/lib/grace-period";
import type { WorkingHoursLockStatus } from "@shared/lib/working-hours-lock";

export function App(): React.JSX.Element {
  const context = useAppStore((state) => state.context);
  const hydrate = useAppStore((state) => state.hydrate);
  const authStatus = useAuthStore((state) => state.status);
  const hydrateAuth = useAuthStore((state) => state.hydrate);
  const activeNavKey = useUiStore((state) => state.activeNavKey);
  const { can } = usePermissions();
  const [workingHoursLockStatus, setWorkingHoursLockStatus] = useState<WorkingHoursLockStatus | null>(null);
  const shiftState = useShiftStore((state) => state.state);
  const setShiftState = useShiftStore((state) => state.setState);
  const [shiftChecked, setShiftChecked] = useState(false);
  const shiftTracking = hasProfileFeature(context?.tenant.customProfiles, "shiftTracking");
  const signedInEmployeeId = useAuthStore((state) => state.session?.employee.id ?? null);
  useRelabeledScreens();

  useEffect(() => {
    void hydrate();
    void hydrateAuth();

    // The main process re-checks the license with the server on its own timer (see
    // license-service.ts / bootstrap.ts) — this just re-reads whatever it last cached, so an
    // already-open app eventually notices a suspension without needing a restart. Bounded,
    // reasonable propagation delay; never blocks anything while it's pending.
    const interval = setInterval(() => void hydrate(), 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, [hydrate, hydrateAuth]);

  useEffect(() => {
    if (authStatus !== "authenticated") {
      setWorkingHoursLockStatus(null);
      return;
    }

    let cancelled = false;
    function checkLockStatus(): void {
      // Pure local IPC over the already-synced WorkingHours row — no network round trip, so this
      // resolves near-instantly even offline. A tighter cadence than the 30-min context re-hydrate
      // above (matching the app's existing 15s/30s poll widgets) so a schedule boundary (e.g.
      // "closes at 9pm") takes effect promptly for an already-open session.
      void window.blueLedger.workingHours.getMyLockStatus().then((status) => {
        if (!cancelled) setWorkingHoursLockStatus(status);
      });
    }
    checkLockStatus();
    const interval = setInterval(checkLockStatus, 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [authStatus]);

  // Custom profile "shiftTracking": the signed-in employee's shift, checked every minute (main
  // shift-service.ts asks the cloud when it can, else answers from this PC's records).
  const checkShift = useCallback(() => {
    void window.blueLedger.shifts
      .getMine()
      .then((state) => setShiftState(state))
      .catch(() => undefined)
      .finally(() => setShiftChecked(true));
  }, [setShiftState]);

  useEffect(() => {
    setShiftState(null);
    setShiftChecked(false);
    if (authStatus !== "authenticated" || !shiftTracking) return undefined;
    checkShift();
    const interval = setInterval(checkShift, 60 * 1000);
    return () => clearInterval(interval);
  }, [authStatus, shiftTracking, signedInEmployeeId, checkShift, setShiftState]);

  if (!context || authStatus === "loading") {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-app text-muted">
        <Loader2 className="size-6 animate-spin" aria-hidden="true" />
      </div>
    );
  }

  // A fresh install can't be used at all until this succeeds — checked before even the employee
  // login screen, since there's nothing to log into yet without a real tenant identity.
  if (!context.tenant.activated) {
    return <ActivationRoute />;
  }

  // The actual enforcement point for a revoked license — this status only ever comes from a real
  // server response (activation or heartbeat), so there's no local way around it.
  if (context.tenant.licenseStatus === "suspended" || context.tenant.licenseStatus === "cancelled") {
    return <LicenseBlockedRoute status={context.tenant.licenseStatus} />;
  }

  // Only a MONTHLY subscription's grace period ever hard-locks the app this way — see
  // shared/lib/grace-period.ts. LIFETIME/CUSTOM tenants never hit this branch (hardLock is always
  // false for them); they only ever see LoginRoute's softer warning banner.
  const grace = computeGraceStatus(context.tenant.nextDueDate, context.tenant.subscriptionType, context.tenant.licenseStatus);
  if (grace.state === "expired" && grace.hardLock) {
    return <LicenseBlockedRoute status="grace_expired" />;
  }

  if (authStatus === "unauthenticated") {
    return <LoginRoute />;
  }

  // Unlike the license checks above (which block everyone unconditionally, so they run before
  // login), this gate needs to know WHO is logging in — a Super Admin always bypasses it — so it
  // can only run once authenticated. getMyLockStatus() (main process) already returns
  // `{ locked: false }` for a Super Admin session regardless of the storefront's own config.
  if (workingHoursLockStatus?.locked) {
    return <WorkingHoursBlockedRoute reason={workingHoursLockStatus.reason} />;
  }

  // Nothing opens until today's shift is started (a Super Admin is never asked: required = false).
  if (shiftTracking && !shiftChecked) {
    return <div className="h-screen w-full bg-sidebar" />;
  }
  if (shiftTracking && shiftState?.required && !(shiftState.current && !shiftState.current.endedAt)) {
    return (
      <ShiftGateRoute
        state={shiftState}
        firstName={useAuthStore.getState().session?.employee.firstName ?? ""}
        onChanged={setShiftState}
        onRefresh={checkShift}
      />
    );
  }

  const activeItem = navItemsByKey[activeNavKey];
  const isDashboard = activeNavKey === "dashboard" || !activeItem;
  // A business running Customer Order Requests has no Checkout or Receipts, however they're reached.
  const hiddenByOrderApprovals =
    (!shiftTracking && SHIFTS_ONLY.has(activeNavKey)) ||
    (hasProfileFeature(context?.tenant.customProfiles, "orderApprovals") && HIDDEN_WITH_ORDER_APPROVALS.has(activeNavKey)) ||
    (hasProfileFeature(context?.tenant.customProfiles, "expenseApprovals") && HIDDEN_WITH_EXPENSE_APPROVALS.has(activeNavKey));
  const hasAccess = !hiddenByOrderApprovals && (isDashboard || canViewNavItem(activeItem, can, hasProfileFeature(context?.tenant.customProfiles, "orderApprovals")));

  return (
    <AppShell>
      {!hasAccess ? (
        <AccessDeniedRoute pageLabel={activeItem?.label ?? "This page"} />
      ) : isDashboard ? (
        <DashboardRoute />
      ) : activeNavKey === "business-profile" ? (
        <BusinessProfileRoute />
      ) : activeNavKey === "storefronts" ? (
        <StorefrontsRoute />
      ) : activeNavKey === "online-store" ? (
        <OnlineStoreRoute section="products" />
      ) : activeNavKey === "website-home" ? (
        <OnlineStoreRoute section="home" />
      ) : activeNavKey === "website-look" ? (
        <OnlineStoreRoute section="look" />
      ) : activeNavKey === "website-delivery" ? (
        <OnlineStoreRoute section="delivery" />
      ) : activeNavKey === "website-subscribers" ? (
        <OnlineStoreRoute section="subscribers" />
      ) : activeNavKey === "website-payments" ? (
        <OnlineStoreRoute section="payments" />
      ) : activeNavKey === "online-orders" ? (
        <OnlineOrdersRoute />
      ) : activeNavKey === "categories" ? (
        <CategoriesRoute />
      ) : activeNavKey === "products" ? (
        <ProductsRoute />
      ) : activeNavKey === "main-store" ? (
        <MainStoreRoute />
      ) : activeNavKey === "stock" ? (
        <StockLedgerRoute />
      ) : activeNavKey === "stock-requests" ? (
        <StockRequestsRoute />
      ) : activeNavKey === "goods-received" ? (
        <GoodsReceivedRoute />
      ) : activeNavKey === "employees" ? (
        <EmployeesRoute />
      ) : activeNavKey === "roles" ? (
        <RolesRoute />
      ) : activeNavKey === "salaries" ? (
        <SalariesRoute />
      ) : activeNavKey === "payment-methods" ? (
        <PaymentMethodsRoute />
      ) : activeNavKey === "customers" ? (
        <CustomersRoute />
      ) : activeNavKey === "subscriptions" ? (
        <SubscriptionsRoute />
      ) : activeNavKey === "suppliers" ? (
        <SuppliersRoute />
      ) : activeNavKey === "after-sales" ? (
        <AfterSalesRoute />
      ) : activeNavKey === "riders" ? (
        <RidersRoute />
      ) : activeNavKey === "purchases" ? (
        <PurchasesRoute />
      ) : activeNavKey === "local-purchases" ? (
        <LocalPurchasesRoute />
      ) : activeNavKey === "borrows" ? (
        <BorrowsRoute />
      ) : activeNavKey === "expenses" ? (
        <ExpensesRoute />
      ) : activeNavKey === "checkout" ? (
        <CheckoutRoute />
      ) : activeNavKey === "receipts" ? (
        <ReceiptsRoute />
      ) : activeNavKey === "invoices" ? (
        <InvoicesRoute />
      ) : activeNavKey === "quotations" ? (
        <QuotationsRoute />
      ) : activeNavKey === "approvals" ? (
        <ApprovalsRoute />
      ) : activeNavKey === "transactions" ? (
        <TransactionsRoute />
      ) : activeNavKey === "reports-sales" ? (
        <SalesReportRoute />
      ) : activeNavKey === "reports-inventory" ? (
        <InventoryReportRoute />
      ) : activeNavKey === "reports-products" ? (
        <ProductsReportRoute />
      ) : activeNavKey === "reports-customers" ? (
        <CustomersReportRoute />
      ) : activeNavKey === "reports-suppliers" ? (
        <SuppliersReportRoute />
      ) : activeNavKey === "reports-dropship-prices" ? (
        <DropshipPricesReportRoute />
      ) : activeNavKey === "reports-tax" ? (
        <TaxReportRoute />
      ) : activeNavKey === "settings" ? (
        <SettingsRoute />
      ) : activeNavKey === "sync" ? (
        <CloudSyncRoute />
      ) : activeNavKey === "data-import" ? (
        <ImportRoute />
      ) : activeNavKey === "payments" ? (
        <PaymentsRoute />
      ) : activeNavKey === "shifts" ? (
        <ShiftsRoute />
      ) : (
        <PlaceholderRoute
          icon={activeItem.icon}
          title={activeItem.label}
          description={activeItem.description}
        />
      )}
    </AppShell>
  );
}
