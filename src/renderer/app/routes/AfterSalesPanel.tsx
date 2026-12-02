"use client";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronRight,
  Clock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Wrench,
  X
} from "lucide-react";
import {
  AFTER_SALES_STAGES,
  type AfterSalesCase,
  type AfterSalesInput,
  type AfterSalesLookups,
  type AfterSalesStatus
} from "@shared/types/after-sales";
export type AfterSalesApi = {
  list: () => Promise<AfterSalesCase[]>;
  lookups: () => Promise<AfterSalesLookups>;
  create: (input: unknown) => Promise<AfterSalesCase>;
  update: (input: unknown) => Promise<AfterSalesCase>;
  advance: (input: unknown) => Promise<AfterSalesCase>;
};
const stages: Record<
  AfterSalesStatus,
  { label: string; color: string; background: string; next?: string }
> = {
  received: { label: "Received", color: "#9a6700", background: "#fff5cf", next: "Start repair" },
  repairing: { label: "Repairing", color: "#2858c7", background: "#eaf0ff", next: "Mark repaired" },
  repaired: {
    label: "Repaired",
    color: "#6e3bb5",
    background: "#f2eaff",
    next: "Return to customer"
  },
  returned: {
    label: "Returned",
    color: "#087b83",
    background: "#e0f5f5",
    next: "Complete service"
  },
  completed: { label: "Completed", color: "#157345", background: "#e6f5eb" }
};
const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#17234e]/20 bg-white px-4 py-2 text-sm font-bold text-[#17234e] disabled:opacity-50";
const inputClass =
  "min-h-11 w-full min-w-0 rounded-lg border border-[#17234e]/20 bg-white px-3 py-2 text-sm text-[#17234e] focus:outline-2 focus:outline-[#315de6]";
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Could not save this service. Please try again.";
function dateText(value: string | null) {
  return value
    ? new Date(value + "T12:00:00").toLocaleDateString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric"
      })
    : "Not recorded";
}
function today() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0")
  ].join("-");
}
function Badge({ status }: { status: AfterSalesStatus }) {
  const s = stages[status];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold"
      style={{ color: s.color, background: s.background, borderColor: s.color + "55" }}
    >
      {status === "completed" ? <Check size={13} /> : <Clock size={13} />} {s.label}
    </span>
  );
}
function Dialog({
  title,
  onClose,
  children
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const heading = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
      if (e.key === "Tab") {
        const all = panel.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),summary,[tabindex="0"]'
        );
        if (!all?.length) return;
        const first = all[0],
          last = all[all.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first || document.activeElement === panel.current)
        ) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white text-[#17234e] shadow-xl outline-none"
      >
        <header className="flex items-start justify-between gap-3 border-b border-[#17234e]/10 p-4 sm:px-6">
          <h2 id={heading} className="min-w-0 break-words text-xl font-bold">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid size-10 shrink-0 place-items-center rounded-lg border border-[#17234e]/15"
          >
            <X size={20} />
          </button>
        </header>
        <div className="overflow-y-auto overscroll-contain p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="block text-xs font-bold text-[#17234e]/70">{label}</span>
      {children}
    </label>
  );
}
function Picker({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.id === value);
  const filtered = options.filter((o) => o.label.toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-bold text-[#17234e]/70">{label}</p>
      <button
        type="button"
        className={inputClass + " flex items-center justify-between gap-2 text-left"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0 break-words">
          {selected?.label ?? "Choose " + label.toLowerCase()}
        </span>
        <ChevronRight size={16} className="shrink-0" />
      </button>
      {open && (
        <div className="rounded-lg border border-[#17234e]/20 p-2">
          <input
            aria-label={"Search " + label}
            autoFocus
            placeholder={"Search " + label.toLowerCase()}
            className={inputClass}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="mt-2 max-h-48 overflow-y-auto">
            {filtered.slice(0, 50).map((o) => (
              <button
                key={o.id}
                type="button"
                className="block w-full rounded px-2 py-3 text-left text-sm hover:bg-[#eaf0ff]"
                onClick={() => {
                  onChange(o.id);
                  setOpen(false);
                  setSearch("");
                }}
              >
                {o.label}
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="p-3 text-sm">
                No matches. Add this {label.toLowerCase()} in its tab first.
              </p>
            )}
            {filtered.length > 50 && (
              <p className="p-2 text-xs">Keep typing to narrow the results.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
function ServiceForm({
  record,
  api,
  onSaved,
  onClose
}: {
  record: AfterSalesCase | null;
  api: AfterSalesApi;
  onSaved: (r: AfterSalesCase) => void;
  onClose: () => void;
}) {
  const [id] = useState(() => record?.id ?? "after_sales_" + crypto.randomUUID());
  const [data, setData] = useState<AfterSalesInput>(() =>
    record
      ? { ...record }
      : {
          dateReceived: today(),
          customerId: "",
          purchaseReceiptDate: "",
          warrantyStatus: "valid",
          productId: "",
          productIssue: "",
          howToRepair: "",
          costCoveredBy: "company",
          dateRepaired: null,
          returnToCustomerDate: null,
          remarks: ""
        }
  );
  const [lookups, setLookups] = useState<AfterSalesLookups | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const close = useCallback(() => {
    if (!saving) onClose();
  }, [saving, onClose]);
  useEffect(() => {
    let live = true;
    api
      .lookups()
      .then((v) => {
        if (live) setLookups(v);
      })
      .catch((e) => {
        if (live) setError(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [api]);
  function change<K extends keyof AfterSalesInput>(key: K, value: AfterSalesInput[K]) {
    setData((d) => ({ ...d, [key]: value }));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const saved = await api[record ? "update" : "create"]({
        id,
        expectedUpdatedAt: record?.updatedAt,
        input: data
      });
      onSaved(saved);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog title={record ? "Edit service" : "New after sales service"} onClose={close}>
      <form onSubmit={save} className="space-y-5">
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        {!lookups ? (
          <p className="text-sm">
            {error
              ? "Close and try again to reload customers and products."
              : "Loading customers and products..."}
          </p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Picker
                label="Customer"
                value={data.customerId}
                options={lookups.customers.map((c) => ({
                  id: c.id,
                  label: c.name + " · " + c.phone
                }))}
                onChange={(v) => change("customerId", v)}
              />
              <Picker
                label="Product"
                value={data.productId}
                options={lookups.products.map((p) => ({ id: p.id, label: p.name + " · " + p.sku }))}
                onChange={(v) => change("productId", v)}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 min-[400px]:grid-cols-2">
              <Field label="Date received *">
                <input
                  required
                  type="date"
                  max={today()}
                  className={inputClass}
                  value={data.dateReceived}
                  onChange={(e) => change("dateReceived", e.target.value)}
                />
              </Field>
              <Field label="Purchase receipt date *">
                <input
                  required
                  type="date"
                  max={data.dateReceived}
                  className={inputClass}
                  value={data.purchaseReceiptDate}
                  onChange={(e) => change("purchaseReceiptDate", e.target.value)}
                />
              </Field>
              <Field label="Warranty status">
                <select
                  className={inputClass}
                  value={data.warrantyStatus}
                  onChange={(e) =>
                    change("warrantyStatus", e.target.value as AfterSalesInput["warrantyStatus"])
                  }
                >
                  <option value="valid">Valid</option>
                  <option value="expired">Expired</option>
                </select>
              </Field>
              <Field label="Repair cost covered by">
                <select
                  className={inputClass}
                  value={data.costCoveredBy}
                  onChange={(e) =>
                    change("costCoveredBy", e.target.value as AfterSalesInput["costCoveredBy"])
                  }
                >
                  <option value="company">Us (company)</option>
                  <option value="customer">Customer</option>
                </select>
              </Field>
            </div>
            <Field label="Product issue *">
              <textarea
                required
                maxLength={10000}
                rows={3}
                className={inputClass}
                placeholder="Describe the fault and the condition when received"
                value={data.productIssue}
                onChange={(e) => change("productIssue", e.target.value)}
              />
            </Field>
            <Field label="How to repair">
              <textarea
                maxLength={10000}
                rows={3}
                className={inputClass}
                placeholder="Repair plan, work performed, and parts replaced"
                value={data.howToRepair}
                onChange={(e) => change("howToRepair", e.target.value)}
              />
            </Field>
            {(record?.dateRepaired || record?.returnToCustomerDate) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {record?.dateRepaired && (
                  <Field label="Date repaired">
                    <input
                      type="date"
                      min={data.dateReceived}
                      className={inputClass}
                      value={data.dateRepaired ?? ""}
                      onChange={(e) => change("dateRepaired", e.target.value || null)}
                    />
                  </Field>
                )}
                {record?.returnToCustomerDate && (
                  <Field label="Return to customer date">
                    <input
                      type="date"
                      min={data.dateRepaired ?? data.dateReceived}
                      className={inputClass}
                      value={data.returnToCustomerDate ?? ""}
                      onChange={(e) => change("returnToCustomerDate", e.target.value || null)}
                    />
                  </Field>
                )}
              </div>
            )}
            <Field label="Remarks">
              <textarea
                maxLength={10000}
                rows={3}
                className={inputClass}
                value={data.remarks}
                onChange={(e) => change("remarks", e.target.value)}
              />
            </Field>
            <p className="text-xs text-[#17234e]/60">
              Repair and return dates are recorded when you change the service stage.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                disabled={saving}
                className={button + " flex-1"}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !data.customerId || !data.productId}
                className={button + " flex-1 !border-transparent !bg-[#315de6] !text-white"}
              >
                {saving ? "Saving..." : "Save service"}
              </button>
            </div>
          </>
        )}
      </form>
    </Dialog>
  );
}
function ServiceStageForm({
  record,
  api,
  onSaved,
  onClose
}: {
  record: AfterSalesCase;
  api: AfterSalesApi;
  onSaved: (r: AfterSalesCase) => void;
  onClose: () => void;
}) {
  const repaired = record.status === "repairing";
  const minimum = repaired ? record.dateReceived : (record.dateRepaired ?? record.dateReceived);
  const [date, setDate] = useState(
    () =>
      (repaired ? record.dateRepaired : record.returnToCustomerDate) ??
      (today() < minimum ? minimum : today())
  );
  const [howToRepair, setHowToRepair] = useState(record.howToRepair);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const close = useCallback(() => {
    if (!saving) onClose();
  }, [saving, onClose]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      onSaved(
        await api.advance({
          id: record.id,
          expectedUpdatedAt: record.updatedAt,
          status: repaired ? "repaired" : "returned",
          ...(repaired ? { dateRepaired: date, howToRepair } : { returnToCustomerDate: date })
        })
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog title={repaired ? "Mark repaired" : "Return to customer"} onClose={close}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <p className="break-words text-lg font-bold">{record.customerName}</p>
          <p className="mt-1 break-words text-sm text-[#17234e]/60">{record.productName}</p>
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <Field label={repaired ? "Date repaired" : "Return to customer date"}>
          <input
            autoFocus
            required
            type="date"
            min={minimum}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={inputClass}
          />
        </Field>
        {repaired && (
          <Field label="How the product was repaired">
            <textarea
              required
              rows={3}
              maxLength={10000}
              className={inputClass}
              value={howToRepair}
              onChange={(e) => setHowToRepair(e.target.value)}
              placeholder="Work performed and parts replaced"
            />
          </Field>
        )}
        <div className="flex gap-3">
          <button type="button" disabled={saving} onClick={onClose} className={button + " flex-1"}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className={button + " flex-1 !border-transparent !bg-[#315de6] !text-white"}
          >
            {saving ? "Saving..." : repaired ? "Mark repaired" : "Mark returned"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function AfterSalesPanel({
  api,
  canCreate,
  canEdit
}: {
  api: AfterSalesApi;
  canCreate: boolean;
  canEdit: boolean;
}) {
  const [records, setRecords] = useState<AfterSalesCase[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<AfterSalesStatus | "all">("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<AfterSalesCase | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [transition, setTransition] = useState<AfterSalesCase | null>(null);
  const closeTransition = useCallback(() => setTransition(null), []);
  const loading = useRef(false);
  const revision = useRef(0);
  const reload = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const version = revision.current;
      const next = await api.list();
      if (version === revision.current) {
        setRecords(next);
        setError("");
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      loading.current = false;
    }
  }, [api]);
  useEffect(() => {
    const initial = window.setTimeout(() => void reload(), 0);
    const focus = () => {
      void reload();
    };
    window.addEventListener("focus", focus);
    const timer = window.setInterval(focus, 30000);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("focus", focus);
      clearInterval(timer);
    };
  }, [reload]);
  const closeDetails = useCallback(() => {
    if (!busy) setSelected(null);
  }, [busy]);
  const closeForm = useCallback(() => setEditing(undefined), []);
  const saved = (r: AfterSalesCase) => {
    revision.current++;
    setRecords((prev) => [r, ...(prev ?? []).filter((v) => v.id !== r.id)]);
    setSelected(r.id);
    setEditing(undefined);
    setTransition(null);
    setError("");
  };
  const current = records?.find((r) => r.id === selected);
  async function advance(r: AfterSalesCase) {
    const next = AFTER_SALES_STAGES[AFTER_SALES_STAGES.indexOf(r.status) + 1];
    if (!next || busy) return;
    if (next === "repaired" || next === "returned") {
      setTransition(r);
      return;
    }
    setBusy(true);
    setError("");
    try {
      saved(await api.advance({ id: r.id, expectedUpdatedAt: r.updatedAt, status: next }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const filtered = records?.filter(
    (r) =>
      (filter === "all" || r.status === filter) &&
      [
        r.serviceNumber,
        r.customerName,
        r.customerPhone,
        r.productName,
        r.productSku,
        r.productIssue
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase())
  );
  return (
    <section className="space-y-5 p-4 pb-10 text-[#17234e] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">After Sales</h1>
          <p className="mt-1 text-sm text-[#17234e]/60">
            Customer repairs, from receipt to collection.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className={button}
            aria-label="Refresh services"
            onClick={() => void reload()}
          >
            <RefreshCw size={17} />
          </button>
          {canCreate && (
            <button
              type="button"
              className={button + " !border-transparent !bg-[#315de6] !text-white"}
              onClick={() => {
                setError("");
                setEditing(null);
              }}
            >
              <Plus size={17} />
              New service
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {AFTER_SALES_STAGES.map((status) => (
          <button
            type="button"
            key={status}
            aria-pressed={filter === status}
            onClick={() => setFilter(filter === status ? "all" : status)}
            className="rounded-xl border p-3 text-left"
            style={{
              background: stages[status].background,
              color: stages[status].color,
              borderColor: filter === status ? stages[status].color : "transparent"
            }}
          >
            <p className="text-xs font-bold">{stages[status].label}</p>
            <p className="mt-1 text-2xl font-bold">
              {records ? records.filter((r) => r.status === status).length : "-"}
            </p>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={17} className="absolute left-3 top-3.5 text-[#17234e]/40" />
          <input
            aria-label="Search services"
            className={inputClass + " pl-10"}
            placeholder="Search customer, product, service..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <button
          type="button"
          className={button}
          aria-pressed={filter === "all"}
          onClick={() => setFilter("all")}
        >
          All
        </button>
      </div>
      {error && !current && editing === undefined && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {!records && !error && <p className="py-10 text-center">Loading services...</p>}
      {filtered?.length === 0 && (
        <div className="rounded-xl border border-dashed border-[#17234e]/20 p-10 text-center">
          <Wrench size={30} className="mx-auto mb-3 text-[#17234e]/40" />
          <p className="font-bold">
            {records?.length ? "No matching services" : "No after sales services yet"}
          </p>
          <p className="mt-1 text-sm text-[#17234e]/60">
            {records?.length
              ? "Try a different search or stage."
              : "Record the first product brought back for repair."}
          </p>
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {filtered?.map((r) => (
          <button
            type="button"
            key={r.id}
            onClick={() => {
              setError("");
              setSelected(r.id);
            }}
            className="min-w-0 space-y-3 rounded-xl border border-[#17234e]/10 border-l-4 bg-white p-4 text-left shadow-sm transition-shadow hover:shadow-md"
            style={{ borderLeftColor: stages[r.status].color }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold">{r.serviceNumber}</span>
              <Badge status={r.status} />
            </div>
            <div>
              <p className="break-words text-lg font-bold">{r.customerName}</p>
              <p className="mt-1 break-words text-sm font-semibold">{r.productName}</p>
            </div>
            <p className="line-clamp-2 whitespace-pre-wrap break-words text-sm text-[#17234e]/65">
              {r.productIssue}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>Received {dateText(r.dateReceived)}</span>
              <span
                className="inline-flex items-center gap-1"
                style={{ color: r.warrantyStatus === "valid" ? "#157345" : "#a43b30" }}
              >
                <ShieldCheck size={14} />
                Warranty {r.warrantyStatus}
              </span>
            </div>
            {r.syncStatus && r.syncStatus !== "synced" && (
              <p className="text-xs text-[#9a6700]">
                {r.syncStatus === "pending" ? "Waiting to sync" : r.syncStatus}
              </p>
            )}
          </button>
        ))}
      </div>
      {editing !== undefined && (
        <ServiceForm
          key={editing?.id ?? "new"}
          record={editing}
          api={api}
          onSaved={saved}
          onClose={closeForm}
        />
      )}
      {transition && (
        <ServiceStageForm
          key={transition.id + transition.status}
          record={transition}
          api={api}
          onSaved={saved}
          onClose={closeTransition}
        />
      )}
      {current && editing === undefined && !transition && (
        <Dialog title={current.serviceNumber} onClose={closeDetails}>
          <div className="space-y-5">
            {error && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="break-words text-xl font-bold">{current.customerName}</h3>
              <Badge status={current.status} />
            </div>
            <p className="text-sm">{current.customerPhone}</p>
            <ol className="flex gap-1" aria-label="Repair progress">
              {AFTER_SALES_STAGES.map((s, i) => (
                <li className="min-w-0 flex-1 text-center" key={s}>
                  <div
                    className="mb-1 h-1.5 rounded-full"
                    style={{
                      background:
                        i <= AFTER_SALES_STAGES.indexOf(current.status)
                          ? stages[s].color
                          : "#e5e7eb"
                    }}
                  />
                  <span className="text-[9px] font-bold sm:text-xs">{stages[s].label}</span>
                </li>
              ))}
            </ol>
            <dl className="divide-y divide-[#17234e]/10 rounded-xl bg-[#f5f3ec] px-4">
              {[
                ["Product", current.productName],
                ["SKU", current.productSku],
                ["Date received", dateText(current.dateReceived)],
                ["Purchase receipt", dateText(current.purchaseReceiptDate)],
                ["Warranty", current.warrantyStatus === "valid" ? "Valid" : "Expired"],
                [
                  "Cost covered by",
                  current.costCoveredBy === "company" ? "Us (company)" : "Customer"
                ],
                ["Date repaired", dateText(current.dateRepaired)],
                ["Returned to customer", dateText(current.returnToCustomerDate)]
              ].map(([label, value]) => (
                <div key={label} className="grid grid-cols-2 gap-3 py-3 text-sm">
                  <dt className="text-[#17234e]/60">{label}</dt>
                  <dd className="min-w-0 break-words text-right font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            {[
              ["Product issue", current.productIssue],
              ["How to repair", current.howToRepair],
              ["Remarks", current.remarks]
            ].map(([label, value]) => (
              <div key={label}>
                <h4 className="mb-1 text-xs font-bold uppercase text-[#17234e]/55">{label}</h4>
                <p className="whitespace-pre-wrap break-words text-sm">{value || "Not recorded"}</p>
              </div>
            ))}
            <details className="rounded-lg border border-[#17234e]/15 p-3">
              <summary className="cursor-pointer text-sm font-bold">
                Service history ({current.history.length})
              </summary>
              <ol className="mt-3 space-y-3 border-l-2 border-dashed border-[#17234e]/20 pl-3">
                {current.history.map((event, i) => (
                  <li key={i} className="text-xs">
                    <p className="font-bold">
                      {event.action === "edited" ? "Details updated" : stages[event.status].label} ?{" "}
                      {event.byName}
                    </p>
                    <p className="mt-1 text-[#17234e]/60">{new Date(event.at).toLocaleString()}</p>
                  </li>
                ))}
              </ol>
            </details>
            {canEdit && (
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busy}
                  className={button + " flex-1"}
                  onClick={() => setEditing(current)}
                >
                  Edit details
                </button>
                {stages[current.status].next && (
                  <button
                    type="button"
                    disabled={busy}
                    className={button + " flex-1 !border-transparent !bg-[#315de6] !text-white"}
                    onClick={() => void advance(current)}
                  >
                    {busy ? "Saving..." : stages[current.status].next}
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            )}
          </div>
        </Dialog>
      )}
    </section>
  );
}
