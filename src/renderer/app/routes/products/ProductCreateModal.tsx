import { useMayChangeStockByHand } from "@renderer/shared/hooks/use-may-change-stock";
import { BrandField } from "@renderer/shared/components/BrandField";
import { ProductUnitsSection, useProductUnits } from "./ProductUnitsSection";
import { useEffect, useMemo, useState } from "react";
import { Globe, ImagePlus, Loader2, Package, Plus, X } from "lucide-react";
import { CatalogueSearch } from "./CatalogueSearch";
import { displayPriceCents } from "@shared/lib/product-units";
import type { CatalogueProduct } from "@shared/types/catalogue";
import { Button } from "@renderer/shared/components/Button";
import { CheckboxField, Field, SelectField, TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { QuickCreateCategoryModal } from "@renderer/shared/components/QuickCreateCategoryModal";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { getDashboardVariant } from "@renderer/shared/lib/dashboard-role";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { fromCents, toCents, toPriceCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import { initialPriceFollowing, markPointPriceChange, type PriceFollowing } from "@renderer/shared/lib/mark-point-form";
import { strictMarkPoint } from "@shared/lib/mark-point";
import type { Category } from "@shared/types/category";
import { isStorefrontType, type Location } from "@shared/types/location";
import {
  PRODUCT_TAX_MODE_OPTIONS,
  TAX_TYPE_OPTIONS,
  UNIT_OF_MEASURE_OPTIONS,
  type Product,
  type ProductTaxMode,
  type ProductTaxType
} from "@shared/types/product";

type FormState = {
  sku: string;
  barcode: string;
  supplierSku: string;
  name: string;
  shortName: string;
  brand: string;
  description: string;
  categoryId: string;
  storefrontId: string;
  unitOfMeasure: string;
  buyingPrice: string;
  sellingPrice: string;
  wholesalePrice: string;
  wholesaleMinQuantity: string;
  minimumPrice: string;
  taxType: ProductTaxType;
  taxMode: ProductTaxMode;
  reorderLevel: string;
  trackStock: boolean;
  allowNegativeStock: boolean;
  isRawMaterial: boolean;
  imagePath: string | null;
};

function emptyForm(): FormState {
  return {
    sku: "",
    barcode: "",
    supplierSku: "",
    name: "",
    shortName: "",
    brand: "",
    description: "",
    categoryId: "",
    storefrontId: "",
    unitOfMeasure: "",
    buyingPrice: "0.00",
    sellingPrice: "0.00",
    wholesalePrice: "",
    wholesaleMinQuantity: "0",
    minimumPrice: "",
    taxType: "vat",
    taxMode: "inherit",
    reorderLevel: "0",
    trackStock: true,
    allowNegativeStock: false,
    isRawMaterial: false,
    imagePath: null
  };
}

function buildCategoryOptions(categories: Category[]): { value: string; label: string }[] {
  const byId = new Map(categories.map((category) => [category.id, category]));

  function pathLabel(category: Category): string {
    const parts = [category.name];
    let current = category;
    while (current.parentId) {
      const parent = byId.get(current.parentId);
      if (!parent) break;
      parts.unshift(parent.name);
      current = parent;
    }
    return parts.join(" › ");
  }

  return categories
    .map((category) => ({ value: category.id, label: pathLabel(category) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Product creation — used from both Main Store and the Products page, since Managers can create and
 * edit products but don't get the Main Store tab. Opening stock can seed a storefront's own shelf AND
 * Main Store's own stock directly (previously Main Store required a separate "Receive" step after
 * creation). Super Admin sees every storefront as an opening-stock target; anyone branch-scoped
 * (Manager, or any other role with "products:create") only sees their own storefront plus Main Store —
 * mirrored server-side in `createProduct`, which rejects opening-stock entries outside that set. */
export function ProductCreateModal({
  open,
  onClose,
  categories,
  locations,
  onCreated,
  onCategoryCreated
}: {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  locations: Location[];
  onCreated: (product: Product) => void;
  onCategoryCreated: (category: Category) => void;
}): React.JSX.Element {
  const { session } = usePermissions();
  const isSuperAdmin = getDashboardVariant(session) === "superAdmin";
  const vatRatePercent = useAppStore((state) => state.context?.tenant.vatRatePercent ?? 16);
  const rawMaterials = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "rawMaterials"));
  const pricesTaxInclusive = useAppStore((state) => state.context?.tenant.pricesTaxInclusive ?? true);
  const businessDefaultTaxModeLabel = pricesTaxInclusive ? "currently Inclusive" : "currently Exclusive";

  const [form, setForm] = useState<FormState>(() => emptyForm());
  const [openingStock, setOpeningStock] = useState<Record<string, string>>({});
  // Custom profile "receiptApprovals": new products start without stock unless a Super Admin adds it.
  const mayChangeStock = useMayChangeStockByHand();
  const units = useProductUnits(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quickCreateCategoryOpen, setQuickCreateCategoryOpen] = useState(false);
  // The shared-catalogue product this one was filled from (see CatalogueSearch).
  const [picked, setPicked] = useState<CatalogueProduct | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm({
      ...emptyForm(),
      // A branch-scoped Manager can only ever create a product visible at their own storefront —
      // never "All Storefronts" (which would show it to every other branch too) or a different one.
      storefrontId: isSuperAdmin ? "" : (session?.branch?.id ?? "")
    });
    setOpeningStock({});
    setError(null);
    setPicked(null);
    units.load(null, null);
    // Shows the SKU this product will most likely get; the service mints the real one on save.
    void window.blueLedger.product.nextSku().then((sku) => {
      setForm((prev) => (prev.sku === "" ? { ...prev, sku } : prev));
    }).catch(() => {});
  }, [open, isSuperAdmin, session?.branch?.id]);

  useEffect(() => {
    if (!form.imagePath) {
      setImagePreviewUrl(null);
      return;
    }
    let cancelled = false;
    void window.blueLedger.product.readImagePreview(form.imagePath).then((url) => {
      if (!cancelled) setImagePreviewUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [form.imagePath]);

  const categoryOptions = useMemo(() => buildCategoryOptions(categories), [categories]);

  const allStorefronts = useMemo(() => locations.filter((location) => isStorefrontType(location.locationType)), [locations]);
  const mainStore = useMemo(() => locations.find((location) => !isStorefrontType(location.locationType)) ?? null, [locations]);

  /** Which storefronts show as opening-stock targets — mirrors the same branch lock as the
   * "Storefront" (visibility) field below, now that both are scoped to the caller's own branch. */
  const openingStockStorefronts = useMemo(
    () => (isSuperAdmin ? allStorefronts : allStorefronts.filter((location) => location.id === session?.branch?.id)),
    [allStorefronts, isSuperAdmin, session?.branch?.id]
  );

  /** A branch-scoped Manager only ever sees their own storefront here — never "All Storefronts" or
   * another branch, which would let their product show up (and be sellable) elsewhere. */
  const formStorefrontOptions = useMemo(
    () =>
      isSuperAdmin
        ? [{ value: "", label: "All Storefronts" }, ...allStorefronts.map((location) => ({ value: location.id, label: location.locationName }))]
        : allStorefronts
            .filter((location) => location.id === session?.branch?.id)
            .map((location) => ({ value: location.id, label: location.locationName })),
    [allStorefronts, isSuperAdmin, session?.branch?.id]
  );

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]): void {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  // Strict Mark Point (Business Profile): typing one price fills the other — see mark-point-form.ts.
  const strictMp = useAppStore((state) => strictMarkPoint(state.context?.tenant));
  const [priceFollowing, setPriceFollowing] = useState<PriceFollowing>(() => null);

  function updatePrice(edited: "buying" | "selling", value: string): void {
    const next = markPointPriceChange({ buying: form.buyingPrice, selling: form.sellingPrice, following: priceFollowing }, edited, value, strictMp);
    setPriceFollowing(next.following);
    setForm((prev) => ({ ...prev, buyingPrice: next.buying, sellingPrice: next.selling }));
  }


  /** Re-expresses typed prices and amounts when "Sold as" changes — see useProductUnits. */
  function handleUnitsKindChange(next: string): void {
    const { baseUnit, ratio } = units.changeKind(next, form.unitOfMeasure, form.sellingPrice);
    const scalePrice = (text: string) => (text.trim() ? String(Math.round(Number.parseFloat(text) * ratio * 10_000) / 10_000) : text);
    const scaleCount = (text: string) => {
      const count = Number.parseFloat(text);
      return Number.isFinite(count) ? String(Math.round((count / ratio) * 1000) / 1000) : text;
    };
    setForm((prev) => ({
      ...prev,
      unitOfMeasure: baseUnit,
      buyingPrice: scalePrice(prev.buyingPrice),
      sellingPrice: scalePrice(prev.sellingPrice),
      wholesalePrice: scalePrice(prev.wholesalePrice),
      minimumPrice: scalePrice(prev.minimumPrice),
      wholesaleMinQuantity: scaleCount(prev.wholesaleMinQuantity),
      reorderLevel: scaleCount(prev.reorderLevel)
    }));
  }

  /** Fills the form from a catalogue product the way an edit loads a saved one (prices per the price
   * unit). Stock, where it's sold and the stock settings stay as they are: never copied. */
  function fillFromCatalogue(product: CatalogueProduct): void {
    units.load(product.unitOfMeasure, product.unitConfig);
    const priceText = (cents: number) => (cents > 0 ? fromCents(displayPriceCents(cents, product.unitConfig)) : "");
    const selling = priceText(product.sellingPriceCents);
    const buying = priceText(product.buyingPriceCents);
    const category = product.categoryName ? categories.find((c) => c.name.toLowerCase() === product.categoryName!.toLowerCase()) : undefined;
    setPriceFollowing(initialPriceFollowing(buying, selling, strictMp));
    setForm((prev) => ({
      ...prev,
      name: product.name,
      barcode: product.barcode ?? "",
      brand: product.brand ?? "",
      description: product.description ?? "",
      categoryId: category?.id ?? "",
      unitOfMeasure: product.unitOfMeasure ?? "",
      sellingPrice: selling,
      buyingPrice: buying,
      wholesalePrice: "",
      minimumPrice: "",
      taxType: (TAX_TYPE_OPTIONS.some((option) => option.value === product.taxType) ? product.taxType : "vat") as ProductTaxType,
      taxMode: product.pricesTaxInclusive === null ? "inherit" : product.pricesTaxInclusive ? "inclusive" : "exclusive",
      imagePath: null
    }));
    setPicked(product);
    if (product.image) {
      setImageBusy(true);
      void window.blueLedger.catalogue
        .downloadImage(product.image.url)
        .then((relativePath) => {
          if (relativePath) setForm((prev) => (prev.imagePath === null ? { ...prev, imagePath: relativePath } : prev));
        })
        .finally(() => setImageBusy(false));
    }
  }

  function clearCatalogue(): void {
    setPicked(null);
    units.load(null, null);
    setPriceFollowing(null);
    setForm((prev) => ({ ...emptyForm(), sku: prev.sku, storefrontId: prev.storefrontId }));
  }

  async function handlePickImage(): Promise<void> {
    setImageBusy(true);
    try {
      const relativePath = await window.blueLedger.product.pickImage();
      if (relativePath) updateField("imagePath", relativePath);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to attach image");
      setError(message);
      showErrorToast(message);
    } finally {
      setImageBusy(false);
    }
  }

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);

    // Same check the schema enforces server-side (productCreateSchema) — caught here first so the
    // person filling this out sees it immediately instead of after a round trip. A minimum price
    // above the selling price can never actually be sold — checkout/invoices/quotations would
    // reject every sale of this product outright the moment it's created this way.
    if (form.minimumPrice.trim() && toPriceCents(form.minimumPrice) > toPriceCents(form.sellingPrice)) {
      const message = "Minimum price can't be higher than the selling price";
      setError(message);
      showErrorToast(message);
      return;
    }

    const unitConfig = units.buildConfig();
    if (typeof unitConfig === "string") {
      setError(unitConfig);
      showErrorToast(unitConfig);
      return;
    }

    setSaving(true);

    const openingStockEntries = Object.entries(openingStock)
      .map(([locationId, quantity]) => ({ locationId, quantity: Math.round((Number(quantity) || 0) * units.priceFactor) }))
      .filter((entry) => entry.quantity > 0);

    try {
      const product = await window.blueLedger.product.create({
        sku: form.sku,
        barcode: form.barcode,
        supplierSku: form.supplierSku,
        name: form.name,
        shortName: form.shortName,
        brand: form.brand.trim() || null,
        description: form.description,
        categoryId: form.categoryId ? form.categoryId : null,
        storefrontId: form.storefrontId ? form.storefrontId : null,
        unitOfMeasure: form.unitOfMeasure ? form.unitOfMeasure : null,
        unitConfig,
        // Typed per the price unit (per kg); stored per base unit (per g) — shared/lib/product-units.ts.
        buyingPriceCents: toPriceCents(form.buyingPrice) / units.priceFactor,
        sellingPriceCents: toPriceCents(form.sellingPrice) / units.priceFactor,
        wholesalePriceCents: form.wholesalePrice.trim() ? toPriceCents(form.wholesalePrice) / units.priceFactor : null,
        wholesaleMinQuantity: Math.round((Number(form.wholesaleMinQuantity) || 0) * units.priceFactor),
        minimumPriceCents: form.minimumPrice.trim() ? toPriceCents(form.minimumPrice) / units.priceFactor : null,
        // taxRate is no longer the calculation driver (see tax-calculation.ts) — kept in sync with
        // taxType purely for any old code/report still reading it directly, never dropped from the
        // schema outright.
        taxRate: form.taxType === "vat" ? vatRatePercent : 0,
        taxType: form.taxType,
        pricesTaxInclusive: form.taxMode === "inherit" ? null : form.taxMode === "inclusive",
        reorderLevel: Math.round((Number(form.reorderLevel) || 0) * units.priceFactor),
        trackStock: form.trackStock,
        allowNegativeStock: form.allowNegativeStock,
        ...(rawMaterials ? { isRawMaterial: form.isRawMaterial } : {}),
        imagePath: form.imagePath,
        openingStock: openingStockEntries
      });
      showSuccessToast(`Product "${product.name}" created`);
      onCreated(product);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to create product");
      setError(message);
      showErrorToast(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="New Product"
        description={
          isSuperAdmin
            ? "Choose which storefront this product belongs to, or leave it available to all of them."
            : "Created for your own storefront."
        }
        widthClassName="max-w-2xl"
      >
        <form onSubmit={handleSubmit}>
        {error && (
          <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
            {error}
          </div>
        )}

        <div className="mb-5">
          {picked ? (
            <div className="flex items-start gap-2 rounded-lg border border-accent/25 bg-accent/5 px-3 py-2.5 text-xs font-semibold text-ink">
              <Globe className="mt-0.5 size-4 flex-none text-accent" aria-hidden="true" />
              <span className="flex-1">
                Filled from the catalogue. The prices are what shops usually charge and pay: check them, and enter your own stock.
                {picked.categoryName && !categories.some((c) => c.name.toLowerCase() === picked.categoryName!.toLowerCase()) && (
                  <> Its category &ldquo;{picked.categoryName}&rdquo; isn&apos;t one of yours yet: add it with New Category if you want it.</>
                )}
              </span>
              <button type="button" onClick={clearCatalogue} className="flex-none cursor-pointer font-extrabold text-accent hover:underline">
                Clear
              </button>
            </div>
          ) : (
            <CatalogueSearch onPick={fillFromCatalogue} />
          )}
        </div>

        <div className="flex items-center gap-4">
          <div className="relative grid size-20 flex-none place-items-center overflow-hidden rounded-lg border border-line bg-soft">
            {imagePreviewUrl ? (
              // Absolute (not size-full) — see ProductThumbnail.tsx's own doc comment for why a
              // percentage height inside a place-items-center grid cell can't be trusted otherwise.
              <img src={imagePreviewUrl} alt="" className="absolute inset-0 size-full object-contain" />
            ) : (
              <Package className="size-7 text-muted" aria-hidden="true" />
            )}
          </div>
          <div>
            <div className="flex gap-2">
              <Button
                type="button"
                onClick={() => void handlePickImage()}
                disabled={imageBusy}
                className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ImagePlus className="mr-1.5 size-4" aria-hidden="true" />
                {form.imagePath ? "Replace Image" : "Upload Image"}
              </Button>
              {form.imagePath && (
                <Button
                  type="button"
                  onClick={() => updateField("imagePath", null)}
                  className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
                >
                  <X className="mr-1 size-3.5" aria-hidden="true" />
                  Remove
                </Button>
              )}
            </div>
            <p className="mt-1.5 text-[11px] font-semibold text-muted">JPG, PNG, or WEBP · max 10MB</p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Product Name"
            value={form.name}
            onChange={(value) => updateField("name", value)}
            placeholder="e.g. Coca Cola 500ml"
            required
          />
          <Field
            label="SKU (automatic)"
            value={form.sku}
            onChange={() => {}}
            placeholder="Assigned when saved"
            disabled
          />
          <Field
            label="Barcode"
            value={form.barcode}
            onChange={(value) => updateField("barcode", value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            placeholder="Click here, then scan — or type e.g. 5449000000996"
          />
          <Field
            label="Short Name"
            value={form.shortName}
            onChange={(value) => updateField("shortName", value)}
            placeholder="e.g. Coke 500ml"
          />
          <BrandField value={form.brand} onChange={(value) => updateField("brand", value)} />
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Category</span>
              <button
                type="button"
                onClick={() => setQuickCreateCategoryOpen(true)}
                className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
              >
                <Plus className="size-3" aria-hidden="true" />
                New Category
              </button>
            </div>
            <select
              value={form.categoryId}
              onChange={(event) => updateField("categoryId", event.target.value)}
              className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
            >
              <option value="">Uncategorized</option>
              {categoryOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <SelectField
            label="Storefront"
            value={form.storefrontId}
            onChange={(value) => updateField("storefrontId", value)}
            options={formStorefrontOptions}
            disabled={!isSuperAdmin}
          />
          <Field
            label="Supplier SKU"
            value={form.supplierSku}
            onChange={(value) => updateField("supplierSku", value)}
            placeholder="e.g. supplier's own code"
          />
          <SelectField
            label="Unit of Measure"
            value={form.unitOfMeasure}
            onChange={(value) => updateField("unitOfMeasure", value)}
            options={[{ value: "", label: "Not set" }, ...UNIT_OF_MEASURE_OPTIONS]}
            disabled={units.family !== undefined}
          />
          <TextAreaField
            label="Description"
            value={form.description}
            onChange={(value) => updateField("description", value)}
            placeholder="e.g. 500ml glass bottle, returnable"
            className="sm:col-span-2"
          />
        </div>
        <p className="mt-2 text-[11px] font-semibold text-muted">
          {isSuperAdmin
            ? `"All Storefronts" means every storefront can see and sell it. A specific storefront means only that one can.`
            : "You can only create products for your own storefront."}
        </p>

        <ProductUnitsSection units={units} baseUnit={form.unitOfMeasure} onKindChange={handleUnitsKindChange} />

        <div className="mt-5 border-t border-line pt-5">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Pricing</p>
          {strictMp !== null && (
            <p className="mt-1 text-[11px] font-semibold text-muted">
              Mark point {strictMp}: typing the buying or selling price fills in the other. You can still change either.
            </p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Field
              label={`Buying Price${units.priceLabel}`}
              type="number"
              value={form.buyingPrice}
              onChange={(value) => updatePrice("buying", value)}
              placeholder="0.00"
              required
            />
            <Field
              label={`Selling Price${units.priceLabel}`}
              type="number"
              value={form.sellingPrice}
              onChange={(value) => updatePrice("selling", value)}
              placeholder="0.00"
              required
            />
            <Field
              label="Wholesale Price"
              type="number"
              value={form.wholesalePrice}
              onChange={(value) => updateField("wholesalePrice", value)}
              placeholder="Optional"
            />
            <Field
              label="Wholesale Min Qty"
              type="number"
              value={form.wholesaleMinQuantity}
              onChange={(value) => updateField("wholesaleMinQuantity", value)}
              placeholder="e.g. 12"
            />
            <Field
              label="Minimum Price"
              type="number"
              value={form.minimumPrice}
              onChange={(value) => updateField("minimumPrice", value)}
              placeholder="Optional"
            />
          </div>
        </div>

        <div className="mt-5 border-t border-line pt-5">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Stock Settings</p>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <SelectField
              label="Tax"
              value={form.taxType}
              onChange={(value) => updateField("taxType", value as ProductTaxType)}
              options={TAX_TYPE_OPTIONS.map((option) => ({
                value: option.value,
                label: option.value === "vat" ? `${option.label} (${vatRatePercent}%)` : option.label
              }))}
            />
            <SelectField
              label="Tax Mode"
              value={form.taxMode}
              onChange={(value) => updateField("taxMode", value as ProductTaxMode)}
              options={PRODUCT_TAX_MODE_OPTIONS.map((option) => ({
                value: option.value,
                label: option.value === "inherit" ? `${option.label} (${businessDefaultTaxModeLabel})` : option.label
              }))}
              disabled={form.taxType !== "vat"}
            />
            <Field
              label="Reorder Level"
              type="number"
              value={form.reorderLevel}
              onChange={(value) => updateField("reorderLevel", value)}
              placeholder="0"
            />
          </div>
          <p className="mt-1.5 text-[11px] font-semibold text-muted">
            A storefront's own on-hand stock below this level is flagged "Low" throughout Main Store.
            Tax Mode only matters for Standard (VAT) products — Exempted and Zero-Rated have no tax
            either way.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <CheckboxField
              label="Track Stock"
              description="Deduct inventory on sale"
              checked={form.trackStock}
              onChange={(checked) => updateField("trackStock", checked)}
            />
            <CheckboxField
              label="Allow Negative Stock"
              description="Permit overselling below zero"
              checked={form.allowNegativeStock}
              onChange={(checked) => updateField("allowNegativeStock", checked)}
            />
            {rawMaterials && (
              <CheckboxField
                label="Raw Material"
                description="Bought and stocked, never sold; only people with Purchases see it"
                checked={form.isRawMaterial}
                onChange={(checked) => updateField("isRawMaterial", checked)}
              />
            )}
          </div>
        </div>

        {mayChangeStock && (mainStore || openingStockStorefronts.length > 0) && (
          <div className="mt-5 border-t border-line pt-5">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Opening Stock (optional)</p>
            <p className="mt-1 text-[11px] font-semibold text-muted">
              Seeds stock directly — a storefront's own shelf, and/or Main Store's own stock, right when the
              product is created.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {mainStore && (
                <Field
                  key={mainStore.id}
                  label={`${mainStore.locationName} (Main Store)${units.countLabel}`}
                  type="number"
                  value={openingStock[mainStore.id] ?? ""}
                  onChange={(value) => setOpeningStock((prev) => ({ ...prev, [mainStore.id]: value }))}
                  placeholder="0"
                />
              )}
              {openingStockStorefronts
                .filter((location) => !form.storefrontId || location.id === form.storefrontId)
                .map((location) => (
                  <Field
                    key={location.id}
                    label={`${location.locationName}${units.countLabel}`}
                    type="number"
                    value={openingStock[location.id] ?? ""}
                    onChange={(value) => setOpeningStock((prev) => ({ ...prev, [location.id]: value }))}
                    placeholder="0"
                  />
                ))}
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
          <Button
            type="button"
            onClick={onClose}
            className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving} className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
            {saving ? "Creating..." : "Create Product"}
          </Button>
        </div>
      </form>
      </Modal>

      <QuickCreateCategoryModal
        open={quickCreateCategoryOpen}
        onClose={() => setQuickCreateCategoryOpen(false)}
        onCreated={(category) => {
          onCategoryCreated(category);
          updateField("categoryId", category.id);
          setQuickCreateCategoryOpen(false);
        }}
      />
    </>
  );
}
