import { useEffect, useState } from "react";
import { Plus, Trash2, Truck, Wrench, X } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { CheckboxField, Field, SelectField, TextAreaField } from "@renderer/shared/components/form-fields";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { profileDeliveryModes } from "@shared/lib/custom-profiles";
import { Modal } from "@renderer/shared/components/Modal";
import { computeServiceChargeAmount } from "@renderer/shared/lib/cart-pricing";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents, toCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import type { ServiceChargeTaxType } from "@shared/schemas/charges";
import type { TenantTaxConfig } from "@shared/lib/tax-calculation";
import type { Rider } from "@shared/types/rider";

/** fee/cost are kept as the raw text the user typed (currency units, e.g. "250.00"), not cents —
 * converting through toCents/fromCents on every keystroke fights typing (each keystroke would
 * re-format the field and jump the cursor). Callers convert via toCents() only when computing totals
 * or building the submission payload. */
export type ServiceChargeDraft = {
  key: string;
  name: string;
  fee: string;
  cost: string;
  /** Client request: a service charge's own tax classification — deliberately defaults to "none"
   * (no tax at all), NOT the tenant's business-wide default a product would fall back to. See
   * ServiceChargeTaxType's own doc comment (shared/schemas/charges.ts). */
  taxType: ServiceChargeTaxType;
  /** Only meaningful when taxType is "vat". */
  taxInclusive: boolean | null;
};

/** The five tax treatments a service charge can have, combined into one <select> value — "vat"
 * alone is never a real UI state, since the select always presents Inclusive/Exclusive as two
 * distinct options rather than a bare "vat" needing a separate sub-mode question. */
type TaxSelectValue = "none" | "vat_inclusive" | "vat_exclusive" | "exempted" | "zero_rated";

function toTaxSelectValue(taxType: ServiceChargeTaxType, taxInclusive: boolean | null): TaxSelectValue {
  if (taxType === "vat") return taxInclusive ? "vat_inclusive" : "vat_exclusive";
  return taxType;
}

function fromTaxSelectValue(value: TaxSelectValue): { taxType: ServiceChargeTaxType; taxInclusive: boolean | null } {
  if (value === "vat_inclusive") return { taxType: "vat", taxInclusive: true };
  if (value === "vat_exclusive") return { taxType: "vat", taxInclusive: false };
  return { taxType: value, taxInclusive: null };
}

export type DeliveryDraft = {
  riderId: string | null;
  recipientName: string;
  country: string;
  town: string;
  physicalAddress: string;
  notes: string;
  fee: string;
  cost: string;
  /** The delivery note's Logistic Details (custom profile feature "formDeliveryNote"). */
  logistics?: DeliveryLogisticsDraft;
  /** Riders going out with the main one (custom profile feature "multipleRiders"). */
  otherRiderIds?: string[];
};

export type DeliveryLogisticsDraft = { mode: string; vehicleNo: string; driverName: string; deliveryDate: string; deliveryTime: string; customerPhone: string; customerPhone2: string; contactPhone: string; contactPhone2: string };

export const emptyLogistics: DeliveryLogisticsDraft = { mode: "", vehicleNo: "", driverName: "", deliveryDate: "", deliveryTime: "", customerPhone: "", customerPhone2: "", contactPhone: "", contactPhone2: "" };

/** A customer's phone to prefill a delivery contact with: imported customers with no number carry
 * placeholders (0700000001…), which are left out. */
export function realCustomerPhone(phone: string | null | undefined): string {
  return phone && !/^07000\d{5}$/.test(phone) ? phone : "";
}

/** Only the Logistic Details filled in, or undefined when none were. */
export function logisticsInput(logistics: DeliveryLogisticsDraft | undefined): Partial<DeliveryLogisticsDraft> | undefined {
  const entries = Object.entries(logistics ?? {})
    .map(([key, value]) => [key, value.trim()] as const)
    .filter(([, value]) => value !== "");
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** Delivery mode: a dropdown of the business's profile modes (custom profile "deliveryModes"), else
 * typed freely. A mode saved before the list existed stays selectable. */
export function DeliveryModeField({ value, onChange, placeholder, className }: { value: string; onChange: (value: string) => void; placeholder: string; className?: string }): React.JSX.Element {
  const modes = profileDeliveryModes(useAppStore((state) => state.context?.tenant?.customProfiles));
  if (modes.length === 0) return <Field label="Delivery mode" value={value} onChange={onChange} placeholder={placeholder} {...(className ? { className } : {})} />;
  const options = [{ value: "", label: "Select…" }, ...[...modes, ...(value && !modes.includes(value) ? [value] : [])].map((mode) => ({ value: mode, label: mode }))];
  return <SelectField label="Delivery mode" value={value} onChange={onChange} options={options} {...(className ? { className } : {})} />;
}

export function emptyDeliveryDraft(recipientName: string): DeliveryDraft {
  return {
    riderId: null,
    recipientName,
    country: "",
    town: "",
    physicalAddress: "",
    notes: "",
    fee: "",
    cost: ""
  };
}

/**
 * Reusable across Checkout, Invoice creation, and Quotation creation — unlimited named service
 * charges (each with a hidden internal cost) plus one optional delivery (recipient/address/rider,
 * also with a hidden cost). Purely controlled: the parent owns the arrays and includes them in the
 * checkout/invoice/quotation payload.
 */
export function ExtraChargesSection({
  serviceCharges,
  onServiceChargesChange,
  delivery: deliveryValue,
  onDeliveryChange,
  customerName,
  tenantTaxConfig,
  className,
  showLogistics = false,
  showOtherRiders = false,
  customerPhone,
  deliveryOnForm = false,
  hideRiders = false,
  hideCost = false
}: {
  /** Delivery is part of every order (custom profile "orderDeliveryRequired"): no tick box, the details always show. */
  deliveryOnForm?: boolean;
  /** No riders here: they are picked at dispatch (custom profile feature "ridersAtDispatch"). */
  hideRiders?: boolean;
  /** No delivery cost here: it is entered at dispatch (custom profile feature "deliveryCostAtDispatch"). */
  hideCost?: boolean;
  /** Prefills the delivery note's customer contact (with showLogistics). */
  customerPhone?: string | null;
  /** Let more than one rider go out with it (custom profile feature "multipleRiders"). */
  showOtherRiders?: boolean;
  /** Also collect the delivery note's Logistic Details (an order request with "formDeliveryNote"). */
  showLogistics?: boolean;
  serviceCharges: ServiceChargeDraft[];
  onServiceChargesChange: (next: ServiceChargeDraft[]) => void;
  delivery: DeliveryDraft | null;
  onDeliveryChange: (next: DeliveryDraft | null) => void;
  customerName?: string | null;
  /** Needed only to compute the live "Total: X" hint below a VAT-exclusive charge's own Fee field
   * — see the tax <select>'s own rendering below. */
  tenantTaxConfig: TenantTaxConfig;
  /** Overrides the default top divider/spacing — e.g. where this section is the first thing in a column. */
  className?: string;
}): React.JSX.Element {
  const [riders, setRiders] = useState<Rider[]>([]);
  const [riderModalOpen, setRiderModalOpen] = useState(false);

  useEffect(() => {
    window.blueLedger.rider
      .list()
      .then(setRiders)
      .catch(() => undefined);
  }, []);

  function addServiceCharge(): void {
    onServiceChargesChange([
      ...serviceCharges,
      { key: crypto.randomUUID(), name: "", fee: "", cost: "", taxType: "none", taxInclusive: null }
    ]);
  }

  function updateServiceCharge(key: string, patch: Partial<ServiceChargeDraft>): void {
    onServiceChargesChange(serviceCharges.map((charge) => (charge.key === key ? { ...charge, ...patch } : charge)));
  }

  function removeServiceCharge(key: string): void {
    onServiceChargesChange(serviceCharges.filter((charge) => charge.key !== key));
  }

  function startDraft(): DeliveryDraft {
    const phone = showLogistics ? realCustomerPhone(customerPhone) : "";
    const draft = emptyDeliveryDraft(customerName ?? "");
    return phone ? { ...draft, logistics: { ...emptyLogistics, customerPhone: phone } } : draft;
  }

  function toggleDelivery(enabled: boolean): void {
    onDeliveryChange(enabled ? startDraft() : null);
  }

  // With deliveryOnForm the fields show before anything is typed; the first change creates the delivery.
  const delivery = deliveryValue ?? (deliveryOnForm ? startDraft() : null);

  // ...and picking the customer starts it, filling the recipient and contact still blank.
  useEffect(() => {
    if (!deliveryOnForm || !customerName) return;
    const phone = showLogistics ? realCustomerPhone(customerPhone) : "";
    if (!deliveryValue) {
      onDeliveryChange(startDraft());
    } else if (!deliveryValue.recipientName || (phone && !deliveryValue.logistics?.customerPhone)) {
      onDeliveryChange({
        ...deliveryValue,
        recipientName: deliveryValue.recipientName || customerName,
        ...(phone && !deliveryValue.logistics?.customerPhone ? { logistics: { ...emptyLogistics, ...deliveryValue.logistics, customerPhone: phone } } : {})
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the customer changes
  }, [deliveryOnForm, customerName, customerPhone]);

  function updateDelivery(patch: Partial<DeliveryDraft>): void {
    if (!delivery) return;
    onDeliveryChange({ ...delivery, ...patch });
  }

  function updateLogistics(patch: Partial<DeliveryLogisticsDraft>): void {
    if (!delivery) return;
    onDeliveryChange({ ...delivery, logistics: { ...emptyLogistics, ...delivery.logistics, ...patch } });
  }

  const activeRiders = riders.filter((rider) => rider.status === "active");
  // Picked riders show as chips; the dropdown offers only the rest, so a long rider list stays one control.
  const otherIds = (delivery?.otherRiderIds ?? []).filter((id) => id !== delivery?.riderId);
  const pickedOthers = otherIds.map((id) => activeRiders.find((rider) => rider.id === id)).filter((rider): rider is Rider => Boolean(rider));
  const otherChoices = activeRiders.filter((rider) => rider.id !== delivery?.riderId && !otherIds.includes(rider.id));

  return (
    <div className={cn("mt-3 space-y-4 border-t border-line pt-3", className)}>
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-muted">
            <Wrench className="size-3.5 text-primary" aria-hidden="true" />
            Service Charges
          </p>
          <button
            type="button"
            onClick={addServiceCharge}
            className="flex items-center gap-1 text-[11px] font-bold text-accent hover:underline cursor-pointer"
          >
            <Plus className="size-3" aria-hidden="true" />
            Add Charge
          </button>
        </div>

        {serviceCharges.length > 0 && (
          <div className="mt-2 space-y-2">
            {serviceCharges.map((charge) => {
              const feeCents = toCents(charge.fee);
              const amount = computeServiceChargeAmount(feeCents, charge.taxType, charge.taxInclusive, tenantTaxConfig);
              return (
                <div key={charge.key} className="rounded-lg border border-dashed border-line bg-soft/40 p-2">
                  <div className="grid grid-cols-[1fr_84px_84px_auto] items-end gap-1.5">
                    <Field
                      label="Name"
                      value={charge.name}
                      onChange={(value) => updateServiceCharge(charge.key, { name: value })}
                      placeholder="e.g. Labour"
                    />
                    <Field
                      label="Fee"
                      type="number"
                      value={charge.fee}
                      onChange={(value) => updateServiceCharge(charge.key, { fee: value })}
                      placeholder="0.00"
                    />
                    <Field
                      label="Cost"
                      type="number"
                      value={charge.cost}
                      onChange={(value) => updateServiceCharge(charge.key, { cost: value })}
                      placeholder="0.00"
                    />
                    <button
                      type="button"
                      onClick={() => removeServiceCharge(charge.key)}
                      aria-label="Remove charge"
                      className="mb-0.5 grid size-9 flex-none place-items-center rounded-md text-muted transition hover:bg-danger-soft hover:text-danger cursor-pointer"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-[10px] font-bold text-muted">
                      Tax
                      <select
                        value={toTaxSelectValue(charge.taxType, charge.taxInclusive)}
                        onChange={(event) => updateServiceCharge(charge.key, fromTaxSelectValue(event.target.value as TaxSelectValue))}
                        className="h-7 rounded-md border border-line px-2 text-xs font-semibold outline-none focus:border-accent"
                      >
                        <option value="none">No Tax</option>
                        <option value="vat_inclusive">VAT Inclusive</option>
                        <option value="vat_exclusive">VAT Exclusive</option>
                        <option value="exempted">Exempted</option>
                        <option value="zero_rated">Zero-Rated</option>
                      </select>
                    </label>
                    {/* Only VAT-exclusive ever makes the charged total differ from the typed fee —
                        surfacing it here is the actual point of this feature: so what the client
                        sees on screen already matches what gets charged/printed, no surprises. */}
                    {amount.lineTotalCents !== feeCents && (
                      <span className="text-[10px] font-bold text-muted">Total: {formatCents(amount.lineTotalCents)}</span>
                    )}
                  </div>
                </div>
              );
            })}
            <p className="text-[10px] font-semibold text-muted">
              Cost is internal-only — never shown on the receipt/invoice/quotation, used for profit reporting.
            </p>
          </div>
        )}
      </div>

      <div>
        {!deliveryOnForm && (
          <CheckboxField
            label="Add delivery for this sale"
            description="Captures a recipient, address, and rider — prints on its own Delivery Note document."
            checked={delivery !== null}
            onChange={toggleDelivery}
          />
        )}

        {delivery && (
          <div className="mt-2 space-y-3 rounded-lg border border-dashed border-line bg-soft/40 p-3">
            <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-muted">
              <Truck className="size-3.5 text-primary" aria-hidden="true" />
              Delivery Details
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Recipient Name"
                value={delivery.recipientName}
                onChange={(value) => updateDelivery({ recipientName: value })}
                placeholder="Who is receiving this?"
                required
              />
              {!hideRiders && (
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Rider</span>
                <div className="mt-1.5 flex gap-1.5">
                  <select
                    value={delivery.riderId ?? ""}
                    onChange={(event) => updateDelivery({ riderId: event.target.value || null })}
                    className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                  >
                    <option value="">Select a rider...</option>
                    {activeRiders.map((rider) => (
                      <option key={rider.id} value={rider.id}>
                        {rider.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    onClick={() => setRiderModalOpen(true)}
                    className="h-10 flex-none border border-line bg-white px-3 text-xs text-ink shadow-none hover:bg-soft"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
              )}
            </div>

            {!hideRiders && showOtherRiders && delivery.riderId && (pickedOthers.length > 0 || otherChoices.length > 0) && (
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Other riders going with them</span>
                {pickedOthers.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {pickedOthers.map((rider) => (
                      <span key={rider.id} className="inline-flex items-center gap-1 rounded-full bg-primary py-1 pl-3 pr-1 text-xs font-bold text-white" data-no-relabel>
                        {rider.name}
                        <button
                          type="button"
                          onClick={() => updateDelivery({ otherRiderIds: otherIds.filter((id) => id !== rider.id) })}
                          aria-label={`Remove ${rider.name}`}
                          className="grid size-5 place-items-center rounded-full hover:bg-white/20"
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {otherChoices.length > 0 && (
                  <select
                    value=""
                    onChange={(event) => {
                      if (event.target.value) updateDelivery({ otherRiderIds: [...otherIds, event.target.value] });
                    }}
                    className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                  >
                    <option value="">{pickedOthers.length > 0 ? "Add another rider" : "Add a rider"}</option>
                    {otherChoices.map((rider) => (
                      <option key={rider.id} value={rider.id}>
                        {rider.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Country"
                value={delivery.country}
                onChange={(value) => updateDelivery({ country: value })}
                placeholder="e.g. Kenya"
              />
              <Field
                label="Physical Address"
                value={delivery.physicalAddress}
                onChange={(value) => updateDelivery({ physicalAddress: value })}
                placeholder="Delivery address"
                required
              />
            </div>

            <TextAreaField
              label="Delivery Notes"
              value={delivery.notes}
              onChange={(value) => updateDelivery({ notes: value })}
              placeholder="Optional delivery instructions"
              rows={2}
            />

            {showLogistics && (
              <div className="space-y-3 rounded-lg border border-line bg-white p-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="Customer contact"
                    value={delivery.logistics?.customerPhone ?? ""}
                    onChange={(value) => updateLogistics({ customerPhone: value })}
                    placeholder="07…"
                  />
                  <Field
                    label="Secondary contact"
                    value={delivery.logistics?.customerPhone2 ?? ""}
                    onChange={(value) => updateLogistics({ customerPhone2: value })}
                    placeholder="Optional"
                  />
                </div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Logistic details</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <DeliveryModeField
                    value={delivery.logistics?.mode ?? ""}
                    onChange={(value) => updateLogistics({ mode: value })}
                    placeholder="e.g. Company truck"
                  />
                  <Field
                    label="Vehicle no."
                    value={delivery.logistics?.vehicleNo ?? ""}
                    onChange={(value) => updateLogistics({ vehicleNo: value.toUpperCase() })}
                    placeholder="KDA 123A"
                  />
                  <Field
                    label="Driver name"
                    value={delivery.logistics?.driverName ?? ""}
                    onChange={(value) => updateLogistics({ driverName: value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="Logistics contact"
                    value={delivery.logistics?.contactPhone ?? ""}
                    onChange={(value) => updateLogistics({ contactPhone: value })}
                    placeholder="07…"
                  />
                  <Field
                    label="Secondary contact"
                    value={delivery.logistics?.contactPhone2 ?? ""}
                    onChange={(value) => updateLogistics({ contactPhone2: value })}
                    placeholder="Optional"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="Delivery date"
                    type="date"
                    value={delivery.logistics?.deliveryDate ?? ""}
                    onChange={(value) => updateLogistics({ deliveryDate: value })}
                  />
                  <Field
                    label="Time of delivery"
                    type="time"
                    value={delivery.logistics?.deliveryTime ?? ""}
                    onChange={(value) => updateLogistics({ deliveryTime: value })}
                  />
                </div>
              </div>
            )}

            <div className={`grid gap-3 ${hideCost ? "grid-cols-1" : "grid-cols-2"}`}>
              <Field
                label="Delivery Fee"
                type="number"
                value={delivery.fee}
                onChange={(value) => updateDelivery({ fee: value })}
                placeholder="0.00"
              />
              {!hideCost && (
                <Field
                  label="Delivery Cost"
                  type="number"
                  value={delivery.cost}
                  onChange={(value) => updateDelivery({ cost: value })}
                  placeholder="0.00"
                />
              )}
            </div>
            <p className="text-[10px] font-semibold text-muted">
              {hideCost
                ? "The delivery cost (paid to the rider) is entered when the order is dispatched."
                : "Cost is internal-only — never shown on the receipt/invoice/quotation, used to tell whether delivery is actually profitable."}
            </p>
          </div>
        )}
      </div>

      {riderModalOpen && (
        <QuickCreateRiderModal
          onClose={() => setRiderModalOpen(false)}
          onCreated={(rider) => {
            setRiders((prev) => [...prev, rider]);
            updateDelivery({ riderId: rider.id });
            setRiderModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

function QuickCreateRiderModal({
  onClose,
  onCreated
}: {
  onClose: () => void;
  onCreated: (rider: Rider) => void;
}): React.JSX.Element {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [vehicleDescription, setVehicleDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    // This modal is portaled to <body> in the DOM, but React still bubbles its submit event up the
    // COMPONENT tree — into whatever <form> renders ExtraChargesSection (Checkout's Complete Sale,
    // Invoices, Quotations). Without this, saving a rider also tried to submit that whole sale/
    // document, which is where the "Delivery address is required; Select a payment method" error
    // showing up right after the "Rider added" toast came from.
    event.stopPropagation();
    setSaving(true);
    setError(null);
    try {
      const rider = await window.blueLedger.rider.create({
        name,
        phone,
        altPhone: "",
        company: "",
        vehicleDescription
      });
      onCreated(rider);
      showSuccessToast("Rider created");
    } catch (err) {
      const message = getErrorMessage(err, "Failed to create rider");
      setError(message);
      showErrorToast(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="New Rider"
      description="Quickly add a rider without leaving this form."
      widthClassName="max-w-sm"
    >
      <form onSubmit={handleSubmit}>
        {error && (
          <div className="mb-3 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">
            {error}
          </div>
        )}
        <div className="space-y-3">
          <Field label="Name" value={name} onChange={setName} placeholder="Rider's full name" required />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="e.g. 0712 345 678" required />
          <Field
            label="Vehicle"
            value={vehicleDescription}
            onChange={setVehicleDescription}
            placeholder="e.g. Motorbike - KMEA 123B"
          />
        </div>
        <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-4">
          <Button
            type="button"
            onClick={onClose}
            className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving} className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? "Saving..." : "Create Rider"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
