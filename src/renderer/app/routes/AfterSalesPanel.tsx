import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Button } from "@renderer/shared/components/Button";
import { DashedPill } from "@renderer/shared/components/DashedPill";
import { StatTile } from "@renderer/shared/components/StatTile";
import { cn } from "@renderer/shared/lib/cn";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Eye,
  PackageCheck,
  Truck,
  type LucideIcon,
  ChevronRight,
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
  {
    label: string;
    color: string;
    next?: string;
    icon: LucideIcon;
    tone: "warning" | "accent" | "success";
    statTone: "warning" | "accent" | "success" | "primary";
  }
> = {
  received: {
    label: "Received",
    color: "var(--brand-warning)",
    next: "Start repair",
    icon: PackageCheck,
    tone: "warning",
    statTone: "warning"
  },
  repairing: {
    label: "Repairing",
    color: "var(--brand-accent)",
    next: "Mark repaired",
    icon: Wrench,
    tone: "accent",
    statTone: "accent"
  },
  repaired: {
    label: "Repaired",
    color: "var(--brand-success)",
    next: "Return to customer",
    icon: CheckCircle2,
    tone: "success",
    statTone: "success"
  },
  returned: {
    label: "Returned",
    color: "var(--brand-primary)",
    next: "Complete service",
    icon: Truck,
    tone: "accent",
    statTone: "primary"
  },
  completed: {
    label: "Completed",
    color: "var(--color-teal)",
    icon: CheckCircle2,
    tone: "success",
    statTone: "success"
  }
};
const button =
  "inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-white px-4 text-xs font-extrabold uppercase tracking-wide text-ink transition hover:bg-soft focus:outline-none focus:ring-4 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50";
const inputClass =
  "min-h-10 w-full min-w-0 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-ink outline-none transition placeholder:font-normal placeholder:text-muted/60 focus:border-accent focus:ring-4 focus:ring-accent/15";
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
  const stage = stages[status];
  const Icon = stage.icon;
  return (
    <DashedPill
      tone={stage.tone}
      className={status === "returned" ? "border-primary text-primary" : ""}
    >
      <Icon className="size-3" aria-hidden="true" />
      {stage.label}
    </DashedPill>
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
  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 p-6 sm:items-center"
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
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-line bg-white text-ink shadow-soft outline-none"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line px-6 py-4">
          <h2 id={heading} className="min-w-0 break-words text-lg font-extrabold">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-soft hover:text-ink"
          >
            <X size={20} />
          </button>
        </header>
        <div className="overflow-y-auto overscroll-contain p-6">{children}</div>
      </div>
    </div>,
    document.body
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="block text-[11px] font-extrabold uppercase tracking-wider text-muted">
        {label}
      </span>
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
      <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">{label}</p>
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
        <div className="rounded-lg border border-line p-2">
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
                className="block w-full rounded px-2 py-3 text-left text-sm hover:bg-soft"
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
  individualFields,
  onSaved,
  onClose
}: {
  record: AfterSalesCase | null;
  api: AfterSalesApi;
  individualFields: boolean;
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
          individualName: "",
          individualPhone: "",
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
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger"
          >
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
              {individualFields && (
                <>
                  <Field label="Individual Name">
                    <input
                      className={inputClass}
                      maxLength={200}
                      value={data.individualName ?? ""}
                      onChange={(e) => change("individualName", e.target.value)}
                    />
                  </Field>
                  <Field label="Individual Phone No.">
                    <input
                      type="tel"
                      className={inputClass}
                      maxLength={40}
                      value={data.individualPhone ?? ""}
                      onChange={(e) => change("individualPhone", e.target.value)}
                    />
                  </Field>
                </>
              )}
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
            <p className="text-xs text-muted">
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
                className={
                  button + " flex-1 !border-transparent !bg-ink hover:!bg-primary !text-white"
                }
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
          <p className="mt-1 break-words text-sm text-muted">{record.productName}</p>
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger"
          >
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
            className={button + " flex-1 !border-transparent !bg-ink hover:!bg-primary !text-white"}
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
  canEdit,
  individualFields = false
}: {
  api: AfterSalesApi;
  canCreate: boolean;
  canEdit: boolean;
  /** Individual Name / Phone No. on the form (custom profile "afterSalesIndividual"). */
  individualFields?: boolean;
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
        r.individualName,
        r.individualPhone,
        r.productName,
        r.productSku,
        r.productIssue
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase())
  );
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="relative mt-6 space-y-5 pb-10 pl-4"
    >
      <span
        className="pointer-events-none absolute -left-[5px] top-2 size-2.5 rounded-full border-2 border-line bg-app"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute bottom-2 left-0 top-2 border-l-2 border-dashed border-line"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute -left-[5px] bottom-2 size-2.5 rounded-full border-2 border-line bg-app"
        aria-hidden="true"
      />
      <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal">
              After Sales
            </p>
            <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold">
              <Wrench className="size-5 text-primary" aria-hidden="true" />
              Service & Repairs
            </h2>
            <p className="mt-1 text-xs font-semibold text-muted">
              Track customer repairs from receipt to collection.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={button}
              aria-label="Refresh services"
              title="Refresh services"
              onClick={() => void reload()}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </button>
            {canCreate && (
              <Button
                onClick={() => {
                  setError("");
                  setEditing(null);
                }}
                className="h-10"
              >
                <Plus className="mr-1.5 size-4" aria-hidden="true" />
                New service
              </Button>
            )}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3 xl:grid-cols-6">
          <button
            type="button"
            className="rounded-lg text-left outline-none focus:ring-4 focus:ring-accent/20"
            aria-pressed={filter === "all"}
            aria-label="Show all services"
            onClick={() => setFilter("all")}
          >
            <StatTile
              icon={ClipboardList}
              label="Total services"
              value={records ? String(records.length) : "-"}
              tone="primary"
            />
          </button>
          {AFTER_SALES_STAGES.map((status) => (
            <button
              type="button"
              key={status}
              aria-label={"Filter " + stages[status].label + " services"}
              aria-pressed={filter === status}
              onClick={() => setFilter(filter === status ? "all" : status)}
              className={cn(
                "rounded-lg text-left outline-none transition focus:ring-4 focus:ring-accent/20",
                filter === status && "ring-2 ring-accent ring-offset-2"
              )}
            >
              <StatTile
                icon={stages[status].icon}
                label={stages[status].label}
                value={records ? String(records.filter((r) => r.status === status).length) : "-"}
                tone={stages[status].statTone}
              />
            </button>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2 border-b border-line pb-3">
          {(["all", ...AFTER_SALES_STAGES] as const).map((status) => (
            <button
              type="button"
              key={status}
              aria-pressed={filter === status}
              onClick={() => setFilter(status)}
              className={cn(
                "h-8 cursor-pointer rounded-lg px-3 text-xs font-extrabold transition",
                filter === status ? "bg-primary text-white" : "text-muted hover:bg-soft"
              )}
            >
              {status === "all" ? "All" : stages[status].label}
            </button>
          ))}
        </div>
        <div className="mt-4 flex items-end justify-between gap-4">
          <label className="block w-full max-w-md">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
              Search
            </span>
            <div className="relative mt-1.5">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                aria-label="Search services"
                className={inputClass + " pl-9"}
                placeholder="Search service #, customer, product or issue"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </label>
          <p className="pb-3 text-xs font-semibold text-muted" aria-live="polite">
            {records
              ? String(filtered?.length ?? 0) + " of " + records.length + " services"
              : "Loading services..."}
          </p>
        </div>
        {error && !current && editing === undefined && (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger"
          >
            {error}
          </p>
        )}
        <div className="mt-5 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[960px] table-fixed border-collapse text-sm">
            <colgroup>
              {[16, 20, 20, 11, 12, 14, 7].map((width, i) => (
                <col key={i} style={{ width: width + "%" }} />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-primary text-white">
                {[
                  "Service #",
                  "Customer",
                  "Product / Issue",
                  "Received",
                  "Warranty",
                  "Status",
                  "Actions"
                ].map((label) => (
                  <th
                    key={label}
                    className={cn(
                      "px-3 py-3 text-left text-[10px] font-extrabold uppercase tracking-wide",
                      label === "Actions" && "text-right"
                    )}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered?.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => {
                    setError("");
                    setSelected(r.id);
                  }}
                  className="cursor-pointer border-t border-line odd:bg-white even:bg-soft/50 hover:bg-soft"
                >
                  <td className="px-3 py-3 align-top text-xs font-bold text-primary">
                    <button
                      type="button"
                      className="text-left underline-offset-4 hover:underline focus:outline-none focus:underline"
                      onClick={(e) => {
                        e.stopPropagation();
                        setError("");
                        setSelected(r.id);
                      }}
                    >
                      {r.serviceNumber}
                    </button>
                    {r.syncStatus && r.syncStatus !== "synced" && (
                      <p className="mt-1 text-[10px] font-semibold text-warning">
                        {r.syncStatus === "pending" ? "Waiting to sync" : r.syncStatus}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3 align-top text-xs">
                    <p className="break-words font-extrabold text-ink">{r.customerName}</p>
                    <p className="mt-1 break-words font-semibold text-muted">{r.customerPhone}</p>
                  </td>
                  <td className="px-3 py-3 align-top text-xs">
                    <p className="break-words font-bold text-ink">{r.productName}</p>
                    <p
                      className="mt-1 line-clamp-2 break-words font-semibold text-muted"
                      title={r.productIssue}
                    >
                      {r.productIssue}
                    </p>
                  </td>
                  <td className="px-3 py-3 align-top text-xs font-semibold text-muted">
                    {dateText(r.dateReceived)}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <DashedPill
                      tone={r.warrantyStatus === "valid" ? "success" : "danger"}
                      className="px-2 text-[10px]"
                    >
                      <ShieldCheck className="size-3" aria-hidden="true" />
                      {r.warrantyStatus}
                    </DashedPill>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <Badge status={r.status} />
                  </td>
                  <td className="px-3 py-3 align-top text-right">
                    <button
                      type="button"
                      aria-label={"View service " + r.serviceNumber}
                      title="View service"
                      onClick={(e) => {
                        e.stopPropagation();
                        setError("");
                        setSelected(r.id);
                      }}
                      className="ml-auto grid size-8 place-items-center rounded-lg border border-line text-muted transition hover:bg-white hover:text-primary focus:outline-none focus:ring-4 focus:ring-accent/20"
                    >
                      <Eye className="size-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!records && !error && (
            <p className="py-12 text-center text-sm font-semibold text-muted">
              Loading services...
            </p>
          )}
          {filtered?.length === 0 && (
            <div className="py-12 text-center">
              <Wrench className="mx-auto mb-3 size-8 text-muted" aria-hidden="true" />
              <p className="text-sm font-extrabold">
                {records?.length ? "No matching services" : "No after sales services yet"}
              </p>
              <p className="mt-1 text-xs font-semibold text-muted">
                {records?.length
                  ? "Try a different search or stage."
                  : "Record the first product brought back for repair."}
              </p>
            </div>
          )}
        </div>
      </section>
      {editing !== undefined && (
        <ServiceForm
          key={editing?.id ?? "new"}
          record={editing}
          api={api}
          individualFields={individualFields}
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
              <p
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger"
              >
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
                          : "var(--color-line)"
                    }}
                  />
                  <span className="text-[9px] font-bold sm:text-xs">{stages[s].label}</span>
                </li>
              ))}
            </ol>
            <dl className="divide-y divide-line rounded-lg bg-soft px-4">
              {[
                ...(current.individualName || current.individualPhone
                  ? [
                      ["Individual Name", current.individualName || "-"],
                      ["Individual Phone No.", current.individualPhone || "-"]
                    ]
                  : []),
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
                  <dt className="text-muted">{label}</dt>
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
                <h4 className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-muted">
                  {label}
                </h4>
                <p className="whitespace-pre-wrap break-words text-sm">{value || "Not recorded"}</p>
              </div>
            ))}
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-bold">
                Service history ({current.history.length})
              </summary>
              <ol className="mt-3 space-y-3 border-l-2 border-dashed border-line pl-3">
                {current.history.map((event, i) => (
                  <li key={i} className="text-xs">
                    <p className="font-bold">
                      {event.action === "edited" ? "Details updated" : stages[event.status].label} ?{" "}
                      {event.byName}
                    </p>
                    <p className="mt-1 text-muted">{new Date(event.at).toLocaleString()}</p>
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
                    className={
                      button + " flex-1 !border-transparent !bg-ink hover:!bg-primary !text-white"
                    }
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
    </motion.div>
  );
}
