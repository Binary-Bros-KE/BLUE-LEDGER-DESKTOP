import * as tenantRepository from "@main/database/repositories/tenant-repository";
import { getCurrentIsSuperAdmin, hasPermission } from "@main/services/auth-service";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

// Customer Order Requests (custom profile "orderApprovals"; order-request-service.ts) — the local
// guards this PC applies before writing anything, mirroring SERVER's own. Kept apart from
// order-request-service.ts so the sale and invoice services can import them without pulling in sync.

/** Whether this business runs Customer Order Requests at all. */
export function orderApprovalsOn(): boolean {
  return hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "orderApprovals");
}

/** Every other way of creating or changing an invoice (new, edit, quotation → invoice):
 * with Customer Order Requests on, only someone who can approve them does it directly. Mirrors
 * SERVER's assertMayInvoiceDirectly, checked here because this PC writes invoices locally first. */
export function assertMayInvoiceDirectly(): void {
  if (orderApprovalsOn() && !hasPermission("order_requests", "approve")) {
    throw new Error("Orders at this business need approval: place a Customer Order Request instead.");
  }
}

/** Custom profile feature "receiptApprovals": Goods Received notes from anyone but a Super Admin go to
 * SERVER for approval (order-request-service.ts sendReceiptForApproval), and no stock is ever moved
 * by hand on this PC by them. */
export function receiptApprovalsOn(): boolean {
  return hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "receiptApprovals");
}

/** Whether this person's Goods Received notes wait for a Super Admin's approval. */
export function receiptsNeedApproval(): boolean {
  return receiptApprovalsOn() && !getCurrentIsSuperAdmin();
}

/** Every way of changing stock by hand (adjust, opening stock, Main Store receive / distribute /
 * damage, a Goods Received note recorded here). Mirrors SERVER's assertMayChangeStockByHand. */
export function assertMayChangeStockByHand(): void {
  if (receiptsNeedApproval()) {
    throw new Error("Only a Super Admin changes stock by hand here. Record it in Goods Received for approval.");
  }
}

/** Custom profile feature "superAdminPayments": only a Super Admin records a payment on an existing
 * invoice. Money taken when an order is placed (cash before delivery) is the order's own initial
 * payment, made on SERVER. Mirrors SERVER's assertMayRecordPayment. */
export function mayRecordInvoicePayments(): boolean {
  return getCurrentIsSuperAdmin() || !hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "superAdminPayments");
}

/** Custom profile "superAdminExports": only a Super Admin exports files (lists, reports, Excel) and
 * generates customer statements. */
export function assertMayExport(): void {
  if (!getCurrentIsSuperAdmin() && hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "superAdminExports")) {
    throw new Error("Only a Super Admin can export files at this business");
  }
}

/** Custom profile "superAdminPurchaseLedger": purchase movements show in the Stock Ledger to a Super
 * Admin only (SERVER leaves them out of the phone's ledger the same way). */
export function hidesPurchaseMoves(): boolean {
  return !getCurrentIsSuperAdmin() && hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "superAdminPurchaseLedger");
}

/** Custom profile feature: the Main Store sends stock out only through a stock request or Goods
 * Received (each with its own record). Mirrors SERVER's recordStockTransfer check. */
export function mainStoreOutViaRequestsOn(): boolean {
  return hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "mainStoreOutViaRequests");
}

export function assertNotOutOfMainStore(fromLocationType: string | undefined, toLocationType: string | undefined): void {
  if (mainStoreOutViaRequestsOn() && fromLocationType === "distribution_center" && toLocationType !== "distribution_center") {
    throw new Error("Stock leaves the Main Store through a stock request or Goods Received, not a transfer");
  }
}

export function assertMayRecordPayment(): void {
  if (!mayRecordInvoicePayments()) throw new Error("Only a Super Admin records payments on invoices at this business");
}

/** With Customer Order Requests on, every sale is an order request: no checkout (cash) sales and no
 * quotation → sale. Mirrors SERVER's requireCheckoutSelling. */
export function assertCheckoutSelling(): void {
  if (orderApprovalsOn()) {
    throw new Error("Sales at this business go through Customer Order Requests: place an order request instead.");
  }
}
