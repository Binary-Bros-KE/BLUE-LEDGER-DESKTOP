import { z } from "zod";
import { assertCreditNeedsNoRefund, nextCreditNoteNumber, parsePurchaseCreditNotes, planPurchaseLineCredit, receivedValueAfterCredit, type PurchaseCreditNote } from "@shared/lib/purchase-credit";
import * as mainStoreAllocationRepository from "@main/database/repositories/main-store-allocation-repository";
import { rateForSupplier } from "@main/services/exchange-rate-cache";
import { getStrictMarkPoint, priceFactorOf } from "@main/services/mark-point-service";
import { sellingFromBuying } from "@shared/lib/mark-point";
import type { SupplierType } from "@shared/types/supplier";
import { canSeeInternationalSuppliers, isSupplierHidden } from "@main/services/supplier-service";
import { randomUUID } from "node:crypto";
import { runInTransaction } from "@main/database/connection";
import * as dropshipRepository from "@main/database/repositories/dropship-repository";
import * as inventoryRepository from "@main/database/repositories/inventory-repository";
import * as locationRepository from "@main/database/repositories/location-repository";
import * as paymentMethodRepository from "@main/database/repositories/payment-method-repository";
import * as productRepository from "@main/database/repositories/product-repository";
import * as purchaseRepository from "@main/database/repositories/purchase-repository";
import * as requisitionRepository from "@main/database/repositories/purchase-requisition-repository";
import type { PurchaseItemDetailRow, PurchaseRow } from "@main/database/repositories/purchase-repository";
import * as supplierRepository from "@main/database/repositories/supplier-repository";
import { getCurrentBranchScope, getCurrentEmployeeId, getSession, hasPermission, requirePermission } from "@main/services/auth-service";
import { generateDocumentNumber } from "@main/services/document-number-service";
import { createShippingCostExpenseIfNeeded, deleteShippingCostExpenseIfExists } from "@main/services/expense-service";
import { deleteManagedPurchaseAttachment } from "@main/services/image-service";
import { applyValidatedStockMovement } from "@main/services/inventory-service";
import { recordSupplierBalanceEntry } from "@main/services/supplier-balance-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import { computePurchasePayableCents, computePurchasePaymentStatus, computePurchaseReceivingStatus } from "@shared/lib/purchase";
import { isRepeatPayment } from "@shared/lib/repeat-payment";
import {
  markPurchasePaidSchema,
  purchaseCreateSchema,
  purchaseUpdateSchema,
  receiveGoodsSchema,
  recordPurchasePaymentSchema,
  type PurchaseCreateInput,
  type PurchaseItemInput,
  type PurchaseUpdateInput
} from "@shared/schemas/purchase";
import { computeLineTax, resolveProductTaxConfig } from "@shared/lib/tax-calculation";
import type { ProductTaxType } from "@shared/types/product";
import type {
  Purchase,
  PurchaseListItem,
  PurchasePayment,
  PurchaseReceivingEvent,
  PurchaseReceivingEventItem,
  PurchaseStatus,
  PurchaseSummary
} from "@shared/types/purchase";

/** No longer a client-supplied value (see purchaseCreateSchema) — Purchase.taxType is now a
 * legacy, unused-going-forward column, kept only so historical POs created before tax became
 * per-line still have SOMETHING on record. Every new purchase just writes this fixed placeholder. */
const LEGACY_PURCHASE_TAX_TYPE = "no_vat";

type PreparedPurchaseItem = {
  productId: string;
  orderedQuantity: number;
  unitCostCents: number;
  sellingPriceCents: number | null;
  discountAmountCents: number;
  taxType: ProductTaxType;
  taxAmountCents: number;
  lineTotalCents: number;
};

type PreparedPurchaseCart = {
  items: PreparedPurchaseItem[];
  subtotalCents: number;
  discountAmountCents: number;
  taxAmountCents: number;
  shippingCostCents: number;
  shippingExpenseCents: number;
  grandTotalCents: number;
};

function generatePurchaseNumber(tenantId: string): string {
  return generateDocumentNumber({
    tenantId,
    prefix: "PO",
    digits: 6,
    existingNumbers: purchaseRepository.findMaxPurchaseNumberRow(tenantId)
  });
}

/** Who may do what to purchases. "all" is the full Purchases module. "local" is Local Credit Purchases
 * (goods taken on credit, e.g. by a Cashier): only local suppliers, only their own storefront, and only
 * create and receive. They set the buying price but never the selling price. No drafts, editing,
 * cancelling or paying. */
function requirePurchaseAccess(action: "view" | "create" | "edit"): "all" | "local" {
  if (hasPermission("purchases", action)) return "all";
  requirePermission("local_credit_purchases", action);
  return "local";
}

/** International purchases read as not existing to a role that can't see international suppliers. */
function assertPurchaseVisible(purchaseId: string): void {
  const row = purchaseRepository.findPurchaseRowById(purchaseId);
  if (row && isSupplierHidden(row.supplier_id)) throw new Error("Purchase not found");
}

function canLocalRoleAccess(purchase: { supplierId: string; locationId: string; status: string }): boolean {
  const supplier = supplierRepository.findSupplierRowById(purchase.supplierId);
  const branch = getCurrentBranchScope();
  return supplier?.supplier_type === "local" && purchase.status !== "draft" && (!branch || purchase.locationId === branch);
}

/** Receiving: Purchases → Edit can receive anything. Otherwise whoever may record purchases
 * (Purchases → Create, or Local Credit Purchases → Create/Edit, e.g. a Cashier) receives them too —
 * otherwise they'd create orders nobody at their storefront could take in. Only into their own
 * storefront, never a draft; Local Credit Purchases also only from local suppliers. */
function assertCanReceive(purchase: { supplierId: string; locationId: string; status: string }): void {
  if (hasPermission("purchases", "edit")) return;
  const recordsPurchases = hasPermission("purchases", "create");
  const localCredit = hasPermission("local_credit_purchases", "create") || hasPermission("local_credit_purchases", "edit");
  if (!recordsPurchases && !localCredit) requirePermission("purchases", "edit");
  const branch = getCurrentBranchScope();
  if (purchase.status === "draft" || (branch && purchase.locationId !== branch)) throw new Error("Purchase not found");
  if (!recordsPurchases && !canLocalRoleAccess(purchase)) throw new Error("Purchase not found");
}

function assertSupplierExists(tenantId: string, supplierId: string): void {
  const row = supplierRepository.findSupplierRowById(supplierId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Supplier not found");
  }
}

function assertLocationBelongsToTenant(tenantId: string, locationId: string): void {
  const row = locationRepository.findLocationRowById(locationId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Destination location not found");
  }
}

function assertUniqueSupplierInvoiceNumber(
  tenantId: string,
  supplierId: string,
  supplierInvoiceNumber: string | null,
  excludeId?: string
): void {
  if (!supplierInvoiceNumber) return;
  const existing = purchaseRepository.findPurchaseBySupplierInvoiceRow(
    tenantId,
    supplierId,
    supplierInvoiceNumber,
    excludeId
  );
  if (existing) {
    throw new Error(`Supplier invoice number "${supplierInvoiceNumber}" is already recorded for this supplier`);
  }
}

function prepareCart(
  tenantId: string,
  items: PurchaseItemInput[],
  shippingCostCents: number,
  shippingExpenseCents: number
): PreparedPurchaseCart {
  const tenantTaxConfig = getCurrentTenant();

  const preparedItems: PreparedPurchaseItem[] = items.map((item) => {
    const product = productRepository.findProductRowById(item.productId);
    if (!product || product.tenant_id !== tenantId) {
      throw new Error("One of the selected products was not found");
    }

    // Supplier invoice cost follows the same product-level (falling back to tenant-wide) inclusive/
    // exclusive setting as retail prices (see tax-calculation.ts) — tax is extracted for reporting
    // when inclusive, added on top when exclusive. taxType comes from the line itself (defaults from
    // the product in the UI, but a real invoice can classify differently).
    const taxableCents = Math.round(item.orderedQuantity * item.unitCostCents) - item.discountAmountCents;
    const taxType = item.taxType as ProductTaxType;
    const productTaxConfig = resolveProductTaxConfig(
      { pricesTaxInclusive: product.prices_tax_inclusive === null ? null : Boolean(product.prices_tax_inclusive) },
      tenantTaxConfig
    );
    const { grossCents, taxCents } = computeLineTax(taxableCents, taxType, productTaxConfig);

    return {
      productId: product.id,
      orderedQuantity: item.orderedQuantity,
      unitCostCents: item.unitCostCents,
      sellingPriceCents: item.sellingPriceCents ?? null,
      discountAmountCents: item.discountAmountCents,
      taxType,
      taxAmountCents: taxCents,
      lineTotalCents: grossCents
    };
  });

  let subtotalCents = 0;
  let discountAmountCents = 0;
  let taxAmountCents = 0;
  for (const item of preparedItems) {
    subtotalCents += Math.round(item.orderedQuantity * item.unitCostCents);
    discountAmountCents += item.discountAmountCents;
    taxAmountCents += item.taxAmountCents;
  }

  // Sums each line's own grossCents rather than branching off one global toggle — same reasoning as
  // sale-service.ts's prepareCart, since an order's lines can mix inclusive and exclusive products
  // via their own overrides. Shipping is a whole-order add-on, unlike discount — it increases the
  // total, it never reduces it.
  const grandTotalCents = preparedItems.reduce((sum, item) => sum + item.lineTotalCents, 0) + shippingCostCents;

  return {
    items: preparedItems,
    subtotalCents,
    discountAmountCents,
    taxAmountCents,
    shippingCostCents,
    shippingExpenseCents,
    grandTotalCents
  };
}

/** The moment a purchase is saved as "ordered" is when the business actually knows its new cost for
 * these products — so this is when buying/selling/minimum price all get re-set on the product
 * itself, not just recorded on the purchase line. Deliberately NOT run for a "draft" save (nothing
 * is confirmed yet) or on receiving goods (that's stock arrival, a separate concern — see the
 * Stock Before/After freeze pattern). See product-repository.ts's updatePricingFromPurchaseRow for
 * the actual column-level behavior (minimum price always pinned to the new buying price). */
function syncProductPricingFromOrder(orderItems: Array<{ productId: string; unitCostCents: number; sellingPriceCents: number | null }>): void {
  // Strict Mark Point (Business Profile): a line that doesn't set its own selling price sells at its new
  // cost x the mark point — this is what prices a Local Credit Purchase, where only the cost is typed.
  const markPoint = getStrictMarkPoint();
  const items =
    markPoint === null
      ? orderItems
      : orderItems.map((item) => {
          if (item.sellingPriceCents !== null && item.sellingPriceCents !== undefined) return item;
          const product = productRepository.findProductRowById(item.productId);
          return { ...item, sellingPriceCents: sellingFromBuying(item.unitCostCents, markPoint, priceFactorOf(product?.unit_config_json ?? null)) };
        });
  // Placing the order makes the cost the product's buying price — never let that go above what it
  // sells for (the same rule the product form enforces). Checked for every line before any is written.
  for (const item of items) {
    const product = productRepository.findProductRowById(item.productId);
    const sellingPriceCents = item.sellingPriceCents ?? product?.selling_price_cents ?? 0;
    if (product && item.unitCostCents > sellingPriceCents) {
      throw new Error(
        `"${product.name}" would cost ${(item.unitCostCents / 100).toFixed(2)} but sell for ${(sellingPriceCents / 100).toFixed(2)} — raise its selling price on this order first`
      );
    }
  }
  for (const item of items) {
    productRepository.updatePricingFromPurchaseRow(item.productId, {
      buyingPriceCents: item.unitCostCents,
      sellingPriceCents: item.sellingPriceCents
    });
  }
}

export function getPurchaseDetail(id: string): Purchase {
  const row = purchaseRepository.findPurchaseDetailRowById(id);
  if (!row) {
    throw new Error("Purchase not found");
  }
  const items = purchaseRepository.findPurchaseItemDetailRowsForPurchase(id).map(purchaseRepository.mapPurchaseItemDetailRow);
  const requisition = requisitionRepository.findRequisitionRowByPurchaseId(id);
  return {
    ...purchaseRepository.mapPurchaseDetailRow(row, items),
    origin: requisition
      ? {
          requisitionId: requisition.id,
          requisitionNumber: requisition.requisition_number,
          requestedByName: requisition.requested_by_name,
          requestedAt: requisition.requested_at,
          approvedByName: requisition.reviewed_by_name,
          approvedAt: requisition.reviewed_at
        }
      : null
  };
}

/** Tenant-wide by default; branch-scoped to the caller's assigned location like Sales/Invoices/Quotations —
 * a super-admin with no assigned branch sees every storefront's purchase orders. */
export function listPurchases(): PurchaseListItem[] {
  const access = requirePurchaseAccess("view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  const rows = purchaseRepository
    .findAllPurchaseListRows(tenantId, locationId)
    .map(purchaseRepository.mapPurchaseListRow)
    .filter((row) => canSeeInternationalSuppliers() || row.supplierType === "local");
  return access === "local" ? rows.filter((row) => row.supplierType === "local" && row.status !== "draft") : rows;
}

/** supplierType: the Local Purchases / Purchases tab asking for its own cards (omitted = both).
 * Without International Suppliers it's local whatever was asked for. */
export function getPurchaseSummary(supplierType?: SupplierType): PurchaseSummary {
  requirePermission("purchases", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  const scope = canSeeInternationalSuppliers() ? (supplierType ?? null) : "local";
  return purchaseRepository.mapPurchaseSummaryRow(purchaseRepository.findPurchaseSummaryRow(tenantId, locationId, scope));
}

export function getPurchase(id: string): Purchase {
  const access = requirePurchaseAccess("view");
  assertPurchaseVisible(id);
  const purchase = getPurchaseDetail(id);
  if (access === "local" && !canLocalRoleAccess(purchase)) throw new Error("Purchase not found");
  return purchase;
}

/** Creates a purchase order — stock never moves here. Goods only enter inventory via receivePurchaseGoods. */
export function createPurchase(input: unknown): Purchase {
  return createPurchaseWithHook(input);
}

/** createPurchase, plus an optional `afterInsert` that runs INSIDE the same transaction, right after
 * the purchase and its items are written — used by purchase-requisition-service.ts so approving a
 * requisition and creating its purchase commit (or roll back) together. runInTransaction can't nest,
 * which is why this is a hook rather than the caller wrapping createPurchase in its own transaction.
 * Every validation/permission check below still applies unchanged. */
export function createPurchaseWithHook(input: unknown, afterInsert?: (purchaseId: string) => void): Purchase {
  const localOnly = requirePurchaseAccess("create") === "local";
  const parsed: PurchaseCreateInput = purchaseCreateSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  const employeeId = getCurrentEmployeeId();

  assertSupplierExists(tenantId, parsed.supplierId);
  assertLocationBelongsToTenant(tenantId, parsed.locationId);
  assertUniqueSupplierInvoiceNumber(tenantId, parsed.supplierId, parsed.supplierInvoiceNumber);
  if (isSupplierHidden(parsed.supplierId)) throw new Error("You can only record purchases from local suppliers");
  if (localOnly) {
    const branch = getCurrentBranchScope();
    if (supplierRepository.findSupplierRowById(parsed.supplierId)?.supplier_type !== "local") throw new Error("You can only record purchases from local suppliers");
    if (parsed.intent !== "ordered") throw new Error("Save this as Ordered rather than a draft");
    if (parsed.shippingExpenseCents > 0) throw new Error("You can't book a shipping cost as an expense");
    if (branch && parsed.locationId !== branch) throw new Error("You can only receive purchases into your own storefront");
  }
  const lines = localOnly ? parsed.items.map((item) => ({ ...item, sellingPriceCents: undefined })) : parsed.items;
  // Create & Receive: receiving is checked like any other receive (assertCanReceive), as an order.
  if (parsed.receiveNow) {
    if (afterInsert) throw new Error("Receive the goods once the purchase exists");
    parsed.intent = "ordered";
    assertCanReceive({ supplierId: parsed.supplierId, locationId: parsed.locationId, status: "ordered" });
  }

  const cart = prepareCart(tenantId, lines, parsed.shippingCostCents, parsed.shippingExpenseCents);
  const purchaseId = `purchase_${randomUUID()}`;
  const now = new Date().toISOString();

  return runInTransaction(() => {
    purchaseRepository.insertPurchaseRow({
      id: purchaseId,
      tenantId,
      purchaseNumber: generatePurchaseNumber(tenantId),
      supplierId: parsed.supplierId,
      supplierInvoiceNumber: parsed.supplierInvoiceNumber,
      locationId: parsed.locationId,
      status: parsed.intent,
      taxType: LEGACY_PURCHASE_TAX_TYPE,
      subtotalCents: cart.subtotalCents,
      discountAmountCents: cart.discountAmountCents,
      taxAmountCents: cart.taxAmountCents,
      shippingCostCents: cart.shippingCostCents,
      shippingExpenseCents: cart.shippingExpenseCents,
      grandTotalCents: cart.grandTotalCents,
      notes: parsed.notes,
      attachmentPath: parsed.attachmentPath,
      orderedAt: parsed.intent === "ordered" ? now : null,
      createdBy: employeeId,
      shipmentCourierName: parsed.shipmentCourierName,
      shipmentTrackingNumber: parsed.shipmentTrackingNumber,
      shipmentDepartedAt: parsed.shipmentDepartedAt,
      shipmentEta: parsed.shipmentEta
    });
    // A USD supplier's purchase keeps the rate it was recorded at (shared/lib/currency.ts).
    purchaseRepository.setPurchaseExchangeRateRow(
      purchaseId,
      rateForSupplier(supplierRepository.findSupplierRowById(parsed.supplierId)?.currency, parsed.exchangeRate)
    );

    for (const item of cart.items) {
      purchaseRepository.insertPurchaseItemRow({
        id: `purchase_item_${randomUUID()}`,
        purchaseId,
        productId: item.productId,
        orderedQuantity: item.orderedQuantity,
        unitCostCents: item.unitCostCents,
        sellingPriceCents: item.sellingPriceCents,
        discountAmountCents: item.discountAmountCents,
        taxType: item.taxType,
        taxAmountCents: item.taxAmountCents,
        lineTotalCents: item.lineTotalCents
      });
    }

    if (parsed.intent === "ordered") {
      syncProductPricingFromOrder(cart.items);
      // Client request: placing an order no longer touches the supplier balance at all — it only
      // grows as goods are actually received (see receivePurchaseGoods's own "purchase_received"
      // hook below), never at order time, and never including shippingCostCents.
      createShippingCostExpenseIfNeeded({
        tenantId,
        purchaseId,
        locationId: parsed.locationId,
        employeeId,
        costCents: cart.shippingExpenseCents,
        date: now
      });
    }

    afterInsert?.(purchaseId);

    if (parsed.receiveNow) {
      const purchase = purchaseRepository.findPurchaseRowById(purchaseId)!;
      const itemRows = purchaseRepository.findPurchaseItemDetailRowsForPurchase(purchaseId);
      const receiverName = getSession();
      return applyReceivingBatch(
        purchase,
        new Map(itemRows.map((item) => [item.id, item])),
        itemRows.map((item) => ({ purchaseItemId: item.id, receivingQuantity: item.remaining_quantity })),
        tenantId,
        employeeId,
        receiverName ? `${receiverName.employee.firstName} ${receiverName.employee.lastName}` : "Unknown"
      );
    }

    return getPurchaseDetail(purchaseId);
  });
}

/** A draft is always fair game. An "ordered" purchase can still be edited too — but only up to the
 * moment it becomes a real, hands-touched-it commitment: the client explicitly asked for this once
 * nothing has been received (status would already be partially_received/received otherwise — those
 * are derived purely from receiving progress, never set by hand) AND nothing has been paid yet
 * (amount_paid_cents === 0). Once either of those is true, the order is a real fact on the ground
 * and editing it out from under a receipt or a payment already on record would be wrong. */
function requireEditablePurchase(id: string, tenantId: string): PurchaseRow {
  const row = purchaseRepository.findPurchaseRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Purchase not found");
  }
  const editable = row.status === "draft" || (row.status === "ordered" && row.amount_paid_cents === 0);
  if (!editable) {
    throw new Error(
      row.status === "ordered"
        ? "This purchase already has a payment recorded and can no longer be edited"
        : "Only a draft, or an ordered purchase with nothing received or paid yet, can be edited"
    );
  }
  return row;
}

/** A draft can be freely re-priced/re-itemized — nothing has been ordered or received yet. An
 * already-"ordered" purchase can be edited too (see requireEditablePurchase) but stays "ordered" —
 * this function never demotes one back to draft (Cancel Purchase already covers "undo the order"
 * cleanly); parsed.intent is only consulted for a purchase that was still a draft going in.
 * Editing an ordered purchase's totals/supplier needs no balance correction of its own anymore —
 * requireEditablePurchase already guarantees this only ever runs before anything's been received,
 * and placing/editing an order no longer touches the supplier balance at all (see
 * receivePurchaseGoods's own "purchase_received" hook for the only thing that does now). */
export function updatePurchase(id: string, input: unknown): Purchase {
  requirePermission("purchases", "edit");
  assertPurchaseVisible(id);
  const parsed: PurchaseUpdateInput = purchaseUpdateSchema.parse(input);
  if (isSupplierHidden(parsed.supplierId)) throw new Error("You can only record purchases from local suppliers");
  const { tenantId } = getCurrentTenant();
  const employeeId = getCurrentEmployeeId();
  const existing = requireEditablePurchase(id, tenantId);
  const wasOrdered = existing.status === "ordered";

  assertSupplierExists(tenantId, parsed.supplierId);
  assertLocationBelongsToTenant(tenantId, parsed.locationId);
  assertUniqueSupplierInvoiceNumber(tenantId, parsed.supplierId, parsed.supplierInvoiceNumber, id);

  const cart = prepareCart(tenantId, parsed.items, parsed.shippingCostCents, parsed.shippingExpenseCents);
  const now = new Date().toISOString();

  if (existing.attachment_path && existing.attachment_path !== parsed.attachmentPath) {
    deleteManagedPurchaseAttachment(existing.attachment_path);
  }

  return runInTransaction(() => {
    purchaseRepository.updatePurchaseRow(id, {
      supplierId: parsed.supplierId,
      supplierInvoiceNumber: parsed.supplierInvoiceNumber,
      locationId: parsed.locationId,
      taxType: LEGACY_PURCHASE_TAX_TYPE,
      subtotalCents: cart.subtotalCents,
      discountAmountCents: cart.discountAmountCents,
      taxAmountCents: cart.taxAmountCents,
      shippingCostCents: cart.shippingCostCents,
      shippingExpenseCents: cart.shippingExpenseCents,
      grandTotalCents: cart.grandTotalCents,
      notes: parsed.notes,
      attachmentPath: parsed.attachmentPath,
      shipmentCourierName: parsed.shipmentCourierName,
      shipmentTrackingNumber: parsed.shipmentTrackingNumber,
      shipmentDepartedAt: parsed.shipmentDepartedAt,
      shipmentEta: parsed.shipmentEta
    });
    purchaseRepository.setPurchaseExchangeRateRow(
      id,
      rateForSupplier(supplierRepository.findSupplierRowById(parsed.supplierId)?.currency, parsed.exchangeRate, existing.exchange_rate)
    );

    purchaseRepository.deletePurchaseItemsForPurchaseRow(id);
    for (const item of cart.items) {
      purchaseRepository.insertPurchaseItemRow({
        id: `purchase_item_${randomUUID()}`,
        purchaseId: id,
        productId: item.productId,
        orderedQuantity: item.orderedQuantity,
        unitCostCents: item.unitCostCents,
        sellingPriceCents: item.sellingPriceCents,
        discountAmountCents: item.discountAmountCents,
        taxType: item.taxType,
        taxAmountCents: item.taxAmountCents,
        lineTotalCents: item.lineTotalCents
      });
    }

    if (wasOrdered) {
      // Already a real order — stays one, just with corrected numbers. Re-sync pricing off the
      // fresh items, same as the draft→ordered transition below does. Nothing to correct on the
      // supplier balance — see this function's own doc comment above.
      syncProductPricingFromOrder(cart.items);
      createShippingCostExpenseIfNeeded({
        tenantId,
        purchaseId: id,
        locationId: parsed.locationId,
        employeeId,
        costCents: cart.shippingExpenseCents,
        date: now
      });
    } else if (parsed.intent === "ordered") {
      purchaseRepository.updatePurchaseStatusRow(id, "ordered", { orderedAt: now });
      syncProductPricingFromOrder(cart.items);
      createShippingCostExpenseIfNeeded({
        tenantId,
        purchaseId: id,
        locationId: parsed.locationId,
        employeeId,
        costCents: cart.shippingExpenseCents,
        date: now
      });
    }

    return getPurchaseDetail(id);
  });
}

/** Manually places a saved draft with the supplier — the only forward transition a user triggers by
 * hand; Partially Received/Received are derived automatically from what's actually been received. */
export function markPurchaseOrdered(id: string): Purchase {
  requirePermission("purchases", "edit");
  assertPurchaseVisible(id);
  const { tenantId } = getCurrentTenant();
  const employeeId = getCurrentEmployeeId();
  const row = purchaseRepository.findPurchaseRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Purchase not found");
  }
  if (row.status !== "draft") {
    throw new Error("Only draft purchases can be marked as ordered");
  }

  return runInTransaction(() => {
    const now = new Date().toISOString();
    purchaseRepository.updatePurchaseStatusRow(id, "ordered", { orderedAt: now });

    // No items are resubmitted on this path (it's a status-only flip on an already-saved draft) —
    // read back what's already stored, same syncProductPricingFromOrder every other "save as
    // ordered" path runs.
    const itemRows = purchaseRepository.findPurchaseItemDetailRowsForPurchase(id);
    syncProductPricingFromOrder(
      itemRows.map((row) => ({
        productId: row.product_id,
        unitCostCents: row.unit_cost_cents,
        sellingPriceCents: row.selling_price_cents
      }))
    );

    // Client request: no supplier-balance hook here anymore — placing an order never touches the
    // balance, only receiving does (see receivePurchaseGoods).
    createShippingCostExpenseIfNeeded({
      tenantId,
      purchaseId: id,
      locationId: row.location_id,
      employeeId,
      costCents: row.shipping_expense_cents,
      date: now
    });

    return getPurchaseDetail(id);
  });
}

/** Cancels a purchase that hasn't received any stock yet. Once any quantity has arrived, cancelling
 * would leave inventory with no clean reversal path — use a return workflow instead in that case. */
export function cancelPurchase(id: string): Purchase {
  requirePermission("purchases", "edit");
  assertPurchaseVisible(id);
  const { tenantId } = getCurrentTenant();
  const row = purchaseRepository.findPurchaseRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Purchase not found");
  }
  if (row.status === "cancelled") {
    throw new Error("This purchase is already cancelled");
  }
  if (row.status === "partially_received" || row.status === "received") {
    throw new Error("This purchase already has received stock and can't be cancelled");
  }

  return runInTransaction(() => {
    purchaseRepository.updatePurchaseStatusRow(id, "cancelled");

    // Client request: nothing to reverse on the supplier balance anymore — placing an order never
    // added anything to it in the first place (only receiving does, see receivePurchaseGoods), and
    // cancelling is only ever reachable before anything's received (the guard above), which under
    // the new model also guarantees amount_paid_cents is still 0 here (applyPayment now refuses a
    // payment against a purchase with nothing received — see its own balanceDueCents check).

    // Client-confirmed decision: cancelling deletes its linked shipping-cost expense too, so nothing
    // orphaned survives a cancelled PO — this is only ever reachable before anything's received/paid.
    deleteShippingCostExpenseIfExists(tenantId, id);

    return getPurchaseDetail(id);
  });
}

/**
 * Receives some or all of the outstanding quantity on one or more lines. Stock is only ever
 * increased here — never on create/order — and every unit received generates a real stock movement
 * at the purchase's destination location, so Main Store allocations and branch inventory stay
 * accurate. Supports repeated partial receiving sessions until every line is fully received.
 */
export function receivePurchaseGoods(id: string, input: unknown): Purchase {
  assertPurchaseVisible(id);
  assertCanReceive(getPurchaseDetail(id));
  const parsed = receiveGoodsSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  const employeeId = getCurrentEmployeeId();
  const session = getSession();
  const receivedByName = session ? `${session.employee.firstName} ${session.employee.lastName}` : "Unknown";

  const purchase = purchaseRepository.findPurchaseRowById(id);
  if (!purchase || purchase.tenant_id !== tenantId) {
    throw new Error("Purchase not found");
  }
  if (purchase.status !== "ordered" && purchase.status !== "partially_received") {
    throw new Error("Only ordered or partially received purchases can receive stock");
  }

  const existingItems = purchaseRepository.findPurchaseItemDetailRowsForPurchase(id);
  const itemById = new Map(existingItems.map((item) => [item.id, item]));

  for (const entry of parsed.items) {
    const item = itemById.get(entry.purchaseItemId);
    if (!item || item.purchase_id !== id) {
      throw new Error("One of the selected purchase lines was not found");
    }
    if (entry.receivingQuantity > item.remaining_quantity) {
      throw new Error(
        `Can't receive ${entry.receivingQuantity} units — only ${item.remaining_quantity} remain outstanding`
      );
    }
  }

  return runInTransaction(() =>
    applyReceivingBatch(purchase, itemById, parsed.items, tenantId, employeeId, receivedByName)
  );
}

/** One Receive Goods batch: stock in, the supplier now owed for it, the purchase's status. The caller
 * has validated the quantities and holds the transaction (Receive Goods, or Create & Receive). */
function applyReceivingBatch(
  purchase: PurchaseRow,
  itemById: Map<string, PurchaseItemDetailRow>,
  items: Array<{ purchaseItemId: string; receivingQuantity: number }>,
  tenantId: string,
  employeeId: string | null,
  receivedByName: string
): Purchase {
  const id = purchase.id;
  const eventItems: PurchaseReceivingEventItem[] = [];
  // Client request: the supplier balance only grows by exactly what THIS batch is actually worth
  // — built purely from each item's own line_total_cents (never shippingCostCents, which lives
  // only on the purchase header and is never touched here), proportional to how much of that
  // line's ordered quantity this batch covers. Same formula migration 89's backfill used, so
  // historical and future entries are computed identically.
  let batchValueCents = 0;

  for (const entry of items) {
    const item = itemById.get(entry.purchaseItemId);
    if (!item || entry.receivingQuantity <= 0) continue;

    const previousQuantity = inventoryRepository.findInventoryRow(item.product_id, purchase.location_id)?.quantity ?? 0;
    // A dropship-linked product's stock stays the supplier's (see applyValidatedStockMovement).
    const movesStock = dropshipRepository.findDropshipSupplierName(item.product_id) === null;
    const newQuantity = movesStock ? previousQuantity + entry.receivingQuantity : previousQuantity;

    const newReceivedQuantity = item.received_quantity + entry.receivingQuantity;
    purchaseRepository.updatePurchaseItemReceivedQuantityRow(item.id, newReceivedQuantity);

    batchValueCents += Math.round((item.line_total_cents * entry.receivingQuantity) / item.ordered_quantity);

    applyValidatedStockMovement(
      {
        productId: item.product_id,
        locationId: purchase.location_id,
        movementType: "purchase",
        quantityChange: entry.receivingQuantity,
        referenceType: "purchase",
        referenceId: id,
        performedBy: employeeId,
        notes: null
      },
      tenantId
    );

    eventItems.push({
      purchaseItemId: item.id,
      productId: item.product_id,
      productName: item.product_name,
      sku: item.sku,
      receivingQuantity: entry.receivingQuantity,
      previousQuantity,
      newQuantity
    });
  }

  if (eventItems.length > 0) {
    const existingEvents = JSON.parse(purchase.receiving_events) as PurchaseReceivingEvent[];
    const newEvent: PurchaseReceivingEvent = {
      id: `purchase_receiving_${randomUUID()}`,
      receivedBy: employeeId ?? "",
      receivedByName,
      receivedAt: new Date().toISOString(),
      items: eventItems
    };
    purchaseRepository.appendReceivingEventToPurchaseRow({
      id,
      receivingEvents: [...existingEvents, newEvent]
    });
  }

  if (batchValueCents > 0) {
    // Receiving more can retroactively flip an already-"paid" purchase back to "partially_paid"
    // — more is now owed than before — so this recompute can't be skipped even though nothing
    // about amount_paid_cents itself changed.
    const newReceivedValueCents = purchase.received_value_cents + batchValueCents;
    const newPaymentStatus = computePurchasePaymentStatus({
      receivedValueCents: newReceivedValueCents,
      shippingFeeCents: purchase.shipping_cost_cents,
      amountPaidCents: purchase.amount_paid_cents
    });
    purchaseRepository.incrementPurchaseReceivedValueRow(id, batchValueCents, newPaymentStatus);
    // Client-confirmed decision: the shipping fee becomes fully due the moment ANYTHING has been
    // received — not gated further by how much — so the FIRST batch (purchase.received_value_cents
    // was still 0 going in) also pulls the full fee onto the supplier balance in the same entry.
    const feeNowDueCents = purchase.received_value_cents === 0 ? purchase.shipping_cost_cents : 0;
    recordSupplierBalanceEntry({
      tenantId,
      supplierId: purchase.supplier_id,
      entryType: "purchase_received",
      amountCents: batchValueCents + feeNowDueCents,
      referenceType: "purchase",
      referenceId: id,
      notes: null,
      performedBy: employeeId,
      exchangeRate: purchase.exchange_rate
    });
  }

  const updatedItems = purchaseRepository.findPurchaseItemRowsForPurchase(id);
  const newStatus = computePurchaseReceivingStatus({
    items: updatedItems.map((item) => ({
      orderedQuantity: item.ordered_quantity,
      receivedQuantity: item.received_quantity
    }))
  });

  purchaseRepository.updatePurchaseStatusRow(
    id,
    newStatus as PurchaseStatus,
    newStatus === "received" ? { receivedAt: new Date().toISOString() } : undefined
  );

  return getPurchaseDetail(id);
}

/**
 * A purchase credit note: takes some or all of one product off a purchase (shared/lib/purchase-credit.ts).
 * Units not received yet go first; received ones are taken back out of the purchase's location, and
 * only when that much is there (Main Store: unallocated stock only, never a storefront's earmark).
 * What's owed to the supplier falls by the change in what's payable; refused when the supplier was
 * already paid more than would be owed. A purchase left with no products is cancelled.
 */
export function creditPurchaseLine(id: string, input: unknown): Purchase {
  requirePermission("purchases", "edit");
  assertPurchaseVisible(id);
  const parsed = purchaseCreditSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  const employeeId = getCurrentEmployeeId();
  const session = getSession();
  const byName = session ? `${session.employee.firstName} ${session.employee.lastName}`.trim() : "Unknown";

  const purchase = purchaseRepository.findPurchaseRowById(id);
  if (!purchase || purchase.tenant_id !== tenantId) throw new Error("Purchase not found");
  if (purchase.status === "draft") throw new Error("This purchase is still a draft: edit it instead");
  if (purchase.status === "cancelled") throw new Error("This purchase has been cancelled");

  const items = purchaseRepository.findPurchaseItemDetailRowsForPurchase(id);
  const item = items.find((row) => row.id === parsed.purchaseItemId);
  if (!item) throw new Error("That product is no longer on this purchase");

  const plan = planPurchaseLineCredit(
    {
      orderedQuantity: item.ordered_quantity,
      receivedQuantity: item.received_quantity,
      unitCostCents: item.unit_cost_cents,
      discountAmountCents: item.discount_amount_cents,
      taxAmountCents: item.tax_amount_cents,
      lineTotalCents: item.line_total_cents
    },
    parsed.quantity
  );

  const remaining = items
    .filter((row) => row.id !== item.id)
    .map((row) => ({ orderedQuantity: row.ordered_quantity, receivedQuantity: row.received_quantity }));
  if (plan.line) remaining.push({ orderedQuantity: plan.line.orderedQuantity, receivedQuantity: plan.line.receivedQuantity });
  const unitsStillReceived = remaining.reduce((sum, row) => sum + row.receivedQuantity, 0);
  const receivedValueCents = receivedValueAfterCredit(purchase.received_value_cents, plan.receivedValueCents, unitsStillReceived);
  const payableBefore = computePurchasePayableCents({ receivedValueCents: purchase.received_value_cents, shippingFeeCents: purchase.shipping_cost_cents });
  const payableAfter = computePurchasePayableCents({ receivedValueCents, shippingFeeCents: purchase.shipping_cost_cents });
  assertCreditNeedsNoRefund(purchase.amount_paid_cents, payableAfter, (cents) => `KES ${(cents / 100).toLocaleString("en-KE", { minimumFractionDigits: 2 })}`);

  // Received units go back out of stock: the purchase's location must still hold them.
  const movesStock = plan.receivedQuantity > 0 && dropshipRepository.findDropshipSupplierName(item.product_id) === null;
  if (movesStock) {
    const available = stockAvailableForCredit(tenantId, item.product_id, purchase.location_id);
    if (available < plan.receivedQuantity) {
      throw new Error(
        `Only ${available} of "${item.product_name}" left at the purchase's location, so ${plan.receivedQuantity} received can't be taken back. Credit fewer, or bring the stock back first.`
      );
    }
  }

  const status: PurchaseStatus = remaining.length === 0 ? "cancelled" : (computePurchaseReceivingStatus({ items: remaining }) as PurchaseStatus);
  const notes = parsePurchaseCreditNotes(purchase.credit_notes ?? "[]");
  const note: PurchaseCreditNote = {
    id: `purchase_credit_${randomUUID()}`,
    number: nextCreditNoteNumber(purchase.purchase_number, notes),
    purchaseItemId: item.id,
    productId: item.product_id,
    productName: item.product_name,
    quantity: parsed.quantity,
    unreceivedQuantity: plan.unreceivedQuantity,
    receivedQuantity: plan.receivedQuantity,
    lineValueCents: plan.removed.lineTotalCents,
    balanceReductionCents: payableBefore - payableAfter,
    reason: parsed.reason,
    createdBy: employeeId,
    createdByName: byName,
    createdAt: new Date().toISOString()
  };

  return runInTransaction(() => {
    if (movesStock) {
      applyValidatedStockMovement(
        {
          productId: item.product_id,
          locationId: purchase.location_id,
          movementType: "adjustment",
          quantityChange: -plan.receivedQuantity,
          referenceType: "purchase",
          referenceId: id,
          performedBy: employeeId,
          notes: `Purchase credit note ${note.number}: ${parsed.reason}`
        },
        tenantId
      );
    }
    purchaseRepository.applyPurchaseCreditRow({
      id,
      purchaseItemId: item.id,
      line: plan.line,
      removed: plan.removed,
      receivedValueCents,
      paymentStatus: computePurchasePaymentStatus({
        receivedValueCents,
        shippingFeeCents: purchase.shipping_cost_cents,
        amountPaidCents: purchase.amount_paid_cents
      }),
      status,
      receivedAt: status === "received" && !purchase.received_at ? new Date().toISOString() : null,
      creditNotes: [...notes, note]
    });
    if (note.balanceReductionCents > 0) {
      // An existing entry type (older desktops' CHECK accepts it), negative: less is owed.
      recordSupplierBalanceEntry({
        tenantId,
        supplierId: purchase.supplier_id,
        entryType: "purchase_cancelled",
        amountCents: -note.balanceReductionCents,
        referenceType: "purchase",
        referenceId: id,
        notes: `Credit note ${note.number}: ${parsed.quantity} x ${item.product_name}. ${parsed.reason}`,
        performedBy: employeeId,
        exchangeRate: purchase.exchange_rate
      });
    }
    return getPurchaseDetail(id);
  });
}

/** What a credit can take back at a location: the plain stock there, or at the Main Store only the
 * unallocated part (a storefront's earmark is that storefront's). Never below zero, whatever the
 * product's negative-stock setting. */
function stockAvailableForCredit(tenantId: string, productId: string, locationId: string): number {
  const onHand = inventoryRepository.findInventoryRow(productId, locationId)?.quantity ?? 0;
  const mainStore = locationRepository.findMainStoreLocationRow(tenantId);
  if (!mainStore || mainStore.id !== locationId) return Math.max(0, onHand);
  const earmarked = mainStoreAllocationRepository
    .findAllocationRowsForProduct(productId)
    .filter((row) => row.storefront_id !== null)
    .reduce((sum, row) => sum + row.quantity, 0);
  return Math.max(0, onHand - earmarked);
}

function requireActivePaymentMethod(
  tenantId: string,
  paymentMethodId: string
): { id: string; name: string; requiresReference: boolean } {
  const method = paymentMethodRepository.findPaymentMethodRowById(paymentMethodId);
  if (!method || method.tenant_id !== tenantId) {
    throw new Error("Payment method not found");
  }
  if (!method.is_active) {
    throw new Error(`"${method.name}" is not active`);
  }
  return { id: method.id, name: method.name, requiresReference: Boolean(method.requires_reference) };
}

function applyPayment(
  tenantId: string,
  purchaseId: string,
  payment: { paymentMethodId: string; amountCents: number; reference: string | null; notes: string | null }
): Purchase {
  const employeeId = getCurrentEmployeeId();
  if (!employeeId) {
    throw new Error("You must be signed in to do that");
  }
  const session = getSession();
  const paidByName = session ? `${session.employee.firstName} ${session.employee.lastName}` : "Unknown";

  const row = purchaseRepository.findPurchaseRowById(purchaseId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Purchase not found");
  }
  if (row.status === "cancelled") {
    throw new Error("This purchase has been cancelled");
  }
  // A second tap of the same payment (same amount, method and reference within a minute) is the
  // first one again, not new money: nothing is added.
  if (isRepeatPayment(JSON.parse(row.payments) as PurchasePayment[], payment)) {
    return getPurchaseDetail(purchaseId);
  }
  // A still-draft purchase was never even placed with the supplier, so nothing on it could ever
  // have been received yet either.
  if (row.status === "draft") {
    throw new Error("This purchase hasn't been ordered yet — place the order before recording a payment");
  }
  // Client request: you can only pay for what's actually arrived, plus the shipping fee once
  // anything has (see computePurchasePayableCents) — never the full order total up front.
  const balanceDueCents =
    computePurchasePayableCents({ receivedValueCents: row.received_value_cents, shippingFeeCents: row.shipping_cost_cents }) -
    row.amount_paid_cents;
  if (balanceDueCents <= 0) {
    throw new Error(
      row.received_value_cents === 0
        ? "Nothing has been received on this purchase yet — receive some or all of it before recording a payment"
        : "This purchase is already fully paid for what's been received"
    );
  }
  if (payment.amountCents > balanceDueCents) {
    throw new Error(`Amount exceeds the outstanding balance of ${(balanceDueCents / 100).toFixed(2)}`);
  }

  const method = requireActivePaymentMethod(tenantId, payment.paymentMethodId);
  if (method.requiresReference && !payment.reference) {
    throw new Error(`${method.name} requires a reference number`);
  }

  const existingPayments = JSON.parse(row.payments) as PurchasePayment[];
  const now = new Date().toISOString();
  const newPayment: PurchasePayment = {
    id: `purchase_payment_${randomUUID()}`,
    paymentMethodId: method.id,
    paymentMethodName: method.name,
    amountCents: payment.amountCents,
    exchangeRate: row.exchange_rate,
    reference: payment.reference,
    paidBy: employeeId,
    paidByName,
    paidAt: now,
    notes: payment.notes
  };
  const payments = [...existingPayments, newPayment];
  const amountPaidCents = payments.reduce((sum, entry) => sum + entry.amountCents, 0);
  const paymentStatus = computePurchasePaymentStatus({
    receivedValueCents: row.received_value_cents,
    shippingFeeCents: row.shipping_cost_cents,
    amountPaidCents
  });

  runInTransaction(() => {
    purchaseRepository.appendPaymentToPurchaseRow({
      id: purchaseId,
      payments,
      amountPaidCents,
      paymentStatus,
      paymentMethodId: method.id,
      paymentReference: payment.reference
    });

    // Every payment against a purchase — including partial — decreases what's owed to the supplier.
    // No status check needed here the way cancelPurchase needs one: applyPayment already refuses a
    // cancelled or still-draft purchase above, and the balanceDueCents guard above already refuses
    // a payment against a purchase with nothing received, so any purchase reaching this point
    // already has a real received-value balance to decrease.
    recordSupplierBalanceEntry({
      tenantId,
      supplierId: row.supplier_id,
      entryType: "payment",
      amountCents: -payment.amountCents,
      referenceType: "purchase",
      referenceId: purchaseId,
      notes: payment.notes,
      performedBy: employeeId,
      exchangeRate: row.exchange_rate
    });
  });

  return getPurchaseDetail(purchaseId);
}

/** Records a supplier payment against the purchase's outstanding balance. */
export function recordPurchasePayment(purchaseId: string, input: unknown): Purchase {
  requirePermission("purchases", "edit");
  assertPurchaseVisible(purchaseId);
  const parsed = recordPurchasePaymentSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  return applyPayment(tenantId, purchaseId, parsed);
}

/** Records a final payment for the exact remaining balance — a one-click "pay it off" action. */
export function markPurchasePaid(purchaseId: string, input: unknown): Purchase {
  requirePermission("purchases", "edit");
  assertPurchaseVisible(purchaseId);
  const parsed = markPurchasePaidSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  const row = purchaseRepository.findPurchaseRowById(purchaseId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Purchase not found");
  }

  // Client request: "pay it off" now means paying off what's actually been received plus the
  // shipping fee once anything has (see computePurchasePayableCents) — not the full order total.
  return applyPayment(tenantId, purchaseId, {
    paymentMethodId: parsed.paymentMethodId,
    amountCents:
      computePurchasePayableCents({ receivedValueCents: row.received_value_cents, shippingFeeCents: row.shipping_cost_cents }) -
      row.amount_paid_cents,
    reference: parsed.reference,
    notes: parsed.notes
  });
}

const purchaseCreditSchema = z.object({
  purchaseItemId: z.string().trim().min(1, "Choose the product"),
  quantity: z.coerce.number().int("Whole units only").positive("Enter how many units to credit"),
  reason: z.string().trim().min(1, "Give a reason for the credit note").max(500)
});
