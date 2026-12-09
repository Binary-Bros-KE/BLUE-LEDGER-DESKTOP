import { DualText } from "@renderer/shared/components/DualText";
import { formatUsd, usdOf } from "@shared/lib/currency";
import { UsdAmountInput } from "@renderer/shared/components/UsdAmountInput";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Eye, Loader2, Printer, Search, Wallet } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { DashedPill } from "@renderer/shared/components/DashedPill";
import { Field, SelectField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { fromCents, toCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { formatDocumentDate } from "@shared/lib/date";
import type { PaymentMethod } from "@shared/types/payment-method";
import {
  PURCHASE_PAYMENT_STATUS_OPTIONS,
  type PurchasePaymentStatus
} from "@shared/types/purchase";
import type { SupplierPickerOption } from "@shared/types/supplier";
import type { SupplierStatementViewModel } from "@shared/types/supplier-statement";

function statusTone(status: PurchasePaymentStatus): "success" | "warning" | "neutral" {
  if (status === "paid") return "success";
  if (status === "partially_paid") return "warning";
  return "neutral";
}

function statusLabel(status: PurchasePaymentStatus): string {
  return PURCHASE_PAYMENT_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;
}

/** Statement of Account for one supplier — every purchase order we haven't fully paid off yet, across
 * every storefront, with running totals. Mirrors StatementPreview.tsx (Invoices' customer statement)
 * exactly, minus the Share button — this is DESKTOP-only, view/Print/PDF, no public-link/WhatsApp
 * capability (an internal AP document, not something routinely sent to the supplier). Combines what
 * InvoicesRoute.tsx splits into two separate inline `<Modal>` blocks (picker + preview) into one
 * self-contained component, matching PurchasesRoute.tsx's own convention of self-contained modal
 * components (PurchaseDetailModal, PurchaseFormModal) rather than inline JSX. */
export function SupplierStatementModal({
  open,
  onClose,
  suppliers,
  paymentMethods,
  onPaid,
  initialSupplierId
}: {
  initialSupplierId?: string;
  open: boolean;
  onClose: () => void;
  suppliers: SupplierPickerOption[];
  paymentMethods: PaymentMethod[];
  /** Called after a bulk payment successfully clears at least one purchase — lets the parent
   * (PurchasesRoute) refresh its own list/summary, which this modal's own re-fetched `vm` doesn't
   * touch. */
  onPaid: () => void;
}): React.JSX.Element {
  const [search, setSearch] = useState("");
  const [vm, setVm] = useState<SupplierStatementViewModel | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Client request: a Statement used to always mean "what's still owed" — these let the user pull
  // up paid or full history too. "pending" (default) matches today's behavior exactly. Refetches on
  // every change (see the three onChange handlers below) rather than needing a separate "Apply"
  // button, same as every other filter bar in this app.
  const [statusFilter, setStatusFilter] = useState<"pending" | "paid" | "all">("pending");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [printing, setPrinting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Client request: a bulk payment used to always clear the WHOLE outstanding balance, in full, no
  // other option. Now takes any amount up to that total, and a priority ("Oldest first"/"Newest
  // first") deciding which purchases it gets applied to first — see submitBulkPayment. Sequential,
  // real payments (recordPurchasePayment) against each purchase in that order, not a single lump
  // entry, so each purchase's own payment history stays accurate.
  const [bulkPaymentOpen, setBulkPaymentOpen] = useState(false);
  const [bulkAmount, setBulkAmount] = useState("");
  const [bulkPriority, setBulkPriority] = useState<"oldest" | "newest">("oldest");
  const [bulkPaymentMethodId, setBulkPaymentMethodId] = useState("");
  const [bulkReference, setBulkReference] = useState("");
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  // Client request: previously there was no way to pay a single purchase from the statement itself —
  // only "pay everything." Opens a small modal scoped to just this one purchase.
  const [payingPurchase, setPayingPurchase] = useState<
    SupplierStatementViewModel["purchases"][number] | null
  >(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethodId, setPayMethodId] = useState("");
  const [payReference, setPayReference] = useState("");
  const [paySaving, setPaySaving] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  const activePaymentMethods = useMemo(
    () =>
      paymentMethods.filter((method) => method.isActive).sort((a, b) => a.sortOrder - b.sortOrder),
    [paymentMethods]
  );
  const selectedBulkMethod =
    activePaymentMethods.find((method) => method.id === bulkPaymentMethodId) ?? null;
  const selectedPayMethod =
    activePaymentMethods.find((method) => method.id === payMethodId) ?? null;

  const filteredSuppliers = useMemo(() => {
    const active = suppliers.filter((supplier) => supplier.status === "active");
    const term = search.trim().toLowerCase();
    if (!term) return active.slice(0, 20);
    return active
      .filter((supplier) =>
        `${supplier.businessName} ${supplier.phone1}`.toLowerCase().includes(term)
      )
      .slice(0, 20);
  }, [suppliers, search]);

  function handleClose(): void {
    onClose();
    setSearch("");
    setVm(null);
    setLoadError(null);
    setNotice(null);
    setActionError(null);
    setBulkPaymentOpen(false);
    setStatusFilter("pending");
    setDateFrom("");
    setDateTo("");
  }

  function openBulkPayment(): void {
    if (!vm) return;
    setBulkAmount(fromCents(vm.totalOutstandingCents));
    setBulkPriority("oldest");
    setBulkPaymentMethodId("");
    setBulkReference("");
    setBulkError(null);
    setBulkPaymentOpen(true);
  }

  async function submitBulkPayment(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!vm || outstandingPurchases.length === 0) return;

    const totalCents = toCents(bulkAmount);
    if (!Number.isFinite(totalCents) || totalCents <= 0) {
      setBulkError("Enter an amount greater than 0");
      return;
    }
    if (totalCents > vm.totalOutstandingCents) {
      setBulkError(
        `Amount exceeds the total outstanding balance of ${money(vm.totalOutstandingCents)}`
      );
      return;
    }

    // Oldest first clears the longest-standing debt before anything newer; newest first is the
    // reverse — client-chosen priority for which purchase(s) this amount actually lands on when it
    // doesn't cover everything owed.
    const ordered = [...outstandingPurchases].sort((a, b) => {
      const at = a.orderedAt ? new Date(a.orderedAt).getTime() : 0;
      const bt = b.orderedAt ? new Date(b.orderedAt).getTime() : 0;
      return bulkPriority === "oldest" ? at - bt : bt - at;
    });

    setBulkSaving(true);
    setBulkError(null);
    // Sequential, not Promise.all — each purchase's share depends on how much of the total is left
    // after the ones before it, and these are real money-recording writes. Stops at the first
    // failure rather than continuing to spend the remaining amount on later purchases, so nothing
    // gets silently skipped while its share of the money still goes elsewhere.
    let remainingCents = totalCents;
    let paidCount = 0;
    let failure: string | null = null;
    for (const purchase of ordered) {
      if (remainingCents <= 0) break;
      const amountCents = Math.min(remainingCents, purchase.balanceDueCents);
      try {
        await window.blueLedger.purchase.recordPayment(purchase.id, {
          paymentMethodId: bulkPaymentMethodId,
          amountCents,
          reference: bulkReference,
          notes: null
        });
        remainingCents -= amountCents;
        paidCount += 1;
      } catch (err) {
        failure = `${purchase.purchaseNumber}: ${getErrorMessage(err, "Failed to record payment")}`;
        break;
      }
    }
    setBulkSaving(false);
    if (paidCount > 0) {
      showSuccessToast(
        `Recorded payment across ${paidCount} purchase${paidCount === 1 ? "" : "s"}`
      );
      onPaid();
      await openStatement(vm.supplierId);
    }
    if (failure) {
      const message = `Stopped after a failure: ${failure}`;
      setBulkError(message);
      showErrorToast(message);
    } else {
      setBulkPaymentOpen(false);
    }
  }

  function openPayPurchase(purchase: SupplierStatementViewModel["purchases"][number]): void {
    setPayingPurchase(purchase);
    setPayAmount(fromCents(purchase.balanceDueCents));
    setPayMethodId("");
    setPayReference("");
    setPayError(null);
  }

  async function submitPayPurchase(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!vm || !payingPurchase) return;

    const amountCents = toCents(payAmount);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      setPayError("Enter an amount greater than 0");
      return;
    }
    if (amountCents > payingPurchase.balanceDueCents) {
      setPayError(
        `Amount exceeds this purchase's balance of ${money(payingPurchase.balanceDueCents)}`
      );
      return;
    }

    setPaySaving(true);
    setPayError(null);
    try {
      await window.blueLedger.purchase.recordPayment(payingPurchase.id, {
        paymentMethodId: payMethodId,
        amountCents,
        reference: payReference,
        notes: null
      });
      showSuccessToast(`Payment recorded for ${payingPurchase.purchaseNumber}`);
      onPaid();
      setPayingPurchase(null);
      await openStatement(vm.supplierId);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to record payment");
      setPayError(message);
      showErrorToast(message);
    } finally {
      setPaySaving(false);
    }
  }

  /** `overrides` lets a filter control pass its OWN fresh value in the same call that sets its own
   * state — reading the other two filters off current state is fine since a person only ever
   * changes one control at a time, but the one just changed would otherwise still read its stale
   * pre-click value (React state updates aren't synchronous). */
  async function openStatement(
    supplierId: string,
    overrides?: { status?: "pending" | "paid" | "all"; dateFrom?: string; dateTo?: string }
  ): Promise<void> {
    const status = overrides?.status ?? statusFilter;
    const from = overrides?.dateFrom ?? dateFrom;
    const to = overrides?.dateTo ?? dateTo;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await window.blueLedger.supplierStatement.getForSupplier(supplierId, {
        status,
        dateFrom: from || null,
        dateTo: to || null
      });
      setVm(result);
    } catch (err) {
      setLoadError(getErrorMessage(err, "Failed to generate statement"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open && initialSupplierId) void openStatement(initialSupplierId);
  }, [open, initialSupplierId]);

  function handleStatusFilterChange(value: "pending" | "paid" | "all"): void {
    setStatusFilter(value);
    if (vm) void openStatement(vm.supplierId, { status: value });
  }

  function handleDateFromChange(value: string): void {
    setDateFrom(value);
    if (vm) void openStatement(vm.supplierId, { dateFrom: value });
  }

  function handleDateToChange(value: string): void {
    setDateTo(value);
    if (vm) void openStatement(vm.supplierId, { dateTo: value });
  }

  const money = (cents: number): string => (vm ? `${vm.currency} ${(cents / 100).toFixed(2)}` : "");
  // A USD supplier (shared/lib/currency.ts): dollars first, each purchase at its own rate.
  const lineMoney = (cents: number, rate: number | null): string => {
    const usd = usdOf(cents, rate);
    return usd === null ? money(cents) : `${formatUsd(usd)} | ${money(cents)}`;
  };
  const totalMoney = (cents: number, usd: number | undefined): string => (usd === undefined ? money(cents) : `${formatUsd(usd)} | ${money(cents)}`);
  const availableCreditCents =
    vm && vm.creditLimitCents !== null
      ? Math.max(0, vm.creditLimitCents - vm.totalOutstandingCents)
      : null;
  // With the "Paid"/"All" filters, vm.purchases can include purchases with nothing left owed — the
  // bulk-pay flow (button visibility, count, and which purchases actually get marked paid) must
  // only ever touch the ones that genuinely still owe something, regardless of which filter is on
  // screen.
  const outstandingPurchases = useMemo(
    () => (vm ? vm.purchases.filter((p) => p.balanceDueCents > 0) : []),
    [vm]
  );

  // Client request: a statement used to show only the running totals, not the payments that
  // actually produced them. Collapsed by default (a history view can list many purchases) — expand
  // one at a time to see its payment history.
  const [expandedPurchaseIds, setExpandedPurchaseIds] = useState<Set<string>>(new Set());
  function toggleExpanded(purchaseId: string): void {
    setExpandedPurchaseIds((prev) => {
      const next = new Set(prev);
      if (next.has(purchaseId)) next.delete(purchaseId);
      else next.add(purchaseId);
      return next;
    });
  }

  async function handlePrint(): Promise<void> {
    if (!vm) return;
    setPrinting(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await window.blueLedger.printer.printSupplierStatementDocument(
        vm.supplierId,
        vm.filters
      );
      if (result.success) {
        setNotice(result.message);
        showSuccessToast(result.message);
      } else {
        setActionError(result.message);
        showErrorToast(result.message);
      }
    } catch (err) {
      const message = getErrorMessage(err, "Failed to print statement");
      setActionError(message);
      showErrorToast(message);
    } finally {
      setPrinting(false);
    }
  }

  async function handlePreview(): Promise<void> {
    if (!vm) return;
    setPreviewing(true);
    setActionError(null);
    setNotice(null);
    try {
      await window.blueLedger.printer.previewSupplierStatementPdf(vm.supplierId, vm.filters);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to open preview");
      setActionError(message);
      showErrorToast(message);
    } finally {
      setPreviewing(false);
    }
  }

  return (
    <>
      <Modal
        open={open && vm === null}
        onClose={handleClose}
        title="Generate Statement"
        description="Search for a supplier to see every purchase we haven't fully paid off yet."
        widthClassName="max-w-md"
      >
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            autoFocus
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search suppliers..."
            className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
          />
        </div>
        {loadError && (
          <div className="mt-3 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-xs font-bold text-danger">
            {loadError}
          </div>
        )}
        <div className="mt-3 max-h-80 space-y-1.5 overflow-y-auto">
          {loading ? (
            <div className="flex min-h-[120px] items-center justify-center text-muted">
              <Loader2 className="size-6 animate-spin" aria-hidden="true" />
            </div>
          ) : filteredSuppliers.length === 0 ? (
            <p className="px-1 py-4 text-center text-xs font-semibold text-muted">
              No suppliers found
            </p>
          ) : (
            filteredSuppliers.map((supplier) => (
              <button
                key={supplier.id}
                type="button"
                onClick={() => void openStatement(supplier.id)}
                className="flex w-full items-center justify-between rounded-lg border border-line px-3.5 py-2.5 text-left transition hover:bg-soft cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-ink">
                    {supplier.businessName}
                  </p>
                  <p className="text-[11px] font-semibold text-muted">{supplier.phone1}</p>
                </div>
              </button>
            ))
          )}
        </div>
      </Modal>

      <Modal
        open={open && vm !== null}
        onClose={handleClose}
        title={vm ? `Statement — ${vm.supplierName}` : "Statement"}
        description="Print, download, or filter this supplier's statement."
        widthClassName="max-w-5xl"
      >
        {vm && (
          <div>
            {notice && (
              <div className="mb-3 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs font-bold text-success">
                {notice}
              </div>
            )}
            {actionError && (
              <div className="mb-3 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">
                {actionError}
              </div>
            )}

            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
                  Show
                </span>
                <select
                  value={statusFilter}
                  onChange={(event) =>
                    handleStatusFilterChange(event.target.value as "pending" | "paid" | "all")
                  }
                  className="mt-1.5 h-9 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                >
                  <option value="pending">Pending only</option>
                  <option value="paid">Paid only</option>
                  <option value="all">All</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
                  From
                </span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(event) => handleDateFromChange(event.target.value)}
                  className="mt-1.5 h-9 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
                  To
                </span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(event) => handleDateToChange(event.target.value)}
                  className="mt-1.5 h-9 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                />
              </label>
              {(dateFrom || dateTo) && (
                <Button
                  type="button"
                  onClick={() => {
                    setDateFrom("");
                    setDateTo("");
                    void openStatement(vm.supplierId, { dateFrom: "", dateTo: "" });
                  }}
                  className="h-9 border border-line bg-white px-3 text-[11px] text-ink shadow-none hover:bg-soft"
                >
                  Clear dates
                </Button>
              )}
              {loading && <Loader2 className="size-4 animate-spin text-muted" aria-hidden="true" />}
            </div>

            <div className="mt-4 rounded-lg border border-dashed border-line bg-soft/40 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-extrabold text-ink">{vm.businessName}</p>
                  {vm.physicalAddress && (
                    <p className="text-[11px] text-muted">{vm.physicalAddress}</p>
                  )}
                  {vm.primaryPhone && <p className="text-[11px] text-muted">{vm.primaryPhone}</p>}
                </div>
                <div className="text-right">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-primary">
                    Statement
                  </p>
                  <p className="text-[11px] font-semibold text-muted">
                    {formatDocumentDate(vm.generatedAt)}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted">
                    Supplier
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-ink">{vm.supplierName}</p>
                  <p className="text-[11px] font-semibold text-muted">{vm.supplierPhone}</p>
                  {vm.supplierEmail && (
                    <p className="text-[11px] font-semibold text-muted">{vm.supplierEmail}</p>
                  )}
                </div>
                {vm.creditLimitCents !== null && availableCreditCents !== null && (
                  <div className="border-t border-dashed border-line pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                    <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted">
                      Credit Limit
                    </p>
                    <p className="mt-1 text-sm font-extrabold text-ink">
                      {money(vm.creditLimitCents)}
                    </p>
                    <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted">
                      Available Credit
                    </p>
                    <p className="text-sm font-extrabold text-ink">{money(availableCreditCents)}</p>
                  </div>
                )}
              </div>

              <div className="mt-4 overflow-x-auto rounded-lg border border-line bg-white">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-line bg-soft text-[10px] font-extrabold uppercase tracking-wide text-muted">
                      <th className="px-2.5 py-2 text-left">Purchase</th>
                      <th className="px-2.5 py-2 text-left">Ordered</th>
                      <th className="px-2.5 py-2 text-right">Total Ordered</th>
                      <th className="px-2.5 py-2 text-right">Due Balance</th>
                      <th className="px-2.5 py-2 text-left">Status</th>
                      <th className="px-2.5 py-2 text-left">Payments</th>
                      <th className="px-2.5 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vm.purchases.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-2.5 py-4 text-center font-semibold text-muted"
                        >
                          {statusFilter === "pending"
                            ? "No outstanding purchases"
                            : "No purchases match this filter"}
                        </td>
                      </tr>
                    ) : (
                      vm.purchases.map((purchase) => {
                        const expanded = expandedPurchaseIds.has(purchase.id);
                        return (
                          <Fragment key={purchase.id}>
                            <tr className="border-b border-line last:border-0">
                              <td className="px-2.5 py-2 font-bold text-ink">
                                {purchase.purchaseNumber}
                              </td>
                              <td className="px-2.5 py-2 text-muted">
                                {purchase.orderedAt ? formatDocumentDate(purchase.orderedAt) : "-"}
                              </td>
                              <td className="px-2.5 py-2 text-right font-semibold text-ink">
                                <DualText text={lineMoney(purchase.grandTotalCents, purchase.exchangeRate)} />
                              </td>
                              <td className="px-2.5 py-2 text-right font-extrabold text-ink">
                                <DualText text={lineMoney(purchase.balanceDueCents, purchase.exchangeRate)} />
                              </td>
                              <td className="px-2.5 py-2">
                                <DashedPill tone={statusTone(purchase.paymentStatus)}>
                                  {statusLabel(purchase.paymentStatus)}
                                </DashedPill>
                              </td>
                              <td className="px-2.5 py-2">
                                {purchase.payments.length === 0 ? (
                                  <span className="text-muted">-</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => toggleExpanded(purchase.id)}
                                    className="inline-flex items-center gap-1 font-bold text-primary hover:underline cursor-pointer"
                                  >
                                    {expanded ? (
                                      <ChevronDown className="size-3.5" aria-hidden="true" />
                                    ) : (
                                      <ChevronRight className="size-3.5" aria-hidden="true" />
                                    )}
                                    {purchase.payments.length} payment
                                    {purchase.payments.length === 1 ? "" : "s"}
                                  </button>
                                )}
                              </td>
                              <td className="px-2.5 py-2 text-right">
                                {purchase.balanceDueCents > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => openPayPurchase(purchase)}
                                    aria-label={`Record payment for ${purchase.purchaseNumber}`}
                                    title="Record Payment"
                                    className="grid size-7 place-items-center rounded-lg border border-line text-muted transition hover:bg-success/15 hover:text-success cursor-pointer"
                                  >
                                    <Wallet className="size-3.5" aria-hidden="true" />
                                  </button>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </td>
                            </tr>
                            {expanded && purchase.payments.length > 0 && (
                              <tr className="border-b border-line bg-soft/60 last:border-0">
                                <td colSpan={7} className="px-2.5 py-2">
                                  <table className="w-full text-[11px]">
                                    <thead>
                                      <tr className="text-[9px] font-extrabold uppercase tracking-wide text-muted">
                                        <th className="px-2 py-1 text-left">Date</th>
                                        <th className="px-2 py-1 text-right">Amount</th>
                                        <th className="px-2 py-1 text-left">Method</th>
                                        <th className="px-2 py-1 text-left">Reference</th>
                                        <th className="px-2 py-1 text-left">Recorded By</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {purchase.payments.map((payment) => (
                                        <tr key={payment.id} className="border-t border-line/60">
                                          <td className="px-2 py-1 text-muted">
                                            {formatDocumentDate(payment.occurredAt)}
                                          </td>
                                          <td className="px-2 py-1 text-right font-bold text-ink">
                                            <DualText text={lineMoney(payment.amountCents, purchase.exchangeRate)} />
                                          </td>
                                          <td className="px-2 py-1 text-ink">
                                            {payment.paymentMethodName}
                                          </td>
                                          <td className="px-2 py-1 text-muted">
                                            {payment.reference ?? "-"}
                                          </td>
                                          <td className="px-2 py-1 text-muted">
                                            {payment.performedByName}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 space-y-1 border-t border-dashed border-line pt-3 text-xs">
                <div className="flex justify-between">
                  <span className="font-semibold text-muted">Total Ordered</span>
                  <span className="font-bold text-ink"><DualText text={totalMoney(vm.totalOrderedCents, vm.totalsUsd?.ordered)} /></span>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-muted">Total Paid</span>
                  <span className="font-bold text-ink"><DualText text={totalMoney(vm.totalPaidCents, vm.totalsUsd?.paid)} /></span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="font-extrabold text-ink">Total Outstanding</span>
                  <span className="font-extrabold text-danger">
                    <DualText text={totalMoney(vm.totalOutstandingCents, vm.totalsUsd?.outstanding)} />
                  </span>
                </div>
              </div>
            </div>

            {outstandingPurchases.length > 0 && (
              <Button
                type="button"
                onClick={openBulkPayment}
                className="mt-4 h-10 w-full bg-success text-xs hover:brightness-110"
              >
                <Wallet className="mr-1.5 size-4" aria-hidden="true" />
                Record Payment
              </Button>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button
                type="button"
                onClick={() => void handlePrint()}
                disabled={printing}
                className="h-9 border border-line bg-white text-[11px] text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {printing ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                Print
              </Button>
              <Button
                type="button"
                onClick={() => void handlePreview()}
                disabled={previewing}
                className="h-9 border border-line bg-white text-[11px] text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {previewing ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                Preview
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {vm && (
        <Modal
          open={bulkPaymentOpen}
          onClose={() => setBulkPaymentOpen(false)}
          title="Record Payment"
          description={`Applies one payment across ${vm.supplierName}'s outstanding purchases, oldest or newest first.`}
          widthClassName="max-w-sm"
        >
          <form onSubmit={submitBulkPayment}>
            {bulkError && (
              <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
                {bulkError}
              </div>
            )}
            <p className="mb-4 text-xs font-semibold text-muted">
              Total outstanding:{" "}
              <span className="font-extrabold text-ink">{money(vm.totalOutstandingCents)}</span>. If
              this amount doesn't cover everything, whichever purchases come first in the priority
              below get paid off first — the rest stay outstanding.
            </p>
            <Field
              label="Amount"
              type="number"
              value={bulkAmount}
              onChange={setBulkAmount}
              placeholder="0.00"
            />
            <SelectField
              label="Priority"
              value={bulkPriority}
              onChange={(value) => setBulkPriority(value as "oldest" | "newest")}
              options={[
                { value: "oldest", label: "Oldest purchases first" },
                { value: "newest", label: "Newest purchases first" }
              ]}
              className="mt-4"
            />
            <SelectField
              label="Payment Method"
              value={bulkPaymentMethodId}
              onChange={setBulkPaymentMethodId}
              options={[
                { value: "", label: "Select payment method" },
                ...activePaymentMethods.map((method) => ({ value: method.id, label: method.name }))
              ]}
              className="mt-4"
            />
            {selectedBulkMethod?.requiresReference && (
              <Field
                label="Reference"
                value={bulkReference}
                onChange={setBulkReference}
                placeholder="e.g. M-Pesa code, transaction ID"
                required
                className="mt-4"
              />
            )}
            <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
              <Button
                type="button"
                onClick={() => setBulkPaymentOpen(false)}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={bulkSaving || !bulkPaymentMethodId}
                className="h-9 bg-success text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {bulkSaving ? (
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {bulkSaving ? "Saving..." : "Record Payment"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {vm && payingPurchase && (
        <Modal
          open
          onClose={() => setPayingPurchase(null)}
          title="Record Payment"
          description={`Applies a payment to purchase ${payingPurchase.purchaseNumber} only.`}
          widthClassName="max-w-sm"
        >
          <form onSubmit={submitPayPurchase}>
            {payError && (
              <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
                {payError}
              </div>
            )}
            <p className="mb-4 text-xs font-semibold text-muted">
              Balance due:{" "}
              <span className="font-extrabold text-ink">
                {money(payingPurchase.balanceDueCents)}
              </span>
            </p>
            <Field
              label="Amount"
              type="number"
              value={payAmount}
              onChange={setPayAmount}
              placeholder="0.00"
            />
            {payingPurchase?.exchangeRate && (
              <UsdAmountInput kesText={payAmount} onKesChange={setPayAmount} rate={payingPurchase.exchangeRate} className="mt-1 w-40" ariaLabel="Payment in US dollars" />
            )}
            <SelectField
              label="Payment Method"
              value={payMethodId}
              onChange={setPayMethodId}
              options={[
                { value: "", label: "Select payment method" },
                ...activePaymentMethods.map((method) => ({ value: method.id, label: method.name }))
              ]}
              className="mt-4"
            />
            {selectedPayMethod?.requiresReference && (
              <Field
                label="Reference"
                value={payReference}
                onChange={setPayReference}
                placeholder="e.g. M-Pesa code, transaction ID"
                required
                className="mt-4"
              />
            )}
            <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
              <Button
                type="button"
                onClick={() => setPayingPurchase(null)}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={paySaving || !payMethodId}
                className="h-9 bg-success text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {paySaving ? (
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {paySaving ? "Saving..." : "Record Payment"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
