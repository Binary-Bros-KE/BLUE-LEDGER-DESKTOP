import { parsePurchaseCreditNotes } from "@shared/lib/purchase-credit";
import { getDatabase } from "@main/database/connection";
import { computePurchasePaymentStatus } from "@shared/lib/purchase";
import type {
  Purchase,
  PurchaseItem,
  PurchaseListItem,
  PurchasePayment,
  PurchasePaymentStatus,
  PurchaseReceivingEvent,
  PurchaseStatus,
  PurchaseSummary,
  PurchaseSyncStatus,
  PurchaseTaxType
} from "@shared/types/purchase";

export type PurchaseRow = {
  id: string;
  tenant_id: string;
  purchase_number: string;
  supplier_id: string;
  supplier_invoice_number: string | null;
  location_id: string;
  status: string;
  tax_type: string;
  subtotal_cents: number;
  discount_amount_cents: number;
  tax_amount_cents: number;
  shipping_cost_cents: number;
  // The business's own out-of-pocket shipping cost ("Shipping Cost" in the UI) — see
  // Purchase.shippingExpenseCents' own doc comment (shared/types/purchase.ts).
  shipping_expense_cents: number;
  grand_total_cents: number;
  // Base units per 1 USD for a USD supplier's purchase (shared/lib/currency.ts), else null.
  exchange_rate: number | null;
  // Client request: how much of grand_total_cents has actually arrived, in currency terms —
  // maintained incrementally by receivePurchaseGoods, never includes shipping (built purely from
  // purchase_items.line_total_cents). This, not grand_total_cents, is what the supplier balance and
  // payment recording are now based on — see supplier-balance-service.ts's own doc comment.
  received_value_cents: number;
  shipment_courier_name: string | null;
  shipment_tracking_number: string | null;
  shipment_departed_at: string | null;
  shipment_eta: string | null;
  payment_method_id: string | null;
  payment_reference: string | null;
  payment_status: string;
  amount_paid_cents: number;
  payments: string;
  receiving_events: string;
  /** Migration 133: JSON PurchaseCreditNote[] (shared/lib/purchase-credit.ts). */
  credit_notes?: string;
  notes: string | null;
  attachment_path: string | null;
  ordered_at: string | null;
  received_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  sync_status: string;
  last_synced_at: string | null;
  synced_updated_at: string | null;
};

export type PurchaseDetailRow = PurchaseRow & {
  supplier_name: string;
  supplier_currency: string;
  location_name: string;
  payment_method_name: string | null;
  created_by_name: string | null;
};

export type PurchaseListRow = {
  id: string;
  purchase_number: string;
  supplier_id: string;
  supplier_name: string;
  supplier_invoice_number: string | null;
  location_id: string;
  location_name: string;
  status: string;
  tax_type: string;
  grand_total_cents: number;
  received_value_cents: number;
  shipping_cost_cents: number;
  payment_status: string;
  amount_paid_cents: number;
  ordered_at: string | null;
  received_at: string | null;
  created_at: string;
  shipment_departed_at: string | null;
  shipment_eta: string | null;
  /** Only selected by findAllPurchaseListRows — other list queries leave it undefined (→ null). */
  requisition_number?: string | null;
  /** Same: other list queries leave it undefined (→ local). */
  supplier_type?: string;
  /** Same: other list queries leave them undefined (→ KES, no rate). */
  supplier_currency?: string;
  exchange_rate?: number | null;
};

export type PurchaseItemRow = {
  id: string;
  purchase_id: string;
  product_id: string;
  ordered_quantity: number;
  received_quantity: number;
  remaining_quantity: number;
  unit_cost_cents: number;
  selling_price_cents: number | null;
  discount_amount_cents: number;
  tax_type: string;
  tax_amount_cents: number;
  line_total_cents: number;
  created_at: string;
  updated_at: string;
};

export type PurchaseItemDetailRow = PurchaseItemRow & {
  product_name: string;
  sku: string;
};

/** Pass null for locationId to see every branch's purchases (e.g. a super-admin with no assigned branch). */
export function findAllPurchaseListRows(tenantId: string, locationId: string | null): PurchaseListRow[] {
  return getDatabase()
    .prepare(
      `
      SELECT
        p.id,
        p.purchase_number,
        p.supplier_id,
        s.business_name AS supplier_name,
        p.supplier_invoice_number,
        p.location_id,
        l.location_name AS location_name,
        p.status,
        p.tax_type,
        p.grand_total_cents,
        p.received_value_cents,
        p.shipping_cost_cents,
        p.payment_status,
        p.amount_paid_cents,
        p.ordered_at,
        p.received_at,
        p.created_at,
        p.shipment_departed_at,
        p.shipment_eta,
        s.supplier_type,
        s.currency AS supplier_currency,
        p.exchange_rate,
        (SELECT pr.requisition_number FROM purchase_requisitions pr WHERE pr.purchase_id = p.id LIMIT 1) AS requisition_number
      FROM purchases p
      JOIN suppliers s ON s.id = p.supplier_id
      JOIN locations l ON l.id = p.location_id
      WHERE p.tenant_id = ? AND (? IS NULL OR p.location_id = ?)
      ORDER BY p.created_at DESC
    `
    )
    .all(tenantId, locationId, locationId) as PurchaseListRow[];
}

/** Cancelled purchases created within [startIso, endIsoExclusive) — dated by created_at, matching how
 * every other Sales Report figure windows its period. Reports assume a cancelled purchase was never
 * paid (or the money was returned), so it's shown here as informational context, never added into any
 * revenue/expense total. */
export function findCancelledPurchaseRowsInRange(
  tenantId: string,
  locationId: string | null,
  startIso: string,
  endIsoExclusive: string
): PurchaseListRow[] {
  return getDatabase()
    .prepare(
      `
      SELECT
        p.id,
        p.purchase_number,
        p.supplier_id,
        s.business_name AS supplier_name,
        p.supplier_invoice_number,
        p.location_id,
        l.location_name AS location_name,
        p.status,
        p.tax_type,
        p.grand_total_cents,
        p.payment_status,
        p.amount_paid_cents,
        p.ordered_at,
        p.received_at,
        p.created_at
      FROM purchases p
      JOIN suppliers s ON s.id = p.supplier_id
      JOIN locations l ON l.id = p.location_id
      WHERE p.tenant_id = ? AND p.status = 'cancelled'
        AND (? IS NULL OR p.location_id = ?)
        AND p.created_at >= ? AND p.created_at < ?
      ORDER BY p.created_at DESC
    `
    )
    .all(tenantId, locationId, locationId, startIso, endIsoExclusive) as PurchaseListRow[];
}

/** Every purchase from this supplier matching the requested slice — the basis of a Supplier
 * Statement of Account. Client request: a Statement used to always mean "what's still owed for
 * received goods", with no way to see paid or historical purchases. `filters.status` picks the
 * slice:
 *   - "pending" (default, unchanged behavior) — "outstanding" means an actual received-value
 *     balance, not the payment_status label: an "ordered, nothing received" purchase has
 *     received_value_cents 0 and so can never appear, exactly what makes it drop off the statement
 *     on its own. Oldest first, matching how a real statement reads (actionable — pay the old ones
 *     first).
 *   - "paid" / "all" — a history view, so newest-first instead. "all" still excludes drafts (never
 *     actually placed with the supplier — nothing happened yet) but DOES include cancelled orders,
 *     since those are real history too, just tagged as such.
 * dateFromIso/dateToExclusiveIso bound COALESCE(ordered_at, created_at) — both full ISO instants,
 * same fallback findAllPurchaseListRows already uses when a purchase was never formally "ordered"
 * (still a draft). The caller converts a plain YYYY-MM-DD into the device-local-timezone-correct
 * instant bound and passes the upper bound EXCLUSIVE (start of the day after dateTo) — see
 * sale-repository.ts's identical findInvoiceRowsForCustomer for the full reasoning. Pass null for
 * either to skip that bound. See statementFiltersSchema (shared/schemas/statement.ts). Same row
 * shape as findAllPurchaseListRows (reuses mapPurchaseListRow) — just scoped to one supplier. */
/** Same shape as PurchaseListRow, plus the raw payments JSON — only findPurchaseRowsForSupplier
 * needs the per-payment history (client request: a statement's payment history, not just the
 * totals), and this function has exactly one caller (supplier-statement-service.ts), so it's safe
 * to widen just here rather than adding `payments` to the shared PurchaseListRow every other query
 * would then have to remember to select. */
export type PurchaseListRowWithPayments = PurchaseListRow & { payments: string };

export function findPurchaseRowsForSupplier(
  tenantId: string,
  supplierId: string,
  filters: { status: "pending" | "paid" | "all"; dateFromIso: string | null; dateToExclusiveIso: string | null }
): PurchaseListRowWithPayments[] {
  // "pending" — genuinely outstanding, using the same payable basis as computePurchasePayableCents
  // (shared/lib/purchase.ts): received value, plus the full shipping fee once anything's arrived.
  const payableExpr =
    "(CASE WHEN p.received_value_cents > 0 THEN p.received_value_cents + p.shipping_cost_cents ELSE p.received_value_cents END)";
  const statusClause =
    filters.status === "paid"
      ? "p.status NOT IN ('draft', 'cancelled') AND p.payment_status = 'paid'"
      : filters.status === "all"
        ? "p.status != 'draft'"
        : `p.status NOT IN ('draft', 'cancelled') AND ${payableExpr} > p.amount_paid_cents`;
  const orderClause =
    filters.status === "pending" ? "COALESCE(p.ordered_at, p.created_at) ASC" : "COALESCE(p.ordered_at, p.created_at) DESC";

  return getDatabase()
    .prepare(
      `
      SELECT
        p.id,
        p.purchase_number,
        p.supplier_id,
        s.business_name AS supplier_name,
        p.supplier_invoice_number,
        p.location_id,
        l.location_name AS location_name,
        p.status,
        p.tax_type,
        p.grand_total_cents,
        p.received_value_cents,
        p.shipping_cost_cents,
        p.payment_status,
        p.amount_paid_cents,
        p.ordered_at,
        p.received_at,
        p.created_at,
        p.shipment_departed_at,
        p.shipment_eta,
        p.exchange_rate,
        s.currency AS supplier_currency,
        p.payments
      FROM purchases p
      JOIN suppliers s ON s.id = p.supplier_id
      JOIN locations l ON l.id = p.location_id
      WHERE p.tenant_id = ? AND p.supplier_id = ?
        AND ${statusClause}
        AND (? IS NULL OR COALESCE(p.ordered_at, p.created_at) >= ?)
        AND (? IS NULL OR COALESCE(p.ordered_at, p.created_at) < ?)
      ORDER BY ${orderClause}
    `
    )
    .all(
      tenantId,
      supplierId,
      filters.dateFromIso,
      filters.dateFromIso,
      filters.dateToExclusiveIso,
      filters.dateToExclusiveIso
    ) as PurchaseListRowWithPayments[];
}

export function mapPurchaseListRow(row: PurchaseListRow): PurchaseListItem {
  return {
    id: row.id,
    purchaseNumber: row.purchase_number,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    supplierType: row.supplier_type === "international" ? "international" : "local",
    supplierInvoiceNumber: row.supplier_invoice_number,
    locationId: row.location_id,
    locationName: row.location_name,
    status: row.status as PurchaseStatus,
    taxType: row.tax_type as PurchaseTaxType,
    grandTotalCents: row.grand_total_cents,
    receivedValueCents: row.received_value_cents,
    shippingCostCents: row.shipping_cost_cents,
    paymentStatus: row.payment_status as PurchasePaymentStatus,
    amountPaidCents: row.amount_paid_cents,
    orderedAt: row.ordered_at,
    receivedAt: row.received_at,
    createdAt: row.created_at,
    shipmentDepartedAt: row.shipment_departed_at,
    shipmentEta: row.shipment_eta,
    requisitionNumber: row.requisition_number ?? null,
    supplierCurrency: row.supplier_currency === "USD" ? "USD" : "KES",
    exchangeRate: row.exchange_rate ?? null
  };
}

export type PurchaseSummaryRow = {
  total_purchases: number;
  draft_count: number;
  ordered_count: number;
  partially_received_count: number;
  received_count: number;
  outstanding_supplier_payments_cents: number;
};

/** supplierType null = every supplier type. */
export function findPurchaseSummaryRow(tenantId: string, locationId: string | null, supplierType: string | null): PurchaseSummaryRow {
  return getDatabase()
    .prepare(
      `
      SELECT
        COUNT(*) AS total_purchases,
        COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft_count,
        COALESCE(SUM(CASE WHEN status = 'ordered' THEN 1 ELSE 0 END), 0) AS ordered_count,
        COALESCE(SUM(CASE WHEN status = 'partially_received' THEN 1 ELSE 0 END), 0) AS partially_received_count,
        COALESCE(SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END), 0) AS received_count,
        -- Client request: "outstanding" is what's owed for received goods only (plus the shipping
        -- fee once anything's arrived — see computePurchasePayableCents), not the full order — an
        -- "ordered, nothing received" purchase naturally contributes 0 here now.
        COALESCE(SUM(CASE WHEN status != 'cancelled' THEN
          (CASE WHEN received_value_cents > 0 THEN received_value_cents + shipping_cost_cents ELSE received_value_cents END) - amount_paid_cents
          ELSE 0 END), 0) AS outstanding_supplier_payments_cents
      FROM purchases
      WHERE tenant_id = ? AND (? IS NULL OR location_id = ?)
        AND (? IS NULL OR supplier_id IN (SELECT id FROM suppliers WHERE supplier_type = ?))
    `
    )
    .get(tenantId, locationId, locationId, supplierType, supplierType) as PurchaseSummaryRow;
}

export function mapPurchaseSummaryRow(row: PurchaseSummaryRow): PurchaseSummary {
  return {
    totalPurchases: row.total_purchases,
    draftCount: row.draft_count,
    orderedCount: row.ordered_count,
    partiallyReceivedCount: row.partially_received_count,
    receivedCount: row.received_count,
    outstandingSupplierPaymentsCents: row.outstanding_supplier_payments_cents
  };
}

// Returns every matching number, not just the max — see document-number-service.ts's own comment.
export function findMaxPurchaseNumberRow(tenantId: string): string[] {
  return (
    getDatabase()
      .prepare("SELECT purchase_number FROM purchases WHERE tenant_id = ? AND purchase_number LIKE 'PO-%'")
      .all(tenantId) as Array<{ purchase_number: string }>
  ).map((row) => row.purchase_number);
}

export function findPurchaseRowById(id: string): PurchaseRow | undefined {
  return getDatabase().prepare("SELECT * FROM purchases WHERE id = ?").get(id) as PurchaseRow | undefined;
}

export function findPurchaseDetailRowById(id: string): PurchaseDetailRow | undefined {
  return getDatabase()
    .prepare(
      `
      SELECT
        p.*,
        s.business_name AS supplier_name,
        s.currency AS supplier_currency,
        l.location_name AS location_name,
        pm.name AS payment_method_name,
        (e.first_name || ' ' || e.last_name) AS created_by_name
      FROM purchases p
      JOIN suppliers s ON s.id = p.supplier_id
      JOIN locations l ON l.id = p.location_id
      LEFT JOIN payment_methods pm ON pm.id = p.payment_method_id
      LEFT JOIN employees e ON e.id = p.created_by
      WHERE p.id = ?
    `
    )
    .get(id) as PurchaseDetailRow | undefined;
}

export function findPurchaseBySupplierInvoiceRow(
  tenantId: string,
  supplierId: string,
  supplierInvoiceNumber: string,
  excludeId?: string
): PurchaseRow | undefined {
  const excludeClause = excludeId ? "AND id != ?" : "";
  const params = excludeId
    ? [tenantId, supplierId, supplierInvoiceNumber, excludeId]
    : [tenantId, supplierId, supplierInvoiceNumber];
  return getDatabase()
    .prepare(
      `SELECT * FROM purchases WHERE tenant_id = ? AND supplier_id = ? AND supplier_invoice_number = ? ${excludeClause}`
    )
    .get(...params) as PurchaseRow | undefined;
}

export function findPurchaseItemRowsForPurchase(purchaseId: string): PurchaseItemRow[] {
  return getDatabase()
    .prepare("SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY created_at ASC")
    .all(purchaseId) as PurchaseItemRow[];
}

export function findPurchaseItemDetailRowsForPurchase(purchaseId: string): PurchaseItemDetailRow[] {
  return getDatabase()
    .prepare(
      `
      SELECT pi.*, p.name AS product_name, p.sku AS sku
      FROM purchase_items pi
      JOIN products p ON p.id = pi.product_id
      WHERE pi.purchase_id = ?
      ORDER BY pi.created_at ASC
    `
    )
    .all(purchaseId) as PurchaseItemDetailRow[];
}

export function findPurchaseItemRowById(id: string): PurchaseItemRow | undefined {
  return getDatabase().prepare("SELECT * FROM purchase_items WHERE id = ?").get(id) as
    | PurchaseItemRow
    | undefined;
}

export function insertPurchaseRow(input: {
  id: string;
  tenantId: string;
  purchaseNumber: string;
  supplierId: string;
  supplierInvoiceNumber: string | null;
  locationId: string;
  status: PurchaseStatus;
  taxType: PurchaseTaxType;
  subtotalCents: number;
  discountAmountCents: number;
  taxAmountCents: number;
  shippingCostCents: number;
  shippingExpenseCents: number;
  grandTotalCents: number;
  notes: string | null;
  attachmentPath: string | null;
  orderedAt: string | null;
  createdBy: string | null;
  shipmentCourierName: string | null;
  shipmentTrackingNumber: string | null;
  shipmentDepartedAt: string | null;
  shipmentEta: string | null;
}): PurchaseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      INSERT INTO purchases (
        id, tenant_id, purchase_number, supplier_id, supplier_invoice_number, location_id, status,
        tax_type, subtotal_cents, discount_amount_cents, tax_amount_cents, shipping_cost_cents,
        shipping_expense_cents, grand_total_cents, notes, attachment_path, ordered_at, created_by,
        shipment_courier_name, shipment_tracking_number, shipment_departed_at, shipment_eta,
        created_at, updated_at, sync_status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `
    )
    .run(
      input.id,
      input.tenantId,
      input.purchaseNumber,
      input.supplierId,
      input.supplierInvoiceNumber,
      input.locationId,
      input.status,
      input.taxType,
      input.subtotalCents,
      input.discountAmountCents,
      input.taxAmountCents,
      input.shippingCostCents,
      input.shippingExpenseCents,
      input.grandTotalCents,
      input.notes,
      input.attachmentPath,
      input.orderedAt,
      input.createdBy,
      input.shipmentCourierName,
      input.shipmentTrackingNumber,
      input.shipmentDepartedAt,
      input.shipmentEta,
      now,
      now
    );

  const row = findPurchaseRowById(input.id);
  if (!row) {
    throw new Error("Failed to create purchase record");
  }
  return row;
}

export function updatePurchaseRow(
  id: string,
  input: {
    supplierId: string;
    supplierInvoiceNumber: string | null;
    locationId: string;
    taxType: PurchaseTaxType;
    subtotalCents: number;
    discountAmountCents: number;
    taxAmountCents: number;
    shippingCostCents: number;
    shippingExpenseCents: number;
    grandTotalCents: number;
    notes: string | null;
    attachmentPath: string | null;
    shipmentCourierName: string | null;
    shipmentTrackingNumber: string | null;
    shipmentDepartedAt: string | null;
    shipmentEta: string | null;
  }
): PurchaseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      UPDATE purchases SET
        supplier_id = ?,
        supplier_invoice_number = ?,
        location_id = ?,
        tax_type = ?,
        subtotal_cents = ?,
        discount_amount_cents = ?,
        tax_amount_cents = ?,
        shipping_cost_cents = ?,
        shipping_expense_cents = ?,
        grand_total_cents = ?,
        notes = ?,
        attachment_path = ?,
        shipment_courier_name = ?,
        shipment_tracking_number = ?,
        shipment_departed_at = ?,
        shipment_eta = ?,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ?
    `
    )
    .run(
      input.supplierId,
      input.supplierInvoiceNumber,
      input.locationId,
      input.taxType,
      input.subtotalCents,
      input.discountAmountCents,
      input.taxAmountCents,
      input.shippingCostCents,
      input.shippingExpenseCents,
      input.grandTotalCents,
      input.notes,
      input.attachmentPath,
      input.shipmentCourierName,
      input.shipmentTrackingNumber,
      input.shipmentDepartedAt,
      input.shipmentEta,
      now,
      id
    );

  const row = findPurchaseRowById(id);
  if (!row) {
    throw new Error("Purchase not found after update");
  }
  return row;
}

export function insertPurchaseItemRow(input: {
  id: string;
  purchaseId: string;
  productId: string;
  orderedQuantity: number;
  unitCostCents: number;
  sellingPriceCents: number | null;
  discountAmountCents: number;
  taxType: string;
  taxAmountCents: number;
  lineTotalCents: number;
}): PurchaseItemRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      INSERT INTO purchase_items (
        id, purchase_id, product_id, ordered_quantity, received_quantity, unit_cost_cents,
        selling_price_cents, discount_amount_cents, tax_type, tax_amount_cents, line_total_cents,
        created_at, updated_at
      )
      VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
    .run(
      input.id,
      input.purchaseId,
      input.productId,
      input.orderedQuantity,
      input.unitCostCents,
      input.sellingPriceCents,
      input.discountAmountCents,
      input.taxType,
      input.taxAmountCents,
      input.lineTotalCents,
      now,
      now
    );

  const row = findPurchaseItemRowById(input.id);
  if (!row) {
    throw new Error("Failed to create purchase item record");
  }
  return row;
}

export function deletePurchaseItemsForPurchaseRow(purchaseId: string): void {
  getDatabase().prepare("DELETE FROM purchase_items WHERE purchase_id = ?").run(purchaseId);
}

export function updatePurchaseItemReceivedQuantityRow(id: string, receivedQuantity: number): PurchaseItemRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare("UPDATE purchase_items SET received_quantity = ?, updated_at = ? WHERE id = ?")
    .run(receivedQuantity, now, id);

  const row = findPurchaseItemRowById(id);
  if (!row) {
    throw new Error("Purchase item not found after receiving update");
  }
  return row;
}

export function updatePurchaseStatusRow(
  id: string,
  status: PurchaseStatus,
  timestamps?: { orderedAt?: string; receivedAt?: string }
): PurchaseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      UPDATE purchases SET
        status = ?,
        ordered_at = COALESCE(?, ordered_at),
        received_at = COALESCE(?, received_at),
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ?
    `
    )
    .run(status, timestamps?.orderedAt ?? null, timestamps?.receivedAt ?? null, now, id);

  const row = findPurchaseRowById(id);
  if (!row) {
    throw new Error("Purchase not found after status update");
  }
  return row;
}

/** Client request: the supplier balance only grows as goods are received (see purchase-service.ts's
 * receivePurchaseGoods) — this is the ONE place received_value_cents ever changes, incremented by
 * exactly the receiving batch's own value (never recomputed from scratch, same "ledger-derived,
 * never summed live" discipline as adjustSupplierBalanceCents/upsertInventoryQuantity elsewhere).
 * Bundles the payment_status recompute into the same write since receiving more can retroactively
 * flip an already-"paid" purchase back to "partially_paid" (more is now owed than before). */
export function incrementPurchaseReceivedValueRow(
  id: string,
  deltaCents: number,
  paymentStatus: PurchasePaymentStatus
): PurchaseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      UPDATE purchases SET
        received_value_cents = received_value_cents + ?,
        payment_status = ?,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ?
    `
    )
    .run(deltaCents, paymentStatus, now, id);

  const row = findPurchaseRowById(id);
  if (!row) {
    throw new Error("Purchase not found after receiving-value update");
  }
  return row;
}

/** Appends a payment to the purchase's payment history and persists the recalculated totals — the
 * header payment_method_id/payment_reference columns mirror the most recent payment for quick display. */
export function appendPaymentToPurchaseRow(input: {
  id: string;
  payments: PurchasePayment[];
  amountPaidCents: number;
  paymentStatus: PurchasePaymentStatus;
  paymentMethodId: string;
  paymentReference: string | null;
}): PurchaseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      UPDATE purchases SET
        payments = ?,
        amount_paid_cents = ?,
        payment_status = ?,
        payment_method_id = ?,
        payment_reference = ?,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ?
    `
    )
    .run(
      JSON.stringify(input.payments),
      input.amountPaidCents,
      input.paymentStatus,
      input.paymentMethodId,
      input.paymentReference,
      now,
      input.id
    );

  const row = findPurchaseRowById(input.id);
  if (!row) {
    throw new Error("Purchase not found after recording payment");
  }
  return row;
}

/** Appends one receiving event (one "Receive Goods"/"Receive All" click) to the purchase's receiving
 * history — each event's before/after quantities are frozen at the moment it happened and are never
 * recomputed by a later partial receive. */
export function appendReceivingEventToPurchaseRow(input: {
  id: string;
  receivingEvents: PurchaseReceivingEvent[];
}): PurchaseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      UPDATE purchases SET
        receiving_events = ?,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ?
    `
    )
    .run(JSON.stringify(input.receivingEvents), now, input.id);

  const row = findPurchaseRowById(input.id);
  if (!row) {
    throw new Error("Purchase not found after recording receiving event");
  }
  return row;
}

/** A purchase credit note's own writes (purchase-service.ts creditPurchaseLine): the line shrinks or goes,
 * the totals and received value follow, and the note is appended. The caller holds the transaction. */
export function applyPurchaseCreditRow(input: {
  id: string;
  purchaseItemId: string;
  line: { orderedQuantity: number; receivedQuantity: number; discountAmountCents: number; taxAmountCents: number; lineTotalCents: number } | null;
  removed: { subtotalCents: number; discountAmountCents: number; taxAmountCents: number; lineTotalCents: number };
  receivedValueCents: number;
  paymentStatus: PurchasePaymentStatus;
  status: PurchaseStatus;
  receivedAt: string | null;
  creditNotes: unknown[];
}): void {
  const db = getDatabase();
  const now = new Date().toISOString();
  if (input.line) {
    db.prepare(
      `UPDATE purchase_items SET ordered_quantity = ?, received_quantity = ?, discount_amount_cents = ?, tax_amount_cents = ?,
         line_total_cents = ?, updated_at = ? WHERE id = ?`
    ).run(
      input.line.orderedQuantity,
      input.line.receivedQuantity,
      input.line.discountAmountCents,
      input.line.taxAmountCents,
      input.line.lineTotalCents,
      now,
      input.purchaseItemId
    );
  } else {
    db.prepare("DELETE FROM purchase_items WHERE id = ?").run(input.purchaseItemId);
  }
  db.prepare(
    `UPDATE purchases SET
       subtotal_cents = subtotal_cents - ?,
       discount_amount_cents = discount_amount_cents - ?,
       tax_amount_cents = tax_amount_cents - ?,
       grand_total_cents = grand_total_cents - ?,
       received_value_cents = ?,
       payment_status = ?,
       status = ?,
       received_at = COALESCE(?, received_at),
       credit_notes = ?,
       sync_status = 'pending',
       updated_at = ?
     WHERE id = ?`
  ).run(
    input.removed.subtotalCents,
    input.removed.discountAmountCents,
    input.removed.taxAmountCents,
    input.removed.lineTotalCents,
    input.receivedValueCents,
    input.paymentStatus,
    input.status,
    input.receivedAt,
    JSON.stringify(input.creditNotes),
    now,
    input.id
  );
}

export function deletePurchaseRow(id: string): void {
  getDatabase().prepare("DELETE FROM purchases WHERE id = ?").run(id);
}

export function mapPurchaseItemDetailRow(row: PurchaseItemDetailRow): PurchaseItem {
  return {
    id: row.id,
    purchaseId: row.purchase_id,
    productId: row.product_id,
    productName: row.product_name,
    sku: row.sku,
    orderedQuantity: row.ordered_quantity,
    receivedQuantity: row.received_quantity,
    remainingQuantity: row.remaining_quantity,
    unitCostCents: row.unit_cost_cents,
    sellingPriceCents: row.selling_price_cents,
    discountAmountCents: row.discount_amount_cents,
    taxType: row.tax_type as PurchaseItem["taxType"],
    taxAmountCents: row.tax_amount_cents,
    lineTotalCents: row.line_total_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/** Exported for supplier-statement-service.ts, which needs a purchase's own payment history
 * alongside its totals — same "the JSON column is the one source of truth, parse it defensively"
 * reasoning as sale-repository.ts's own parseSalePayments. */
export function parsePurchasePayments(raw: string): PurchasePayment[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PurchasePayment[]) : [];
  } catch {
    return [];
  }
}

function parsePurchaseReceivingEvents(raw: string): PurchaseReceivingEvent[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PurchaseReceivingEvent[]) : [];
  } catch {
    return [];
  }
}

export function mapPurchaseDetailRow(row: PurchaseDetailRow, items: PurchaseItem[]): Purchase {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    purchaseNumber: row.purchase_number,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    supplierCurrency: row.supplier_currency === "USD" ? "USD" : "KES",
    exchangeRate: row.exchange_rate ?? null,
    supplierInvoiceNumber: row.supplier_invoice_number,
    locationId: row.location_id,
    locationName: row.location_name,
    status: row.status as PurchaseStatus,
    taxType: row.tax_type as PurchaseTaxType,
    subtotalCents: row.subtotal_cents,
    discountAmountCents: row.discount_amount_cents,
    taxAmountCents: row.tax_amount_cents,
    shippingCostCents: row.shipping_cost_cents,
    shippingExpenseCents: row.shipping_expense_cents,
    grandTotalCents: row.grand_total_cents,
    receivedValueCents: row.received_value_cents,
    shipmentCourierName: row.shipment_courier_name,
    shipmentTrackingNumber: row.shipment_tracking_number,
    shipmentDepartedAt: row.shipment_departed_at,
    shipmentEta: row.shipment_eta,
    paymentMethodId: row.payment_method_id,
    paymentMethodName: row.payment_method_name,
    paymentReference: row.payment_reference,
    paymentStatus: computePurchasePaymentStatus({
      receivedValueCents: row.received_value_cents,
      shippingFeeCents: row.shipping_cost_cents,
      amountPaidCents: row.amount_paid_cents
    }),
    amountPaidCents: row.amount_paid_cents,
    payments: parsePurchasePayments(row.payments),
    receivingEvents: parsePurchaseReceivingEvents(row.receiving_events),
    creditNotes: parsePurchaseCreditNotes(row.credit_notes ?? "[]"),
    notes: row.notes,
    attachmentPath: row.attachment_path,
    orderedAt: row.ordered_at,
    receivedAt: row.received_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: row.sync_status as PurchaseSyncStatus,
    lastSyncedAt: row.last_synced_at,
    items
  };
}

/** The rate a USD supplier's purchase is recorded at — set right after the insert/update, same row. */
export function setPurchaseExchangeRateRow(id: string, rate: number | null): void {
  getDatabase().prepare("UPDATE purchases SET exchange_rate = ? WHERE id = ?").run(rate, id);
}
