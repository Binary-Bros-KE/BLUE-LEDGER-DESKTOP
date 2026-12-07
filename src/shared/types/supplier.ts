export type SupplierId = string;

export const SUPPLIER_PAYMENT_OPTION_OPTIONS = [
  { value: "cash", label: "Cash" },
  { value: "mpesa", label: "M-Pesa" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "other", label: "Other" }
] as const;

export type SupplierPaymentOption = (typeof SUPPLIER_PAYMENT_OPTION_OPTIONS)[number]["value"];

export const SUPPLIER_STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" }
] as const;

export type SupplierStatus = (typeof SUPPLIER_STATUS_OPTIONS)[number]["value"];

/** What a Local Credit Purchases role may see, and the split in "what we owe". */
export const SUPPLIER_TYPE_OPTIONS = [
  { value: "local", label: "Local" },
  { value: "international", label: "International" }
] as const;

export type SupplierType = (typeof SUPPLIER_TYPE_OPTIONS)[number]["value"];

export function supplierTypeLabel(type: SupplierType): string {
  return type === "international" ? "International" : "Local";
}

export type SupplierSyncStatus = "pending" | "synced" | "syncing" | "error";

export type SupplierInputFields = {
  businessName: string;
  contactPerson: string | null;
  phone1: string;
  phone2: string | null;
  email: string | null;
  kraPin: string | null;
  website: string | null;
  country: string | null;
  county: string | null;
  town: string | null;
  physicalAddress: string | null;
  supplierType: SupplierType;
  paymentOption: SupplierPaymentOption;
  mpesaName: string | null;
  mpesaNumber: string | null;
  mpesaAlternativeNumber: string | null;
  bankName: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  creditLimitCents: number | null;
  notes: string | null;
};

/** The master list of businesses products are purchased from — never deleted, only deactivated, since
 * future Purchases and inventory records will reference a supplier by id. */
export type Supplier = SupplierInputFields & {
  id: SupplierId;
  /** "USD": purchases, payments and statements show dollars next to shillings (shared/lib/currency.ts). */
  currency: SupplierCurrency;
  /** A USD supplier's balance in dollars: every purchase and payment at its own rate (listSuppliers /
   * getSupplier only). */
  balanceUsd?: number | null;
  tenantId: string;
  /** Auto-generated at creation (e.g. SUP-000001) and never editable afterward. */
  supplierCode: string;
  status: SupplierStatus;
  /** What's currently owed to this supplier — a running total kept correct incrementally by
   * supplier-balance-service.ts, NEVER recomputed by summing Purchases live (see that file's own doc
   * comment for why: the exact same "sum the whole history on every read" mistake this business's own
   * stock reads had, before that got fixed). Deliberately a purely LOCAL cache column, not itself
   * synced — see sync-engine.ts's PAYLOAD_BUILDERS.suppliers, which omits it the same way it already
   * omits Customer.currentBalanceCents, for the same reason (a plain synced counter that two devices
   * can each independently increment/decrement risks a lost update on conflict). The real, synced
   * source of truth is the supplier_balance_entries ledger this is derived from. */
  balanceCents: number;
  createdAt: string;
  updatedAt: string;
  syncStatus: SupplierSyncStatus;
  lastSyncedAt: string | null;
};

/** A balance-free view of the supplier list — just enough to pick a supplier by name/phone in the
 * "local/outsourced-source" picker embedded in Checkout/Invoices/Quotations (see
 * SupplierPicker.tsx). Deliberately excludes balanceCents and every other field gated behind the
 * full "suppliers" module, so a role that can't see the Suppliers tab (and its balances) can still
 * pick a supplier here without that data ever reaching the renderer. See
 * supplier-service.ts's listSupplierPickerOptions. */
export type SupplierPickerOption = {
  id: SupplierId;
  currency?: SupplierCurrency;
  businessName: string;
  phone1: string;
  status: SupplierStatus;
  supplierType: SupplierType;
};import type { SupplierCurrency } from "@shared/lib/currency";

