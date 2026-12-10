import { useState } from "react";
import { Button } from "@renderer/shared/components/Button";
import { TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { formatCents } from "@renderer/shared/lib/money";
import type { Expense } from "@shared/types/expense";

/** Custom profile feature "expenseAdvanceFields": approving an expense can attach its payment message
 * (e.g. the M-Pesa confirmation). Optional: Approve with it blank keeps any message already there. */
export function ApproveExpenseModal({
  expense,
  busy,
  onClose,
  onApprove
}: {
  expense: Expense | null;
  busy: boolean;
  onClose: () => void;
  onApprove: (expense: Expense, paymentMessage: string | null) => void;
}): React.JSX.Element {
  const [message, setMessage] = useState("");
  const [shownFor, setShownFor] = useState<string | null>(null);
  // A fresh box for each expense opened.
  if ((expense?.id ?? null) !== shownFor) {
    setShownFor(expense?.id ?? null);
    setMessage("");
  }

  return (
    <Modal
      open={expense !== null}
      onClose={onClose}
      title={`Approve ${expense?.expenseNumber ?? "expense"}`}
      description={expense ? `${formatCents(expense.amountCents)} · ${expense.categoryName}${expense.paidBy ? ` · by ${expense.paidBy}` : ""}` : ""}
      widthClassName="max-w-md"
    >
      <div className="space-y-4">
        {expense && (expense.borrowedBeforeCents != null || expense.amountAfterCents != null) && (
          <p className="text-xs font-semibold text-muted">
            {expense.borrowedBeforeCents != null && `Borrowed before: ${formatCents(expense.borrowedBeforeCents)}`}
            {expense.borrowedBeforeCents != null && expense.amountAfterCents != null && " · "}
            {expense.amountAfterCents != null && `Amount after: ${formatCents(expense.amountAfterCents)}`}
          </p>
        )}
        <TextAreaField
          label="Payment message (optional)"
          value={message}
          onChange={setMessage}
          placeholder="Paste the payment confirmation, e.g. the M-Pesa message"
          rows={4}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => expense && onApprove(expense, message.trim() || null)}
            className="h-9 bg-success text-xs hover:brightness-110"
          >
            Approve
          </Button>
        </div>
      </div>
    </Modal>
  );
}
