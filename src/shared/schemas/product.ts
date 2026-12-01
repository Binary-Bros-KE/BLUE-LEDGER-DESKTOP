import { z } from "zod";
import { optionalText } from "@shared/schemas/common";
import { TAX_TYPE_OPTIONS, UNIT_OF_MEASURE_OPTIONS } from "@shared/types/product";

const nullableId = z
  .string()
  .trim()
  .min(1)
  .nullable()
  .optional()
  .transform((value) => (value ? value : null));

const unitOfMeasureValues = UNIT_OF_MEASURE_OPTIONS.map((option) => option.value) as [string, ...string[]];
const taxTypeValues = TAX_TYPE_OPTIONS.map((option) => option.value) as [string, ...string[]];
// Nullable/optional on purpose — bulk-imported or legacy products may never have this set.
const nullableUnitOfMeasure = z
  .enum(unitOfMeasureValues)
  .nullable()
  .optional()
  .transform((value) => (value ? value : null));

// Not .int(): a product sold in several units keeps its price per base unit, which can be fractional
// (KES 175/kg = 17.5 cents per gram) — see shared/lib/product-units.ts.
const priceCents = z.coerce.number().min(0).max(100_000_000_000);
const nullablePriceCents = z.coerce
  .number()
  .min(0)
  .max(100_000_000_000)
  .nullable()
  .optional()
  .transform((value) => (value === undefined ? null : value));

export const productOpeningStockEntrySchema = z.object({
  locationId: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(0),
  // Only meaningful when locationId is the tenant's Main Store — passed straight through to
  // applyValidatedStockMovement's own allocationStorefrontId (see inventory-service.ts): a real
  // storefront id earmarks this quantity for that shop, null targets the "unallocated" bucket
  // precisely, and omitting the field entirely (every caller before Products import) falls back to
  // the older, less precise clamped-unallocated behavior — still correct, just not bucket-aware.
  allocationStorefrontId: z.string().trim().min(1).nullable().optional()
});

/** See shared/lib/product-units.ts — null = the product sells in one unit only. */
const unitConfigSchema = z
  .object({
    kind: z.enum(["measure", "pack"]),
    priceUnit: z.string().trim().min(1).max(30).nullable(),
    defaultSaleUnit: z.string().trim().min(1).max(30).nullable(),
    units: z
      .array(
        z.object({
          code: z.string().trim().min(1, "Give the unit a name").max(30),
          factor: z.coerce.number().int().min(2, "A unit must hold at least 2 of the base unit").max(10_000_000),
          priceCents: z.coerce.number().min(0).max(100_000_000_000).nullable()
        })
      )
      .min(1)
      .max(5)
  })
  .nullable()
  // Absent means "leave as is" on an update, so a save path that doesn't know about units can't wipe them.
  .optional();

const productFieldsSchema = z.object({
  // Ignored when saving: product-service.ts mints the SKU on create and keeps it on update.
  sku: z.string().trim().max(64).optional().default(""),
  barcode: optionalText(64),
  supplierSku: optionalText(64),
  name: z.string().trim().min(1, "Product name is required").max(200),
  shortName: optionalText(60),
  description: optionalText(1000),
  categoryId: nullableId,
  storefrontId: nullableId,
  unitOfMeasure: nullableUnitOfMeasure,
  unitConfig: unitConfigSchema,
  // Optional everywhere (bulk import, quick-create) — absent/blank = no brand.
  brand: optionalText(60),
  buyingPriceCents: priceCents,
  sellingPriceCents: priceCents,
  wholesalePriceCents: nullablePriceCents,
  wholesaleMinQuantity: z.coerce.number().int().min(0).max(1_000_000),
  minimumPriceCents: nullablePriceCents,
  taxRate: z.coerce.number().min(0).max(100),
  // Defaults to "vat" when absent (e.g. bulk import — see import-service.ts, no column maps to this
  // field yet, Phase 1) rather than being required, since most retail goods are standard-rated and
  // an admin can correct any that aren't after the fact.
  taxType: z.enum(taxTypeValues).default("vat"),
  // Null (the default when absent) means "inherit the tenant's Business Profile default" — see
  // ProductInputFields' own doc comment.
  pricesTaxInclusive: z
    .boolean()
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? null : value)),
  reorderLevel: z.coerce.number().int().min(0).max(1_000_000),
  trackStock: z.boolean(),
  allowNegativeStock: z.boolean(),
  /** Custom profile feature "rawMaterials". Absent leaves it as it is. */
  isRawMaterial: z.boolean().optional(),
  imagePath: optionalText(500)
});

/** A minimum price ABOVE the selling price is never sellable at all — checkout/invoices/quotations
 * all reject the sale outright the moment isPriceBelowMinimum (cart-pricing.ts) sees the normal
 * price under it, with no way to complete the transaction. Rejected here at the source instead of
 * letting a broken product ever get saved — equal is fine (selling exactly at the floor isn't
 * "below" it), only strictly above is blocked. */
/** Selling below cost turns every sale into a loss on the reports (a real client's negative margins
 * came from exactly this — a per-gram buying price typed ten times too high). */
function buyingNotAboveSelling(data: { buyingPriceCents: number; sellingPriceCents: number }): boolean {
  return data.buyingPriceCents <= data.sellingPriceCents;
}

const BUYING_PRICE_REFINEMENT_OPTS = {
  message: "Buying price can't be higher than the selling price — every sale would be a loss",
  path: ["buyingPriceCents"] as PropertyKey[]
};

function minimumPriceNotAboveSelling(data: { minimumPriceCents: number | null; sellingPriceCents: number }): boolean {
  return data.minimumPriceCents === null || data.minimumPriceCents <= data.sellingPriceCents;
}

const MINIMUM_PRICE_REFINEMENT_OPTS = {
  message: "Minimum price can't be higher than the selling price",
  path: ["minimumPriceCents"] as PropertyKey[]
};

export const productCreateSchema = productFieldsSchema
  .extend({
    openingStock: z.array(productOpeningStockEntrySchema).optional().default([]),
    // Set only by QuickCreateProductModal (the mini "New Product" form opened mid-purchase/
    // mid-invoice/mid-quotation/mid-Borrow-and-Lend/mid-Goods-Received) — see
    // assertProductStorefrontCreateAllowed's own doc comment in product-service.ts for exactly what
    // this bypasses and why a product created that way is deliberately for every storefront by
    // default, even for a branch-scoped caller who could never pick "All Storefronts" from the full
    // Products-tab form.
    isQuickCreate: z.boolean().optional().default(false)
  })
  .refine(minimumPriceNotAboveSelling, MINIMUM_PRICE_REFINEMENT_OPTS)
  .refine(buyingNotAboveSelling, BUYING_PRICE_REFINEMENT_OPTS);

export const productUpdateSchema = productFieldsSchema
  .refine(minimumPriceNotAboveSelling, MINIMUM_PRICE_REFINEMENT_OPTS)
  .refine(buyingNotAboveSelling, BUYING_PRICE_REFINEMENT_OPTS);

/** Backfill tool for a tenant onboarded before tax categories existed — every product bulk-set to
 * one category in a few clicks instead of one-by-one, or a re-import that would just create
 * duplicates (products have no unique code from that era, only names). */
export const bulkSetTaxTypeSchema = z.object({
  productIds: z.array(z.string().trim().min(1)).min(1, "Select at least one product"),
  taxType: z.enum(taxTypeValues)
});

export type BulkSetTaxTypeInput = z.infer<typeof bulkSetTaxTypeSchema>;

/** Apply Mark Point (main/services/mark-point-service.ts). */
export const markPointApplySchema = z
  .object({
    scope: z.enum(["all", "selected", "category"]),
    productIds: z.array(z.string().trim().min(1)).optional().default([]),
    categoryId: z.string().trim().min(1).nullable().optional().default(null),
    bothPrices: z.enum(["skip", "selling_from_buying", "buying_from_selling"])
  })
  .refine((value) => value.scope !== "selected" || value.productIds.length > 0, { message: "Select at least one product", path: ["productIds"] })
  .refine((value) => value.scope !== "category" || value.categoryId !== null, { message: "Choose a category", path: ["categoryId"] });

export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;
