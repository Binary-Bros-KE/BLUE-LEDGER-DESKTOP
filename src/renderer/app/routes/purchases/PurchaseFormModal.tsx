import { DualText } from "@renderer/shared/components/DualText";
import { UsdAmountInput } from "@renderer/shared/components/UsdAmountInput";
import { formatDual } from "@shared/lib/currency";
import type { SupplierPickerOption } from "@shared/types/supplier";
import { displayPriceCents, unitFactor } from "@shared/lib/product-units";
import { useEffect, useMemo, useState } from "react";
import { Loader2, Paperclip, Plus, Search, X } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Field, SelectField, TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents, fromCents, toCents, toPriceCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { computeLineTax, resolveProductTaxConfig, type TenantTaxConfig } from "@shared/lib/tax-calculation";
import type { Location } from "@shared/types/location";
import { TAX_TYPE_OPTIONS, type Product, type ProductListItem, type ProductTaxType } from "@shared/types/product";
import type { Purchase } from "@shared/types/purchase";
import type { Supplier, SupplierType } from "@shared/types/supplier";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { sellingFromBuying, strictMarkPoint } from "@shared/lib/mark-point";
import { QuickCreateProductModal } from "@renderer/shared/components/QuickCreateProductModal";
import { QuickCreateSupplierModal } from "@renderer/shared/components/QuickCreateSupplierModal";

type ItemLine = {
  productId: string;
  name: string;
  sku: string;
  /** For a product sold by measure, everything on this line reads per its price unit (per kg): base
   * units in one of those, and its name. Typing per gram would round a fractional price to whole
   * cents and overwrite the product's real one. 1 and "" otherwise. See shared/lib/product-units.ts. */
  priceFactor: number;
  priceUnit: string;
  /** Always in base units. */
  orderedQuantity: number;
  /** Raw decimal text, not cents — see CheckoutRoute's own `discount`/`priceOverride` fields for the
   * same pattern (and money.ts's fromCents/toCents split doc comment). Deriving a controlled input's
   * `value` from `fromCents(someCentsNumber)` on every render fights the browser's own typing/
   * selection: select-all-and-type would get silently reformatted mid-edit, so only the last digit
   * or two visibly "stuck". Converted to cents only at the point of use (lineTaxableCents, totals,
   * submit payload), never stored as cents in this component's own state. */
  unitCost: string;
  /** The product's NEW selling price as of this order — defaults from the product's current price,
   * editable per line. Saving as "ordered" pushes this (and unitCost, as the new buying AND minimum
   * price) onto the product itself — see purchase-service.ts's syncProductPricingFromOrder. Blank/0
   * is treated as "leave the product's selling price alone" at submit time, not "set it to zero". */
  sellingPrice: string;
  /** Someone typed this line's selling price: strict Mark Point no longer fills it from the cost. */
  sellingTyped?: boolean;
  discount: string;
  /** Defaults from the product's own category when added, but a real supplier invoice can
   * classify a line differently — editable per line, unlike the old whole-order dropdown. */
  taxType: ProductTaxType;
};

function emptyItemLine(product: Product | ProductListItem, localOnly: boolean): ItemLine {
  const priceFactor = unitFactor(product.unitConfig, product.unitConfig?.priceUnit);
  return {
    productId: product.id,
    name: product.name,
    sku: product.sku,
    priceFactor,
    priceUnit: product.unitConfig?.priceUnit ?? "",
    orderedQuantity: priceFactor,
    // A local-credit role types what the supplier charged; it doesn't get to see the buying price.
    unitCost: localOnly ? "" : fromCents(displayPriceCents(product.buyingPriceCents, product.unitConfig)),
    sellingPrice: fromCents(displayPriceCents(product.sellingPriceCents, product.unitConfig)),
    discount: "0.00",
    taxType: product.taxType
  };
}

function lineSubtotalCents(line: ItemLine): number {
  return Math.round((line.orderedQuantity / line.priceFactor) * toPriceCents(line.unitCost));
}

/** Net-of-discount amount before tax is applied — same convention as sale-service.ts's prepareCart. */
function lineTaxableCents(line: ItemLine): number {
  return lineSubtotalCents(line) - toCents(line.discount);
}

/** Resolves this line's own product's inclusive/exclusive override (falling back to the tenant
 * default) — `product` is undefined only if the catalog list this modal was given doesn't include
 * it (e.g. it was deactivated after the purchase was created), in which case the tenant default
 * applies, same as a product that was never given its own override. */
function lineTaxConfig(
  product: ProductListItem | undefined,
  tenantTaxConfig: TenantTaxConfig
): TenantTaxConfig {
  return resolveProductTaxConfig({ pricesTaxInclusive: product?.pricesTaxInclusive ?? null }, tenantTaxConfig);
}

/** The amount actually charged for this line — equals the taxable amount when the effective mode
 * is inclusive, or taxable + tax when exclusive (see tax-calculation.ts). */
function lineGrossCents(line: ItemLine, product: ProductListItem | undefined, tenantTaxConfig: TenantTaxConfig): number {
  return computeLineTax(lineTaxableCents(line), line.taxType, lineTaxConfig(product, tenantTaxConfig)).grossCents;
}

function lineTaxCents(line: ItemLine, product: ProductListItem | undefined, tenantTaxConfig: TenantTaxConfig): number {
  return computeLineTax(lineTaxableCents(line), line.taxType, lineTaxConfig(product, tenantTaxConfig)).taxCents;
}

/** Opening the form to APPROVE a purchase requisition: pre-filled with the requisition's storefront
 * (locked — a requisition always buys for its own storefront) and its items/quantities; saving calls
 * purchaseRequisition.approve instead of purchase.create, so the purchase and the requisition's
 * "approved" status are written together (see purchase-requisition-service.ts). The approver can
 * still adjust lines, quantities and everything else like any new purchase. */
export type PurchaseFromRequisition = {
  requisitionId: string;
  requisitionNumber: string;
  locationId: string;
  items: Array<{ product: ProductListItem; quantity: number }>;
};

export function PurchaseFormModal({
  open,
  onClose,
  editingPurchase,
  fromRequisition = null,
  suppliers,
  products,
  locations,
  localOnly = false,
  lockedLocationId = null,
  supplierType = "local",
  canReceiveNow = false,
  onSupplierCreated,
  onProductCreated,
  onSaved
}: {
  open: boolean;
  onClose: () => void;
  editingPurchase: Purchase | null;
  fromRequisition?: PurchaseFromRequisition | null;
  suppliers: SupplierPickerOption[];
  products: ProductListItem[];
  locations: Location[];
  /** Goods on credit from a local supplier: buying price only, no drafts or shipping expense (the service enforces this). */
  localOnly?: boolean;
  /** The storefront this employee is assigned to: goods go there, so there's nothing to choose. */
  lockedLocationId?: string | null;
  /** Which tab it was opened from — a supplier quick-created here starts on that type. */
  supplierType?: SupplierType;
  /** Offers "Create & Receive" on a new purchase: ordered and every line received in one go. */
  canReceiveNow?: boolean;
  onSupplierCreated: (supplier: Supplier) => void;
  onProductCreated: (product: Product) => void;
  onSaved: () => Promise<void>;
}): React.JSX.Element {
  const tenantTaxConfig = useAppStore(
    (state) => state.context?.tenant ?? { vatRatePercent: 16, pricesTaxInclusive: true }
  );
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [supplierSearch, setSupplierSearch] = useState("");
  const [locationId, setLocationId] = useState("");
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState("");
  const [shippingCost, setShippingCost] = useState("");
  const [shippingExpense, setShippingExpense] = useState("");
  const [shipmentCourierName, setShipmentCourierName] = useState("");
  const [shipmentTrackingNumber, setShipmentTrackingNumber] = useState("");
  const [shipmentDepartedAt, setShipmentDepartedAt] = useState("");
  const [shipmentEta, setShipmentEta] = useState("");
  const [notes, setNotes] = useState("");
  const [attachmentPath, setAttachmentPath] = useState<string | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [items, setItems] = useState<ItemLine[]>([]);
  // Strict Mark Point (Business Profile): a new cost fills the line's selling price, until someone types
  // one. Prices here are per the line's price unit, so no factor. The service does the same for a line
  // saved without a selling price (purchase-service.ts syncProductPricingFromOrder).
  const strictMp = useAppStore((state) => strictMarkPoint(state.context?.tenant));
  function costChange(line: ItemLine, unitCost: string): Partial<ItemLine> {
    const cents = toPriceCents(unitCost);
    if (strictMp === null || line.sellingTyped || cents <= 0) return { unitCost };
    return { unitCost, sellingPrice: fromCents(sellingFromBuying(cents, strictMp)) };
  }
  const [productSearch, setProductSearch] = useState("");

  const [quickCreateSupplierOpen, setQuickCreateSupplierOpen] = useState(false);
  const [quickCreateProductOpen, setQuickCreateProductOpen] = useState(false);

  const [saving, setSaving] = useState<"draft" | "ordered" | "received" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A USD supplier's purchase (shared/lib/currency.ts): the rate it is recorded at, pre-filled with
  // today's (or the purchase's own when editing) and editable to the bank's.
  const [exchangeRate, setExchangeRate] = useState("");

  useEffect(() => {
    if (!open) return;
    setExchangeRate(editingPurchase?.exchangeRate ? String(editingPurchase.exchangeRate) : "");
    if (!editingPurchase?.exchangeRate) {
      void window.blueLedger.exchangeRate
        .latest()
        .then((quote) => {
          if (quote) setExchangeRate((current) => current || String(quote.rate));
        })
        .catch(() => undefined);
    }
    if (editingPurchase) {
      setSupplierId(editingPurchase.supplierId);
      setLocationId(editingPurchase.locationId);
      setSupplierInvoiceNumber(editingPurchase.supplierInvoiceNumber ?? "");
      setShippingCost(editingPurchase.shippingCostCents > 0 ? fromCents(editingPurchase.shippingCostCents) : "");
      setShippingExpense(editingPurchase.shippingExpenseCents > 0 ? fromCents(editingPurchase.shippingExpenseCents) : "");
      setShipmentCourierName(editingPurchase.shipmentCourierName ?? "");
      setShipmentTrackingNumber(editingPurchase.shipmentTrackingNumber ?? "");
      setShipmentDepartedAt(editingPurchase.shipmentDepartedAt ?? "");
      setShipmentEta(editingPurchase.shipmentEta ?? "");
      setNotes(editingPurchase.notes ?? "");
      setAttachmentPath(editingPurchase.attachmentPath);
      setItems(
        editingPurchase.items.map((item) => {
          const unitConfig = products.find((p) => p.id === item.productId)?.unitConfig ?? null;
          return {
          productId: item.productId,
          name: item.productName,
          sku: item.sku,
          priceFactor: unitFactor(unitConfig, unitConfig?.priceUnit),
          priceUnit: unitConfig?.priceUnit ?? "",
          orderedQuantity: item.orderedQuantity,
          unitCost: fromCents(displayPriceCents(item.unitCostCents, unitConfig)),
          // Historical lines never recorded a selling price — fall back to the product's current
          // one so the field isn't just blank/zero when re-opening an old draft.
          sellingPrice: fromCents(displayPriceCents(item.sellingPriceCents ?? products.find((p) => p.id === item.productId)?.sellingPriceCents ?? 0, unitConfig)),
          discount: fromCents(item.discountAmountCents),
          taxType: item.taxType
          };
        })
      );
    } else {
      setSupplierId(null);
      setLocationId(fromRequisition?.locationId ?? lockedLocationId ?? "");
      setSupplierInvoiceNumber("");
      setShippingCost("");
      setShippingExpense("");
      setShipmentCourierName("");
      setShipmentTrackingNumber("");
      setShipmentDepartedAt("");
      setShipmentEta("");
      setNotes(fromRequisition ? `From requisition ${fromRequisition.requisitionNumber}` : "");
      setAttachmentPath(null);
      setItems(
        fromRequisition
          ? fromRequisition.items.map(({ product, quantity }) => ({ ...emptyItemLine(product, localOnly), orderedQuantity: quantity }))
          : []
      );
    }
    setSupplierSearch("");
    setProductSearch("");
    setError(null);
  }, [open, editingPurchase, fromRequisition, lockedLocationId]);

  // Mirrors PurchaseDetailModal's own canEditPurchase / purchase-service.ts's requireEditablePurchase
  // — only reachable when true anyway (that's the only way this modal opens for a non-draft
  // purchase), but the form still needs to know it to switch its own save buttons.
  const editingOrderedPurchase = editingPurchase !== null && editingPurchase.status === "ordered";

  const activeSuppliers = useMemo(() => suppliers.filter((supplier) => supplier.status === "active"), [suppliers]);
  const selectedSupplier = activeSuppliers.find((supplier) => supplier.id === supplierId) ?? null;
  const usdSupplier = selectedSupplier?.currency === "USD";
  const rate = usdSupplier && Number(exchangeRate) > 0 ? Number(exchangeRate) : null;
  const money = (cents: number): string => (rate ? formatDual(cents, rate, "KES") : formatCents(cents));

  const filteredSuppliers = useMemo(() => {
    const term = supplierSearch.trim().toLowerCase();
    if (!term) return activeSuppliers.slice(0, 20);
    return activeSuppliers
      .filter((supplier) => `${supplier.businessName} ${supplier.phone1}`.toLowerCase().includes(term))
      .slice(0, 20);
  }, [activeSuppliers, supplierSearch]);

  const filteredProducts = useMemo(() => {
    const term = productSearch.trim().toLowerCase();
    if (!term) return [];
    return products
      .filter((product) => product.status === "active")
      .filter((product) => `${product.name} ${product.sku}`.toLowerCase().includes(term))
      // Enough that a common word (e.g. a brand) never hides the product being searched for —
      // the old 8-result cap did, while Checkout showed every match. The list scrolls.
      .slice(0, 50);
  }, [products, productSearch]);

  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);

  const totals = useMemo(() => {
    let subtotalCents = 0;
    let discountAmountCents = 0;
    let taxAmountCents = 0;
    let lineGrossCentsSum = 0;
    for (const item of items) {
      const product = productById.get(item.productId);
      subtotalCents += lineSubtotalCents(item);
      discountAmountCents += toCents(item.discount);
      taxAmountCents += lineTaxCents(item, product, tenantTaxConfig);
      lineGrossCentsSum += lineGrossCents(item, product, tenantTaxConfig);
    }
    const shippingCostCents = shippingCost.trim() ? toCents(shippingCost) : 0;
    const shippingExpenseCents = shippingExpense.trim() ? toCents(shippingExpense) : 0;
    // Sums each line's own gross amount (already resolved per-product) rather than branching off
    // one global toggle — an order's lines can mix inclusive and exclusive products via their own
    // overrides. Shipping FEE is added on top either way, unlike discount — it increases the total.
    // Shipping COST is never added here — it's the business's own internal cost, booked as an
    // Expense instead (see purchase-service.ts's createShippingCostExpenseIfNeeded).
    const grandTotalCents = lineGrossCentsSum + shippingCostCents;
    return {
      subtotalCents,
      discountAmountCents,
      taxAmountCents,
      shippingCostCents,
      shippingExpenseCents,
      grandTotalCents
    };
  }, [items, shippingCost, shippingExpense, tenantTaxConfig, productById]);

  function addItemLine(product: ProductListItem): void {
    setItems((prev) => {
      if (prev.some((line) => line.productId === product.id)) return prev;
      return [...prev, emptyItemLine(product, localOnly)];
    });
    setProductSearch("");
  }

  function updateItemLine(productId: string, patch: Partial<ItemLine>): void {
    setItems((prev) => prev.map((line) => (line.productId === productId ? { ...line, ...patch } : line)));
  }

  function removeItemLine(productId: string): void {
    setItems((prev) => prev.filter((line) => line.productId !== productId));
  }

  async function handlePickAttachment(): Promise<void> {
    setAttachmentBusy(true);
    setError(null);
    try {
      const relativePath = await window.blueLedger.purchase.pickAttachment();
      if (relativePath) setAttachmentPath(relativePath);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to attach file");
      setError(message);
      showErrorToast(message);
    } finally {
      setAttachmentBusy(false);
    }
  }

  async function handleOpenAttachment(): Promise<void> {
    if (!attachmentPath) return;
    try {
      await window.blueLedger.purchase.openAttachment(attachmentPath);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to open attachment");
      setError(message);
      showErrorToast(message);
    }
  }

  async function handleSubmit(intent: "draft" | "ordered" | "received"): Promise<void> {
    setError(null);

    if (!supplierId) {
      setError("Select a supplier");
      showErrorToast("Select a supplier");
      return;
    }
    if (!locationId) {
      setError("Select a destination location");
      showErrorToast("Select a destination location");
      return;
    }
    if (items.length === 0) {
      setError("Add at least one product");
      showErrorToast("Add at least one product");
      return;
    }

    setSaving(intent);
    const payload = {
      supplierId,
      supplierInvoiceNumber,
      locationId,
      shippingCostCents: shippingCost.trim() ? toCents(shippingCost) : 0,
      shippingExpenseCents: shippingExpense.trim() ? toCents(shippingExpense) : 0,
      ...(rate ? { exchangeRate: rate } : {}),
      shipmentCourierName,
      shipmentTrackingNumber,
      shipmentDepartedAt,
      shipmentEta,
      notes,
      attachmentPath,
      items: items.map((item) => ({
        productId: item.productId,
        orderedQuantity: item.orderedQuantity,
        unitCostCents: toPriceCents(item.unitCost) / item.priceFactor,
        // 0 means "leave this product's selling price alone" — never send it as a real value.
        sellingPriceCents: toPriceCents(item.sellingPrice) > 0 ? toPriceCents(item.sellingPrice) / item.priceFactor : undefined,
        discountAmountCents: toCents(item.discount),
        taxType: item.taxType
      })),
      intent: intent === "draft" ? "draft" : "ordered",
      receiveNow: intent === "received"
    };

    try {
      if (editingPurchase) {
        await window.blueLedger.purchase.update(editingPurchase.id, payload);
      } else if (fromRequisition) {
        await window.blueLedger.purchaseRequisition.approve(fromRequisition.requisitionId, payload);
      } else {
        await window.blueLedger.purchase.create(payload);
      }
      showSuccessToast(
        editingPurchase
          ? "Purchase updated"
          : fromRequisition
            ? `${fromRequisition.requisitionNumber} approved — purchase created`
            : intent === "received"
              ? "Purchase created — goods received into stock"
              : "Purchase created"
      );
      await onSaved();
      onClose();
    } catch (err) {
      const message = getErrorMessage(err, "Failed to save purchase");
      setError(message);
      showErrorToast(message);
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={
          editingPurchase
            ? `Edit ${editingPurchase.purchaseNumber}`
            : fromRequisition
              ? `Approve ${fromRequisition.requisitionNumber} as a Purchase`
              : "New Purchase Order"
        }
        description="Record inventory you're buying from a supplier — stock only enters once goods are received."
        widthClassName="max-w-7xl"
      >
        <div>
          <div className="grid gap-6 lg:h-[calc(88vh-9rem)] lg:grid-cols-[minmax(0,4fr)_minmax(0,6fr)] lg:grid-rows-1">
            <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:pr-2">
          {error && (
            <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
              {error}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Supplier</span>
              <button
                type="button"
                onClick={() => setQuickCreateSupplierOpen(true)}
                className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
              >
                <Plus className="size-3" aria-hidden="true" />
                New Supplier
              </button>
            </div>
            {selectedSupplier ? (
              <div className="mt-1.5 flex items-center justify-between rounded-lg border border-line bg-soft px-3.5 py-2.5">
                <div>
                  <p className="text-sm font-extrabold text-ink">{selectedSupplier.businessName}</p>
                  <p className="text-[11px] font-semibold text-muted">{selectedSupplier.phone1}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSupplierId(null)}
                  className="text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
                >
                  Change
                </button>
              </div>
            ) : (
              <div className="relative mt-1.5">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={supplierSearch}
                  onChange={(event) => setSupplierSearch(event.target.value)}
                  placeholder="Search supplier by name or phone"
                  className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                />
                {filteredSuppliers.length > 0 && (
                  <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-line bg-white shadow-soft">
                    {filteredSuppliers.map((supplier) => (
                      <button
                        key={supplier.id}
                        type="button"
                        onClick={() => {
                          setSupplierId(supplier.id);
                          setSupplierSearch("");
                        }}
                        className="flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-soft cursor-pointer"
                      >
                        <span className="font-bold text-ink">{supplier.businessName}</span>
                        <span className="text-xs font-semibold text-muted">{supplier.phone1}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label="Destination Location"
              value={locationId}
              onChange={setLocationId}
              disabled={fromRequisition !== null || lockedLocationId !== null}
              options={[
                { value: "", label: "Select location" },
                ...locations.map((location) => ({ value: location.id, label: location.locationName }))
              ]}
            />
            <Field
              label="Supplier Invoice Number"
              value={supplierInvoiceNumber}
              onChange={setSupplierInvoiceNumber}
              placeholder="Optional"
            />
          </div>

          {usdSupplier && (
            <div className="mt-4 max-w-md rounded-lg border border-accent/30 bg-accent/5 p-3">
              <Field
                label="Exchange Rate (Ksh per $1)"
                type="number"
                value={exchangeRate}
                onChange={setExchangeRate}
                placeholder="e.g. 130.20"
              />
              <p className="mt-1 text-[11px] font-semibold text-muted">
                This supplier trades in US dollars. Type amounts in either currency: the other fills in.
                The purchase keeps this rate; the books stay in shillings.
              </p>
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-3 max-w-md">
            <div>
              <Field
                label="Shipping Fee"
                type="number"
                value={shippingCost}
                onChange={setShippingCost}
                placeholder="0.00"
              />
              {rate && <UsdAmountInput kesText={shippingCost} onKesChange={setShippingCost} rate={rate} className="mt-1 w-full" ariaLabel="Shipping fee in US dollars" />}
            </div>
            {!localOnly && (
              <div>
                <Field
                  label="Shipping Cost"
                  type="number"
                  value={shippingExpense}
                  onChange={setShippingExpense}
                  placeholder="0.00"
                />
                {rate && <UsdAmountInput kesText={shippingExpense} onKesChange={setShippingExpense} rate={rate} className="mt-1 w-full" ariaLabel="Shipping cost in US dollars" />}
              </div>
            )}
          </div>
          {!localOnly && (
            <p className="mt-1 max-w-md text-[11px] font-semibold text-muted">
              Fee is owed to the supplier and added to the total. Cost is your own out-of-pocket cost
              (e.g. paying a courier) — booked separately as a "Shipping Costs" expense, never added to
              the total.
            </p>
          )}

          <div className="mt-4">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
              Shipment Tracking (optional)
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-3">
              <Field
                label="Courier / Shipping Company"
                value={shipmentCourierName}
                onChange={setShipmentCourierName}
                placeholder="e.g. DHL, Sea Freight Co."
              />
              <Field
                label="Tracking Number"
                value={shipmentTrackingNumber}
                onChange={setShipmentTrackingNumber}
                placeholder="Optional"
              />
              <Field
                label="Departed On"
                type="date"
                value={shipmentDepartedAt}
                onChange={setShipmentDepartedAt}
              />
              <Field label="Estimated Arrival" type="date" value={shipmentEta} onChange={setShipmentEta} />
            </div>
          </div>

          <TextAreaField label="Notes" value={notes} onChange={setNotes} className="mt-4" rows={2} />

          <div className="mt-4">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Attachment</span>
            <div className="mt-1.5 flex items-center gap-2">
              {attachmentPath ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleOpenAttachment()}
                    className="flex flex-1 items-center gap-2 truncate rounded-lg border border-line bg-soft px-3.5 py-2.5 text-left text-sm font-bold text-ink hover:bg-soft/70 cursor-pointer"
                  >
                    <Paperclip className="size-3.5 flex-none text-muted" aria-hidden="true" />
                    <span className="truncate">View attached document</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttachmentPath(null)}
                    aria-label="Remove attachment"
                    className="grid size-9 flex-none place-items-center rounded-lg border border-line text-muted hover:bg-danger-soft hover:text-danger cursor-pointer"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : (
                <Button
                  type="button"
                  onClick={() => void handlePickAttachment()}
                  disabled={attachmentBusy}
                  className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {attachmentBusy ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Paperclip className="mr-1.5 size-3.5" aria-hidden="true" />
                  )}
                  Attach Invoice / Receipt
                </Button>
              )}
            </div>
          </div>

          <p className="mt-6 text-[11px] font-semibold text-muted">
            Saving as Ordered updates each product&apos;s buying and selling price to what&apos;s entered above
            (its minimum price moves with the new buying price too, so a sale can never go below it).
          </p>
            </div>

          <div className="flex min-h-0 flex-col rounded-lg border border-line lg:h-full">
            <div className="flex-none space-y-1.5 border-b border-line bg-soft/60 px-3 py-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Items ({items.length})</p>
                <button
                  type="button"
                  onClick={() => setQuickCreateProductOpen(true)}
                  className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  New Product
                </button>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(event) => setProductSearch(event.target.value)}
                  placeholder="Search product by name or SKU"
                  className="h-9 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                />
                {filteredProducts.length > 0 && (
                  <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-line bg-white shadow-soft">
                    {filteredProducts.map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => addItemLine(product)}
                        className="flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-soft cursor-pointer"
                      >
                        <span className="font-bold text-ink">{product.name}</span>
                        {!localOnly && <span className="text-xs font-semibold text-muted">{formatCents(product.buyingPriceCents)}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="max-h-[24rem] min-h-[8rem] flex-1 overflow-y-auto lg:max-h-none">
              {items.length === 0 ? (
                <p className="p-3 text-xs font-semibold text-muted">No products added yet.</p>
              ) : (
                items.map((line) => (
                  <div key={line.productId} className="border-b border-line px-3 py-1.5 last:border-b-0">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs font-extrabold leading-tight text-ink" title={line.name}>
                          {line.name}
                        </p>
                        <p className="text-[10px] font-semibold text-muted">
                          {line.sku} · Tax {formatCents(lineTaxCents(line, productById.get(line.productId), tenantTaxConfig))}
                        </p>
                      </div>
                      <span className="flex-none text-sm font-extrabold tabular-nums text-ink">
                        {formatCents(lineGrossCents(line, productById.get(line.productId), tenantTaxConfig))}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeItemLine(line.productId)}
                        aria-label="Remove item"
                        title="Remove"
                        className="grid size-6 flex-none place-items-center rounded-md text-danger transition hover:bg-danger-soft cursor-pointer"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <label className="flex items-center gap-1 text-[10px] font-bold text-muted">
                        {line.priceUnit ? `Qty (${line.priceUnit})` : "Qty"}
                        <input
                          type="number"
                          min={line.priceFactor > 1 ? 0 : 1}
                          step={line.priceFactor > 1 ? "any" : 1}
                          // Renders "" instead of 0 while the field is mid-edit (cleared to type a new
                          // number) — a controlled input forced back to a number on every keystroke
                          // fights the user's own deletion, making it impossible to clear "1" and type
                          // "80" (see money.ts's own fromCents/toCents split for the same lesson
                          // applied to price fields). The clamp back to a minimum of 1 only happens on
                          // blur, once the user is done typing.
                          value={line.orderedQuantity === 0 ? "" : Math.round((line.orderedQuantity / line.priceFactor) * 1000) / 1000}
                          onChange={(event) => {
                            const raw = event.target.value;
                            const parsed = raw === "" ? 0 : Math.floor(Number(raw) * line.priceFactor + 1e-9);
                            updateItemLine(line.productId, {
                              orderedQuantity: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
                            });
                          }}
                          onBlur={() => {
                            if (line.orderedQuantity <= 0) updateItemLine(line.productId, { orderedQuantity: line.priceFactor });
                          }}
                          className="h-7 w-14 rounded-md border border-line px-1 text-center text-xs font-bold outline-none focus:border-accent"
                        />
                      </label>
                      <label className="flex items-center gap-1 text-[10px] font-bold text-muted">
                        {line.priceUnit ? `Cost/${line.priceUnit}` : "Unit Cost"}
                        <input
                          type="number"
                          min={0}
                          step="0.0001"
                          value={line.unitCost}
                          onChange={(event) => updateItemLine(line.productId, costChange(line, event.target.value))}
                          className="h-7 w-24 rounded-md border border-line px-1.5 text-right text-xs font-semibold outline-none focus:border-accent"
                        />
                        {rate && (
                          <UsdAmountInput
                            kesText={line.unitCost}
                            onKesChange={(kes) => updateItemLine(line.productId, costChange(line, kes))}
                            rate={rate}
                            className="w-20"
                            ariaLabel="Unit cost in US dollars"
                          />
                        )}
                      </label>
                      {!localOnly && (
                        <label
                          className="flex items-center gap-1 text-[10px] font-bold text-muted"
                          title="Saved as this product's new selling price when this purchase is saved as Ordered"
                        >
                          {line.priceUnit ? `Selling/${line.priceUnit}` : "Selling"}
                          <input
                            type="number"
                            min={0}
                            step="0.0001"
                            value={line.sellingPrice}
                            onChange={(event) => updateItemLine(line.productId, { sellingPrice: event.target.value, sellingTyped: true })}
                            className="h-7 w-24 rounded-md border border-line px-1.5 text-right text-xs font-semibold outline-none focus:border-accent"
                          />
                        </label>
                      )}
                      <label className="flex items-center gap-1 text-[10px] font-bold text-muted">
                        Disc.
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={line.discount}
                          onChange={(event) => updateItemLine(line.productId, { discount: event.target.value })}
                          className="h-7 w-16 rounded-md border border-line px-1.5 text-right text-xs font-semibold outline-none focus:border-accent"
                        />
                      </label>
                      <label className="flex items-center gap-1 text-[10px] font-bold text-muted">
                        Tax
                        <select
                          value={line.taxType}
                          onChange={(event) => updateItemLine(line.productId, { taxType: event.target.value as ProductTaxType })}
                          className="h-7 w-28 rounded-md border border-line px-1 text-center text-[11px] font-bold outline-none focus:border-accent"
                        >
                          {TAX_TYPE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.value === "vat" ? `VAT (${tenantTaxConfig.vatRatePercent}%)` : option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="flex-none border-t border-line bg-soft/40 px-3 py-2">
              <div className="space-y-0.5 text-xs">
            <div className="flex justify-between text-muted">
              <span className="font-semibold">Subtotal</span>
              <span className="font-bold tabular-nums"><DualText text={money(totals.subtotalCents)} /></span>
            </div>
            <div className="flex justify-between text-muted">
              <span className="font-semibold">Discount</span>
              <span className="font-bold tabular-nums">-<DualText text={money(totals.discountAmountCents)} /></span>
            </div>
            <div className="flex justify-between text-muted">
              <span className="font-semibold">Tax (included in Total)</span>
              <span className="font-bold tabular-nums"><DualText text={money(totals.taxAmountCents)} /></span>
            </div>
            {totals.shippingCostCents > 0 && (
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Shipping Fee</span>
                <span className="font-bold tabular-nums">+<DualText text={money(totals.shippingCostCents)} /></span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-ink">
              <span>Total</span>
              <span><DualText text={money(totals.grandTotalCents)} /></span>
            </div>
            {totals.shippingExpenseCents > 0 && (
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Shipping Cost (booked as expense)</span>
                <span className="font-bold tabular-nums"><DualText text={money(totals.shippingExpenseCents)} /></span>
              </div>
            )}
          </div>
              <div className="mt-3 flex items-center justify-end gap-3">
            <Button
              type="button"
              onClick={onClose}
              className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
            >
              Cancel
            </Button>
            {editingOrderedPurchase ? (
              // Already a real order (see purchase-service.ts's requireEditablePurchase) — stays one.
              // No "Save as Draft" here: demoting it back isn't what this screen is for (Cancel
              // Purchase, on the detail view, already covers "undo the order" cleanly).
              <Button
                type="button"
                onClick={() => void handleSubmit("ordered")}
                disabled={saving !== null}
                className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving === "ordered" ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
                Save Changes
              </Button>
            ) : (
              <>
                {!localOnly && (
                  <Button
                    type="button"
                    onClick={() => void handleSubmit("draft")}
                    disabled={saving !== null}
                    className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {saving === "draft" ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
                    Save as Draft
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={() => void handleSubmit("ordered")}
                  disabled={saving !== null}
                  className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving === "ordered" ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
                  Save as Ordered
                </Button>
                {canReceiveNow && !editingPurchase && !fromRequisition && (
                  <Button
                    type="button"
                    onClick={() => void handleSubmit("received")}
                    disabled={saving !== null}
                    title="Save it as ordered and receive every line into stock now"
                    className="h-9 bg-success text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {saving === "received" ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
                    Create &amp; Receive
                  </Button>
                )}
              </>
            )}
              </div>
            </div>
          </div>
          </div>
        </div>
      </Modal>

      <QuickCreateSupplierModal
        open={quickCreateSupplierOpen}
        onClose={() => setQuickCreateSupplierOpen(false)}
        defaultType={supplierType}
        onCreated={(supplier) => {
          onSupplierCreated(supplier);
          setSupplierId(supplier.id);
          setSupplierSearch("");
          setQuickCreateSupplierOpen(false);
        }}
      />

      <QuickCreateProductModal
        open={quickCreateProductOpen}
        onClose={() => setQuickCreateProductOpen(false)}
        onCreated={(product) => {
          onProductCreated(product);
          addItemLine({ ...product, categoryName: null, categoryColor: null, totalStock: 0 });
          setQuickCreateProductOpen(false);
        }}
      />
    </>
  );
}
