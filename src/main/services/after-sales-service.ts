import { ownCustomersOnly } from "@main/services/customer-service";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDatabase, runInTransaction } from "@main/database/connection";
import {
  requirePermission,
  getCurrentEmployeeId,
  getCurrentEmployeeName
} from "@main/services/auth-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import {
  afterSalesAdvanceSchema,
  afterSalesInputSchema,
  assertAfterSalesDates
} from "@shared/schemas/after-sales";
import {
  assertAfterSalesTransition,
  type AfterSalesCase,
  type AfterSalesLookups
} from "@shared/types/after-sales";
import {
  findAfterSalesRow,
  mapAfterSalesRow,
  saveAfterSalesRow,
  type AfterSalesRow
} from "@main/database/repositories/after-sales-repository";
function existing(id: string): AfterSalesCase {
  const { tenantId } = getCurrentTenant();
  const row = findAfterSalesRow(id);
  if (!row || row.tenant_id !== tenantId) throw new Error("After sales service not found");
  const own = ownCustomersOnly();
  if (own) {
    const customer = getDatabase()
      .prepare("SELECT created_by FROM customers WHERE id=? AND tenant_id=?")
      .get(row.customer_id, tenantId) as { created_by: string | null } | undefined;
    if (customer?.created_by !== own) throw new Error("You can only use your own customers");
  }
  return mapAfterSalesRow(row);
}
export function listAfterSales(): AfterSalesCase[] {
  requirePermission("after_sales", "view");
  const { tenantId } = getCurrentTenant();
  const own = ownCustomersOnly();
  return (
    getDatabase()
      .prepare(
        "SELECT * FROM after_sales WHERE tenant_id=? AND (? IS NULL OR customer_id IN (SELECT id FROM customers WHERE tenant_id=? AND created_by=?)) ORDER BY updated_at DESC,id"
      )
      .all(tenantId, own, tenantId, own) as AfterSalesRow[]
  ).map(mapAfterSalesRow);
}
export function afterSalesLookups(): AfterSalesLookups {
  requirePermission("after_sales", "view");
  const { tenantId } = getCurrentTenant();
  const own = ownCustomersOnly();
  return {
    customers: getDatabase()
      .prepare(
        "SELECT id,name,phone FROM customers WHERE tenant_id=? AND (? IS NULL OR created_by=?) ORDER BY name"
      )
      .all(tenantId, own, own) as AfterSalesLookups["customers"],
    products: getDatabase()
      .prepare("SELECT id,name,sku FROM products WHERE tenant_id=? ORDER BY name")
      .all(tenantId) as AfterSalesLookups["products"]
  };
}
export function saveAfterSales(input: unknown, create: boolean): AfterSalesCase {
  requirePermission("after_sales", create ? "create" : "edit");
  const parsed = z
    .object({
      id: z.string().min(1).optional(),
      expectedUpdatedAt: z.string().optional(),
      input: afterSalesInputSchema
    })
    .parse(input);
  const { tenantId } = getCurrentTenant();
  return runInTransaction(() => {
    const id = parsed.id ?? "after_sales_" + randomUUID();
    const old = create ? null : existing(id);
    if (create && findAfterSalesRow(id)) return existing(id);
    if (old && old.updatedAt !== parsed.expectedUpdatedAt)
      throw new Error("This service changed. Refresh before saving.");
    const choices = afterSalesLookups();
    const customer = choices.customers.find((c) => c.id === parsed.input.customerId);
    const product = choices.products.find((p) => p.id === parsed.input.productId);
    if (!customer || !product)
      throw new Error("Choose an existing customer and product from this business");
    assertAfterSalesDates(parsed.input, old?.status ?? "received");
    const now = new Date(
      Math.max(Date.now(), old ? Date.parse(old.updatedAt) + 1 : 0)
    ).toISOString();
    const c: AfterSalesCase = {
      ...parsed.input,
      id,
      serviceNumber:
        old?.serviceNumber ??
        "AS-" +
          id
            .replace(/^after_sales_/, "")
            .replaceAll("-", "")
            .slice(0, 12)
            .toUpperCase(),
      customerName: customer.name,
      customerPhone: customer.phone,
      productName: product.name,
      productSku: product.sku,
      status: old?.status ?? "received",
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
      history: [
        ...(old?.history ?? []),
        {
          at: now,
          by: getCurrentEmployeeId()!,
          byName: getCurrentEmployeeName()!,
          status: old?.status ?? "received",
          action: create ? "created" : "edited"
        }
      ]
    };
    return saveAfterSalesRow(tenantId, c);
  });
}
export function advanceAfterSales(input: unknown): AfterSalesCase {
  requirePermission("after_sales", "edit");
  const parsed = afterSalesAdvanceSchema.parse(input);
  return runInTransaction(() => {
    const c = existing(parsed.id);
    if (c.updatedAt !== parsed.expectedUpdatedAt)
      throw new Error("This service changed. Refresh before changing its status.");
    assertAfterSalesTransition(c.status, parsed.status);
    const details = afterSalesInputSchema.parse({
      ...c,
      dateRepaired: parsed.dateRepaired ?? c.dateRepaired,
      returnToCustomerDate: parsed.returnToCustomerDate ?? c.returnToCustomerDate,
      howToRepair: parsed.howToRepair ?? c.howToRepair
    });
    assertAfterSalesDates(details, parsed.status);
    const now = new Date(Math.max(Date.now(), Date.parse(c.updatedAt) + 1)).toISOString();
    return saveAfterSalesRow(getCurrentTenant().tenantId, {
      ...c,
      ...details,
      status: parsed.status,
      updatedAt: now,
      history: [
        ...c.history,
        {
          at: now,
          by: getCurrentEmployeeId()!,
          byName: getCurrentEmployeeName()!,
          status: parsed.status,
          action: "status"
        }
      ]
    });
  });
}
