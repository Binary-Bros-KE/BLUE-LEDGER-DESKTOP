import { z } from "zod";
import { optionalText } from "@shared/schemas/common";
import { TAX_TYPE_OPTIONS } from "@shared/types/product";

const productTaxTypeValues = TAX_TYPE_OPTIONS.map((option) => option.value) as [string, ...string[]];

const cents = z.coerce.number().int().min(0).max(100_000_000_000);
const unitPriceCents = z.coerce.number().min(0).max(100_000_000_000);

export const purchaseItemInputSchema = z.object({
  productId: z.string().trim().min(1),
  orderedQuantity: z.coerce.number().int().positive("Quantity must be greater than 0"),
  /** Per base unit, so possibly fractional — see shared/lib/product-units.ts. */
  unitCostCents: unitPriceCents,
  // Optional: when the purchase is saved as "ordered", provided lines push their new selling price
  // onto the product alongside unitCostCents — see purchase-service.ts's syncProductPricingFromOrder.
  sellingPriceCents: unitPriceCents.optional(),
  discountAmountCents: cents.optional().default(0),
  // Defaults to "vat" only as a last resort (e.g. a very old client build that never sends it) —
  // the UI always pre-fills this from the product's own category. Tax is computed server-side from
  // this + the line's own cost, never taken as a client-supplied amount (see purchase-service.ts).
  taxType: z.enum(productTaxTypeValues).default("vat")
});

export type PurchaseItemInput = z.infer<typeof purchaseItemInputSchema>;

export const purchaseCreateSchema = z.object({
  supplierId: z.string().trim().min(1, "Select a supplier"),
  supplierInvoiceNumber: optionalText(100),
  locationId: z.string().trim().min(1, "Select a destination location"),
  // Whole-order freight cost, not per-line — see Purchase.shippingCostCents' own doc comment
  // ("Shipping Fee" in the UI, owed to the supplier).
  shippingCostCents: cents.optional().default(0),
  // The business's own out-of-pocket shipping cost ("Shipping Cost" in the UI) — see
  // Purchase.shippingExpenseCents' own doc comment. Never added to the order total.
  shippingExpenseCents: cents.optional().default(0),
  notes: optionalText(1000),
  attachmentPath: optionalText(500),
  // Optional shipment tracking — see Purchase.shipmentCourierName's own doc comment.
  shipmentCourierName: optionalText(150),
  shipmentTrackingNumber: optionalText(100),
  shipmentDepartedAt: optionalText(40),
  shipmentEta: optionalText(40),
  items: z.array(purchaseItemInputSchema).min(1, "Add at least one product"),
  intent: z.enum(["draft", "ordered"]).optional().default("draft"),
  /** "Create & Receive": order it and receive every line in the same step. New purchases only. */
  receiveNow: z.boolean().optional().default(false),
  /** A USD supplier's rate for this purchase (shillings per dollar); omitted = the last known rate. */
  exchangeRate: z.coerce.number().positive("Enter a valid exchange rate").max(100_000).optional()
});

export type PurchaseCreateInput = z.infer<typeof purchaseCreateSchema>;

export const purchaseUpdateSchema = purchaseCreateSchema;
export type PurchaseUpdateInput = z.infer<typeof purchaseUpdateSchema>;

const receiveGoodsItemSchema = z.object({
  purchaseItemId: z.string().trim().min(1),
  receivingQuantity: z.coerce.number().int().positive("Enter a quantity greater than 0")
});

export const receiveGoodsSchema = z.object({
  items: z.array(receiveGoodsItemSchema).min(1, "Enter at least one quantity to receive")
});

export type ReceiveGoodsInput = z.infer<typeof receiveGoodsSchema>;

export const recordPurchasePaymentSchema = z.object({
  paymentMethodId: z.string().trim().min(1, "Select a payment method"),
  amountCents: z.coerce.number().int().positive("Amount must be greater than 0"),
  reference: optionalText(120),
  notes: optionalText(500)
});

export type RecordPurchasePaymentInput = z.infer<typeof recordPurchasePaymentSchema>;

export const markPurchasePaidSchema = z.object({
  paymentMethodId: z.string().trim().min(1, "Select a payment method"),
  reference: optionalText(120),
  notes: optionalText(500)
});

export type MarkPurchasePaidInput = z.infer<typeof markPurchasePaidSchema>;
