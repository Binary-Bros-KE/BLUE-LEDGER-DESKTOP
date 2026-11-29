import { useCallback, useEffect, useState } from "react";
import { format, subDays } from "date-fns";
import { CheckCircle2, Clock, CreditCard, Loader2, Smartphone, Undo2, XCircle } from "lucide-react";
import { Field } from "@renderer/shared/components/form-fields";
import { StatTile } from "@renderer/shared/components/StatTile";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents } from "@renderer/shared/lib/money";
import type { OnlinePaymentsReport } from "@shared/types/online-store";

const STATUS_LABEL: Record<string, string> = {
  success: "Paid",
  pending: "Waiting",
  failed: "Failed",
  cancelled: "Cancelled by customer",
  timeout: "Timed out",
  insufficient: "Insufficient funds",
  wrong_pin: "Wrong PIN",
  reversed: "Reversed",
  invalid: "Not completed"
};

/**
 * Website Manager → Online Payments: every payment a customer started on the website (M-Pesa prompts,
 * Pesapal card / Airtel checkouts) in a date range — what happened, its receipt, and whether it
 * reached its order — to match against the till / Pesapal statements. Plus every order that still
 * owes the customer money back (refund it from the order in Online Orders).
 */
export function OnlinePaymentsPanel(): React.JSX.Element {
  const currency = useAppStore((state) => state.context?.tenant.currency ?? "");
  const [from, setFrom] = useState(format(subDays(new Date(), 29), "yyyy-MM-dd"));
  const [to, setTo] = useState(format(new Date(), "yyyy-MM-dd"));
  const [report, setReport] = useState<OnlinePaymentsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!from || !to || from > to) return;
    setLoading(true);
    setError(null);
    try {
      // Local days → instants: from the start of `from` to the start of the day after `to`.
      const start = new Date(`${from}T00:00:00`);
      const end = new Date(`${to}T00:00:00`);
      end.setDate(end.getDate() + 1);
      setReport(await window.blueLedger.onlineOrders.paymentsReport(start.toISOString(), end.toISOString()));
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't load online payments"));
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const money = (cents: number): string => `${currency} ${formatCents(cents)}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4 shadow-soft">
        <div className="w-44">
          <Field label="From" type="date" value={from} onChange={setFrom} />
        </div>
        <div className="w-44">
          <Field label="To" type="date" value={to} onChange={setTo} />
        </div>
        {loading ? <Loader2 className="mb-2.5 size-5 animate-spin text-muted" aria-hidden="true" /> : null}
        {from > to ? <p className="mb-2.5 text-xs font-bold text-danger">"From" must be on or before "To".</p> : null}
      </div>

      {error ? <p className="rounded-lg border border-danger/30 bg-danger/5 p-4 text-sm font-bold text-danger">{error}</p> : null}

      {report ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile icon={CheckCircle2} label="Received online" value={money(report.totals.receivedCents)} tone="success" />
            <StatTile icon={CreditCard} label="Paid payments" value={String(report.totals.successCount)} tone="primary" />
            <StatTile icon={Clock} label="Waiting" value={String(report.totals.pendingCount)} tone="warning" />
            <StatTile icon={XCircle} label="Didn't go through" value={String(report.totals.failedCount)} tone="warning" />
          </div>
          {report.totals.creditedCents < report.totals.receivedCents ? (
            <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs font-bold text-ink">
              {money(report.totals.receivedCents - report.totals.creditedCents)} was received but hasn&apos;t reached its order yet — it
              is checked again every minute.
            </p>
          ) : null}

          {report.refundsDue.length > 0 ? (
            <div className="rounded-lg border border-danger/30 bg-white shadow-soft">
              <p className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-extrabold text-danger">
                <Undo2 className="size-4" aria-hidden="true" /> Refunds owed to customers
              </p>
              <ul className="divide-y divide-line">
                {report.refundsDue.map((o) => (
                  <li key={o.orderId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="font-bold text-ink">
                      {o.orderNumber} · {o.customerName}
                      <span className="ml-2 text-[11px] font-semibold text-muted">{o.status === "CANCELLED" ? "cancelled" : "paid online twice / too much"}</span>
                    </span>
                    <span className="font-extrabold tabular-nums text-danger">{money(o.refundDueCents)}</span>
                  </li>
                ))}
              </ul>
              <p className="px-4 pb-3 text-[11px] font-semibold text-muted">Refund the customer, then record it on the order in Online Orders.</p>
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-soft">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line bg-soft text-[11px] font-extrabold uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2.5">When</th>
                  <th className="px-4 py-2.5">Order</th>
                  <th className="px-4 py-2.5">How</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Receipt / code</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {report.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm font-semibold text-muted">
                      No online payments in these dates.
                    </td>
                  </tr>
                ) : (
                  report.rows.map((r, i) => (
                    <tr key={`${r.at}-${i}`}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs font-semibold text-muted">{format(new Date(r.at), "dd/MM/yyyy HH:mm")}</td>
                      <td className="px-4 py-2.5">
                        <span className="font-extrabold text-ink">{r.orderNumber ?? "—"}</span>
                        <span className="block text-[11px] font-semibold text-muted">{r.customerName ?? ""}</span>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-bold text-ink">
                        <span className="flex items-center gap-1.5">
                          {r.channel === "mpesa" ? <Smartphone className="size-3.5" aria-hidden="true" /> : <CreditCard className="size-3.5" aria-hidden="true" />}
                          {r.channel === "mpesa" ? "M-Pesa" : "Pesapal"}
                        </span>
                        <span className="block text-[11px] font-semibold text-muted">{r.detail ?? ""}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase",
                            r.status === "success" ? "bg-success/15 text-success" : r.status === "pending" ? "bg-warning/20 text-ink" : "bg-danger/10 text-danger"
                          )}
                        >
                          {STATUS_LABEL[r.status] ?? r.status}
                        </span>
                        {r.status === "success" && !r.credited ? (
                          <span className="block text-[11px] font-semibold text-warning">not on the order yet</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-bold text-ink">{r.reference ?? "—"}</td>
                      <td className="px-4 py-2.5 text-right font-extrabold tabular-nums text-ink">{money(r.amountCents)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
