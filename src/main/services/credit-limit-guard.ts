import { getDatabase } from "@main/database/connection";
import * as customerRepository from "@main/database/repositories/customer-repository";
import * as tenantRepository from "@main/database/repositories/tenant-repository";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

// Custom profile "creditLimitEnforced": a customer's credit limit is a hard stop on the invoices this
// PC writes locally (new, edit, quotation → invoice). Mirrors SERVER lib/credit-limit.ts; Customer Order
// Requests are checked by SERVER itself (it also counts orders waiting for approval).

export function creditLimitEnforced(): boolean {
  return hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "creditLimitEnforced");
}

/** What the customer owes on unpaid invoices on this PC, leaving out one invoice (the one being edited). */
function owedCents(customerId: string, exceptSaleId: string | null): number {
  const row = getDatabase()
    .prepare(
      `SELECT COALESCE(SUM(balance_due_cents), 0) AS owed FROM sales
       WHERE customer_id = ? AND invoice_number IS NOT NULL AND payment_status NOT IN ('paid', 'cancelled') AND id != ?`
    )
    .get(customerId, exceptSaleId ?? "") as { owed: number };
  return Math.max(0, row.owed);
}

function money(currency: string, cents: number): string {
  return `${currency} ${(cents / 100).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;
}

/** Refuses when `addingCents` unpaid would take the customer above their limit. An edit that doesn't
 * raise what the document leaves unpaid (`previousCents`) always goes through. */
export function assertWithinCreditLimit(
  customerId: string | null,
  addingCents: number,
  options: { exceptSaleId?: string | null; previousCents?: number } = {}
): void {
  if (!customerId || addingCents <= 0 || addingCents <= (options.previousCents ?? 0)) return;
  if (!creditLimitEnforced()) return;
  const customer = customerRepository.findCustomerRowById(customerId);
  const limit = customer?.credit_limit_cents ?? null;
  if (limit === null) return;
  const used = owedCents(customerId, options.exceptSaleId ?? null);
  if (used + addingCents <= limit) return;
  const currency = tenantRepository.findTenantRow()?.currency ?? "KES";
  throw new Error(
    `Credit limit reached: ${customer?.name ?? "this customer"} has a limit of ${money(currency, limit)} and already owes ${money(currency, used)}` +
      ` (available ${money(currency, Math.max(0, limit - used))}). This would add ${money(currency, addingCents)} on credit. Reduce the invoice, take payment first, or raise the limit.`
  );
}
