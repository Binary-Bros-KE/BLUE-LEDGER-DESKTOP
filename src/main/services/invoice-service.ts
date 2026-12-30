import { assertWithinCreditLimit } from "@main/services/credit-limit-guard";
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
import { isRepeatPayment } from "@shared/lib/repeat-payment";
import { hasWithholding, isWithholdingPayment, WITHHOLDING_VAT_METHOD_ID, WITHHOLDING_VAT_METHOD_NAME, withholdingVatCents } from "@shared/lib/withholding-vat";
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
import { assertMayInvoiceDirectly, assertMayRecordPayment } from "@main/services/order-approvals-guard";

const markPaidSchema = z.object({
  paymentMethodId: z.string().trim().min(1, "Select a payment method"),
  reference: optionalText(120),
  notes: optionalText(500)
});

/** Withholding VAT still to be taken on an invoice (shared/lib/withholding-vat.ts): 0 unless its
 * customer withholds and none has been taken yet. */
export function suggestedWithholdingCents(row: SaleRow, tenantId: string): number {
  if (!row.customer_id || hasWithholding(JSON.parse(row.payments))) return 0;
  const customer = customerRepository.findCustomerRowById(row.customer_id);
  if (!customer || customer.tenant_id !== tenantId || customer.withholds_vat !== 1) return 0;
  return withholdingVatCents(row.tax_amount_cents, getCurrentTenant().vatRatePercent, row.balance_due_cents);
}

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
  payment: {
    paymentMethodId: string;
    amountCents: number;
    reference: string | null;
    notes: string | null;
    /** Withholding VAT kept with this payment; undefined = the customer's 2% when they withhold, as
     * much as fits beside the cash (shared/lib/withholding-vat.ts). */
    withheldVatCents?: number | undefined;
    withholdingCertificate?: string | null | undefined;
  }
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
  // A second tap of the same payment (same amount, method and reference within a minute) is the
  // first one again, not new money: nothing is added.
  if (isRepeatPayment(JSON.parse(row.payments) as SalePayment[], payment)) {
    return getSaleDetail(saleId);
  }
  if (row.balance_due_cents <= 0) {
    throw new Error("This invoice is already fully paid");
  }
  const suggested = suggestedWithholdingCents(row, tenantId);
  const withheldCents =
    payment.withheldVatCents === undefined ? Math.min(suggested, Math.max(0, row.balance_due_cents - payment.amountCents)) : payment.withheldVatCents;
  if (withheldCents > 0 && suggested === 0) {
    throw new Error("This customer isn't set to withhold VAT, or it was already taken on this invoice");
  }
  if (payment.amountCents + withheldCents > row.balance_due_cents) {
    throw new Error(
      withheldCents > 0
        ? `The payment and the withholding VAT together exceed the outstanding balance of ${(row.balance_due_cents / 100).toFixed(2)}`
        : `Amount exceeds the outstanding balance of ${(row.balance_due_cents / 100).toFixed(2)}`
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
  // Withheld VAT settles its share of the invoice as its own entry, never as money received.
  const withholdingEntry: SalePayment | null =
    withheldCents > 0
      ? {
          id: `${newPayment.id}_wht`,
          paymentMethodId: WITHHOLDING_VAT_METHOD_ID,
          paymentMethodName: WITHHOLDING_VAT_METHOD_NAME,
          amountCents: withheldCents,
          reference: payment.withholdingCertificate || null,
          receivedBy: employeeId,
          receivedByName,
          receivedAt: now,
          notes: null
        }
      : null;
  const payments = [...existingPayments, ...(withholdingEntry ? [withholdingEntry] : []), newPayment];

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

  // Credit limit is a record-keeping field only (a tester once lost real form progress when it blocked),
  // except with custom profile "creditLimitEnforced": then it is a hard stop. The form pre-checks it,
  // so a refusal keeps what was typed.
  assertWithinCreditLimit(input.customerId, balanceDueCents);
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
  assertWithinCreditLimit(parsed.customerId, cart.grandTotalCents, {
    exceptSaleId: id,
    previousCents: row.customer_id === parsed.customerId ? row.balance_due_cents : 0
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
  assertMayRecordPayment();
  const parsed = recordPaymentSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  assertStrictVerification(requireInvoiceRow(saleId, tenantId).location_id, input);
  return stampSaleVerifications(applyPayment(tenantId, saleId, parsed), input);
}

/** Records a final payment for the exact remaining balance, keeping the payment ledger complete. */
export function markInvoicePaid(saleId: string, input: unknown): Sale {
  requirePermission("sales", "edit");
  assertMayRecordPayment();
  const parsed = markPaidSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  const row = requireInvoiceRow(saleId, tenantId);
  assertStrictVerification(row.location_id, input);

  // A withholding customer pays the balance less the 2% they keep, recorded with it.
  const withheld = suggestedWithholdingCents(row, tenantId);
  return stampSaleVerifications(
    applyPayment(tenantId, saleId, {
      paymentMethodId: parsed.paymentMethodId,
      amountCents: row.balance_due_cents - withheld,
      reference: parsed.reference,
      notes: parsed.notes,
      withheldVatCents: withheld
    }),
    input
  );
}

/** The KRA certificate number for an invoice's withholding VAT, once the customer sends it. */
export function setWithholdingCertificate(saleId: string, certificate: string): Sale {
  requirePermission("sales", "edit");
  const { tenantId } = getCurrentTenant();
  const row = requireInvoiceRow(saleId, tenantId);
  const payments = JSON.parse(row.payments) as SalePayment[];
  if (!payments.some(isWithholdingPayment)) throw new Error("This invoice has no withholding VAT");
  saleRepository.appendPaymentToSaleRow({
    id: saleId,
    payments: payments.map((p) => (isWithholdingPayment(p) ? { ...p, reference: certificate.trim() || null } : p)),
    amountPaidCents: row.amount_paid_cents,
    balanceDueCents: row.balance_due_cents,
    paymentStatus: row.payment_status as Parameters<typeof saleRepository.appendPaymentToSaleRow>[0]["paymentStatus"]
  });
  return getSaleDetail(saleId);
}

/** What Record Payment pre-fills as withholding VAT for this invoice (0 = none). */
export function invoiceSuggestedWithholding(saleId: string): number {
  const { tenantId } = getCurrentTenant();
  return suggestedWithholdingCents(requireInvoiceRow(saleId, tenantId), tenantId);
}

// Direct invoice cancellation (restock + refund) now lives in invoice-cancellation-service.ts's
// cancelInvoiceDirect — moved out of this file specifically to avoid a circular import (that service
// needs requireInvoiceRow from here; this file calling back into it would create a cycle).

