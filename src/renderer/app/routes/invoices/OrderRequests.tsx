import { OrderDeliveryNotePreview } from "./OrderDeliveryNotePreview";
import { invoiceNotesLabel } from "@shared/lib/custom-profiles";
import { OrderComments } from "@renderer/app/routes/invoices/OrderComments";
import { presentLinePrice } from "@shared/lib/document-prices";
import { displayLine } from "@shared/lib/product-units";
import { localDateKey } from "@shared/lib/payment-date-filter";
import { paymentDeadline } from "@shared/lib/payment-deadline";
import { usePaymentDay } from "@renderer/shared/hooks/use-payment-day";
import { orderNeedsAttention as needsMe } from "@shared/lib/order-request-attention";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ClipboardList, Clock, FileText, Loader2, PackageCheck, Truck, X, XCircle, type LucideIcon } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Field, SelectField, TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import type { Rider } from "@shared/types/rider";
import type { OrderReleaseInput, OrderRequestDetail, OrderRequestListItem, OrderRequestStatus } from "@shared/types/order-request";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import { DeliveryModeField, realCustomerPhone } from "@renderer/shared/components/ExtraChargesSection";
import { DeliveryProofs } from "./DeliveryProofs";

/**
 * Customer Order Requests (custom profile "orderApprovals"; SERVER order-request-service.ts) on the
 * Invoices screen, which they replace for such a business — the same flow as the phone's Orders tab:
 *
 *   placed → awaiting approval → approved (invoice made) → dispatched with a delivery (stock taken)
 *   note → delivered → completed;  or rejected with a reason.
 *
 * Every button is one SERVER said this employee may press right now (`actions`), and SERVER
 * re-checks it: if someone else got there first, the message says so and the order reloads.
 */

export const STATUS_LABEL: Record<OrderRequestStatus, string> = {
  pending: "New · awaiting approval",
  approved: "Approved · to dispatch",
  released: "Dispatched",
  delivered: "Delivered",
  completed: "Completed",
  rejected: "Rejected",
  cancelled: "Cancelled"
};

/** One colour per stage, the same as the phone and the notification headlines: orange new, green
 * approved, blue dispatched, purple delivered, grey completed, red rejected. */
const STATUS_STYLE: Record<OrderRequestStatus, { color: string; icon: LucideIcon }> = {
  pending: { color: "#f97316", icon: ClipboardList },
  approved: { color: "#16a34a", icon: CheckCircle2 },
  released: { color: "#2563eb", icon: Truck },
  delivered: { color: "#9333ea", icon: PackageCheck },
  completed: { color: "#64748b", icon: CheckCircle2 },
  rejected: { color: "#dc2626", icon: XCircle },
  cancelled: { color: "#7f1d1d", icon: XCircle }
};

type Filter = "all" | "mine" | "today" | OrderRequestStatus;

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "All" },
  { key: "today", label: "Today" },
  { key: "mine", label: "Needs me" },
  { key: "pending", label: "Pending" },
  { key: "approved", label: "To dispatch" },
  { key: "released", label: "Dispatched" },
  { key: "delivered", label: "Delivered" },
  { key: "completed", label: "Completed" },
  { key: "rejected", label: "Rejected" },
  { key: "cancelled", label: "Cancelled" }
];

const EVENT_LABEL: Record<string, string> = {
  requested: "Placed",
  edited: "Changed",
  approved: "Approved",
  rejected: "Rejected",
  released: "Dispatched with delivery note",
  delivered: "Delivered",
  completed: "Completed",
  cancelled: "Cancelled",
  refunded: "Refund recorded",
  proof_added: "Signed delivery note photo attached",
  proof_removed: "Signed delivery note photo removed",
  payment: "Payment received"
};

/** Orders still moving come first, then every finished one (completed or rejected) together; each
 * group by order number, highest first, so ORQ-0001 sits at the bottom and an order is easy to find. */
const STAGE_ORDER: Record<OrderRequestStatus, number> = { pending: 0, approved: 0, released: 0, delivered: 0, completed: 1, rejected: 1, cancelled: 1 };


function when(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function StatusPill({ status }: { status: OrderRequestStatus }): React.JSX.Element {
  const { color } = STATUS_STYLE[status];
  return (
    <span
      className="whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
      style={{ color, borderColor: color, backgroundColor: `${color}1a` }}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

function PaymentLine({ order }: { order: OrderRequestListItem }) {
  usePaymentDay();
  if (!order.payment) return null;
  const prepaid = order.payment.kind === "cash_before_delivery";
  const paid = prepaid || order.invoicePaymentStatus === "paid";
  if (!prepaid && (order.invoiceCancelled || order.status === "cancelled" || order.status === "rejected")) return null;
  const fallback = new Date(order.requestedAt);
  if (order.payment.kind === "pay_later") fallback.setDate(fallback.getDate() + order.payment.days);
  const deadline = !paid ? paymentDeadline(order.dueDate ?? (Number.isFinite(fallback.getTime()) ? fallback.toISOString() : null)) : null;
  const Icon = paid ? CheckCircle2 : Clock;
  const tone = paid ? "border-success text-success bg-transparent" : deadline?.overdue ? "border-danger text-danger bg-transparent" : "border-accent text-accent bg-transparent";
  const label = order.payment.kind === "cash_before_delivery" ? "PAID \u00b7 " + order.payment.methodName.toUpperCase().replace(/M-PESA/g, "MPESA") : paid ? "PAID" : deadline?.label ?? "Pay later";
  return <span className={"my-1 inline-flex max-w-full items-center gap-1.5 rounded-full border border-dashed px-2.5 py-1 text-xs font-bold " + tone}><Icon className="size-3.5 flex-none" aria-hidden="true" /><span>{label}</span></span>;
}

/** The orders list at the top of the Invoices screen. */
export function OrderRequestsPanel({
  orders,
  error,
  currency,
  onOpen
}: {
  orders: OrderRequestListItem[] | null;
  error: string | null;
  currency: string;
  onOpen: (id: string) => void;
}): React.JSX.Element {
  usePaymentDay();
  const today = localDateKey();
  const [filter, setFilter] = useState<Filter>("all");
  const visible = useMemo(() => {
    if (!orders) return null;
    const list = filter === "all" ? orders : filter === "today" ? orders.filter((order) => localDateKey(new Date(order.requestedAt)) === today) : filter === "mine" ? orders.filter(needsMe) : orders.filter((order) => order.status === filter);
    return [...list].sort((a, b) => STAGE_ORDER[a.status] - STAGE_ORDER[b.status] || b.requestNumber.localeCompare(a.requestNumber, undefined, { numeric: true }));
  }, [orders, filter, today]);
  const mineCount = orders?.filter(needsMe).length ?? 0;

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
        {FILTERS.map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={() => setFilter(option.key)}
            className={cn(
              "h-8 cursor-pointer rounded-lg px-3 text-xs font-extrabold transition",
              filter === option.key ? "bg-primary text-white" : "text-muted hover:bg-soft"
            )}
          >
            {option.key === "mine" && mineCount > 0 ? `${option.label} (${mineCount})` : option.label}
          </button>
        ))}
      </div>

      {error && <div className="mt-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">{error}</div>}
      {!orders && !error && <p className="py-6 text-center text-sm font-semibold text-muted">Loading orders…</p>}
      {visible && visible.length === 0 && (
        <p className="py-6 text-center text-sm font-semibold text-muted">{filter === "mine" ? "Nothing is waiting for you." : filter === "today" ? "No orders placed today." : "No orders here."}</p>
      )}

      <div className="mt-3 grid gap-2.5 lg:grid-cols-2">
        {visible?.map((order) => {
          const { color, icon: Icon } = STATUS_STYLE[order.status];
          return (
            <button
              key={order.id}
              type="button"
              onClick={() => onOpen(order.id)}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-line border-l-4 bg-white p-3.5 text-left shadow-soft transition hover:bg-soft/60"
              style={{ borderLeftColor: color }}
            >
              <span className="grid size-10 flex-none place-items-center rounded-full text-white" style={{ backgroundColor: color }}>
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="font-extrabold text-ink">{order.requestNumber}</span>
                  <span className="whitespace-nowrap font-extrabold text-ink">
                    {currency} {formatCents(order.totalCents)}
                  </span>
                </span>
                <span className="block truncate text-sm font-bold text-ink" data-no-relabel>
                  {order.customerName}
                </span>
                <span className="block text-xs font-semibold text-muted">
                  {order.requestedByName} · {when(order.requestedAt)} · Stock from{" "}
                  {order.stockSource === "main_store" ? "Main Store" : order.stockLocationName}
                </span>
                <PaymentLine order={order} />
                {(order.customerSalesRegion || order.deliveryDate) && (
                  <span className="block text-xs font-semibold text-muted">
                    {[order.customerSalesRegion, order.deliveryDate ? `Delivery ${new Date(order.deliveryDate).toLocaleDateString("en-GB")}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
                <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <StatusPill status={order.status} />
                  {order.invoiceNumber && <span className="text-[11px] font-bold text-muted">{order.invoiceNumber}</span>}
                  {order.invoiceCancelled && order.status !== "cancelled" && <span className="text-[11px] font-bold text-danger">Invoice cancelled</span>}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** One order: what was asked for, where it stands, its history, and this employee's next step. */
export function OrderRequestModal({
  id,
  currency,
  onClose,
  onEdit,
  onOpenDocument,
  onOpenDeliveryNote,
  onChanged
}: {
  id: string;
  currency: string;
  onClose: () => void;
  onEdit: (order: OrderRequestDetail) => void;
  onOpenDocument: (saleId: string) => void;
  onOpenDeliveryNote: (order: OrderRequestDetail) => void;
  onChanged: () => void;
}): React.JSX.Element {
  // Custom profile "paymentInfoNotes": the order's notes are its Payment Information.
  const notesLabel = useAppStore((state) => invoiceNotesLabel(state.context?.tenant.customProfiles));
  const [order, setOrder] = useState<OrderRequestDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  // A pending order's delivery note, seen before approving it.
  const [previewingNote, setPreviewingNote] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  // Cancel order (a reason) and Mark refunded (an optional reference).
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [refunding, setRefunding] = useState(false);
  const [refundReference, setRefundReference] = useState("");
  const [releasing, setReleasing] = useState(false);

  const load = useCallback(async () => {
    try {
      setOrder(await window.blueLedger.orderRequest.get(id));
      setLoadError(null);
    } catch (err) {
      setLoadError(getErrorMessage(err, "Could not load this order request"));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Custom profile feature "deliveryProof": delivered / completed wait for a photo of the signed note.
  const needsProof = Boolean(order?.proofRequired) && (order?.deliveryProofs ?? []).length === 0;

  async function run(name: string, action: () => Promise<OrderRequestDetail>, done: string): Promise<boolean> {
    setBusy(name);
    setActionError(null);
    try {
      setOrder(await action());
      showSuccessToast(done);
      onChanged();
      return true;
    } catch (err) {
      const message = getErrorMessage(err, "That didn't go through");
      setActionError(message);
      showErrorToast(message);
      // Someone else may have acted on it meanwhile: show where it really stands now.
      void load();
      onChanged();
      return false;
    } finally {
      setBusy(null);
    }
  }

  const money = (cents: number): string => `${currency} ${formatCents(cents)}`;

  return (
    <Modal
      open
      onClose={onClose}
      title={order ? order.requestNumber : "Order Request"}
      {...(order ? { description: `${order.requestedByName.trim().split(/\s+/)[0]} · ${when(order.requestedAt)}` } : {})}
      widthClassName="max-w-3xl"
    >
      {loadError && <div className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">{loadError}</div>}
      {!order && !loadError && <p className="py-8 text-center text-sm font-semibold text-muted">Loading…</p>}
      {order && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={order.status} />
            {order.edited && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-extrabold text-accent">Changed before approval</span>}
            {order.invoiceCancelled && order.status !== "cancelled" && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-extrabold text-danger">Invoice cancelled</span>}
          </div>

          {order.status === "pending" && order.stockProblem && (
            <div className="flex gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm font-bold text-danger">
              <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              <span>Can&apos;t be approved yet: {order.stockProblem}</span>
            </div>
          )}
          {order.refundDueCents > 0 && (
            <div className="rounded-lg border-2 border-danger bg-danger-soft px-3.5 py-3 text-sm font-extrabold text-danger">
              Refund {money(order.refundDueCents)} to the customer: they paid before delivery
              {order.payment?.kind === "cash_before_delivery"
                ? ` (${order.payment.methodName}${order.payment.reference ? ` · ${order.payment.reference}` : ""})`
                : ""}
              .
              {order.actions.markRefunded && (
                <Button type="button" onClick={() => setRefunding(true)} className="ml-3 h-8 bg-danger text-xs hover:brightness-110">
                  Mark refunded
                </Button>
              )}
            </div>
          )}
          {order.refundedAt && (
            <div className="rounded-lg border border-success/30 bg-success/10 px-3.5 py-3 text-sm font-bold text-success">
              Refunded on {new Date(order.refundedAt).toLocaleDateString("en-GB")}
              {order.refundReference ? ` · ${order.refundReference}` : ""}
            </div>
          )}
          {order.status === "cancelled" && (
            <div className="rounded-lg border border-line bg-soft px-3.5 py-3 text-sm font-bold text-ink">
              Cancelled by {order.cancelledByName}
              {order.cancelledAt ? ` on ${new Date(order.cancelledAt).toLocaleDateString("en-GB")}` : ""}: {order.cancelReason}. The stock went back
              {order.invoiceCancelled ? " and the invoice was cancelled" : ", and what the customer paid was refunded on a credit note (money out)"}.
            </div>
          )}
          {order.status === "rejected" && order.rejectReason && (
            <div className="rounded-lg border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm font-bold text-danger">
              Rejected by {order.decidedByName}: {order.rejectReason}
            </div>
          )}

          <div className="rounded-lg bg-soft p-4">
            <p className="mb-4 text-xl font-extrabold leading-snug break-words text-ink" data-no-relabel>{order.customerName}</p>
            <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-6 gap-y-2.5 text-sm">
              {order.deliveryDate && (
                <>
                  <dt className="font-semibold text-muted">Delivery</dt>
                  <dd className="text-right font-extrabold text-ink">{new Date(order.deliveryDate).toLocaleDateString("en-GB")}</dd>
                </>
              )}
              {order.balanceBeforeCents !== null && order.balanceAfterCents !== null && (
                <>
                  <dt className="font-semibold text-muted">B/C before delivery</dt>
                  <dd className="text-right font-extrabold break-words text-ink">{money(order.balanceBeforeCents)}</dd>
                  <dt className="font-semibold text-muted">B/C after delivery</dt>
                  <dd className="text-right font-extrabold break-words text-ink">{money(order.balanceAfterCents)}</dd>
                </>
              )}
              <dt className="font-semibold text-muted">Stock</dt>
              <dd className="text-right font-extrabold break-words text-accent">{order.stockSource === "main_store" ? "Main Store" : order.stockLocationName}</dd>
              {order.payment && (
                <>
                  <dt className="font-semibold text-muted">Payment</dt>
                  <dd className="min-w-0 text-right"><PaymentLine order={order} /></dd>
                </>
              )}
              <dt className="font-semibold text-muted">Due date</dt>
              <dd className="text-right font-extrabold text-ink">{new Date(order.dueDate).toLocaleDateString("en-GB")}</dd>
            </dl>
          </div>

          <div className="rounded-lg border border-line">
            {order.lines.map((line, index) => (
              <div key={`${line.productId}-${index}`} className="flex items-start justify-between gap-3 border-b border-line px-3.5 py-2.5 last:border-b-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-ink" data-no-relabel>
                    {line.productName}
                  </p>
                  {(line.brand || line.categoryName) && (
                    <p className="text-[11px] font-bold text-muted" data-no-relabel>
                      {[line.brand, line.categoryName].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  <p className="text-xs font-semibold text-muted">
                    {displayLine(presentLinePrice(line)).quantity}{line.unitCode ? ` ${line.unitCode}` : ""} × {money(displayLine(presentLinePrice(line)).unitPriceCents)}
                    {line.discountAmountCents > 0 && ` · −${money(presentLinePrice(line).discountAmountCents)}`}
                  </p>
                </div>
                <p className="flex-none text-sm font-extrabold text-ink">{money(line.lineTotalCents)}</p>
              </div>
            ))}
            {order.serviceCharges.map((charge, index) => (
              <div key={`charge-${index}`} className="flex justify-between border-b border-line px-3.5 py-2 text-sm last:border-b-0">
                <span className="font-semibold text-muted" data-no-relabel>
                  {charge.name}
                </span>
                <span className="font-extrabold text-ink">{money(charge.feeCents)}</span>
              </div>
            ))}
            {(order.delivery?.feeCents ?? 0) > 0 && (
              <div className="flex justify-between border-b border-line px-3.5 py-2 text-sm last:border-b-0">
                <span className="font-semibold text-muted">Delivery Fee</span>
                <span className="font-extrabold text-ink">{money(order.delivery!.feeCents)}</span>
              </div>
            )}
            {/* How much is going out: products ordered and pieces in all. */}
            <div className="flex justify-between border-b border-t border-line px-3.5 py-2 text-sm">
              <span className="font-semibold text-muted">Total products</span>
              <span className="font-extrabold text-ink">{order.lines.length}</span>
            </div>
            <div className="flex justify-between border-b border-line px-3.5 py-2 text-sm">
              <span className="font-semibold text-muted">Total pieces</span>
              <span className="font-extrabold text-ink">{order.lines.reduce((sum, line) => sum + displayLine(presentLinePrice(line)).quantity, 0).toLocaleString()}</span>
            </div>
            <div className="flex justify-between bg-soft px-3.5 py-2.5">
              <span className="text-sm font-extrabold text-muted">Total</span>
              <span className="text-lg font-extrabold text-ink">{money(order.totalCents)}</span>
            </div>
          </div>

          {order.invoiceNotes && (
            <div className="rounded-lg bg-soft p-3.5 text-xs">
              <p className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-muted">{notesLabel}</p>
              <p className="whitespace-pre-line font-semibold text-ink" data-no-relabel>
                {order.invoiceNotes}
              </p>
            </div>
          )}

          <details className="group rounded-lg border border-line">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-3 text-xs font-extrabold text-muted [&::-webkit-details-marker]:hidden">
              History
              <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
              <ol className="mx-3.5 mb-3.5 space-y-1.5 border-l-2 border-dashed border-line pl-3">
                {order.events.map((event, index) => (
                  <li key={`${event.at}-${index}`} className="text-xs font-semibold text-muted">
                    <span className="font-extrabold text-ink">{EVENT_LABEL[event.action] ?? event.action}</span>{event.byName ? ` · ${event.byName}` : ""} · {when(event.at)}
                    {event.note && event.action !== "edited" && (
                      <span className="block" data-no-relabel>
                        {event.note}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
          </details>

          <OrderComments orderId={order.id} />

          <DeliveryProofs
            order={order}
            onChanged={(next) => {
              setOrder(next);
              onChanged();
            }}
          />

          {actionError && <div className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">{actionError}</div>}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
            {order.saleId && !order.invoiceCancelled && ["released", "delivered", "completed"].includes(order.status) && (
              <Button type="button" onClick={() => onOpenDeliveryNote(order)} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
                <Truck className="mr-1.5 size-4" aria-hidden="true" />
                Delivery note
              </Button>
            )}
            {order.saleId && (
              <Button type="button" onClick={() => onOpenDocument(order.saleId!)} data-no-relabel className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
                <FileText className="mr-1.5 size-4" aria-hidden="true" />
                Open invoice
              </Button>
            )}
            {order.actions.edit && (
              <Button type="button" onClick={() => onEdit(order)} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
                {order.actions.approve ? "Edit before approving" : "Edit request"}
              </Button>
            )}
            {order.actions.cancel && (
              <Button type="button" onClick={() => setCancelling(true)} className="h-9 border border-danger/40 bg-white text-xs text-danger shadow-none hover:bg-danger-soft">
                <XCircle className="mr-1.5 size-4" aria-hidden="true" />
                Cancel order
              </Button>
            )}
            {order.actions.reject && (
              <Button type="button" onClick={() => setRejecting(true)} className="h-9 border border-danger/40 bg-white text-xs text-danger shadow-none hover:bg-danger-soft">
                <XCircle className="mr-1.5 size-4" aria-hidden="true" />
                Reject
              </Button>
            )}
            {order.status === "pending" && order.delivery && (
              <Button type="button" onClick={() => setPreviewingNote(true)} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
                <Truck className="mr-1.5 size-4" aria-hidden="true" />
                View delivery note
              </Button>
            )}
            {order.actions.approve && (
              <Button
                type="button"
                disabled={busy !== null}
                onClick={() => void run("approve", () => window.blueLedger.orderRequest.approve(order.id), "Order approved: invoice created")}
                className="h-9 bg-success text-xs hover:brightness-110 disabled:opacity-50"
              >
                {busy === "approve" ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />}
                Approve
              </Button>
            )}
            {order.actions.release && (
              <Button type="button" onClick={() => setReleasing(true)} className="h-9 text-xs">
                <Truck className="mr-1.5 size-4" aria-hidden="true" />
                Dispatch with delivery note
              </Button>
            )}
            {order.actions.deliver && (
              <Button
                type="button"
                disabled={busy !== null || needsProof}
                title={needsProof ? "Attach a photo of the signed delivery note first" : undefined}
                onClick={() => void run("deliver", () => window.blueLedger.orderRequest.deliver(order.id), "Marked delivered")}
                className="h-9 text-xs disabled:opacity-50"
              >
                {busy === "deliver" ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : <PackageCheck className="mr-1.5 size-4" aria-hidden="true" />}
                Mark delivered
              </Button>
            )}
            {order.actions.complete && (
              <Button
                type="button"
                disabled={busy !== null || needsProof}
                title={needsProof ? "Attach a photo of the signed delivery note first" : undefined}
                onClick={() => void run("complete", () => window.blueLedger.orderRequest.complete(order.id), "Order completed")}
                className="h-9 text-xs disabled:opacity-50"
              >
                {busy === "complete" ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />}
                Complete order
              </Button>
            )}
          </div>
        </div>
      )}

      {order && previewingNote && <OrderDeliveryNotePreview orderId={order.id} onClose={() => setPreviewingNote(false)} />}
      {order && rejecting && (
        <Modal open onClose={() => setRejecting(false)} title={`Reject ${order.requestNumber}`} description="The person who placed it sees your reason.">
          <TextAreaField label="Reason" value={rejectReason} onChange={setRejectReason} rows={3} />
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" onClick={() => setRejecting(false)} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
              Back
            </Button>
            <Button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                if (!rejectReason.trim()) return showErrorToast("Give a reason for rejecting it");
                void run("reject", () => window.blueLedger.orderRequest.reject(order.id, rejectReason.trim()), "Order rejected").then((ok) => {
                  if (ok) setRejecting(false);
                });
              }}
              className="h-9 bg-danger text-xs hover:brightness-110 disabled:opacity-50"
            >
              {busy === "reject" && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              Reject
            </Button>
          </div>
        </Modal>
      )}

      {order && cancelling && (
        <Modal
          open
          onClose={() => setCancelling(false)}
          title={`Cancel ${order.requestNumber}`}
          description="The stock goes back where it left from. Anything the customer paid is refunded on a credit note (money out). Only cancel once the goods are back."
        >
          <TextAreaField label="Reason" value={cancelReason} onChange={setCancelReason} rows={3} />
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" onClick={() => setCancelling(false)} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
              Back
            </Button>
            <Button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                if (!cancelReason.trim()) return showErrorToast("Give a reason for cancelling it");
                void run("cancel", () => window.blueLedger.orderRequest.cancel(order.id, cancelReason.trim()), "Order cancelled: stock back").then((ok) => {
                  if (ok) setCancelling(false);
                });
              }}
              className="h-9 bg-danger text-xs hover:brightness-110 disabled:opacity-50"
            >
              {busy === "cancel" && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              Cancel order
            </Button>
          </div>
        </Modal>
      )}

      {order && refunding && (
        <Modal open onClose={() => setRefunding(false)} title="Mark refunded" description={`Record that ${money(order.refundDueCents)} was handed back to the customer.`}>
          <Field label="M-Pesa / bank reference (optional)" value={refundReference} onChange={setRefundReference} />
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" onClick={() => setRefunding(false)} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
              Back
            </Button>
            <Button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void run("refund", () => window.blueLedger.orderRequest.markRefunded(order.id, refundReference.trim()), "Refund recorded").then((ok) => {
                  if (ok) setRefunding(false);
                })
              }
              className="h-9 bg-danger text-xs hover:brightness-110 disabled:opacity-50"
            >
              {busy === "refund" && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              Mark refunded
            </Button>
          </div>
        </Modal>
      )}

      {order && releasing && (
        <DispatchModal
          order={order}
          busy={busy === "release"}
          onClose={() => setReleasing(false)}
          onDispatch={(input) =>
            void run("release", () => window.blueLedger.orderRequest.release(order.id, input), "Dispatched with delivery note").then((ok) => {
              if (ok) setReleasing(false);
            })
          }
        />
      )}
    </Modal>
  );
}

/** The stock location's dispatch: who receives the goods and where — the delivery note that prints
 * with the invoice. Its fee was fixed when the order was approved. */
function DispatchModal({
  order,
  busy,
  onClose,
  onDispatch
}: {
  order: OrderRequestDetail;
  busy: boolean;
  onClose: () => void;
  onDispatch: (input: OrderReleaseInput) => void;
}): React.JSX.Element {
  const multipleRiders = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "multipleRiders"));
  // Custom profile feature "ridersAtDispatch": the rider is picked here, and one is required.
  const riderRequired = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "ridersAtDispatch"));
  // Custom profile feature "deliveryCostAtDispatch": what the rider is paid, entered here.
  const costAtDispatch = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "deliveryCostAtDispatch"));
  const [deliveryCost, setDeliveryCost] = useState("");
  const [riders, setRiders] = useState<Rider[]>([]);
  const [riderId, setRiderId] = useState(order.delivery?.riderId ?? "");
  // Prefilled with the riders named when the order was placed.
  const [otherRiderIds, setOtherRiderIds] = useState<string[]>(order.delivery?.otherRiderIds ?? []);
  // Picked riders show as chips; the dropdown offers only the rest, so a long rider list stays one control.
  const pickedOthers = otherRiderIds
    .filter((id) => id !== riderId)
    .map((id) => riders.find((rider) => rider.id === id))
    .filter((rider): rider is Rider => Boolean(rider));
  const otherChoices = riders.filter((rider) => rider.id !== riderId && !otherRiderIds.includes(rider.id));
  const [recipientName, setRecipientName] = useState(order.delivery?.recipientName ?? order.customerName);
  const [physicalAddress, setPhysicalAddress] = useState(order.delivery?.physicalAddress ?? "");
  const [town, setTown] = useState(order.delivery?.town ?? "");
  const [country, setCountry] = useState(order.delivery?.country ?? "");
  const [notes, setNotes] = useState(order.delivery?.notes ?? "");
  // The delivery note's Logistic Details (custom profile feature "formDeliveryNote").
  const formNote = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "formDeliveryNote"));
  // Prefilled from whatever was entered when the order was placed; the storekeeper may change it.
  const placed = order.delivery?.logistics;
  const [deliveryMode, setDeliveryMode] = useState(placed?.mode ?? "");
  const [vehicleNo, setVehicleNo] = useState(placed?.vehicleNo ?? "");
  const [driverName, setDriverName] = useState(placed?.driverName ?? "");
  const [logisticsDate, setLogisticsDate] = useState(placed?.deliveryDate || order.deliveryDate || "");
  const [deliveryTime, setDeliveryTime] = useState(placed?.deliveryTime ?? "");
  const [customerPhone, setCustomerPhone] = useState(placed?.customerPhone || realCustomerPhone(order.customerPhone));
  const [customerPhone2, setCustomerPhone2] = useState(placed?.customerPhone2 ?? "");
  const [contactPhone, setContactPhone] = useState(placed?.contactPhone ?? "");
  const [contactPhone2, setContactPhone2] = useState(placed?.contactPhone2 ?? "");

  useEffect(() => {
    void window.blueLedger.rider
      .list()
      .then((list) => setRiders(list.filter((rider) => rider.status === "active")))
      .catch(() => setRiders([]));
  }, []);

  return (
    <Modal open onClose={onClose} title={`Dispatch ${order.requestNumber}`} description="Attach the delivery note for these goods." widthClassName="max-w-xl">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Recipient" value={recipientName} onChange={setRecipientName} required />
        <Field label="Delivery address" value={physicalAddress} onChange={setPhysicalAddress} required />
        <Field label="Town" value={town} onChange={setTown} />
        <Field label="Country" value={country} onChange={setCountry} />
        <SelectField
          label="Rider"
          value={riderId}
          onChange={setRiderId}
          {...(riderRequired ? { required: true } : {})}
          options={[{ value: "", label: riderRequired ? "Select a rider…" : "No rider" }, ...riders.map((rider) => ({ value: rider.id, label: rider.name }))]}
        />
        {multipleRiders && riderId && (pickedOthers.length > 0 || otherChoices.length > 0) && (
          <div className="sm:col-span-2">
            <p className="text-xs font-extrabold text-ink">Other riders going with them</p>
            {pickedOthers.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {pickedOthers.map((rider) => (
                  <span key={rider.id} className="inline-flex items-center gap-1 rounded-full bg-primary py-1 pl-3 pr-1 text-xs font-bold text-white" data-no-relabel>
                    {rider.name}
                    <button
                      type="button"
                      onClick={() => setOtherRiderIds((ids) => ids.filter((id) => id !== rider.id))}
                      aria-label={`Remove ${rider.name}`}
                      className="grid size-5 place-items-center rounded-full hover:bg-white/20"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {otherChoices.length > 0 && (
              <SelectField
                label=""
                value=""
                onChange={(picked) => {
                  if (picked) setOtherRiderIds((ids) => [...ids, picked]);
                }}
                options={[
                  { value: "", label: pickedOthers.length > 0 ? "Add another rider" : "Add a rider" },
                  ...otherChoices.map((rider) => ({ value: rider.id, label: rider.name }))
                ]}
              />
            )}
          </div>
        )}
        {formNote && (
          <div className="grid gap-3 rounded-lg border border-line bg-soft/40 p-3 sm:col-span-2 sm:grid-cols-2">
            <Field label="Customer contact" value={customerPhone} onChange={setCustomerPhone} placeholder="07…" />
            <Field label="Secondary contact" value={customerPhone2} onChange={setCustomerPhone2} placeholder="Optional" />
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted sm:col-span-2">Logistic details</p>
            <DeliveryModeField value={deliveryMode} onChange={setDeliveryMode} placeholder="e.g. Company lorry" />
            <Field label="Vehicle no." value={vehicleNo} onChange={(value) => setVehicleNo(value.toUpperCase())} placeholder="e.g. KDA 456X" />
            <Field label="Driver name" value={driverName} onChange={setDriverName} className="sm:col-span-2" />
            <Field label="Logistics contact" value={contactPhone} onChange={setContactPhone} placeholder="07…" />
            <Field label="Secondary contact" value={contactPhone2} onChange={setContactPhone2} placeholder="Optional" />
            <Field label="Delivery date" type="date" value={logisticsDate} onChange={setLogisticsDate} />
            <Field label="Time of delivery" type="time" value={deliveryTime} onChange={setDeliveryTime} />
          </div>
        )}
        {costAtDispatch && (
          <div className="sm:col-span-2">
            <Field label="Delivery cost (paid to the rider)" type="number" value={deliveryCost} onChange={setDeliveryCost} placeholder="0.00" />
            <p className="mt-1 text-[10px] font-semibold text-muted">
              Recorded as a Delivery Costs expense, waiting for approval. Leave empty if nothing is paid.
            </p>
          </div>
        )}
        <TextAreaField label="Notes" value={notes} onChange={setNotes} rows={2} className="sm:col-span-2" />
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" onClick={onClose} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
          Back
        </Button>
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            if (!recipientName.trim() || !physicalAddress.trim()) return showErrorToast("Recipient and delivery address are required");
            if (riderRequired && !riderId) return showErrorToast("Pick the rider taking this order");
            const costCents = deliveryCost.trim() ? Math.round(Number(deliveryCost) * 100) : 0;
            if (!Number.isFinite(costCents) || costCents < 0) return showErrorToast("Enter a valid delivery cost");
            onDispatch({
              ...(costAtDispatch && costCents > 0 ? { deliveryCostCents: costCents } : {}),
              ...(riderId ? { riderId } : {}),
              // Only riders still picked and never the main one (it may have changed since).
              ...(multipleRiders && riderId ? { otherRiderIds: otherRiderIds.filter((id) => id !== riderId) } : {}),
              recipientName: recipientName.trim(),
              physicalAddress: physicalAddress.trim(),
              town: town.trim(),
              country: country.trim(),
              notes: notes.trim(),
              ...(formNote
                ? {
                  logistics: {
                    mode: deliveryMode.trim(),
                    vehicleNo: vehicleNo.trim(),
                    driverName: driverName.trim(),
                    deliveryDate: logisticsDate,
                    deliveryTime,
                    customerPhone: customerPhone.trim(),
                    customerPhone2: customerPhone2.trim(),
                    contactPhone: contactPhone.trim(),
                    contactPhone2: contactPhone2.trim()
                  }
                }
                : {})
            });
          }}
          className="h-9 text-xs disabled:opacity-50"
        >
          {busy && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
          Dispatch goods
        </Button>
      </div>
    </Modal>
  );
}
