import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Field, TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { showSuccessToast } from "@renderer/shared/lib/toast";
import { computePurchasePayableCents } from "@shared/lib/purchase";
import { planPurchaseLineCredit, receivedValueAfterCredit } from "@shared/lib/purchase-credit";
import type { Purchase, PurchaseItem } from "@shared/types/purchase";

/** A purchase credit note (main's purchase-service.ts creditPurchaseLine): take some or all of one
 * product off the purchase. Shows what will happen before it's saved; main checks everything again. */
export function PurchaseCreditModal({
  purchase,
  item,
  money,
  onClose,
  onDone
}: {
  purchase: Purchase;
  item: PurchaseItem;
  money: (cents: number) => string;
  onClose: () => void;
  onDone: () => Promise<void>;
}): React.JSX.Element {
  const [quantity, setQuantity] = useState(String(item.orderedQuantity));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const units = Number(quantity);
  let preview: { text: string[]; refund: boolean } | null = null;
  try {
    const plan = planPurchaseLineCredit(item, units);
    const stillReceived = purchase.items.reduce((sum, row) => sum + (row.id === item.id ? (plan.line?.receivedQuantity ?? 0) : row.receivedQuantity), 0);
    const receivedAfter = receivedValueAfterCredit(purchase.receivedValueCents, plan.receivedValueCents, stillReceived);
    const before = computePurchasePayableCents({ receivedValueCents: purchase.receivedValueCents, shippingFeeCents: purchase.shippingCostCents });
    const after = computePurchasePayableCents({ receivedValueCents: receivedAfter, shippingFeeCents: purchase.shippingCostCents });
    const text: string[] = [];
    if (plan.unreceivedQuantity > 0) text.push(`${plan.unreceivedQuantity} not received yet: just removed from the order.`);
    if (plan.receivedQuantity > 0) text.push(`${plan.receivedQuantity} already received: taken back out of stock at ${purchase.locationName}.`);
    text.push(`Purchase total goes down by ${money(plan.removed.lineTotalCents)}.`);
    text.push(before - after > 0 ? `Owed to the supplier goes down by ${money(before - after)}.` : "What's owed to the supplier doesn't change (nothing received is credited).");
    if (!plan.line) text.push(purchase.items.length === 1 ? "It's the only product: the purchase becomes cancelled." : "The product comes off the purchase completely.");
    preview = { text, refund: purchase.amountPaidCents > after };
  } catch {
    preview = null;
  }

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!reason.trim()) return setError("Give a reason for the credit note");
    setSaving(true);
    setError(null);
    try {
      await window.blueLedger.purchase.creditLine(purchase.id, { purchaseItemId: item.id, quantity: units, reason: reason.trim() });
      showSuccessToast(`Credit note saved: ${units} x ${item.productName}`);
      await onDone();
    } catch (err) {
      setError(getErrorMessage(err, "The credit note didn't go through"));
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Purchase Credit Note" description={`${item.productName} · ${purchase.purchaseNumber}`} widthClassName="max-w-md">
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{error}</p>}
        <p className="text-xs font-semibold text-muted">
          On this purchase: {item.orderedQuantity} ordered, {item.receivedQuantity} received.
        </p>
        <Field label="Units to credit" type="number" value={quantity} onChange={setQuantity} required />
        <TextAreaField label="Reason" value={reason} onChange={setReason} placeholder="e.g. Added to this purchase by mistake" rows={2} />
        {preview && (
          <ul className={`space-y-1 rounded-lg border px-3 py-2 text-xs font-semibold ${preview.refund ? "border-danger/40 bg-danger-soft text-danger" : "border-line bg-soft/50 text-ink"}`}>
            {preview.refund ? (
              <li>The supplier has already been paid more than this purchase would owe afterwards, so this credit isn&apos;t allowed.</li>
            ) : (
              preview.text.map((line) => <li key={line}>{line}</li>)
            )}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
            Cancel
          </Button>
          <Button type="submit" disabled={saving || !preview || preview.refund} className="h-9 bg-danger text-xs hover:brightness-110">
            {saving && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
            Save Credit Note
          </Button>
        </div>
      </form>
    </Modal>
  );
}
