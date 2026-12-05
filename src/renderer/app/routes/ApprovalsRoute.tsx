import { CreditNoteModal } from "@renderer/shared/components/CreditNoteModal";
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Ban, CheckCircle2, ClipboardCheck, Eye, FileX2, Loader2, Monitor, PackageCheck, Receipt, Undo2, XCircle } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { DashedPill } from "@renderer/shared/components/DashedPill";
import { SelectField, TextAreaField } from "@renderer/shared/components/form-fields";
import { InvoicePreview } from "@renderer/shared/components/InvoicePreview";
import { Modal } from "@renderer/shared/components/Modal";
import { ReceiptPreview } from "@renderer/shared/components/ReceiptPreview";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { isStorefrontType, type Location } from "@shared/types/location";
import type { InvoiceCancellation } from "@shared/types/invoice-cancellation";
import type { CloudApprovalDecision } from "@shared/types/approval-history";
import type { Sale } from "@shared/types/sale";
import type { SaleReturn } from "@shared/types/sale-return";
import type { SaleVoid } from "@shared/types/sale-void";
import { PendingExpensesSection } from "./expenses/PendingExpensesSection";

type ApprovalEntry =
  | { kind: "return"; id: string; data: SaleReturn }
  | { kind: "void"; id: string; data: SaleVoid }
  | { kind: "invoice_cancellation"; id: string; data: InvoiceCancellation };

type DecisionAction = "approve" | "reject";

/** Each kind of decision has its own colour: the bar on the row's left and its type pill. */
const KIND_STYLE: Record<CloudApprovalDecision["kind"], { label: string; color: string; background: string; Icon: typeof Ban }> = {
  invoice_cancellation: { label: "Invoice Cancellation", color: "#b42318", background: "#fdecea", Icon: FileX2 },
  void: { label: "Void", color: "#9f1d6b", background: "#fbe9f3", Icon: Ban },
  return: { label: "Return", color: "#b45309", background: "#fdf2e2", Icon: Undo2 },
  expense: { label: "Expense", color: "#6d3fc0", background: "#f1eafd", Icon: Receipt },
  goods_received: { label: "Goods Received", color: "#0f766e", background: "#e3f5f2", Icon: PackageCheck }
};

/** Decision History: this desktop's voids, returns and cancellations (with their actions), plus the
 * cloud's expenses and goods received notes; the cloud also names the device each was decided on. */
type HistoryItem =
  | { source: "local"; key: string; at: number; entry: ApprovalEntry; device: string | null }
  | { source: "cloud"; key: string; at: number; decision: CloudApprovalDecision };

function formatDate(value: string): string {
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
}

function entryAmountCents(entry: ApprovalEntry): number {
  if (entry.kind === "return") return entry.data.items.reduce((sum, item) => sum + item.lineTotalCents, 0);
  return entry.data.saleGrandTotalCents;
}

/** SaleVoid/SaleReturn both key their document number off `receiptNumber` (the sales table only
 * ever populates ONE of receipt_number/invoice_number per row, and void/return can technically
 * apply to either kind) — InvoiceCancellation only ever applies to an invoice, so its own type names
 * the field `invoiceNumber` for clarity rather than reusing a misleading "receipt" name. This is the
 * one place that difference needs bridging, rather than every JSX call site below doing it inline. */
function entryDocumentNumber(entry: ApprovalEntry): string | null {
  if (entry.kind === "invoice_cancellation") return entry.data.invoiceNumber;
  return entry.kind === "return" ? (entry.data.invoiceNumber ?? entry.data.receiptNumber) : entry.data.receiptNumber;
}

export function ApprovalsRoute(): React.JSX.Element {
  const tenantContext = useAppStore((state) => state.context?.tenant ?? null);
  const { session } = usePermissions();
  const showStorefrontFilter = session?.branch == null;

  const [returns, setReturns] = useState<SaleReturn[] | null>(null);
  const [creditNoteReturnId, setCreditNoteReturnId] = useState<string | null>(null);
  const [voids, setVoids] = useState<SaleVoid[] | null>(null);
  const [invoiceCancellations, setInvoiceCancellations] = useState<InvoiceCancellation[] | null>(null);
  const [cloudDecisions, setCloudDecisions] = useState<CloudApprovalDecision[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [locationFilter, setLocationFilter] = useState("");

  const [viewingEntry, setViewingEntry] = useState<ApprovalEntry | null>(null);
  const [viewingSale, setViewingSale] = useState<Sale | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  const [decisionEntry, setDecisionEntry] = useState<{ entry: ApprovalEntry; action: DecisionAction } | null>(
    null
  );
  const [decisionNotes, setDecisionNotes] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoadError(null);
    try {
      const [returnList, voidList, cancellationList] = await Promise.all([
        window.blueLedger.saleReturn.list(),
        window.blueLedger.saleVoid.list(),
        window.blueLedger.invoiceCancellation.list()
      ]);
      setReturns(returnList);
      setVoids(voidList);
      setInvoiceCancellations(cancellationList);
    } catch (err) {
      setLoadError(getErrorMessage(err, "Failed to load approvals"));
    }
    // Online only: offline, the history shows this desktop's own decisions.
    window.blueLedger.orderRequest
      .recentDecisions()
      .then(setCloudDecisions)
      .catch(() => setCloudDecisions([]));
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!showStorefrontFilter) return;
    window.blueLedger.location
      .list()
      .then((list) => setLocations(list.filter((location) => isStorefrontType(location.locationType))))
      .catch(() => undefined);
  }, [showStorefrontFilter]);

  const pendingEntries = useMemo<ApprovalEntry[]>(() => {
    const entries: ApprovalEntry[] = [
      ...(returns ?? [])
        .filter((item) => item.status === "pending_approval")
        .map((item): ApprovalEntry => ({ kind: "return", id: item.id, data: item })),
      ...(voids ?? [])
        .filter((item) => item.status === "pending_approval")
        .map((item): ApprovalEntry => ({ kind: "void", id: item.id, data: item })),
      ...(invoiceCancellations ?? [])
        .filter((item) => item.status === "pending_approval")
        .map((item): ApprovalEntry => ({ kind: "invoice_cancellation", id: item.id, data: item }))
    ];
    const filtered = locationFilter ? entries.filter((entry) => entry.data.locationId === locationFilter) : entries;
    return filtered.sort(
      (a, b) => new Date(b.data.requestedAt).getTime() - new Date(a.data.requestedAt).getTime()
    );
  }, [returns, voids, invoiceCancellations, locationFilter]);

  const decidedEntries = useMemo<ApprovalEntry[]>(() => {
    const entries: ApprovalEntry[] = [
      ...(returns ?? [])
        .filter((item) => item.status !== "pending_approval")
        .map((item): ApprovalEntry => ({ kind: "return", id: item.id, data: item })),
      ...(voids ?? [])
        .filter((item) => item.status !== "pending_approval")
        .map((item): ApprovalEntry => ({ kind: "void", id: item.id, data: item })),
      ...(invoiceCancellations ?? [])
        .filter((item) => item.status !== "pending_approval")
        .map((item): ApprovalEntry => ({ kind: "invoice_cancellation", id: item.id, data: item }))
    ];
    const filtered = locationFilter ? entries.filter((entry) => entry.data.locationId === locationFilter) : entries;
    return filtered.sort((a, b) => new Date(b.data.approvedAt ?? 0).getTime() - new Date(a.data.approvedAt ?? 0).getTime());
  }, [returns, voids, invoiceCancellations, locationFilter]);

  const historyItems = useMemo<HistoryItem[]>(() => {
    const cloudDevice = new Map(cloudDecisions.map((d) => [d.id, d.device]));
    const items: HistoryItem[] = [
      ...decidedEntries.map(
        (entry): HistoryItem => ({
          source: "local",
          key: `${entry.kind}-${entry.id}`,
          at: new Date(entry.data.approvedAt ?? 0).getTime(),
          entry,
          device: cloudDevice.get(entry.id) ?? null
        })
      ),
      ...(locationFilter ? [] : cloudDecisions)
        .filter((d) => d.kind === "expense" || d.kind === "goods_received")
        .map((decision): HistoryItem => ({ source: "cloud", key: `${decision.kind}-${decision.id}`, at: new Date(decision.decidedAt ?? 0).getTime(), decision }))
    ];
    return items.sort((a, b) => b.at - a.at).slice(0, 40);
  }, [decidedEntries, cloudDecisions, locationFilter]);

  function openDecision(entry: ApprovalEntry, action: DecisionAction): void {
    setDecisionEntry({ entry, action });
    setDecisionNotes("");
    setDecisionError(null);
  }

  async function submitDecision(): Promise<void> {
    if (!decisionEntry) return;
    setDeciding(true);
    setDecisionError(null);
    setActionError(null);

    const { entry, action } = decisionEntry;
    const payload = { notes: decisionNotes };

    try {
      if (entry.kind === "return") {
        if (action === "approve") await window.blueLedger.saleReturn.approve(entry.id, payload);
        else await window.blueLedger.saleReturn.reject(entry.id, payload);
      } else if (entry.kind === "void") {
        if (action === "approve") await window.blueLedger.saleVoid.approve(entry.id, payload);
        else await window.blueLedger.saleVoid.reject(entry.id, payload);
      } else {
        if (action === "approve") await window.blueLedger.invoiceCancellation.approve(entry.id, payload);
        else await window.blueLedger.invoiceCancellation.reject(entry.id, payload);
      }
      setDecisionEntry(null);
      closeView();
      await loadAll();
      const kindLabel = entry.kind === "return" ? "Return" : entry.kind === "void" ? "Void" : "Cancellation";
      showSuccessToast(`${kindLabel} ${action === "approve" ? "approved" : "rejected"}`);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to record decision");
      setDecisionError(message);
      showErrorToast(message);
    } finally {
      setDeciding(false);
    }
  }

  async function openView(entry: ApprovalEntry): Promise<void> {
    setViewingEntry(entry);
    setViewingSale(null);
    setViewLoading(true);
    setActionError(null);
    try {
      const sale = await window.blueLedger.sale.get(entry.data.saleId);
      setViewingSale(sale);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to load receipt"));
      setViewingEntry(null);
    } finally {
      setViewLoading(false);
    }
  }

  function closeView(): void {
    setViewingEntry(null);
    setViewingSale(null);
  }

  const loading = returns === null || voids === null || invoiceCancellations === null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="relative mt-6 space-y-5 pb-10 pl-4"
    >
      <span
        className="pointer-events-none absolute -left-[5px] top-2 size-2.5 rounded-full border-2 border-line bg-app"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute bottom-2 left-0 top-2 border-l-2 border-dashed border-line"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute -left-[5px] bottom-2 size-2.5 rounded-full border-2 border-line bg-app"
        aria-hidden="true"
      />

      <PendingExpensesSection />

      <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal">Approvals</p>
            <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold">
              <ClipboardCheck className="size-5 text-primary" aria-hidden="true" />
              Returns &amp; Voids
            </h2>
            <p className="mt-1 text-xs font-semibold text-muted">
              Nothing changes on a sale, in inventory, or in the money ledger until a request here is approved.
            </p>
          </div>
          {showStorefrontFilter && (
            <SelectField
              label="Storefront"
              value={locationFilter}
              onChange={setLocationFilter}
              options={[
                { value: "", label: "All Storefronts" },
                ...locations.map((location) => ({ value: location.id, label: location.locationName }))
              ]}
              className="w-44"
            />
          )}
        </div>

        {(loadError ?? actionError) && (
          <div className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
            {loadError ?? actionError}
          </div>
        )}

        <div className="mt-5">
          {loading ? (
            <div className="flex min-h-[200px] items-center justify-center text-muted">
              <Loader2 className="size-6 animate-spin" aria-hidden="true" />
            </div>
          ) : pendingEntries.length === 0 ? (
            <div className="flex min-h-[180px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-8 text-center">
              <div className="grid size-14 place-items-center rounded-2xl bg-soft text-primary">
                <ClipboardCheck className="size-7" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-lg font-extrabold">Nothing awaiting approval</h3>
              <p className="mt-1 max-w-sm text-sm font-semibold text-muted">
                Return and void requests from Receipts, and cancellation requests from Invoices, will show up here.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {pendingEntries.map((entry) => (
                <div key={`${entry.kind}-${entry.id}`} className="rounded-lg border border-line p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <DashedPill tone={entry.kind === "return" ? "warning" : "danger"}>
                          {entry.kind === "void"
                            ? "Void Request"
                            : entry.kind === "return"
                              ? entry.data.invoiceNumber
                                ? "Credit Note Request"
                                : "Return Request"
                              : "Cancellation Request"}
                        </DashedPill>
                        <span className="text-xs font-bold tabular-nums text-muted">
                          {entryDocumentNumber(entry) ?? "—"}
                        </span>
                        {showStorefrontFilter && <DashedPill tone="accent">{entry.data.locationName}</DashedPill>}
                      </div>
                      <p className="mt-1.5 text-sm font-extrabold text-ink">{entry.data.reason}</p>
                      {entry.kind === "return" && (
                        <ul className="mt-1 space-y-0.5 text-[11px] font-semibold text-muted">
                          {entry.data.items.map((item) => (
                            <li key={item.id}>
                              {item.quantity} x {item.productName}
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-1.5 text-[11px] font-semibold text-muted">
                        Requested by {entry.data.requestedByName} · {formatDate(entry.data.requestedAt)}
                      </p>
                    </div>
                    <div className="flex flex-none flex-col items-end gap-2">
                      <span className="text-sm font-extrabold tabular-nums text-ink">
                        {formatCents(entryAmountCents(entry))}
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          onClick={() => void openView(entry)}
                          className="h-8 border border-line bg-white text-[11px] text-ink shadow-none hover:bg-soft"
                        >
                          <Eye className="mr-1 size-3.5" aria-hidden="true" />
                          View
                        </Button>
                        <Button
                          type="button"
                          onClick={() => openDecision(entry, "reject")}
                          className="h-8 border border-line bg-white text-[11px] text-ink shadow-none hover:bg-soft"
                        >
                          <XCircle className="mr-1 size-3.5" aria-hidden="true" />
                          Reject
                        </Button>
                        <Button
                          type="button"
                          onClick={() => openDecision(entry, "approve")}
                          className="h-8 bg-success text-[11px] hover:brightness-110"
                        >
                          <CheckCircle2 className="mr-1 size-3.5" aria-hidden="true" />
                          Approve
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {historyItems.length > 0 && (
        <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
          <h3 className="text-sm font-extrabold text-ink">Decision History</h3>
          <div className="mt-3 space-y-2">
            {historyItems.map((item) => {
              const kind = item.source === "local" ? item.entry.kind : item.decision.kind;
              const style = KIND_STYLE[kind];
              const status = item.source === "local" ? item.entry.data.status : item.decision.status;
              const decidedBy = item.source === "local" ? item.entry.data.approvedByName : item.decision.decidedByName;
              const device = item.source === "local" ? item.device : item.decision.device;
              const when = item.at ? new Date(item.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null;
              return (
                <div
                  key={item.key}
                  className="relative flex flex-wrap items-center justify-between gap-2 overflow-hidden rounded-lg border border-line py-2.5 pr-3.5 pl-5"
                >
                  <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: style.color }} aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <style.Icon className="mt-0.5 size-3.5 flex-none" style={{ color: style.color }} aria-hidden="true" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[9px] font-extrabold tracking-wide uppercase"
                          style={{ color: style.color, background: style.background }}
                        >
                          {style.label}
                        </span>
                        {item.source === "local" ? (
                          <p className="truncate text-xs font-bold text-ink">
                            {entryDocumentNumber(item.entry) ?? "—"}
                            {showStorefrontFilter && ` · ${item.entry.data.locationName}`} · {item.entry.data.reason}
                          </p>
                        ) : (
                          <p className="truncate text-xs font-bold text-ink">
                            {item.decision.documentNumber ?? "—"}
                            {item.decision.amountCents != null && ` · ${item.decision.currency} ${formatCents(item.decision.amountCents)}`}
                          </p>
                        )}
                      </div>
                      {item.source === "cloud" && item.decision.reason && (
                        <p className="truncate text-[11px] text-muted">{item.decision.reason}</p>
                      )}
                      <p className="truncate text-[11px] text-muted">
                        {item.source === "cloud" && item.decision.requestedByName ? `Requested by ${item.decision.requestedByName} · ` : ""}
                        {status === "approved" ? "Approved" : "Rejected"} by {decidedBy ?? "—"}
                        {when ? ` · ${when}` : ""}
                      </p>
                      {device && (
                        <p className="flex items-center gap-1 truncate text-[11px] text-muted/80">
                          <Monitor className="size-3 flex-none" aria-hidden="true" />
                          {device}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-none items-center gap-2">
                    <DashedPill tone={status === "approved" ? "success" : "danger"}>{status === "approved" ? "Approved" : "Rejected"}</DashedPill>
                    {item.source === "local" && item.entry.kind === "return" && item.entry.data.status === "approved" && (
                      <Button
                        type="button"
                        onClick={() => setCreditNoteReturnId(item.entry.id)}
                        className="h-7 border border-line bg-white px-2 text-[11px] text-ink shadow-none hover:bg-soft"
                      >
                        {item.entry.data.creditNoteNumber ?? "Credit Note"}
                      </Button>
                    )}
                    {item.source === "local" && (
                      <button
                        type="button"
                        onClick={() => void openView(item.entry)}
                        aria-label="View receipt"
                        className="grid size-7 place-items-center rounded-md text-muted transition hover:bg-soft hover:text-ink cursor-pointer"
                      >
                        <Eye className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <CreditNoteModal returnId={creditNoteReturnId} onClose={() => setCreditNoteReturnId(null)} />

      <Modal
        open={viewingEntry !== null}
        onClose={closeView}
        title={(viewingEntry ? entryDocumentNumber(viewingEntry) : null) ?? "Receipt"}
        description="Everything about this sale — review it before deciding."
        widthClassName="max-w-lg"
      >
        {viewingEntry && (
          <div>
            {viewLoading ? (
              <div className="flex min-h-[200px] items-center justify-center text-muted">
                <Loader2 className="size-6 animate-spin" aria-hidden="true" />
              </div>
            ) : viewingSale ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <DashedPill tone={viewingEntry.kind === "return" ? "warning" : "danger"}>
                    {viewingEntry.kind === "void"
                      ? "Void Request"
                      : viewingEntry.kind === "return"
                        ? viewingEntry.data.invoiceNumber
                          ? "Credit Note Request"
                          : "Return Request"
                        : "Cancellation Request"}
                  </DashedPill>
                  <DashedPill
                    tone={
                      viewingEntry.data.status === "approved"
                        ? "success"
                        : viewingEntry.data.status === "rejected"
                          ? "neutral"
                          : "accent"
                    }
                  >
                    {viewingEntry.data.status === "pending_approval"
                      ? "Pending Approval"
                      : viewingEntry.data.status === "approved"
                        ? "Approved"
                        : "Rejected"}
                  </DashedPill>
                </div>

                <div className="mb-4 rounded-lg border border-line bg-soft px-3.5 py-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Reason</p>
                  <p className="mt-0.5 text-sm font-bold text-ink">{viewingEntry.data.reason}</p>
                  <p className="mt-1.5 text-[11px] font-semibold text-muted">
                    Requested by {viewingEntry.data.requestedByName} · {formatDate(viewingEntry.data.requestedAt)}
                  </p>
                  {viewingEntry.data.notes && (
                    <p className="mt-1.5 whitespace-pre-line text-[11px] font-semibold text-muted">
                      {viewingEntry.data.notes}
                    </p>
                  )}
                </div>

                {tenantContext && viewingSale.invoiceNumber && <InvoicePreview sale={viewingSale} tenant={tenantContext} />}
                {tenantContext && !viewingSale.invoiceNumber && <ReceiptPreview sale={viewingSale} tenant={tenantContext} />}

                {viewingEntry.data.status === "pending_approval" && (
                  <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-4">
                    <Button
                      type="button"
                      onClick={() => {
                        const entry = viewingEntry;
                        closeView();
                        openDecision(entry, "reject");
                      }}
                      className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
                    >
                      <XCircle className="mr-1.5 size-3.5" aria-hidden="true" />
                      Reject
                    </Button>
                    <Button
                      type="button"
                      onClick={() => {
                        const entry = viewingEntry;
                        closeView();
                        openDecision(entry, "approve");
                      }}
                      className="h-9 bg-success text-xs hover:brightness-110"
                    >
                      <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                      Approve
                    </Button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </Modal>

      <Modal
        open={decisionEntry !== null}
        onClose={() => setDecisionEntry(null)}
        title={decisionEntry?.action === "approve" ? "Approve Request" : "Reject Request"}
        widthClassName="max-w-sm"
      >
        {decisionEntry && (
          <div>
            {decisionError && (
              <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
                {decisionError}
              </div>
            )}
            <p className="text-sm font-semibold text-muted">
              {decisionEntry.action === "approve"
                ? decisionEntry.entry.kind === "void"
                  ? "This will void the sale and restock every item."
                  : decisionEntry.entry.kind === "return"
                    ? "This will restock the selected items. Approving assumes the customer has already been refunded in cash — the reports will reduce this sale's revenue accordingly."
                    : "This will cancel the invoice, restock every item, and — if anything was paid — record a refund in Transactions."
                : "This request will be marked rejected — nothing changes."}
            </p>
            <TextAreaField
              label="Notes (optional)"
              value={decisionNotes}
              onChange={setDecisionNotes}
              className="mt-4"
              rows={2}
            />
            <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
              <Button
                type="button"
                onClick={() => setDecisionEntry(null)}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => void submitDecision()}
                disabled={deciding}
                className={
                  decisionEntry.action === "approve"
                    ? "h-9 bg-success text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                    : "h-9 bg-danger text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                }
              >
                {deciding ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
                {deciding ? "Saving..." : decisionEntry.action === "approve" ? "Confirm Approve" : "Confirm Reject"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </motion.div>
  );
}
