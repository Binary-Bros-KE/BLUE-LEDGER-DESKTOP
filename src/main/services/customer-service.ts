import { randomUUID } from "node:crypto";
import * as customerRepository from "@main/database/repositories/customer-repository";
import { getCurrentBranchScope, getCurrentEmployeeId, getCurrentIsSuperAdmin, hasPermission, requirePermission } from "@main/services/auth-service";
import * as tenantRepository from "@main/database/repositories/tenant-repository";
import { getDatabase } from "@main/database/connection";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import { generateDocumentNumber } from "@main/services/document-number-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import { customerInputSchema } from "@shared/schemas/customer";
import type { Customer, CustomerStatus } from "@shared/types/customer";
import { resolveLocalRef } from "@main/services/sync-engine";

/** Device-tagged (e.g. "CUST-D1-00042") — see generateDocumentNumber's own doc comment. Two
 * offline devices independently incrementing a plain local max used to be able to mint the exact
 * same code for two different real customers; the device tag makes that structurally impossible. */
function generateCustomerCode(tenantId: string): string {
  return generateDocumentNumber({
    tenantId,
    prefix: "CUST",
    digits: 5,
    existingNumbers: customerRepository.findMaxCustomerCodeRow(tenantId)
  });
}

function assertUniquePhone(tenantId: string, phone: string, excludeId?: string): void {
  const existing = customerRepository.findCustomerByPhoneRow(tenantId, phone, excludeId);
  if (existing) {
    throw new Error(`A customer with phone "${phone}" already exists: ${existing.name}`);
  }
}

/**
 * Custom profile feature "ownRecordsOnly": someone who can't approve orders (a Super Admin can)
 * only sees, changes and uses the customers they created — the employee id to restrict to, or null.
 * Mirrors SERVER's lib/own-records.ts, which also guards the orders placed with them.
 */
export function ownCustomersOnly(): string | null {
  const codes = tenantRepository.customProfileCodes(tenantRepository.findTenantRow());
  if (!hasProfileFeature(codes, "ownRecordsOnly") || hasPermission("order_requests", "approve")) return null;
  return getCurrentEmployeeId();
}

/** Everyone handling a customer, as local employee ids: who created it, then the others (SERVER
 * Customer.handlerIds, synced as cloud ids). */
function handlersOf(row: Pick<customerRepository.CustomerRow, "created_by" | "handler_ids">): string[] {
  let others: unknown = [];
  try {
    others = JSON.parse(row.handler_ids ?? "[]");
  } catch {
    others = [];
  }
  const local = (Array.isArray(others) ? others : []).map((id) => resolveLocalRef("employees", id)).filter((id): id is string => typeof id === "string" && id !== "");
  return [...new Set([row.created_by, ...local].filter((id): id is string => Boolean(id)))];
}

function assertOwnCustomer(row: Pick<customerRepository.CustomerRow, "created_by" | "handler_ids"> | null | undefined): void {
  const own = ownCustomersOnly();
  if (own && !(row && handlersOf(row).includes(own))) throw new Error("You can only use your own customers");
}

export function listCustomers(): Customer[] {
  requirePermission("customers", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  const own = ownCustomersOnly();
  // Custom profile feature "ownRecordsOnly": customers belong to salespeople, shown by first name.
  const showSalesPeople = hasProfileFeature(tenantRepository.customProfileCodes(tenantRepository.findTenantRow()), "ownRecordsOnly");
  const firstNames = showSalesPeople
    ? new Map(
        (getDatabase().prepare("SELECT id, first_name FROM employees WHERE tenant_id = ?").all(tenantId) as Array<{ id: string; first_name: string }>).map(
          (employee) => [employee.id, employee.first_name.trim()]
        )
      )
    : new Map<string, string>();
  return customerRepository
    .findAllCustomerRows(tenantId, locationId)
    .filter((row) => !own || handlersOf(row).includes(own))
    .map((row) => ({
      ...customerRepository.mapCustomerRow(row),
      ...(showSalesPeople
        ? { salesPeople: handlersOf(row).map((id) => firstNames.get(id)).filter((name): name is string => Boolean(name)) }
        : {})
    }));
}

export function getCustomer(id: string): Customer {
  requirePermission("customers", "view");
  const row = customerRepository.findCustomerRowById(id);
  if (!row) {
    throw new Error("Customer not found");
  }
  assertOwnCustomer(row);
  return customerRepository.mapCustomerRow(row);
}

/** Custom profile "customerPaymentTerms": a customer's default terms are set only by a Super Admin or
 * someone who approves orders (SERVER: whoever may assign salespeople); anyone else's value is dropped. */
function withoutTermsUnlessAllowed<T extends { paymentTermsDays?: number | null | undefined }>(parsed: T): T {
  if (getCurrentIsSuperAdmin() || hasPermission("order_requests", "approve")) return parsed;
  const { paymentTermsDays: _ignored, ...rest } = parsed;
  return rest as T;
}

export function createCustomer(input: unknown): Customer {
  requirePermission("customers", "create");
  const parsed = withoutTermsUnlessAllowed(customerInputSchema.parse(input));
  const { tenantId } = getCurrentTenant();

  assertUniquePhone(tenantId, parsed.phone);

  const id = `customer_${randomUUID()}`;
  customerRepository.insertCustomerRow({
    ...parsed,
    id,
    tenantId,
    customerCode: generateCustomerCode(tenantId),
    locationId: getCurrentBranchScope()
  });
  // Who created it (migration 123), before its first sync picks it up.
  getDatabase().prepare("UPDATE customers SET created_by = ? WHERE id = ?").run(getCurrentEmployeeId(), id);
  const row = customerRepository.findCustomerRowById(id);
  if (!row) throw new Error("Customer not found after creating it");
  return customerRepository.mapCustomerRow(row);
}

export function updateCustomer(id: string, input: unknown): Customer {
  requirePermission("customers", "edit");
  const parsed = withoutTermsUnlessAllowed(customerInputSchema.parse(input));
  const existing = customerRepository.findCustomerRowById(id);
  if (!existing) {
    throw new Error("Customer not found");
  }
  assertOwnCustomer(existing);

  assertUniquePhone(existing.tenant_id, parsed.phone, id);

  const row = customerRepository.updateCustomerRow(id, parsed);
  return customerRepository.mapCustomerRow(row);
}

export function setCustomerStatus(id: string, status: CustomerStatus): Customer {
  requirePermission("customers", "edit");
  assertOwnCustomer(customerRepository.findCustomerRowById(id));
  const row = customerRepository.setCustomerStatusRow(id, status);
  return customerRepository.mapCustomerRow(row);
}
