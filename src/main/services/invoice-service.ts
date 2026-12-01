import * as saleReturnRepository from "@main/database/repositories/sale-return-repository";
import { invoiceBalanceCents } from "@shared/lib/credit-note";
import { assertStrictVerification, stampSaleVerifications } from "@main/services/mpesa-verification-local";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import * as customerRepository from "@main/database/repositories/customer-repository";
import * as deliveryNoteRepository from "@main/database/repositories/delivery-note-repository";
import * as paymentMethodRepository from "@main/database/repositories/payment-method-repository";
import * as saleRepository from "@main/database/repositories/sale-repository";
import type { SaleRow } from "@main/database/repositories/sale-repository";
import * as serviceChargeRepository from "@main/database/repositories/service-charge-repository";
import { runInTransaction } from "@main/database/connection";
import {
  getCurrentBranchScope,
  getCurrentEmployeeId,
  getSession,
  requirePermission,
  requirePermissionAnyOf
} from "@main/services/auth-service";
import { generateDocumentNumber } from "@main/services/document-number-service";
import { createDeliveryCostExpenseIfNeeded } from "@main/services/expense-service";
import {
  deductInvoiceLineStock,
  findMainStoreIdIfEnabled,
  mainStoreAvailableForStorefront,
  resolveLineStockLocationIds,
  restockInvoiceLineStock,
  stockSourceOfLocation
} from "@main/services/invoice-stock";
import {
  getSaleDetail,
  persistCartExtras,
  prepareCart,
  requireActiveSession,
  type PreparedCart
} from "@main/services/sale-service";
import * as tenantRepository from "@main/database/repositories/tenant-repository";
import { getCurrentTenant } from "@main/services/tenant-service";
import type { NotesSection } from "@shared/lib/document-sections";
import { computePaymentStatus } from "@shared/lib/invoice";
import { optionalText } from "@shared/schemas/common";
import {
  createInvoiceSchema,
  recordPaymentSchema,
  updateInvoiceSchema,
  type CreateInvoiceInput,
  type UpdateInvoiceInput
} from "@shared/schemas/invoice";
import type { InvoiceListItem, InvoiceSummary } from "@shared/types/invoice";
import type { InvoiceStockSource, Sale, SalePayment, TransactionType } from "@shared/types/sale";
import { assertMayInvoiceDirectly } from "@main/services/order-approvals-guard";

const markPaidSchema = z.object({
  paymentMethodId: z.string().trim().min(1, "Select a payment method"),
  reference: optionalText(120),
  notes: optionalText(500)
});

function generateInvoiceNumber(tenantId: string): string {
  return generateDocumentNumber({
    tenantId,
    prefix: "INV",
    digits: 6,
    existingNumbers: saleRepository.findMaxInvoiceNumberRow(tenantId)
  });
}

function addDaysIso(isoDate: string, days: number): string {
  const date = new Date(isoDate);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function diffDays(laterIso: string, earlierIso: string): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((new Date(laterIso).getTime() - new Date(earlierIso).getTime()) / msPerDay);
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

/** Exported for invoice-cancellation-service.ts — same lookup, no reason to duplicate it. */
export function requireInvoiceRow(id: string, tenantId: string): SaleRow {
  const row = saleRepository.findSaleRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Invoice not found");
  }
  if (!row.invoice_number) {
    throw new Error("This sale is not an invoice");
  }
  return row;
}

function applyPayment(
  tenantId: string,
  saleId: string,
  payment: { paymentMethodId: string; amountCents: number; reference: string | null; notes: string | null }
): Sale {
  const employeeId = getCurrentEmployeeId();
  if (!employeeId) {
    throw new Error("You must be signed in to do that");
  }
  const session = getSession();
  const receivedByName = session ? `${session.employee.firstName} ${session.employee.lastName}` : "Unknown";

  const row = requireInvoiceRow(saleId, tenantId);
  if (row.payment_status === "cancelled") {
    throw new Error("This invoice has been cancelled");
  }
  if (row.balance_due_cents <= 0) {
    throw new Error("This invoice is already fully paid");
  }
  if (payment.amountCents > row.balance_due_cents) {
    throw new Error(
      `Amount exceeds the outstanding balance of ${(row.balance_due_cents / 100).toFixed(2)}`
    );
  }

  const method = requireActivePaymentMethod(tenantId, payment.paymentMethodId);
  if (method.requiresReference && !payment.reference) {
    throw new Error(`${method.name} requires a reference number`);
  }

  const existingPayments = JSON.parse(row.payments) as SalePayment[];
  const now = new Date().toISOString();
  const newPayment: SalePayment = {
    id: `payment_${randomUUID()}`,
    paymentMethodId: method.id,
    paymentMethodName: method.name,
    amountCents: payment.amountCents,
    reference: payment.reference,
    receivedBy: employeeId,
    receivedByName,
    receivedAt: now,
    notes: payment.notes
  };
  const payments = [...existingPayments, newPayment];

  const amountPaidCents = payments.reduce((sum, entry) => sum + entry.amountCents, 0);
  // Credit notes already took their share off what's owed (shared/lib/credit-note.ts).
  const balanceDueCents = invoiceBalanceCents(row.grand_total_cents, amountPaidCents, saleReturnRepository.findCreditedValueForSale(saleId));
  const paymentStatus = computePaymentStatus({
    balanceDueCents,
    amountPaidCents,
    dueDate: row.due_date,
    cancelled: false
  });

  saleRepository.appendPaymentToSaleRow({
    id: saleId,
    payments,
    amountPaidCents,
    balanceDueCents,
    paymentStatus
  });

  return getSaleDetail(saleId);
}

/** Exported so quotation conversion can reuse this insertion path with the quotation's frozen cart pricing. */
export function insertInvoiceFromCart(input: {
  tenantId: string;
  employeeId: string;
  locationId: string;
  customerId: string;
  transactionType: TransactionType;
  dueDate: string;
  invoiceNotes: string | null;
  notesSections: NotesSection[];
  cart: PreparedCart;
  initialPayment: { paymentMethodId: string; amountCents: number; reference: string | null } | null;
  /** Defaults to true (today's behavior) when omitted — see the include_tax_breakdown migration's
   * own doc comment. */
  includeTaxBreakdown?: boolean;
  /** See includeTaxBreakdown above — same defaulting rule, independent flag. */
  includeBusinessInfo?: boolean;
  /** Each cart line's stock source, aligned with cart.items — a missing entry = "storefront"
   * (today's behaviour). See SaleItem["stockSource"]. */
  lineStockSources?: Array<InvoiceStockSource | undefined> | undefined;
}): string {
  const { tenantId, employeeId, locationId } = input;
  const lineStockLocationIds = resolveLineStockLocationIds(
    tenantId,
    input.cart.items.map((_, index) => input.lineStockSources?.[index] ?? "storefront")
  );
  const saleId = `sale_${randomUUID()}`;
  const invoiceNumber = generateInvoiceNumber(tenantId);
  const invoiceDate = new Date().toISOString();

  let payments: SalePayment[] = [];
  let amountPaidCents = 0;

  if (input.initialPayment) {
    const method = requireActivePaymentMethod(tenantId, input.initialPayment.paymentMethodId);
    if (method.requiresReference && !input.initialPayment.reference) {
      throw new Error(`${method.name} requires a reference number`);
    }
    const session = getSession();
    const receivedByName = session ? `${session.employee.firstName} ${session.employee.lastName}` : "Unknown";
    amountPaidCents = input.initialPayment.amountCents;
    payments = [
      {
        id: `payment_${randomUUID()}`,
        paymentMethodId: method.id,
        paymentMethodName: method.name,
        amountCents: amountPaidCents,
        reference: input.initialPayment.reference,
        receivedBy: employeeId,
        receivedByName,
        receivedAt: invoiceDate,
        notes: null
      }
    ];
  }

  if (amountPaidCents > input.cart.grandTotalCents) {
    throw new Error("The initial payment can't exceed the invoice total");
  }
  const balanceDueCents = input.cart.grandTotalCents - amountPaidCents;

  // Credit limit is a record-keeping field only, by explicit product decision — it must never block
  // creating a document (a tester lost real form progress navigating to Customers to raise a limit
  // and back). Still visible/reported everywhere it already was (Statement, Owner App's "over limit"
  // alert, the customer's own record) — just never enforced here.
  const paymentStatus = computePaymentStatus({
    balanceDueCents,
    amountPaidCents,
    dueDate: input.dueDate,
    cancelled: false
  });

  runInTransaction(() => {
    saleRepository.insertInvoiceRow({
      id: saleId,
      tenantId,
      locationId,
      employeeId,
      customerId: input.customerId,
      transactionType: input.transactionType,
      invoiceNumber,
      invoiceDate,
      dueDate: input.dueDate,
      subtotalCents: input.cart.subtotalCents,
      discountAmountCents: input.cart.discountAmountCents,
      taxAmountCents: input.cart.taxAmountCents,
      grandTotalCents: input.cart.grandTotalCents,
      amountPaidCents,
      balanceDueCents,
      paymentStatus,
      invoiceNotes: input.invoiceNotes,
      notesSections: input.notesSections,
      payments,
      includeTaxBreakdown: input.includeTaxBreakdown,
      includeBusinessInfo: input.includeBusinessInfo
    });

    for (const [index, item] of input.cart.items.entries()) {
      const stockLocationId = lineStockLocationIds[index] ?? null;
      saleRepository.insertSaleItemRow({
        id: `sale_item_${randomUUID()}`,
        saleId,
        productId: item.product.id,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        discountAmountCents: item.discountAmountCents,
        taxType: item.taxType,
        taxAmountCents: item.taxAmountCents,
        lineTotalCents: item.lineTotalCents,
        isLocallySourced: item.isLocallySourced,
        localCostCents: item.localCostCents,
        localSupplierId: item.localSupplierId,
        sectionLabel: item.sectionLabel,
        variantKey: item.variantKey,
        variantLabel: item.variantLabel,
        unitCode: item.unitCode,
        unitFactor: item.unitFactor,
        stockLocationId
      });

      if (item.product.track_stock && !item.isLocallySourced) {
        deductInvoiceLineStock({
          tenantId,
          employeeId,
          storefrontId: locationId,
          stockLocationId,
          productId: item.product.id,
          quantity: item.quantity,
          saleId
        });
      }
    }

    persistCartExtras(tenantId, { saleId }, input.cart);

    if (input.cart.delivery) {
      const customer = customerRepository.findCustomerRowById(input.customerId);
      createDeliveryCostExpenseIfNeeded({
        tenantId,
        documentNumber: invoiceNumber,
        customerName: customer?.name ?? null,
        delivery: input.cart.delivery,
        locationId,
        employeeId,
        paymentMethodId: input.initialPayment?.paymentMethodId ?? null,
        date: invoiceDate
      });
    }
  });

  return saleId;
}

/** What the Main Store can supply `storefrontId` per product for a Main Store invoice line — that
 * storefront's earmark + unallocated (mainStoreAvailableForStorefront), the exact figure a Main Store
 * line is held to. Backs the invoice/quotation forms' per-line stock pills. Deliberately its own
 * call rather than main-store:availability-for-stock-request (gated behind stock_requests, which a
 * cashier invoicing may not hold). Empty when the admin's "Invoice stock from Main Store" toggle is
 * off. A branch-scoped session always reads its own branch, whatever storefrontId says. */
export function getInvoiceMainStoreAvailability(
  storefrontId: string | null,
  productIds: string[]
): Array<{ productId: string; availableQuantity: number }> {
  requirePermissionAnyOf([
    ["sales", "create"],
    ["sales", "edit"],
    ["quotations", "create"],
    ["quotations", "edit"]
  ]);
  const { tenantId } = getCurrentTenant();
  const target = getCurrentBranchScope() ?? storefrontId;
  const mainStoreId = findMainStoreIdIfEnabled(tenantId);
  if (!target || !mainStoreId) return [];
  return [...new Set(productIds)].map((productId) => ({
    productId,
    availableQuantity: mainStoreAvailableForStorefront(productId, mainStoreId, target)
  }));
}

export function listInvoices(): InvoiceListItem[] {
  requirePermission("sales", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  return saleRepository.findAllInvoiceRows(tenantId, locationId).map(saleRepository.mapInvoiceListRow);
}

export function getInvoiceSummary(): InvoiceSummary {
  requirePermission("sales", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  return saleRepository.mapInvoiceSummaryRow(saleRepository.findInvoiceSummaryRow(tenantId, locationId));
}

/** Creates a new invoice — goods/services are considered delivered now, payment can follow over time. */
export function createInvoice(input: unknown): Sale {
  assertMayInvoiceDirectly();
  requirePermission("sales", "create");
  const parsed: CreateInvoiceInput = createInvoiceSchema.parse(input);
  assertStrictVerification(requireActiveSession(parsed.locationId).locationId, input);
  return stampSaleVerifications(createInvoiceCore(parsed), input);
}

function createInvoiceCore(parsed: CreateInvoiceInput): Sale {
  const { tenantId, employeeId, locationId } = requireActiveSession(parsed.locationId);

  const customer = customerRepository.findCustomerRowById(parsed.customerId);
  if (!customer || customer.tenant_id !== tenantId) {
    throw new Error("Customer not found");
  }

  const cart = prepareCart(tenantId, parsed.items, {
    serviceCharges: parsed.serviceCharges,
    delivery: parsed.delivery
  });

  const saleId = insertInvoiceFromCart({
    tenantId,
    employeeId,
    locationId,
    customerId: parsed.customerId,
    transactionType: parsed.transactionType,
    dueDate: parsed.dueDate,
    invoiceNotes: parsed.invoiceNotes,
    notesSections: parsed.notesSections,
    cart,
    initialPayment: parsed.initialPayment,
    includeTaxBreakdown: parsed.includeTaxBreakdown,
    includeBusinessInfo: parsed.includeBusinessInfo,
    lineStockSources: parsed.items.map((item) => item.stockSource)
  });

  return getSaleDetail(saleId);
}

function requireEditableUnpaidInvoice(id: string, tenantId: string): SaleRow {
  const row = requireInvoiceRow(id, tenantId);
  if (row.payment_status === "cancelled") {
    throw new Error("This invoice has been cancelled");
  }
  if (row.amount_paid_cents > 0) {
    throw new Error("This invoice has payments recorded against it and can no longer be edited");
  }
  // Editing restocks every line and deducts the new ones: lines already credited would be counted twice.
  if (saleReturnRepository.countOpenReturnsForSale(id) > 0) {
    throw new Error("This invoice has a credit note and can no longer be edited — issue another credit note instead.");
  }
  return row;
}

/** A fully unpaid invoice can be freely re-priced and re-itemized from live product data — same
 * "nothing committed yet" reasoning quotation-service.ts's updateQuotation uses for drafts, except an
 * invoice's own commitment line is "has any payment been recorded" rather than a status field.
 * Restocks every existing line first, then re-deducts the new cart — same net effect as diffing old
 * vs new quantities, but far simpler, and reuses the exact restock condition
 * invoice-cancellation-service.ts's restockAndMarkCancelled already established (track_stock &&
 * !is_locally_sourced). If the new cart needs more stock than's available, applyValidatedStockMovement
 * throws and the whole transaction rolls back — the old items' restock happens in the SAME
 * transaction, so nothing is left half-adjusted. The invoice's own storefront is fixed at creation,
 * same as a quotation's — parsed.locationId (if sent) is simply never read here. Each line's stock
 * source CAN change on edit: old lines restock to where they came from, new lines deduct from their
 * own source; a line sent without one keeps its matching existing line's (same product + variant). */
export function updateInvoice(id: string, input: unknown): Sale {
  assertMayInvoiceDirectly();
  requirePermission("sales", "edit");
  const parsed: UpdateInvoiceInput = updateInvoiceSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  if (tenantRepository.findTenantRow()?.invoice_edits_disabled) {
    throw new Error("Invoice editing is disabled for this business (Business Profile setting)");
  }
  const row = requireEditableUnpaidInvoice(id, tenantId);

  const customer = customerRepository.findCustomerRowById(parsed.customerId);
  if (!customer || customer.tenant_id !== tenantId) {
    throw new Error("Customer not found");
  }

  const cart = prepareCart(tenantId, parsed.items, {
    serviceCharges: parsed.serviceCharges,
    delivery: parsed.delivery
  });

  const paymentStatus = computePaymentStatus({
    balanceDueCents: cart.grandTotalCents,
    amountPaidCents: 0,
    dueDate: parsed.dueDate,
    cancelled: false
  });

  const employeeId = getCurrentEmployeeId();
  if (!employeeId) {
    throw new Error("You must be signed in to do that");
  }

  const existingItems = saleRepository.findSaleItemDetailRows(id);
  const lineKey = (productId: string, variantKey: string | null | undefined): string => `${productId}:${variantKey ?? ""}`;
  const existingSourceByKey = new Map(
    existingItems.map((item) => [lineKey(item.product_id, item.variant_key), stockSourceOfLocation(item.stock_location_id)])
  );
  const nextLineStockLocationIds = resolveLineStockLocationIds(
    tenantId,
    parsed.items.map((item) => item.stockSource ?? existingSourceByKey.get(lineKey(item.productId, item.variantKey)) ?? "storefront")
  );

  runInTransaction(() => {
    for (const item of existingItems) {
      if (!item.track_stock || item.is_locally_sourced) continue;
      restockInvoiceLineStock({
        tenantId,
        performedBy: employeeId,
        storefrontId: row.location_id,
        stockLocationId: item.stock_location_id,
        productId: item.product_id,
        quantity: item.quantity,
        referenceType: "invoice_edit",
        referenceId: id
      });
    }

    saleRepository.updateInvoiceContentRow({
      id,
      customerId: parsed.customerId,
      transactionType: parsed.transactionType,
      dueDate: parsed.dueDate,
      subtotalCents: cart.subtotalCents,
      discountAmountCents: cart.discountAmountCents,
      taxAmountCents: cart.taxAmountCents,
      grandTotalCents: cart.grandTotalCents,
      balanceDueCents: cart.grandTotalCents,
      paymentStatus,
      invoiceNotes: parsed.invoiceNotes,
      notesSections: parsed.notesSections,
      includeTaxBreakdown: parsed.includeTaxBreakdown,
      includeBusinessInfo: parsed.includeBusinessInfo
    });

    saleRepository.deleteSaleItemsForSaleRow(id);
    for (const [index, item] of cart.items.entries()) {
      const stockLocationId = nextLineStockLocationIds[index] ?? null;
      saleRepository.insertSaleItemRow({
        id: `sale_item_${randomUUID()}`,
        saleId: id,
        productId: item.product.id,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        discountAmountCents: item.discountAmountCents,
        taxType: item.taxType,
        taxAmountCents: item.taxAmountCents,
        lineTotalCents: item.lineTotalCents,
        isLocallySourced: item.isLocallySourced,
        localCostCents: item.localCostCents,
        localSupplierId: item.localSupplierId,
        sectionLabel: item.sectionLabel,
        variantKey: item.variantKey,
        variantLabel: item.variantLabel,
        unitCode: item.unitCode,
        unitFactor: item.unitFactor,
        stockLocationId
      });

      if (item.product.track_stock && !item.isLocallySourced) {
        deductInvoiceLineStock({
          tenantId,
          employeeId,
          storefrontId: row.location_id,
          stockLocationId,
          productId: item.product.id,
          quantity: item.quantity,
          saleId: id
        });
      }
    }

    serviceChargeRepository.deleteServiceChargesForSaleRow(id);
    deliveryNoteRepository.deleteDeliveryNoteForSaleRow(id);
    persistCartExtras(tenantId, { saleId: id }, cart);
  });

  return getSaleDetail(id);
}

/** Appends a payment to the invoice's history and recalculates the outstanding balance and status. */
export function recordInvoicePayment(saleId: string, input: unknown): Sale {
  requirePermission("sales", "edit");
  const parsed = recordPaymentSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  assertStrictVerification(requireInvoiceRow(saleId, tenantId).location_id, input);
  return stampSaleVerifications(applyPayment(tenantId, saleId, parsed), input);
}

/** Records a final payment for the exact remaining balance, keeping the payment ledger complete. */
export function markInvoicePaid(saleId: string, input: unknown): Sale {
  requirePermission("sales", "edit");
  const parsed = markPaidSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  const row = requireInvoiceRow(saleId, tenantId);
  assertStrictVerification(row.location_id, input);

  return stampSaleVerifications(
    applyPayment(tenantId, saleId, {
      paymentMethodId: parsed.paymentMethodId,
      amountCents: row.balance_due_cents,
      reference: parsed.reference,
      notes: parsed.notes
    }),
    input
  );
}

// Direct invoice cancellation (restock + refund) now lives in invoice-cancellation-service.ts's
// cancelInvoiceDirect — moved out of this file specifically to avoid a circular import (that service
// needs requireInvoiceRow from here; this file calling back into it would create a cycle).

/** Creates a fresh unpaid invoice with the same customer, items, and terms — for recurring billing.
 * No storefront prompt needed even for a no-branch (Super Admin) session — the duplicate belongs at
 * the SAME storefront as the original, same as how converting a quotation auto-uses its own
 * storefront (see requireAcceptedQuotationAtActiveBranch). */
export function duplicateInvoice(saleId: string): Sale {
  assertMayInvoiceDirectly();
  requirePermission("sales", "create");
  const original = getSaleDetail(saleId);
  const { tenantId, employeeId, locationId } = requireActiveSession(original.locationId);
  if (!original.invoiceNumber) {
    throw new Error("This sale is not an invoice");
  }
  if (!original.customerId) {
    throw new Error("The original invoice has no customer to bill");
  }

  const termDays =
    original.invoiceDate && original.dueDate ? diffDays(original.dueDate, original.invoiceDate) : 30;
  const newInvoiceDate = new Date().toISOString();
  const newDueDate = addDaysIso(newInvoiceDate, termDays > 0 ? termDays : 30);

  const cart = prepareCart(
    tenantId,
    original.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      discountAmountCents: item.discountAmountCents,
      // Carried over from the original invoice, not re-decided — the duplicate is billing the same
      // goods from the same source at the same price, same as it keeps the same products/quantities.
      // Without this, prepareCart would silently re-price every line from the product's CURRENT
      // price, the exact bug fixed in invoiceCartItemSchema (see that field's own comment).
      unitPriceCents: item.unitPriceCents,
      unitCode: item.unitCode,
      isLocallySourced: item.isLocallySourced,
      localCostCents: item.localCostCents ?? undefined,
      localSupplierId: item.localSupplierId,
      // Same reasoning as unitPriceCents above — without this, prepareCart would silently re-derive
      // this line's VAT mode from the product's CURRENT default instead of keeping whatever mode the
      // original invoice actually used. Derived the same way computeTaxBreakdown does
      // (tax-calculation.ts): compare the frozen gross against the frozen taxable amount.
      taxInclusiveOverride:
        item.taxType === "vat" ? item.lineTotalCents <= Math.round(item.unitPriceCents * item.quantity) - item.discountAmountCents : null,
      // Carried over, not re-decided — same "duplicate is a faithful copy" reasoning as
      // taxInclusiveOverride above.
      sectionLabel: item.sectionLabel,
      variantKey: item.variantKey
    })),
    { serviceCharges: original.serviceCharges, delivery: original.delivery }
  );

  const saleId2 = insertInvoiceFromCart({
    tenantId,
    employeeId,
    locationId,
    customerId: original.customerId,
    transactionType: original.transactionType,
    dueDate: newDueDate,
    invoiceNotes: original.invoiceNotes,
    notesSections: original.notesSections,
    cart,
    initialPayment: null,
    // Carried over, not re-decided — same "duplicate is a faithful copy" reasoning as unitPriceCents
    // above, not the schema's own default.
    includeTaxBreakdown: original.includeTaxBreakdown,
    includeBusinessInfo: original.includeBusinessInfo,
    // Carried over too — unless the admin has since switched the Main Store toggle off, in which case
    // the duplicate falls back to the storefront instead of failing outright.
    lineStockSources: original.items.map((item) =>
      tenantRepository.findTenantRow()?.invoice_stock_from_main_store ? item.stockSource : "storefront"
    )
  });

  return getSaleDetail(saleId2);
}
