import { useState } from "react";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Field, TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents, toCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import type { Customer } from "@shared/types/customer";

/**
 * Adjust a customer's balance: what they owed before this system (or any later correction upwards).
 * SERVER records it as a "Balance brought forward" invoice (balance-forward-service.ts) that counts
 * in what they owe and is paid like any invoice, but never as a sale. It reaches this PC on the
 * next sync, a moment later.
 */
export function AdjustBalanceModal({ customer, onClose }: { customer: Customer; onClose: () => void }): React.JSX.Element {
  const [amount, setAmount] = useState("");
  const [asOfDate, setAsOfDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [notes, setNotes] = useState("Balance brought forward from the old system");
  const [saving, setSaving] = useState(false);

  async function save(): Promise<void> {
    const amountCents = toCents(amount);
    if (!Number.isFinite(amountCents) || amountCents <= 0) return showErrorToast("Enter the amount the customer owes");
    if (!asOfDate) return showErrorToast("Pick the date");
    setSaving(true);
    try {
      const result = await window.blueLedger.customer.balanceForward(customer.id, { amountCents, asOfDate, notes: notes.trim() });
      showSuccessToast(`${result.invoiceNumber}: ${formatCents(amountCents)} added to ${customer.name}'s balance`);
      onClose();
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Couldn't adjust the balance"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Adjust Balance"
      description={`${customer.name}: current balance ${formatCents(customer.currentBalanceCents)}`}
      widthClassName="max-w-md"
    >
      <div className="space-y-3">
        <Field label="Amount the customer owes" type="number" value={amount} onChange={setAmount} placeholder="e.g. 50000" required />
        <Field label="As of" type="date" value={asOfDate} onChange={setAsOfDate} required />
        <TextAreaField label="Note" value={notes} onChange={setNotes} rows={2} />
        <p className="text-xs font-semibold text-muted">
          Adds a &ldquo;Balance brought forward&rdquo; invoice to this customer: it counts in what they owe and is paid like any
          invoice, but is never counted as a sale.
        </p>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" onClick={onClose} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
          Cancel
        </Button>
        <Button type="button" disabled={saving} onClick={() => void save()} className="h-9 text-xs disabled:opacity-50">
          {saving && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
          Add to balance
        </Button>
      </div>
    </Modal>
  );
}
