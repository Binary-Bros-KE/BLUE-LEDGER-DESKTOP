import { useMayExport } from "@renderer/shared/hooks/use-may-export";
import { useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Modal } from "@renderer/shared/components/Modal";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import type { ExcelExportRequest } from "@shared/types/order-comment";

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Saves an Excel file SERVER builds (customer-export-service.ts, the same file the phone exports).
 * Online only. Returns whether it was saved. */
export async function saveExcel(request: ExcelExportRequest): Promise<boolean> {
  try {
    const path = await window.blueLedger.orderRequest.exportExcel(request);
    if (path) showSuccessToast(`Saved ${path}`);
    return Boolean(path);
  } catch (err) {
    showErrorToast(getErrorMessage(err, "Could not export to Excel"));
    return false;
  }
}

/**
 * "Excel" on the Invoices screen (Customer Order Requests for a profile business): every invoice with
 * full customer details, or the client's daily debtors sheet for a date.
 */
export function ExcelExportButton(): React.JSX.Element | null {
  // Custom profile "superAdminExports": only a Super Admin exports files.
  const mayExport = useMayExport();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [day, setDay] = useState(today());
  const [busy, setBusy] = useState<"invoices" | "debtors" | null>(null);

  async function run(kind: "invoices" | "debtors"): Promise<void> {
    setBusy(kind);
    const saved = await saveExcel(kind === "invoices" ? { kind, from: from || undefined, to: to || undefined } : { kind, date: day });
    setBusy(null);
    if (saved) setOpen(false);
  }

  const input = "h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink outline-none focus:border-accent";
  if (!mayExport) return null;
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)} className="h-9 border border-success/40 bg-white text-xs text-success shadow-none hover:bg-success/10">
        <FileSpreadsheet className="mr-1.5 size-4" aria-hidden="true" />
        Excel
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Export to Excel" description="With customer, region, location, salesperson, delivery and overdue details." widthClassName="max-w-md">
        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-line p-3">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">All invoices</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] font-bold text-muted">
                From (optional)
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
              </label>
              <label className="block text-[11px] font-bold text-muted">
                To (optional)
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={input} />
              </label>
            </div>
            <Button type="button" disabled={busy !== null} onClick={() => void run("invoices")} className="h-9 w-full text-xs">
              {busy === "invoices" && <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />}
              Export invoices
            </Button>
          </div>
          <div className="space-y-2 rounded-lg border border-line p-3">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Debtors sheet</p>
            <label className="block text-[11px] font-bold text-muted">
              Date
              <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={input} />
            </label>
            <Button type="button" disabled={busy !== null} onClick={() => void run("debtors")} className="h-9 w-full text-xs">
              {busy === "debtors" && <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />}
              Export debtors sheet
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
