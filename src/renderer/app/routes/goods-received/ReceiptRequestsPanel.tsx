import { useState } from "react";
import { Check, Clock, X } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { DashedPill } from "@renderer/shared/components/DashedPill";
import { TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import type { GoodsReceiptRequest } from "@shared/types/goods-receipt-request";

const STATUS_LABEL: Record<GoodsReceiptRequest["status"], string> = { pending: "Waiting for approval", approved: "Approved", rejected: "Rejected" };
const STATUS_TONE = { pending: "danger", approved: "success", rejected: "danger" } as const;

function dateText(iso: string): string {
  return new Date(iso).toLocaleString([], { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * Goods Received notes sent for approval (custom profile "receiptApprovals"; SERVER
 * goods-receipt-request-service.ts). A Super Admin approves (the stock moves then, and reaches this
 * PC on the next pull) or rejects with a reason; anyone else sees the ones they sent.
 */
export function ReceiptRequestsPanel({
  requests,
  onChanged
}: {
  requests: GoodsReceiptRequest[];
  onChanged: () => Promise<void> | void;
}): React.JSX.Element | null {
  const [open, setOpen] = useState<GoodsReceiptRequest | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (requests.length === 0) return null;

  async function act(kind: "approve" | "reject"): Promise<void> {
    if (!open) return;
    if (kind === "reject" && !reason.trim()) {
      setError("Give a reason for rejecting it.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const done =
        kind === "approve" ? await window.blueLedger.stockReceipt.approve(open.id) : await window.blueLedger.stockReceipt.reject(open.id, reason.trim());
      showSuccessToast(kind === "approve" ? `${done.requestNumber} approved — stock added at ${done.locationName}` : `${done.requestNumber} rejected`);
      setOpen(null);
      setRejecting(false);
      setReason("");
      await onChanged();
    } catch (err) {
      const message = getErrorMessage(err, "Could not save your decision");
      setError(message);
      showErrorToast(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5">
      <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Sent for approval</p>
      <div className="mt-2 overflow-hidden rounded-lg border border-line">
        <table className="w-full border-collapse text-sm">
          <tbody>
            {requests.map((request) => (
              <tr
                key={request.id}
                onClick={() => {
                  setError(null);
                  setRejecting(false);
                  setOpen(request);
                }}
                className="cursor-pointer border-t border-line first:border-t-0 odd:bg-white even:bg-soft/50 hover:bg-soft"
              >
                <td className="px-4 py-2.5 font-bold text-ink">{request.requestNumber}</td>
                <td className="px-4 py-2.5 text-xs font-semibold text-muted">
                  {request.fromLocationName ? `${request.fromLocationName} → ` : "Into "}
                  {request.locationName}
                </td>
                <td className="px-4 py-2.5 text-xs font-semibold text-muted">
                  {request.items.length} product{request.items.length === 1 ? "" : "s"} · {request.totalQuantity} units
                </td>
                <td className="px-4 py-2.5 text-xs font-semibold text-muted">
                  {request.requestedByName} · {dateText(request.requestedAt)}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <DashedPill tone={STATUS_TONE[request.status]} className={request.status === "pending" ? "bg-danger-soft" : ""}>
                    {request.status === "pending" && <Clock className="size-3" aria-hidden="true" />}
                    {STATUS_LABEL[request.status]}
                  </DashedPill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open?.requestNumber ?? ""}
        description={open ? `${STATUS_LABEL[open.status]} · sent by ${open.requestedByName}, ${dateText(open.requestedAt)}` : ""}
        widthClassName="max-w-lg"
      >
        {open && (
          <div className="space-y-4">
            <p className="text-sm font-bold text-ink">
              {open.fromLocationName ? `${open.fromLocationName} → ` : "Into "}
              {open.locationName}
            </p>
            <div className="divide-y divide-line rounded-lg border border-line">
              {open.items.map((item) => (
                <div key={item.productId} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                  <span className="truncate font-bold text-ink">
                    {item.productName} <span className="text-xs font-semibold text-muted">{item.sku}</span>
                  </span>
                  <span className="flex-none font-extrabold tabular-nums text-ink">+{item.quantity}</span>
                </div>
              ))}
            </div>
            {open.notes && <p className="rounded-lg bg-soft px-3 py-2 text-sm text-ink">{open.notes}</p>}
            {open.decidedByName && (
              <p className="text-xs font-semibold text-muted">
                {STATUS_LABEL[open.status]} by {open.decidedByName}
                {open.decidedAt ? ` · ${dateText(open.decidedAt)}` : ""}
                {open.rejectReason ? ` · ${open.rejectReason}` : ""}
              </p>
            )}
            {rejecting && (
              <TextAreaField label="Reason for rejecting" value={reason} onChange={setReason} rows={2} />
            )}
            {error && <p className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</p>}
            {open.actions.approve && (
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => (rejecting ? void act("reject") : setRejecting(true))}
                  className="h-9 border border-danger/40 bg-white text-xs text-danger shadow-none hover:bg-danger-soft"
                >
                  <X className="mr-1.5 size-4" aria-hidden="true" />
                  {rejecting ? "Confirm reject" : "Reject"}
                </Button>
                <Button type="button" disabled={busy || rejecting} onClick={() => void act("approve")} className="h-9 text-xs">
                  <Check className="mr-1.5 size-4" aria-hidden="true" />
                  Approve
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
