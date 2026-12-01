import type { ProductUnitConfig } from "@shared/lib/product-units";
export type ProductId = string;

/** Fixed list, not free text — keeps the field usable as a real dropdown everywhere it appears
 * (create/edit forms, bulk import) instead of accumulating typo'd variants ("Kg", "kgs", "KG"). */
export const UNIT_OF_MEASURE_OPTIONS = [
  { value: "piece", label: "Piece" },
  { value: "pack", label: "Pack" },
  { value: "box", label: "Box" },
  { value: "carton", label: "Carton" },
  { value: "set", label: "Set" },
  { value: "kg", label: "Kilogram (kg)" },
  { value: "g", label: "Gram (g)" },
  { value: "L", label: "Litre (L)" },
  { value: "mL", label: "Millilitre (mL)" },
  { value: "m", label: "Metre (m)" },
  { value: "cm", label: "Centimetre (cm)" },
  { value: "dozen", label: "Dozen" },
  { value: "pair", label: "Pair" },
  { value: "roll", label: "Roll" },
  { value: "bottle", label: "Bottle" },
  { value: "can", label: "Can" },
  { value: "bag", label: "Bag" },
  { value: "sack", label: "Sack" },
  { value: "bundle", label: "Bundle" },
  { value: "tray", label: "Tray" },
  { value: "tube", label: "Tube" },
  { value: "jar", label: "Jar" },
  { value: "bucket", label: "Bucket" },
  { value: "plate", label: "Plate" },
  { value: "sheet", label: "Sheet" }
] as const;

export type UnitOfMeasure = (typeof UNIT_OF_MEASURE_OPTIONS)[number]["value"];

/** Exactly three categories, not a free-form rate — lets Exempted and Zero-Rated be reported
 * separately even though both currently mean "0% tax" (they're legally distinct in Kenya's VAT Act,
 * and KRA reporting expects them apart). "vat" is the only one with a nonzero rate, and that rate is
 * the TENANT's own configured `vatRatePercent` (see shared/types/tenant.ts) — never hardcoded here,
 * since this app is headed for other East African markets with their own rates. Label omits the
 * actual percentage on purpose (it's tenant-specific) — append it at render time. */
export const TAX_TYPE_OPTIONS = [
  { value: "vat", label: "Standard (VAT)" },
  { value: "exempted", label: "Exempted" },
  { value: "zero_rated", label: "Zero-Rated" }
] as const;

export type ProductTaxType = (typeof TAX_TYPE_OPTIONS)[number]["value"];

/** UI/import-only tri-state — never stored under this name. "inherit" means the product's own
 * `pricesTaxInclusive` is null (uses the tenant's Business Profile default); "inclusive"/"exclusive"
 * mean it's explicitly set to true/false, overriding the tenant default for this product alone. See
 * tax-calculation.ts's resolveProductTaxConfig for where this actually gets resolved. */
export const PRODUCT_TAX_MODE_OPTIONS = [
  { value: "inherit", label: "Use business default" },
  { value: "inclusive", label: "Inclusive of tax" },
  { value: "exclusive", label: "Exclusive of tax" }
] as const;

export type ProductTaxMode = (typeof PRODUCT_TAX_MODE_OPTIONS)[number]["value"];

/** Apply Mark Point's preview (and its result, once applied). Prices per base unit; priceFactor turns
 * them into the unit they're typed in (see shared/lib/product-units.ts). */
export type MarkPointPreview = {
  markPoint: number;
  considered: number;
  toUpdate: number;
  sellingFilled: number;
  buyingFilled: number;
  skipped: { noPrices: number; hasBoth: number; unchanged: number };
  sample: Array<{
    productId: string;
    name: string;
    priceFactor: number;
    before: { buyingPriceCents: number; sellingPriceCents: number };
    after: { buyingPriceCents: number; sellingPriceCents: number };
  }>;
};

export type ProductStatus = "active" | "inactive";

export type ProductSyncStatus = "pending" | "synced" | "syncing" | "error";

export type ProductOpeningStockEntry = {
  locationId: string;
  quantity: number;
};

export type ProductInputFields = {
  sku: string;
  barcode: string | null;
  supplierSku: string | null;
  name: string;
  shortName: string | null;
  description: string | null;
  categoryId: string | null;
  /** Which storefront this product belongs to — null means it's available to every storefront ("All"). */
  storefrontId: string | null;
  /** Null is a real, expected state — not every product has a known unit yet (especially one
   * created via bulk import from a migration file that never tracked this). */
  unitOfMeasure: UnitOfMeasure | null;
  /** Selling in several units — see shared/lib/product-units.ts. Null = one unit only. Prices on this
   * product are per unitOfMeasure and may be fractional (KES 175/kg = 17.5 cents per gram). */
  unitConfig: ProductUnitConfig | null;
  buyingPriceCents: number;
  sellingPriceCents: number;
  wholesalePriceCents: number | null;
  wholesaleMinQuantity: number;
  minimumPriceCents: number | null;
  taxRate: number;
  taxType: ProductTaxType;
  /** Null means "inherit the tenant's Business Profile default" — see PRODUCT_TAX_MODE_OPTIONS and
   * tax-calculation.ts's resolveProductTaxConfig. Explicit true/false overrides that default for
   * this product alone. */
  pricesTaxInclusive: boolean | null;
  reorderLevel: number;
  trackStock: boolean;
  allowNegativeStock: boolean;
  /** Custom profile feature "rawMaterials": bought and stocked, never sold. */
  isRawMaterial: boolean;
  imagePath: string | null;
  /** Manufacturer / brand, free text (e.g. "Samsung") — null when not set. Drives the website's
   * brand filter + Top Brands strip, and reports. */
  brand: string | null;
};

/** How a product's variants keep stock — chosen per product (docs/VARIANTS.md). */
export type VariantStockMode = "separate" | "shared";

/** One option axis, e.g. { name: "Size", values: ["S", "M", "L"] }. */
export type VariantOption = { name: string; values: string[] };

/** A variant inside a SHARED-stock product: its option values, and optional overrides. A null
 * priceCents means "same price as the product". `key` is stable (survives renames/reorders). */
export type SharedVariant = {
  key: string;
  values: Record<string, string>;
  priceCents: number | null;
  sku: string | null;
  barcode: string | null;
  active: boolean;
};

/** Lives on a product that HAS variants (the main product of a group). */
export type ProductVariantConfig = {
  mode: VariantStockMode;
  /** The group's display name at checkout and on the website (e.g. "Cotton T-Shirt") — null = the
   * main product's own name. */
  title: string | null;
  options: VariantOption[];
  /** only for mode "shared" — "separate" variants are their own product rows */
  variants: SharedVariant[];
};

/** One product of a SEPARATE-stock variant group (the main product included), as the variants
 * editor shows it. */
export type VariantGroupMember = {
  productId: string;
  name: string;
  sku: string;
  barcode: string | null;
  sellingPriceCents: number;
  status: ProductStatus;
  totalStock: number;
  values: Record<string, string>;
  isMain: boolean;
};

/** Everything the variants editor needs for one product — resolved to the group's MAIN product even
 * when opened from a separate-stock member. mode null = no variants yet. */
export type VariantGroupView = {
  mainProductId: string;
  mainName: string;
  mainSku: string;
  mainBarcode: string | null;
  mainPriceCents: number;
  mainTotalStock: number;
  mode: VariantStockMode | null;
  title: string | null;
  options: VariantOption[];
  /** mode "separate": every product in the group, main first */
  members: VariantGroupMember[];
  /** mode "shared": the variants inside the one product */
  variants: SharedVariant[];
};

/** One hosted product photo — the resized WebP plus its thumbnail (see ECOMMERCE-ARCHITECTURE.md
 * §8). Uploaded via the device-authed /shop-admin/upload endpoint, which returns exactly this
 * shape; only the URLs are ever stored/synced, never the image bytes. */
export type OnlineImageRef = { url: string; thumbUrl: string };

/** One block of the rich product-detail content (rendered + crawlable on the storefront). */
export type OnlineContentBlock = {
  type: "paragraph" | "specs" | "notes";
  heading?: string | undefined;
  body?: string | undefined;
  items?: string[] | undefined;
};

export type ProductOnlineContent = {
  /** Short bullet list shown near the top, under the description. */
  quickSpecs: string[];
  /** Ordered rich content after the related-products grid (paragraphs / spec lists / notes). */
  blocks: OnlineContentBlock[];
};

export type Product = ProductInputFields & {
  id: ProductId;
  tenantId: string;
  status: ProductStatus;
  /** Online store — managed from the "Online Store" tab, not the product form. Synced to the cloud
   * like any other column. publishedOnline gates visibility; onlineDescription/onlinePriceCents are
   * null when the product falls back to its main description/selling price. */
  publishedOnline: boolean;
  onlineDescription: string | null;
  onlinePriceCents: number | null;
  onlineImageUrls: OnlineImageRef[];
  /** Extra category ids this product appears under on the website, on top of its single
   * `categoryId`. Managed from the "Online Store" tab. */
  onlineCategoryIds: string[];
  /** Rich product-detail content (quick specs + ordered blocks) — managed from the "Online Store" tab. */
  onlineContent: ProductOnlineContent;
  /** Online "was" price — shown struck through on the website when above the selling price. */
  onlineCompareAtPriceCents: number | null;
  /** VARIANTS (docs/VARIANTS.md). variantConfig is set on a product that HAS variants. A "separate"
   * variant row points at its main product via variantGroupId and carries its own option values. */
  variantGroupId: string | null;
  variantOptions: Record<string, string>;
  variantConfig: ProductVariantConfig | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  syncStatus: ProductSyncStatus;
  lastSyncedAt: string | null;
};

/** Product row enriched with catalog-list-only aggregates, computed via joins. */
export type ProductListItem = Product & {
  categoryName: string | null;
  categoryColor: string | null;
  totalStock: number;
};

/** A narrow, read-only stock summary for one product — deliberately not a per-storefront
 * breakdown, so any role that can see the product catalog can check "do we have this, is there
 * more at Main Store, and how much of that is still unallocated" without exposing other
 * storefronts' own stock levels. */
export type ProductStockSummary = {
  ownLocationName: string | null;
  ownLocationQuantity: number | null;
  mainStoreQuantity: number;
  mainStoreUnallocatedQuantity: number;
};
