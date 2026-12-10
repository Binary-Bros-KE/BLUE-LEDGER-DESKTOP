import { ApproveExpenseModal } from "./ApproveExpenseModal";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Wallet, XCircle } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import type { Expense } from "@shared/types/expense";

/**
 * Custom profile feature "expenseApprovals": expenses recorded by someone who can't approve them wait
 * here, counting in no total until approved. Shown at the top of Approvals for whoever has
 * Approvals → Approve. Approving or rejecting changes only an expense still waiting (main's
 * expense-service.ts decideExpense), so a second decision is told it was already decided.
 */
export function PendingExpensesSection(): React.JSX.Element | null {
  const enabled = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "expenseApprovals"));
  const currency = useAppStore((state) => state.context?.tenant.currency ?? "KES");
  const { can } = usePermissions();
  const canApprove = can("approvals", "approve");
  const [pending, setPending] = useState<Expense[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Expense | null>(null);
  const [reason, setReason] = useState("");
  // Custom profile feature "expenseAdvanceFields": Approve asks for the payment message first.
  const advanceFields = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "expenseAdvanceFields"));
  const [approving, setApproving] = useState<Expense | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await window.blueLedger.expense.list();
      setPending(list.filter((expense) => expense.status === "active" && expense.approvalStatus === "pending"));
    } catch {
      setPending([]);
    }
  }, []);

  useEffect(() => {
    if (!enabled || !canApprove) return;
    void load();
    const interval = setInterval(() => void load(), 30_000);
    return () => clearInterval(interval);
  }, [enabled, canApprove, load]);

  if (!enabled || !canApprove) return null;

  async function decide(expense: Expense, decision: "approved" | "rejected", note: string | null, paymentMessage?: string | null): Promise<boolean> {
    setBusyId(expense.id);
    try {
      await window.blueLedger.expense.decide(expense.id, decision, note, paymentMessage ?? null);
      showSuccessToast(`${expense.expenseNumber} ${decision === "approved" ? "approved: it now counts in the totals" : "rejected"}`);
      return true;
    } catch (err) {
      showErrorToast(getErrorMessage(err, "That didn't go through"));
      return false;
    } finally {
      setBusyId(null);
      void load();
    }
  }

  return (
    <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
      <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal">Expenses</p>
      <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold">
        <Wallet className="size-5 text-primary" aria-hidden="true" />
        Expenses awaiting approval
      </h2>
      <p className="mt-1 text-xs font-semibold text-muted">They count in no total, Close Till or report until approved.</p>

      {!pending && <p className="mt-4 text-sm font-semibold text-muted">Loading…</p>}
      {pending && pending.length === 0 && <p className="mt-4 text-sm font-semibold text-muted">Nothing is waiting.</p>}
      <div className="mt-4 space-y-2">
        {pending?.map((expense) => (
          <div key={expense.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line border-l-4 px-4 py-3" style={{ borderLeftColor: "#f97316" }}>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-ink">
                {expense.expenseNumber} · {currency} {formatCents(expense.amountCents)}
              </p>
              <p className="text-xs font-semibold text-muted">
                {expense.categoryName} · {expense.storefrontName} · {expense.paymentMethodName}
                {expense.paidBy ? ` · by ${expense.paidBy}` : ""}
              </p>
              {(expense.borrowedBeforeCents != null || expense.amountAfterCents != null) && (
                <p className="text-xs font-semibold text-muted">
                  {expense.borrowedBeforeCents != null && `Borrowed before ${currency} ${formatCents(expense.borrowedBeforeCents)}`}
                  {expense.borrowedBeforeCents != null && expense.amountAfterCents != null && " · "}
                  {expense.amountAfterCents != null && `Amount after ${currency} ${formatCents(expense.amountAfterCents)}`}
                </p>
              )}
              {expense.description && (
                <p className="text-xs text-muted" data-no-relabel>
                  {expense.description}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                disabled={busyId !== null}
                onClick={() => {
                  setReason("");
                  setRejecting(expense);
                }}
                className="h-9 border border-danger/40 bg-white text-xs text-danger shadow-none hover:bg-danger-soft"
              >
                <XCircle className="mr-1.5 size-4" aria-hidden="true" />
                Reject
              </Button>
              <Button type="button" disabled={busyId !== null} onClick={() => (advanceFields ? setApproving(expense) : void decide(expense, "approved", null))} className="h-9 bg-success text-xs hover:brightness-110">
                {busyId === expense.id ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />}
                Approve
              </Button>
            </div>
          </div>
        ))}
      </div>

      <ApproveExpenseModal
        expense={approving}
        busy={busyId !== null}
        onClose={() => setApproving(null)}
        onApprove={(expense, paymentMessage) =>
          void decide(expense, "approved", null, paymentMessage).then((ok) => {
            if (ok) setApproving(null);
          })
        }
      />

      {rejecting && (
        <Modal open onClose={() => setRejecting(null)} title={`Reject ${rejecting.expenseNumber}`} description="Whoever recorded it sees your reason.">
          <TextAreaField label="Reason" value={reason} onChange={setReason} rows={3} />
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" onClick={() => setRejecting(null)} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
              Back
            </Button>
            <Button
              type="button"
              disabled={busyId !== null}
              onClick={() => {
                if (!reason.trim()) return showErrorToast("Give a reason for rejecting it");
                void decide(rejecting, "rejected", reason.trim()).then((ok) => {
                  if (ok) setRejecting(null);
                });
              }}
              className="h-9 bg-danger text-xs hover:brightness-110"
            >
              Reject
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
