import { randomUUID } from "node:crypto";
import * as expenseCategoryRepository from "@main/database/repositories/expense-category-repository";
import * as expenseRepository from "@main/database/repositories/expense-repository";
import * as locationRepository from "@main/database/repositories/location-repository";
import * as paymentMethodRepository from "@main/database/repositories/payment-method-repository";
import * as purchaseRepository from "@main/database/repositories/purchase-repository";
import * as riderRepository from "@main/database/repositories/rider-repository";
import { getCurrentBranchScope, getCurrentEmployeeId, getSession, hasPermission, requirePermission } from "@main/services/auth-service";
import * as tenantRepository from "@main/database/repositories/tenant-repository";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import { generateDocumentNumber } from "@main/services/document-number-service";
import { findOrCreateExpenseCategoryByName } from "@main/services/expense-category-service";
import { deleteManagedExpenseAttachment } from "@main/services/image-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import type { DeliveryInput } from "@shared/schemas/charges";
import { expenseInputSchema, type ExpenseInput } from "@shared/schemas/expense";
import { isStorefrontType, type LocationType } from "@shared/types/location";
import type { Expense, ExpenseSummary } from "@shared/types/expense";

/** Name of the auto-created category used by createDeliveryCostExpenseIfNeeded — deliberately a
 * plain constant, not tenant-configurable, matching the client's own naming ask verbatim. */
const DELIVERY_COST_CATEGORY_NAME = "Delivery Costs";

/** Name of the auto-created category used by createShippingCostExpenseIfNeeded — the purchases-side
 * mirror of DELIVERY_COST_CATEGORY_NAME, kept as its own category since it's an inbound/purchasing
 * cost rather than an outbound/sales one. */
const SHIPPING_COST_CATEGORY_NAME = "Shipping Costs";

function generateExpenseNumber(tenantId: string): string {
  return generateDocumentNumber({
    tenantId,
    prefix: "EXP",
    digits: 6,
    existingNumbers: expenseRepository.findMaxExpenseNumberRow(tenantId)
  });
}

// Exported for local-purchase-service.ts to reuse verbatim — same table, same validation rules,
// just a different `kind` and permission module gating who can call in.
export function assertCategoryExists(tenantId: string, categoryId: string): void {
  const row = expenseCategoryRepository.findExpenseCategoryRowById(categoryId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Expense category not found");
  }
}

export function assertStorefrontBelongsToTenant(tenantId: string, storefrontId: string): void {
  const row = locationRepository.findLocationRowById(storefrontId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Selected storefront was not found");
  }
}

/** A branch-scoped caller (a Manager) can only ever record or edit an expense against THEIR OWN
 * storefront — never a different one. Only Super Admin (no branch assigned) can pick freely. */
export function assertExpenseStorefrontAssignmentAllowed(storefrontId: string, branchScope: string | null): void {
  if (!branchScope) return;
  if (storefrontId !== branchScope) {
    throw new Error("You can only record expenses for your own storefront");
  }
}

export function assertValidPaymentMethod(tenantId: string, input: ExpenseInput): void {
  const method = paymentMethodRepository.findPaymentMethodRowById(input.paymentMethodId);
  if (!method || method.tenant_id !== tenantId) {
    throw new Error("Payment method not found");
  }
  if (!method.is_active) {
    throw new Error(`"${method.name}" is not active`);
  }
  if (method.requires_reference && !input.reference) {
    throw new Error(`${method.name} requires a transaction/reference number`);
  }
}


function getExpenseDetail(id: string): Expense {
  const row = expenseRepository.findExpenseDetailRowById(id);
  if (!row) {
    throw new Error("Expense not found");
  }
  return expenseRepository.mapExpenseDetailRow(row);
}

/** Tenant-wide by default; branch-scoped to the caller's assigned location like Sales/Purchases. */
export function listExpenses(): Expense[] {
  requirePermission("expenses", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  // Unfiltered (null kind) deliberately — whoever holds "expenses" needs full financial visibility,
  // including local purchases, not just formal ones. Local Purchases' own view is the narrow one.
  return expenseRepository
    .findAllExpenseDetailRows(tenantId, locationId, null, ownExpensesOnly())
    .map(expenseRepository.mapExpenseDetailRow);
}

/** Custom profile feature "expenseApprovals": someone who can't approve expenses sees (and changes)
 * only the ones they recorded — the employee id to filter on, or null for everyone else. Mirrors
 * SERVER's mobile-expenses-service.ts ownExpensesOnly. */
function ownExpensesOnly(): string | null {
  return needsExpenseApproval() ? getCurrentEmployeeId() : null;
}

function assertOwnExpense(createdBy: string | null): void {
  const own = ownExpensesOnly();
  if (own && createdBy !== own) throw new Error("You can only open expenses you recorded");
}

export function getExpenseSummary(): ExpenseSummary {
  requirePermission("expenses", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  const own = ownExpensesOnly();
  const totals = expenseRepository.findExpenseSummaryRow(tenantId, locationId, null, own);
  const byCategory = expenseRepository
    .findExpenseCategoryBreakdownRows(tenantId, locationId, null, own)
    .map(expenseRepository.mapExpenseCategoryBreakdownRow);

  return {
    todayCents: totals.today_cents,
    thisMonthCents: totals.this_month_cents,
    totalCents: totals.total_cents,
    byCategory
  };
}

export function getExpense(id: string): Expense {
  requirePermission("expenses", "view");
  const expense = getExpenseDetail(id);
  assertExpenseStorefrontAssignmentAllowed(expense.storefrontId, getCurrentBranchScope());
  assertOwnExpense(expense.createdBy);
  return expense;
}

/** Custom profile feature "expenseServiceProvider": a hand-recorded expense names who was paid. */
function requireServiceProvider(parsed: ExpenseInput): void {
  if (parsed.serviceProvider?.trim()) return;
  const codes = tenantRepository.customProfileCodes(tenantRepository.findTenantRow());
  if (hasProfileFeature(codes, "expenseServiceProvider")) throw new Error("Enter the service provider (who was paid)");
}

export function createExpense(input: unknown): Expense {
  requirePermission("expenses", "create");
  const parsed: ExpenseInput = expenseInputSchema.parse(input);
  requireServiceProvider(parsed);
  const { tenantId } = getCurrentTenant();
  const employeeId = getCurrentEmployeeId();

  assertCategoryExists(tenantId, parsed.categoryId);
  assertStorefrontBelongsToTenant(tenantId, parsed.storefrontId);
  assertExpenseStorefrontAssignmentAllowed(parsed.storefrontId, getCurrentBranchScope());
  assertValidPaymentMethod(tenantId, parsed);

  const row = expenseRepository.insertExpenseRow({
    ...withoutPaymentMessageUnlessApprover(parsed),
    id: `expense_${randomUUID()}`,
    tenantId,
    kind: "general",
    expenseNumber: generateExpenseNumber(tenantId),
    createdBy: employeeId
  });
  if (needsExpenseApproval()) {
    expenseRepository.setExpenseApprovalRow(row.id, { status: "pending", decidedBy: null, decidedAt: null, note: null });
  }
  return getExpenseDetail(row.id);
}

/** Custom profile feature "expenseApprovals": an expense recorded or changed by someone who can't
 * approve expenses (Approvals → Approve) waits for approval, and counts nowhere until approved.
 * Mirrors SERVER's mobile-expenses-service.ts. Expenses the system records itself (delivery and
 * shipping costs, recurring bills, local purchases) never wait. */
function needsExpenseApproval(): boolean {
  const codes = tenantRepository.customProfileCodes(tenantRepository.findTenantRow());
  return hasProfileFeature(codes, "expenseApprovals") && !hasPermission("approvals", "approve");
}

/** The payment message (custom profile feature "expenseAdvanceFields") is an approver's to write:
 * anyone else's is dropped, so an edit leaves the one already there. */
function withoutPaymentMessageUnlessApprover(parsed: ExpenseInput): ExpenseInput {
  if (hasPermission("approvals", "approve")) return parsed;
  const { paymentMessage: _dropped, ...rest } = parsed;
  return rest;
}

/** Approves or rejects an expense waiting for approval — once (only a pending one changes). An
 * approval can attach the payment message. */
export function decideExpense(id: string, decision: "approved" | "rejected", note: string | null, paymentMessage?: string | null): Expense {
  requirePermission("approvals", "approve");
  if (decision === "rejected" && !note?.trim()) throw new Error("Give a reason for rejecting it");
  const { tenantId } = getCurrentTenant();
  const existing = expenseRepository.findExpenseRowById(id);
  if (!existing || existing.tenant_id !== tenantId) throw new Error("Expense not found");
  const session = getSession();
  const decidedBy = session ? `${session.employee.firstName} ${session.employee.lastName}`.trim() : null;
  const changed = expenseRepository.setExpenseApprovalRow(
    id,
    {
      status: decision,
      decidedBy,
      decidedAt: new Date().toISOString(),
      note: note?.trim() || null,
      paymentMessage: decision === "approved" ? paymentMessage?.trim().slice(0, 2000) || null : null
    },
    true
  );
  if (changed === 0) throw new Error(`This expense is already ${existing.approval_status}.`);
  return getExpenseDetail(id);
}

/** Encodes exactly what the client asked for into the expense's own description field (expenses
 * have no separate "notes" field — description is the closest, free-text, 1000-char one) so the
 * delivery cost record is self-explanatory on its own, without needing to cross-reference the
 * originating sale/invoice: which document it came from, who the customer was, and the delivery's
 * own recipient/address/rider — the same fields a staff member would want if reviewing this expense
 * weeks later with no other context open. */
function buildDeliveryExpenseDescription(params: {
  documentNumber: string | null;
  customerName: string | null;
  delivery: DeliveryInput;
}): string {
  const lines: string[] = [];
  if (params.documentNumber) lines.push(`Sale: ${params.documentNumber}`);
  lines.push(`Customer: ${params.customerName ?? "Walk-in Customer"}`);
  lines.push(`Delivered To: ${params.delivery.recipientName}`);
  const addressParts = [params.delivery.physicalAddress, params.delivery.town, params.delivery.country].filter(
    (part): part is string => Boolean(part)
  );
  if (addressParts.length > 0) lines.push(`Address: ${addressParts.join(", ")}`);
  if (params.delivery.riderId) {
    const rider = riderRepository.findRiderRowById(params.delivery.riderId);
    if (rider) lines.push(`Rider: ${rider.name}`);
  }
  if (params.delivery.notes) lines.push(`Notes: ${params.delivery.notes}`);
  return lines.join("\n");
}

/** Falls back to the tenant's own "Cash" payment method — matching how a delivery cost (paid to a
 * rider or courier, out of pocket) is almost always actually settled in practice — then to whatever
 * active payment method exists at all, for the cases createDeliveryCostExpenseIfNeeded now has no
 * document payment to go on (an invoice with no payment yet, a quotation-to-invoice conversion).
 * Every tenant has "Cash" seeded by ensureDefaultPaymentMethods at bootstrap, so
 * the final `null` (genuinely no payment method exists at all) should never actually happen in
 * practice — it's there only so this can never throw. */
function resolveDeliveryExpensePaymentMethodId(tenantId: string, paymentMethodId: string | null): string | null {
  if (paymentMethodId) return paymentMethodId;
  const cash = paymentMethodRepository.findPaymentMethodByCodeRow(tenantId, "CASH");
  if (cash && cash.is_active) return cash.id;
  const anyActive = paymentMethodRepository.findAllPaymentMethodRows(tenantId).find((row) => row.is_active);
  return anyActive?.id ?? null;
}

/**
 * Auto-books the seller's own delivery cost as a real, auditable "Delivery Costs" expense the
 * moment a sale/invoice/quotation-conversion with a delivery is created (or a delivery is attached
 * afterward) — a client-requested alternative to the old behavior of folding delivery cost into a
 * flat, uncategorized "hidden cost" figure on the Sales Report (see report-service.ts's own comment
 * on totalExpensesCents, which no longer counts delivery cost separately to avoid double-deducting
 * it now that it lands here instead). Bypasses requirePermission/getCurrentEmployeeId deliberately —
 * this runs as a side effect of a sale/invoice a cashier just created inside its own transaction, not
 * a standalone user action, so it must not fail just because that cashier individually lacks
 * "expenses:create".
 *
 * Books UNCONDITIONALLY once there's a cost, regardless of the invoice's own payment status — a
 * deliberate client decision: recording a delivery cost means money has already gone out (to a
 * rider, a courier, fuel) the moment it's recorded, whether or not the CUSTOMER has paid the invoice
 * yet. (The delivery FEE charged to the customer is a separate figure that's already folded into the
 * document's own total — nothing to do here.) When the document itself has no payment method to
 * point to (an invoice with no initial payment, a quotation converting straight to invoice), falls back via resolveDeliveryExpensePaymentMethodId instead of skipping.
 *
 * Only genuinely skipped when there's no cost at all. Never called for a delivery still attached to
 * a QUOTATION (as opposed to a sale/invoice) — nothing has actually shipped yet at that stage; the
 * cost only becomes a real expense once/if the quotation converts (see persistCartExtras and
 * quotation-service.ts's buildConversionCart, which is what carries the delivery over into the
 * resulting sale/invoice and triggers this).
 */
export function createDeliveryCostExpenseIfNeeded(params: {
  tenantId: string;
  documentNumber: string | null;
  customerName: string | null;
  delivery: DeliveryInput;
  locationId: string;
  employeeId: string;
  paymentMethodId: string | null;
  date: string;
}): void {
  if (params.delivery.costCents <= 0) return;
  const paymentMethodId = resolveDeliveryExpensePaymentMethodId(params.tenantId, params.paymentMethodId);
  if (!paymentMethodId) return;

  const category = findOrCreateExpenseCategoryByName(params.tenantId, DELIVERY_COST_CATEGORY_NAME);

  expenseRepository.insertExpenseRow({
    id: `expense_${randomUUID()}`,
    tenantId: params.tenantId,
    kind: "general",
    expenseNumber: generateExpenseNumber(params.tenantId),
    createdBy: params.employeeId,
    expenseDate: params.date.slice(0, 10),
    categoryId: category.id,
    amountCents: params.delivery.costCents,
    paidBy: null,
    paymentMethodId,
    storefrontId: params.locationId,
    reference: null,
    description: buildDeliveryExpenseDescription(params),
    attachmentPath: null
  });
}

/**
 * Removes a system-created expense safely across devices. There is no /sync/delete endpoint in this
 * app (see sync-engine.ts's pushOutbox doc comment) — a hard DELETE only ever removes THIS device's
 * own row; the cloud keeps its copy, and every other device would pull it right back on its next
 * cycle, resurrecting an expense the user just removed. This codebase's own established rule (see
 * expense-service.ts's deleteExpense) is: hard-delete only while sync_status is still "pending" (the
 * row has never left this device, so there's nothing anywhere else to leave stale); once synced,
 * archive it instead (status = 'archived', a plain UPDATE that propagates correctly through the
 * normal upsert-sync path) — the financial trail stays intact and every device converges cleanly. */
function removeSystemExpense(row: expenseRepository.ExpenseRow): void {
  if (row.sync_status === "pending") {
    expenseRepository.deleteExpenseRow(row.id);
  } else {
    expenseRepository.setExpenseStatusRow(row.id, "archived");
  }
}

/**
 * The purchases-side mirror of createDeliveryCostExpenseIfNeeded — books the business's own
 * out-of-pocket shipping cost (e.g. paying a courier directly) as a real, auditable "Shipping Costs"
 * expense the moment a purchase order with a shipping cost is placed (or edited while still
 * editable). Client-requested "fee vs cost" split: the shipping FEE (owed to the supplier) is already
 * folded into the purchase's own grand_total_cents — nothing to do here for that. The COST is never
 * owed to anyone but is real money out, so it's booked unconditionally once there's an amount.
 *
 * Unlike a sale/invoice (immutable once completed), a purchase can still be edited while in its
 * editable window (requireEditablePurchase, purchase-service.ts) — so this is idempotent by source:
 * an existing expense for this purchase (see expense-repository.ts's findExpenseRowBySource) gets its
 * amount/description/date updated in place rather than duplicated (and restored to "active" if it had
 * been archived by an earlier cost-removal — see removeSystemExpense); a cost of 0 (removed on edit)
 * removes it via removeSystemExpense, never a raw hard delete. Bypasses requirePermission/
 * getCurrentEmployeeId deliberately, same reasoning as createDeliveryCostExpenseIfNeeded — this is a
 * side effect of a purchase action, not a standalone expense-management action.
 */
export function createShippingCostExpenseIfNeeded(params: {
  tenantId: string;
  purchaseId: string;
  locationId: string;
  employeeId: string | null;
  costCents: number;
  date: string;
}): void {
  const existing = expenseRepository.findExpenseRowBySource(params.tenantId, "purchase", params.purchaseId);

  if (params.costCents <= 0) {
    if (existing) removeSystemExpense(existing);
    return;
  }

  const purchase = purchaseRepository.findPurchaseDetailRowById(params.purchaseId);
  const description = purchase
    ? `Purchase: ${purchase.purchase_number}\nSupplier: ${purchase.supplier_name}`
    : `Purchase: ${params.purchaseId}`;

  if (existing) {
    expenseRepository.updateExpenseAmountRow(existing.id, {
      amountCents: params.costCents,
      description,
      expenseDate: params.date.slice(0, 10)
    });
    // A cost that was previously zeroed out (and archived by removeSystemExpense) is now positive
    // again — bring it back rather than leaving an active-again cost hidden as "archived".
    if (existing.status === "archived") {
      expenseRepository.setExpenseStatusRow(existing.id, "active");
    }
    return;
  }

  const paymentMethodId = resolveDeliveryExpensePaymentMethodId(params.tenantId, null);
  if (!paymentMethodId) return;

  const category = findOrCreateExpenseCategoryByName(params.tenantId, SHIPPING_COST_CATEGORY_NAME);

  expenseRepository.insertExpenseRow({
    id: `expense_${randomUUID()}`,
    tenantId: params.tenantId,
    kind: "general",
    expenseNumber: generateExpenseNumber(params.tenantId),
    createdBy: params.employeeId,
    expenseDate: params.date.slice(0, 10),
    categoryId: category.id,
    amountCents: params.costCents,
    paidBy: null,
    paymentMethodId,
    storefrontId: params.locationId,
    reference: null,
    description,
    attachmentPath: null,
    sourceType: "purchase",
    sourceId: params.purchaseId
  });
}

/** Removes a purchase's linked shipping-cost expense, if one exists — client-confirmed decision:
 * cancelling a purchase (only ever possible before anything's received/paid) reverses its cost
 * expense too, so nothing orphaned survives a cancelled PO. Goes through removeSystemExpense, never
 * a raw hard delete — see its own doc comment for why a synced expense must be archived, not deleted,
 * to avoid a stale cloud copy resurrecting on every other device's next sync. */
export function deleteShippingCostExpenseIfExists(tenantId: string, purchaseId: string): void {
  const existing = expenseRepository.findExpenseRowBySource(tenantId, "purchase", purchaseId);
  if (existing) removeSystemExpense(existing);
}

function requireEditableExpense(id: string, tenantId: string): expenseRepository.ExpenseRow {
  const row = expenseRepository.findExpenseRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Expense not found");
  }
  if (row.status === "archived") {
    throw new Error("Archived expenses can't be edited — restore it first");
  }
  return row;
}

export function updateExpense(id: string, input: unknown): Expense {
  requirePermission("expenses", "edit");
  const parsed: ExpenseInput = expenseInputSchema.parse(input);
  requireServiceProvider(parsed);
  const { tenantId } = getCurrentTenant();
  const existing = requireEditableExpense(id, tenantId);
  assertOwnExpense(existing.created_by);
  const branchScope = getCurrentBranchScope();
  assertExpenseStorefrontAssignmentAllowed(existing.storefront_id as string, branchScope);

  assertCategoryExists(tenantId, parsed.categoryId);
  assertStorefrontBelongsToTenant(tenantId, parsed.storefrontId);
  assertExpenseStorefrontAssignmentAllowed(parsed.storefrontId, branchScope);
  assertValidPaymentMethod(tenantId, parsed);

  if (existing.attachment_path && existing.attachment_path !== parsed.attachmentPath) {
    deleteManagedExpenseAttachment(existing.attachment_path);
  }

  const row = expenseRepository.updateExpenseRow(id, withoutPaymentMessageUnlessApprover(parsed));
  // Changed by someone who can't approve: it waits for approval again.
  if (existing.kind === "general" && needsExpenseApproval()) {
    expenseRepository.setExpenseApprovalRow(id, { status: "pending", decidedBy: null, decidedAt: null, note: null });
  }
  return getExpenseDetail(row.id);
}

/** The soft-delete path — hides the expense from normal views while keeping the financial record
 * intact for audit. Use this once an expense has been synced or might be referenced elsewhere. */
export function archiveExpense(id: string): Expense {
  requirePermission("expenses", "delete");
  assertExpenseStorefrontAssignmentAllowed(getExpenseDetail(id).storefrontId, getCurrentBranchScope());
  assertOwnExpense(getExpenseDetail(id).createdBy);
  const row = expenseRepository.setExpenseStatusRow(id, "archived");
  return getExpenseDetail(row.id);
}

export function restoreExpense(id: string): Expense {
  requirePermission("expenses", "edit");
  assertExpenseStorefrontAssignmentAllowed(getExpenseDetail(id).storefrontId, getCurrentBranchScope());
  assertOwnExpense(getExpenseDetail(id).createdBy);
  const row = expenseRepository.setExpenseStatusRow(id, "active");
  return getExpenseDetail(row.id);
}

/** Permanent deletion is only allowed for expenses that have never synced — once a record has gone
 * to sync (or later, once accounting modules can reference it), archiving is the only option so the
 * financial trail is never silently erased. */
export function deleteExpense(id: string): { id: string } {
  requirePermission("expenses", "delete");
  const { tenantId } = getCurrentTenant();
  const row = expenseRepository.findExpenseRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Expense not found");
  }
  assertExpenseStorefrontAssignmentAllowed(row.storefront_id as string, getCurrentBranchScope());
  assertOwnExpense(row.created_by);
  if (row.sync_status !== "pending") {
    throw new Error("This expense has already been synchronized — archive it instead of deleting");
  }

  if (row.attachment_path) {
    deleteManagedExpenseAttachment(row.attachment_path);
  }
  expenseRepository.deleteExpenseRow(id);
  return { id };
}
