import { useEffect, useState } from "react";
import { useMayExport } from "@renderer/shared/hooks/use-may-export";
import { FileBarChart, Loader2, Search } from "lucide-react";
import { Button } from "./Button";
import { Modal } from "./Modal";
import { StatementPreview } from "./StatementPreview";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import type { Customer } from "@shared/types/customer";
import type { PaymentMethod } from "@shared/types/payment-method";
import type { CustomerStatementViewModel, StatementStatusFilter } from "@shared/types/statement";

export function CustomerStatementButton({ customers, onPaid }: { customers: Customer[]; onPaid: () => void }): React.JSX.Element | null {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [customer, setCustomer] = useState<Customer | null>(null);
  // Custom profile "superAdminExports": only a Super Admin generates or sees a statement.
  const mayExport = useMayExport();
  const matches = customers.filter(row => `${row.name} ${row.phone} ${row.companyName ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  if (!mayExport) return null;
  return <>
    <Button type="button" className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft" onClick={() => { setSearch(""); setPickerOpen(true); }}>
      <FileBarChart className="mr-1.5 size-4" aria-hidden="true" />Statement
    </Button>
    <Modal open={pickerOpen} onClose={() => setPickerOpen(false)} title="Generate Statement" description="Choose a customer." widthClassName="max-w-lg">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted" aria-hidden="true" />
        <input aria-label="Search customers for statement" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search customers..." className="h-10 w-full rounded-lg border border-line pl-9 pr-3 text-sm" />
      </label>
      <div className="mt-3 max-h-80 overflow-y-auto">
        {matches.length === 0 && <p className="p-3 text-sm text-muted">No customers found.</p>}
        {matches.map(row => <button key={row.id} type="button" onClick={() => { setPickerOpen(false); setCustomer(row); }} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-soft">
          <span className="font-bold">{row.name}</span><span className="text-xs text-muted">{row.phone}</span>
        </button>)}
      </div>
    </Modal>
    {customer && <CustomerStatementModal customer={customer} onClose={() => setCustomer(null)} onPaid={onPaid} />}
  </>;
}

function CustomerStatementModal({ customer, onClose, onPaid }: { customer: Customer; onClose: () => void; onPaid: () => void }): React.JSX.Element {
  const [status, setStatus] = useState<StatementStatusFilter>("pending");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [vm, setVm] = useState<CustomerStatementViewModel | null>(null);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      window.blueLedger.statement.getForCustomer(customer.id, { status, dateFrom: dateFrom || null, dateTo: dateTo || null }),
      window.blueLedger.paymentMethod.list()
    ]).then(([statement, paymentMethods]) => {
      if (!cancelled) { setVm(statement); setMethods(paymentMethods); }
    }).catch(err => { if (!cancelled) setError(getErrorMessage(err, "Failed to generate statement")); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [customer.id, status, dateFrom, dateTo, revision]);
  return <Modal open onClose={onClose} title={`Statement - ${customer.name}`} description="Print, download, share, or filter this customer's statement." widthClassName="max-w-5xl">
    {error && <div className="mb-3 rounded-lg border border-danger/30 p-3 text-sm text-danger">{error}<Button type="button" className="ml-3 h-8 text-xs" onClick={() => setRevision(value => value + 1)}>Retry</Button></div>}
    {loading && !vm && <div className="flex min-h-40 items-center justify-center"><Loader2 className="size-6 animate-spin text-muted" aria-label="Loading statement" /></div>}
    {vm && <StatementPreview vm={vm} statusFilter={status} dateFrom={dateFrom} dateTo={dateTo} onStatusFilterChange={setStatus} onDateFromChange={setDateFrom} onDateToChange={setDateTo} filtering={loading} paymentMethods={methods} onPaid={() => { onPaid(); setRevision(value => value + 1); }} />}
  </Modal>;
}