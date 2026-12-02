import type { MpesaVerifications, MpesaVerificationSummary } from "./mpesa";
import type { DeliveryInput, ServiceChargeTaxType } from "@shared/schemas/charges";
import type { NotesSection } from "@shared/lib/document-sections";
import type { ProductTaxType } from "@shared/types/product";

export type SaleId = string;
export type SaleItemId = string;

export const SALE_STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" }
] as const;

export type SaleStatus = (typeof SALE_STATUS_OPTIONS)[number]["value"];

export type SaleSyncStatus = "pending" | "synced" | "syncing" | "error";

export const TRANSACTION_TYPE_OPTIONS = [
  { value: "retail_sale", label: "Retail Sale" },
  { value: "wholesale_sale", label: "Wholesale Sale" },
  { value: "invoice", label: "Invoice" },
  { value: "return", label: "Return" },
  { value: "exchange", label: "Exchange" }
] as const;

export type TransactionType = (typeof TRANSACTION_TYPE_OPTIONS)[number]["value"];

/** Where an invoice line's stock comes from — see SaleItem["stockSource"]. */
export const INVOICE_STOCK_SOURCE_OPTIONS = [
  { value: "storefront", label: "Storefront" },
  { value: "main_store", label: "Main Store" }
] as const;

export type InvoiceStockSource = (typeof INVOICE_STOCK_SOURCE_OPTIONS)[number]["value"];

export const PAYMENT_STATUS_OPTIONS = [
  { value: "unpaid", label: "Unpaid" },
  { value: "partially_paid", label: "Partially Paid" },
  { value: "paid", label: "Paid" },
  { value: "overdue", label: "Overdue" },
  { value: "cancelled", label: "Cancelled" }
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUS_OPTIONS)[number]["value"];

/** One entry in a sale's payment history — invoices can accumulate several of these over time. */
export type SalePayment = {
  id: string;
  paymentMethodId: string;
  paymentMethodName: string;
  amountCents: number;
  reference: string | null;
  receivedBy: string;
  receivedByName: string;
  receivedAt: string;
  notes: string | null;
};

/** A named custom fee (e.g. "Labour", "Installation") — unlimited per document, no separate document
 * of its own, just an extra line item on the receipt/invoice/quotation. */
export type SaleServiceCharge = {
  id: string;
  name: string;
  feeCents: number;
  /** Internal-only, never printed — used to compute the actual margin the charge earned. */
  costCents: number;
  /** Client request: see ServiceChargeTaxType's own doc comment (shared/schemas/charges.ts) — a
   * service charge defaults to "none" (no tax at all), unlike a product, which falls back to the
   * tenant's own Business Profile default. */
  taxType: ServiceChargeTaxType;
  /** Only meaningful when taxType is "vat". */
  taxInclusive: boolean | null;
  /** Frozen at creation, same "never recompute from a possibly-changed-since VAT rate" principle
   * SaleItem's own taxAmountCents already follows. Always 0 when taxType is "none". */
  taxAmountCents: number;
  /** The actual amount charged — equals feeCents for "none"/inclusive/exempted/zero-rated, or
   * feeCents + taxAmountCents for VAT-exclusive (tax added on top). Same grossCents-vs-taxable
   * distinction SaleItem's own lineTotalCents already draws. */
  lineTotalCents: number;
};

/** The one optional delivery a sale/invoice/quotation can carry — mirrors a standalone delivery note
 * document (see DeliveryNotePreview) that excludes all money figures. */
/** One line of goods on a delivery note: name, "Brand / Category", quantity — never a price. */
export type DeliveryGoodsLine = { name: string; detail: string | null; quantity: string };

/** A delivery note's Logistic Details: dates YYYY-MM-DD, time HH:MM. */
export type DeliveryLogistics = { mode?: string; vehicleNo?: string; driverName?: string; deliveryDate?: string; deliveryTime?: string; customerPhone?: string; customerPhone2?: string; contactPhone?: string; contactPhone2?: string };

export type DeliveryRiderDetails = { name: string; phone: string | null; company: string | null; vehicleDescription: string | null };

export type SaleDelivery = {
  id: string;
  deliveryNoteNumber: string;
  riderId: string | null;
  riderName: string | null;
  riderPhone: string | null;
  riderCompany: string | null;
  riderVehicleDescription: string | null;
  /** Riders going out with the main one, in full (custom profile feature "multipleRiders"). */
  otherRiderDetails: DeliveryRiderDetails[];
  /** The goods it carries (the invoice's / quotation's own lines), no prices. */
  goods: DeliveryGoodsLine[];
  /** The sale's / quotation's customer (the recipient may be someone else). */
  customerName: string | null;
  /** When the note was made (its own created_at). */
  createdAt: string;
  /** Logistic Details entered when an order was dispatched (custom profile feature "formDeliveryNote"). */
  logistics: DeliveryLogistics | null;
  recipientName: string;
  country: string | null;
  town: string | null;
  physicalAddress: string;
  notes: string | null;
  feeCents: number;
  /** Internal-only, never printed — used to tell whether delivery is actually profitable. */
  costCents: number;
  isDelivered: boolean;
  deliveredAt: string | null;
};

export type SaleItem = {
  /** The unit this line was sold in (kg, carton) and how many base units that is — only for how it
   * prints; quantity and unitPriceCents stay in the base unit. See shared/lib/product-units.ts. */
  unitCode: string | null;
  unitFactor: number | null;
  id: SaleItemId;
  saleId: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPriceCents: number;
  discountAmountCents: number;
  /** What tax category actually applied at sale time — a snapshot, since a product's own category
   * can change later but a historical sale must keep reporting whatever was true when it happened. */
  taxType: ProductTaxType;
  taxAmountCents: number;
  lineTotalCents: number;
  /** This line's product was bought from another shop on the spot rather than pulled from this
   * shop's own stock (a customer wanted something this shop doesn't carry) — see checkout-pricing's
   * own doc comment on why this skips the usual stock movement regardless of the product's own
   * track_stock setting. */
  isLocallySourced: boolean;
  /** What THIS shop paid the local supplier for it — null unless isLocallySourced. Never contributes
   * to the sale's own totals (the customer is charged unitPriceCents like any other line); purely a
   * cost figure for Reports' locally-sourced margin breakdown. */
  localCostCents: number | null;
  localSupplierId: string | null;
  localSupplierName: string | null;
  /** Client request: groups this line under a named section (e.g. "Lighting", "Sound") on the
   * invoice/quotation, each with its own printed subtotal — null (every line before this existed,
   * and every line that never opts in) means "no section", grouped as one implicit leading bucket
   * with no header. See groupItemsBySections (shared/lib/document-sections.ts) — sections are
   * derived at render time from this field, never stored pre-grouped. Retail Checkout sales never
   * set this (always null); only Invoices/Quotations expose the UI for it. */
  sectionLabel: string | null;
  /** Shared-stock variant sold on this line (docs/VARIANTS.md) — the variant's stable key and a
   * snapshot of its name ("Red / XL"). Both null for a plain line. productName already has the label
   * appended ("Travel Mug — Red"), so every receipt/document/report shows it without extra work. */
  variantKey: string | null;
  variantLabel: string | null;
  /** Invoices only: where THIS line's stock was deducted from — the selling storefront (default, every
   * receipt line and every pre-existing line) or the tenant's Main Store. Chosen per line, and only
   * when the admin's "Invoice stock from Main Store" toggle is on
   * (TenantContext["invoiceStockFromMainStore"]). */
  stockSource: InvoiceStockSource;
  createdAt: string;
};

/** A completed or pending sale, with its line items and the display names of everything it references. */
export type Sale = {
  /** M-Pesa code -> verification record. Null when verification wasn't in play for this sale. */
  mpesaVerifications: MpesaVerifications | null;
  id: SaleId;
  tenantId: string;
  receiptNumber: string | null;
  locationId: string;
  locationName: string;
  employeeId: string;
  employeeName: string;
  customerId: string | null;
  /** Already formatted for display — "Walk-in - Scott" when customerId is null but a walkInName was
   * given, the real customer's own name otherwise, or null for a plain unnamed walk-in (every
   * existing "customerName ?? 'Walk-in Customer'" fallback picks this up automatically). See
   * walkInName below for the raw, editable value. */
  customerName: string | null;
  /** The raw free-text label, unformatted — only ever set when customerId is null. Exists
   * specifically so Checkout can restore it into its own input field on resume (a "Walk-in - Scott"
   * formatted customerName would double the prefix if re-saved as-is). See
   * sale-repository.ts's SaleRow["walk_in_name"] for the full reasoning. */
  walkInName: string | null;
  /** The customer's own KRA PIN, if they have one on file — shown as "Your VAT No." on the invoice
   * PDF only (see printer-service.ts's buildInvoiceHtml); receipts/quotations don't show it. */
  customerKraPin: string | null;
  saleStatus: SaleStatus;
  transactionType: TransactionType;
  paymentStatus: PaymentStatus;
  subtotalCents: number;
  discountAmountCents: number;
  taxAmountCents: number;
  grandTotalCents: number;
  paymentMethodId: string | null;
  paymentMethodName: string | null;
  paymentReference: string | null;
  amountReceivedCents: number | null;
  changeGivenCents: number | null;
  notes: string | null;
  /** Whether the "Tax Breakdown" section prints/downloads/shares on this specific document — set at
   * creation (Checkout/Invoice/Quotation form), editable afterward from the document's own detail
   * view. Defaults to true. See printer-service.ts's buildTaxBreakdownHtml callers. */
  includeTaxBreakdown: boolean;
  /** Whether this document shows ANY shop identity (business name, logo, address, phone,
   * header/footer, KRA PIN) — same lifecycle as includeTaxBreakdown above, independent flag. When
   * false, every render falls back to a generic heading instead ("CASH RECEIPT"/"INVOICE") — see
   * printer-service.ts's suppressBusinessInfo and shared/lib/receipt.ts's buildReceiptViewModel. */
  includeBusinessInfo: boolean;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  amountPaidCents: number;
  balanceDueCents: number;
  /** Approved credit notes on an invoice (0 otherwise): Total − this − amountPaid = balanceDue. */
  creditedCents: number;
  invoiceNotes: string | null;
  /** Client request: any number of additional titled note blocks below the plain notes/invoiceNotes
   * above (e.g. "Installation Instructions") — see NotesSection's own doc comment
   * (shared/lib/document-sections.ts). Defaults to [] and is purely additive; the plain
   * notes/invoiceNotes field is unchanged and still the simple default case. */
  notesSections: NotesSection[];
  payments: SalePayment[];
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  syncStatus: SaleSyncStatus;
  lastSyncedAt: string | null;
  items: SaleItem[];
  serviceCharges: SaleServiceCharge[];
  /** A REAL, numbered delivery note — only ever set once a sale has actually completed. */
  delivery: SaleDelivery | null;
  /** Delivery info entered while this sale was only HELD, before any number was allocated — see
   * suspendSale in sale-service.ts. Only ever set while saleStatus is "pending"; a completed sale
   * has this null and its real delivery (if any) in `delivery` instead. Exists purely so the
   * Checkout screen can restore the rider/recipient/address fields when resuming a held cart. */
  deliveryDraft: DeliveryInput | null;
};

/** Lightweight row for the "Resume Sale" picker — no line items, just enough to identify the held sale. */
export type PendingSaleListItem = {
  id: string;
  customerId: string | null;
  customerName: string | null;
  walkInName: string | null;
  itemCount: number;
  grandTotalCents: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Lightweight row for the Receipts list — no line items, just enough to identify and act on the sale. */
export type SaleListItem = {
  id: string;
  receiptNumber: string | null;
  customerName: string | null;
  employeeName: string;
  locationName: string;
  paymentMethodName: string | null;
  itemCount: number;
  grandTotalCents: number;
  saleStatus: SaleStatus;
  completedAt: string | null;
  createdAt: string;
  hasDeliveryNote: boolean;
  /** null when there's no delivery attached at all; otherwise whether it's been marked delivered. */
  deliveryIsDelivered: boolean | null;
  locationId: string;
  /** Receipts list indicator — null shows nothing. */
  mpesaVerification: MpesaVerificationSummary;
};
