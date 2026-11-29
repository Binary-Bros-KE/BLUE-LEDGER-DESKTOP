import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Modal } from "@renderer/shared/components/Modal";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { fromCents, toCents } from "@renderer/shared/lib/money";
import { showSuccessToast } from "@renderer/shared/lib/toast";
import type { OnlineOrder, OnlineOrderPayment } from "@shared/types/online-store";

const METHODS = ["M-Pesa", "Cash", "Bank transfer", "Pesapal refund", "Other"] as const;

/**
 * Records money given back to a website customer. Recording doesn't move money — the shop refunds the
 * customer itself (M-Pesa, cash, Pesapal dashboard…) and notes it here, so the order's money adds up:
 *  - a payment: that payment is taken off the order (e.g. a cancelled order, or a payment returned);
 *  - otherwise: money the customer paid online that never went on the order (owed back).
 */
export function RefundModal({
  order,
  payment,
  maxCents,
  money,
  onClose,
  onDone
}: {
  order: OnlineOrder;
  /** refund this recorded payment; absent = money owed outside the payments (up to maxCents) */
  payment?: OnlineOrderPayment;
  maxCents: number;
  money: (cents: number) => string;
  onClose: () => void;
  onDone: (order: OnlineOrder) => void;
}): React.JSX.Element {
  const [method, setMethod] = useState<string>(payment?.paymentMethodName.toLowerCase().includes("pesapal") ? "Pesapal refund" : "M-Pesa");
  const [amountText, setAmountText] = useState(fromCents(payment ? payment.amountCents : maxCents));
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountCents = payment ? payment.amountCents : toCents(amountText);
  const valid = amountCents > 0 && amountCents <= (payment ? payment.amountCents : maxCents);

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await window.blueLedger.onlineOrders.refund({
        orderId: order.id,
        ...(payment ? { paymentId: payment.id } : { amountCents }),
        method,
        reference: reference.trim() || null
      });
      showSuccessToast(`Refund of ${money(amountCents)} recorded on ${order.orderNumber}`);
      onDone(updated);
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't record the refund"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Record a refund — ${order.orderNumber}`}
      description="Give the money back first (M-Pesa, cash, your Pesapal dashboard…), then record it here. Recording doesn't move money."
    >
      <form onSubmit={(e) => void save(e)} className="space-y-4">
        {payment ? (
          <p className="rounded-md border border-line bg-soft px-3 py-2 text-sm font-bold text-ink">
            {money(payment.amountCents)} · {payment.paymentMethodName}
            {payment.reference ? <span className="ml-1.5 font-mono text-xs text-muted">{payment.reference}</span> : null}
            <span className="block text-[11px] font-semibold text-muted">This payment comes off the order.</span>
          </p>
        ) : (
          <label className="block">
            <span className="text-[11px] font-extrabold uppercase tracking-wide text-muted">Amount refunded (up to {money(maxCents)})</span>
            <input
              value={amountText}
              onChange={(e) => setAmountText(e.target.value.replace(/[^\d.]/g, ""))}
              inputMode="decimal"
              className="mt-1 block h-10 w-full rounded-md border border-line bg-white px-3 text-sm font-bold outline-none focus:ring-4 focus:ring-accent/20"
            />
          </label>
        )}

        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wide text-muted">Refunded by</span>
          <div className="mt-1 flex flex-wrap gap-2">
            {METHODS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-xs font-extrabold",
                  method === m ? "border-primary bg-primary/5 text-ink" : "border-line bg-white text-muted"
                )}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <label className="block">
          <span className="text-[11px] font-extrabold uppercase tracking-wide text-muted">Refund reference (optional)</span>
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="M-Pesa code, Pesapal refund ref…"
            className="mt-1 block h-10 w-full rounded-md border border-line bg-white px-3 text-sm font-bold outline-none focus:ring-4 focus:ring-accent/20"
          />
        </label>

        {error ? <p className="rounded-md bg-danger/10 px-3 py-2 text-xs font-bold text-danger">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button className="border border-line bg-white text-ink hover:bg-soft hover:text-ink" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!valid || saving}>
            {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
            Record refund
          </Button>
        </div>
      </form>
    </Modal>
  );
}
