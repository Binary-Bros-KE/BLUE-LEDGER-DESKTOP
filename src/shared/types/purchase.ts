import type { PurchaseCreditNote } from "@shared/lib/purchase-credit";
import type { SupplierCurrency } from "@shared/lib/currency";
import type { SupplierType } from "@shared/types/supplier";
import type { ProductTaxType } from "./product";

export type PurchaseId = string;
export type PurchaseItemId = string;

export const PURCHASE_STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "ordered", label: "Ordered" },
  { value: "partially_received", label: "Partially Received" },
  { value: "received", label: "Received" },
  { value: "cancelled", label: "Cancelled" }
] as const;

export type PurchaseStatus = (typeof PURCHASE_STATUS_OPTIONS)[number]["value"];

export const PURCHASE_TAX_TYPE_OPTIONS = [
  { value: "vat", label: "VAT" },
  { value: "no_vat", label: "No VAT" },
  { value: "zero_rated", label: "Zero Rated" }
] as const;

export type PurchaseTaxType = (typeof PURCHASE_TAX_TYPE_OPTIONS)[number]["value"];

export const PURCHASE_PAYMENT_STATUS_OPTIONS = [
  { value: "unpaid", label: "Unpaid" },
  { value: "partially_paid", label: "Partially Paid" },
  { value: "paid", label: "Paid" }
] as const;

export type PurchasePaymentStatus = (typeof PURCHASE_PAYMENT_STATUS_OPTIONS)[number]["value"];

export type PurchaseSyncStatus = "pending" | "synced" | "syncing" | "error";

/** One entry in a purchase's payment history — a PO can be paid off across several supplier payments. */
export type PurchasePayment = {
  id: string;
  paymentMethodId: string;
  paymentMethodName: string;
  amountCents: number;
  /** Base units per 1 USD (USD suppliers): the purchase's own rate, so its dollars clear exactly. */
  exchangeRate?: number | null;
  reference: string | null;
  paidBy: string;
  paidByName: string;
  paidAt: string;
  notes: string | null;
};

/** One product line within a single receiving action (see PurchaseReceivingEvent) — a purchase can
 * be received across several separate sessions (e.g. 10 of 15 units today, the remaining 5 next
 * week), and each session freezes its own before/after independently: a later partial receive never
 * retroactively changes what an earlier one's own numbers showed, even if the store has sold some of
 * that stock in between. */
export type PurchaseReceivingEventItem = {
  purchaseItemId: string;
  productId: string;
  productName: string;
  sku: string;
  receivingQuantity: number;
  previousQuantity: number;
  newQuantity: number;
};

/** One "Receive Goods"/"Receive All" click — a purchase can have several of these over time as
 * partial deliveries arrive. Frozen at the moment it happened, same discipline as PurchasePayment. */
export type PurchaseReceivingEvent = {
  id: string;
  receivedBy: string;
  receivedByName: string;
  receivedAt: string;
  items: PurchaseReceivingEventItem[];
};

export type PurchaseItem = {
  id: PurchaseItemId;
  purchaseId: string;
  productId: string;
  productName: string;
  sku: string;
  orderedQuantity: number;
  receivedQuantity: number;
  remainingQuantity: number;
  unitCostCents: number;
  /** The product's NEW selling price as of this order — null on historical lines recorded before
   * this existed, or when the user left it unchanged. Saving the purchase as "ordered" pushes this
   * (plus unitCostCents as the new buying/minimum price) onto the product itself — see
   * purchase-service.ts's syncProductPricingFromOrder. */
  sellingPriceCents: number | null;
  discountAmountCents: number;
  /** Per-line, defaulting from the product's own category when added to the cart but editable —
   * unlike the deprecated header-level Purchase.taxType below, a real supplier invoice routinely
   * mixes zero-rated and taxable lines in one order. */
  taxType: ProductTaxType;
  taxAmountCents: number;
  lineTotalCents: number;
  createdAt: string;
  updatedAt: string;
};

/** A purchase order recording inventory entering the business. Stock only enters inventory once
 * goods are explicitly received — creating or ordering a purchase never touches stock by itself. */
export type Purchase = {
  /** Only populated by getPurchaseDetail (purchase-service.ts) — the requisition this came from. */
  origin?: PurchaseOrigin | null;
  /** "USD": shown with dollars next to shillings at exchangeRate (shared/lib/currency.ts). */
  supplierCurrency: SupplierCurrency;
  /** Base units per 1 USD this purchase was recorded at (USD suppliers), else null. */
  exchangeRate: number | null;
  id: PurchaseId;
  tenantId: string;
  purchaseNumber: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNumber: string | null;
  locationId: string;
  locationName: string;
  status: PurchaseStatus;
  /** Legacy whole-order tag — kept only for historical POs created before tax became a per-line
   * (item.taxType) attribute; never written by the create/update form anymore. Derive a real
   * category breakdown from `items` instead of reading this for anything new. */
  taxType: PurchaseTaxType;
  subtotalCents: number;
  discountAmountCents: number;
  taxAmountCents: number;
  /** Freight/delivery cost to bring the order in — added on top of the goods cost, never per-line
   * (it's a whole-order cost, not attributable to one product), and deliberately excluded from each
   * item's own unitCostCents/COGS. Part of "capital" (see report-service.ts's
   * getSalesFinancialOverview) — informational in the "Total Capital Invested" report figure, never
   * deducted from profit.
   *
   * UI label is "Shipping Fee" as of the fee/cost split, but the field itself is deliberately never
   * renamed — it's synced, and reusing its exact name for a different meaning mid-rollout (an older
   * device still pushing the old semantics under the same key while a newer device interprets it
   * differently) is the exact class of bug that's bitten this codebase before. Owed to the supplier,
   * payable once anything's been received — see computePurchasePayableCents (shared/lib/purchase.ts).
   * See shippingExpenseCents below for the separate, never-owed-to-anyone "Shipping Cost" concept. */
  shippingCostCents: number;
  /** The business's OWN out-of-pocket shipping cost (e.g. paying a courier directly) — labeled
   * "Shipping Cost" in the UI. Never added to grandTotalCents, never owed to the supplier; booked as
   * an Expense instead (see purchase-service.ts's createShippingCostExpenseIfNeeded, expense-
   * service.ts). Mirrors DeliveryInput's own feeCents/costCents split on the sales side exactly. */
  shippingExpenseCents: number;
  grandTotalCents: number;
  /** Client request: how much of grandTotalCents has actually arrived, in currency terms — the
   * supplier balance and payment recording are based on THIS plus the shipping fee (see
   * computePurchasePayableCents), not grandTotalCents. Maintained incrementally by
   * receivePurchaseGoods; never includes shippingCostCents (built purely from each item's own
   * lineTotalCents). See supplier-balance-service.ts's own doc comment. */
  receivedValueCents: number;
  /** Optional shipment tracking (mainly for overseas/China suppliers) — see computeShipmentStage
   * (shared/lib/purchase.ts) for how these drive the progress indicator. All null until set. */
  shipmentCourierName: string | null;
  shipmentTrackingNumber: string | null;
  shipmentDepartedAt: string | null;
  shipmentEta: string | null;
  paymentMethodId: string | null;
  paymentMethodName: string | null;
  paymentReference: string | null;
  paymentStatus: PurchasePaymentStatus;
  amountPaidCents: number;
  payments: PurchasePayment[];
  receivingEvents: PurchaseReceivingEvent[];
  /** Products (or part of them) taken off this purchase after the fact (shared/lib/purchase-credit.ts). */
  creditNotes: PurchaseCreditNote[];
  notes: string | null;
  attachmentPath: string | null;
  orderedAt: string | null;
  receivedAt: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  syncStatus: PurchaseSyncStatus;
  lastSyncedAt: string | null;
  items: PurchaseItem[];
};

/** The purchase requisition a purchase was approved from — the merged Purchases screen shows the
 * two as one document moving through its stages (Requested → Approved → Ordered → Received). */
export type PurchaseOrigin = {
  requisitionId: string;
  requisitionNumber: string;
  requestedByName: string;
  requestedAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
};

/** Lightweight row for the Purchases table — no line items, just enough to list and filter. */
export type PurchaseListItem = {
  id: PurchaseId;
  supplierCurrency: SupplierCurrency;
  exchangeRate: number | null;
  purchaseNumber: string;
  supplierId: string;
  supplierName: string;
  supplierType: SupplierType;
  supplierInvoiceNumber: string | null;
  locationId: string;
  locationName: string;
  status: PurchaseStatus;
  taxType: PurchaseTaxType;
  grandTotalCents: number;
  receivedValueCents: number;
  /** Needed here (not just on the full Purchase) so list/statement consumers can derive
   * computePurchasePayableCents without a second lookup — see supplier-statement-service.ts. */
  shippingCostCents: number;
  paymentStatus: PurchasePaymentStatus;
  amountPaidCents: number;
  orderedAt: string | null;
  receivedAt: string | null;
  createdAt: string;
  shipmentDepartedAt: string | null;
  shipmentEta: string | null;
  /** Set when this purchase came from a requisition ("from REQ-…"); null for a direct purchase. */
  requisitionNumber: string | null;
};

export type PurchaseSummary = {
  totalPurchases: number;
  draftCount: number;
  orderedCount: number;
  partiallyReceivedCount: number;
  receivedCount: number;
  outstandingSupplierPaymentsCents: number;
};
