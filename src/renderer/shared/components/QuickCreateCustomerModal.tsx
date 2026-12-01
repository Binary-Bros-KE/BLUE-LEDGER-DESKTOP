import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Field, SelectField } from "@renderer/shared/components/form-fields";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { profileSalesRegions } from "@shared/lib/custom-profiles";
import { Modal } from "@renderer/shared/components/Modal";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import type { Customer } from "@shared/types/customer";

/** The fast path for adding a customer mid-sale/invoice/quotation — only name and phone. Everything
 * else (type, email, address, credit limit) can be filled in later from Customers. Mirrors
 * purchases/QuickCreateSupplierModal.tsx's own shape exactly. */
export function QuickCreateCustomerModal({
  open,
  onClose,
  onCreated
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (customer: Customer) => void;
}): React.JSX.Element {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  // A custom profile with sales regions (e.g. Nairobi / Upcountry) asks for the region and the
  // customer's location up front: prices and delivery depend on them.
  // Select the stored list, not a derived array: a new array each time makes the store re-render forever.
  const profileCodes = useAppStore((state) => state.context?.tenant.customProfiles);
  const salesRegions = useMemo(() => profileSalesRegions(profileCodes), [profileCodes]);
  const [salesRegion, setSalesRegion] = useState("");
  const [location, setLocation] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset(): void {
    setName("");
    setPhone("");
    setSalesRegion("");
    setLocation("");
    setError(null);
  }

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (salesRegions.length > 0 && (!salesRegion || !location.trim())) {
        throw new Error("Choose the customer's sales region and location");
      }
      const customer = await window.blueLedger.customer.create({
        name,
        phone,
        customerType: "retail",
        ...(salesRegions.length > 0 ? { salesRegion, physicalAddress: location.trim() } : {})
      });
      showSuccessToast(`Customer "${customer.name}" created`);
      reset();
      onCreated(customer);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to create customer");
      setError(message);
      showErrorToast(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="New Customer"
      description="Just enough to use them right now — add the rest later from Customers."
      widthClassName="max-w-md"
    >
      <form onSubmit={handleSubmit}>
        {error && (
          <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <Field label="Name" value={name} onChange={setName} placeholder="Customer's full name" required />
          <Field label="Phone" value={phone} onChange={setPhone} placeholder="e.g. 0712 345 678" required />
          {salesRegions.length > 0 && (
            <>
              <SelectField
                label="Sales Region"
                value={salesRegion}
                onChange={setSalesRegion}
                options={[{ value: "", label: "Choose a region" }, ...salesRegions.map((region) => ({ value: region, label: region }))]}
              />
              <Field label="Location (town)" value={location} onChange={setLocation} placeholder="e.g. Westlands, Nakuru" required />
            </>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
          <Button
            type="button"
            onClick={() => {
              reset();
              onClose();
            }}
            className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving} className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
            {saving ? "Creating..." : "Create Customer"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
