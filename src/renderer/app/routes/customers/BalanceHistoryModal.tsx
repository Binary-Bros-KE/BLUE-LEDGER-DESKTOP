import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2, Minus, Plus } from "lucide-react";
import { Modal } from "@renderer/shared/components/Modal";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents } from "@renderer/shared/lib/money";
import type { CustomerBalanceHistory } from "@shared/types/customer-balance-history";
import type { Customer } from "@shared/types/customer";

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * A customer's balance history from the cloud (SERVER customer-balance-history-service.ts):
 * carry-over balances, orders and invoices add (+), payments and credit notes take away (−), with the
 * balance after each line. Oldest at the top, latest at the bottom, where it opens.
 */
export function BalanceHistoryModal({ customer, onClose }: { customer: Customer; onClose: () => void }): React.JSX.Element {
  const [history, setHistory] = useState<CustomerBalanceHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    window.blueLedger.customer
      .balanceHistory(customer.id)
      .then((result) => {
        if (!cancelled) setHistory(result);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, "Could not load the balance history"));
      });
    return () => {
      cancelled = true;
    };
  }, [customer.id]);

  // Opens on the latest line.
  useLayoutEffect(() => {
    if (history && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [history]);

  const money = (cents: number) => formatCents(cents);

  return (
    <Modal
      open
      onClose={onClose}
      title={`Balance History · ${customer.name}`}
      description={
        history
          ? history.balanceCents > 0
            ? `Owes ${money(history.balanceCents)}`
            : history.balanceCents < 0
              ? `In credit ${money(-history.balanceCents)}`
              : "Nothing owed"
          : "Latest at the bottom"
      }
      widthClassName="max-w-2xl"
    >
      <div ref={listRef} className="max-h-[65vh] overflow-y-auto pr-1">
        {error && <div className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">{error}</div>}
        {!history && !error && (
          <div className="grid place-items-center py-16">
            <Loader2 className="size-5 animate-spin text-muted" aria-hidden="true" />
          </div>
        )}
        {history && history.entries.length === 0 && <p className="py-16 text-center text-sm font-semibold text-muted">No invoices or payments yet.</p>}
        {history && history.entries.length > 0 && (
          <ol className="space-y-2">
            {history.olderCount > 0 && (
              <li className="rounded-lg border border-dashed border-line px-3 py-2 text-xs font-semibold text-muted">
                {history.olderCount} earlier {history.olderCount === 1 ? "entry" : "entries"} not shown · opening balance{" "}
                <span className="font-extrabold text-ink">{money(history.openingBalanceCents)}</span>
              </li>
            )}
            {history.entries.map((entry, index) => {
              const adds = entry.amountCents > 0;
              return (
                <li key={`${entry.at}-${index}`} className="flex gap-3 rounded-lg border border-line bg-white px-3 py-2.5">
                  <span className={cn("mt-0.5 grid size-6 flex-none place-items-center rounded-full", adds ? "bg-danger/10 text-danger" : "bg-success/15 text-success")}>
                    {adds ? <Plus className="size-3.5" aria-hidden="true" /> : <Minus className="size-3.5" aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-ink" data-no-relabel>
                      {entry.title}
                    </p>
                    {entry.detail && (
                      <p className="text-xs font-semibold text-muted [overflow-wrap:anywhere]" data-no-relabel>
                        {entry.detail}
                      </p>
                    )}
                    <p className="text-[11px] font-semibold text-muted">
                      {when(entry.at)}
                      {entry.byName ? ` · ${entry.byName}` : ""}
                    </p>
                  </div>
                  <div className="flex-none text-right">
                    <p className={cn("text-sm font-extrabold", adds ? "text-danger" : "text-success")}>
                      {adds ? "+" : "−"} {money(Math.abs(entry.amountCents))}
                    </p>
                    <p className="text-[11px] font-semibold text-muted">Bal {money(entry.balanceAfterCents)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Modal>
  );
}
