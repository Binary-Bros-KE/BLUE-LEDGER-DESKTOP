import type { PurchasePaymentStatus } from "./purchase";
import type { StatementFilters, StatementPaymentEntry } from "./statement";

export type StatementPurchaseLine = {
  id: string;
  purchaseNumber: string;
  orderedAt: string | null;
  grandTotalCents: number;
  amountPaidCents: number;
  balanceDueCents: number;
  paymentStatus: PurchasePaymentStatus;
  /** Base units per 1 USD this purchase was recorded at (USD suppliers), else null. */
  exchangeRate: number | null;
  /** Newest first — every payment we've actually recorded against this purchase. Client request. */
  payments: StatementPaymentEntry[];
};

/** A supplier's "Statement of Account" — every purchase order we haven't fully paid off yet, across
 * every storefront, with running totals. Mirrors CustomerStatementViewModel exactly (same "purely
 * computed from existing rows, no table of its own" reasoning — see
 * purchase-repository.ts's findOutstandingPurchaseRowsForSupplier), just for what WE owe a supplier
 * instead of what a customer owes US. DESKTOP-only (view/Print/PDF) — unlike Customer Statement,
 * deliberately has no Share/public-link capability, since this is an internal AP document, not
 * something routinely sent to the supplier over WhatsApp. */
export type SupplierStatementViewModel = {
  businessName: string;
  physicalAddress: string | null;
  primaryPhone: string | null;
  currency: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string;
  supplierEmail: string | null;
  /** Null when the supplier has no credit limit set on file — the statement simply omits the block. */
  creditLimitCents: number | null;
  generatedAt: string;
  /** What was actually requested — see StatementFilters' own doc comment (shared/types/statement.ts). */
  filters: StatementFilters;
  purchases: StatementPurchaseLine[];
  totalOrderedCents: number;
  totalPaidCents: number;
  totalOutstandingCents: number;
  /** "USD": every amount also shows in dollars, each purchase at its own rate (shared/lib/currency.ts). */
  supplierCurrency: "KES" | "USD";
  /** The three totals in dollars (USD suppliers), each purchase at its own rate; null otherwise. */
  totalsUsd: { ordered: number; paid: number; outstanding: number } | null;
};
