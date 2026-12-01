import * as tenantRepository from "@main/database/repositories/tenant-repository";
import { hasPermission } from "@main/services/auth-service";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

// Customer Order Requests (custom profile "orderApprovals"; order-request-service.ts) — the local
// guards this PC applies before writing anything, mirroring SERVER's own. Kept apart from
// order-request-service.ts so the sale and invoice services can import them without pulling in sync.

/** Whether this business runs Customer Order Requests at all. */
export function orderApprovalsOn(): boolean {
  return hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "orderApprovals");
}

/** Every other way of creating or changing an invoice (new, edit, duplicate, quotation → invoice):
 * with Customer Order Requests on, only someone who can approve them does it directly. Mirrors
 * SERVER's assertMayInvoiceDirectly, checked here because this PC writes invoices locally first. */
export function assertMayInvoiceDirectly(): void {
  if (orderApprovalsOn() && !hasPermission("order_requests", "approve")) {
    throw new Error("Orders at this business need approval: place a Customer Order Request instead.");
  }
}

/** With Customer Order Requests on, every sale is an order request: no checkout (cash) sales and no
 * quotation → sale. Mirrors SERVER's requireCheckoutSelling. */
export function assertCheckoutSelling(): void {
  if (orderApprovalsOn()) {
    throw new Error("Sales at this business go through Customer Order Requests: place an order request instead.");
  }
}
