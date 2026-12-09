import { cachedUsdRate } from "@main/services/exchange-rate-cache";
import { randomUUID } from "node:crypto";
import * as supplierRepository from "@main/database/repositories/supplier-repository";
import { hasPermission, requirePermission, requirePermissionAnyOf } from "@main/services/auth-service";
import { generateDocumentNumber } from "@main/services/document-number-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import { supplierInputSchema } from "@shared/schemas/supplier";
import type { Supplier, SupplierPickerOption, SupplierStatus, SupplierType } from "@shared/types/supplier";

/** SUP-D1-000001, SUP-D1-000002, ... — generated once at creation and never editable afterward.
 * Device-tagged (see generateDocumentNumber's own doc comment) — two offline devices independently
 * incrementing a plain local max used to be able to mint the exact same code for two different real
 * suppliers; the device tag makes that structurally impossible. */
function generateSupplierCode(tenantId: string): string {
  return generateDocumentNumber({
    tenantId,
    prefix: "SUP",
    digits: 6,
    existingNumbers: supplierRepository.findMaxSupplierCodeRow(tenantId)
  });
}

function assertUniqueBusinessName(tenantId: string, businessName: string, excludeId?: string): void {
  const existing = supplierRepository.findSupplierByBusinessNameRow(tenantId, businessName, excludeId);
  if (existing) {
    throw new Error(`A supplier named "${businessName}" already exists`);
  }
}

/**
 * Every tenant-wide supplier, master-data style — not branch-scoped, since a supplier is a business
 * relationship the whole company has, not one specific storefront. Callers building a selection
 * dropdown (e.g. a future Purchases screen) should filter to status === "active" themselves unless
 * they're deliberately letting the user pick from inactive suppliers too.
 */
export function listSuppliers(): Supplier[] {
  requirePermission("suppliers", "view");
  const { tenantId } = getCurrentTenant();
  const seesInternational = canSeeInternationalSuppliers();
  const usd = supplierRepository.findSupplierUsdBalances(tenantId, cachedUsdRate()?.rate ?? null);
  return supplierRepository
    .findAllSupplierRows(tenantId)
    .map(supplierRepository.mapSupplierRow)
    .map((supplier) => ({ ...supplier, balanceUsd: supplier.currency === "USD" ? (usd.get(supplier.id) ?? 0) : null }))
    .filter((supplier) => seesInternational || supplier.supplierType === "local");
}

/** Powers the "local/outsourced-source" supplier picker on Checkout/Invoices/Quotations — a role
 * that can process a sale/invoice/quotation but lacks "suppliers:view" (e.g. a Cashier, per client
 * request that cashiers not see supplier balances) can still pick a supplier here, since the shape
 * returned never carries balanceCents or anything else gated behind the full Suppliers tab. */
export function listSupplierPickerOptions(): SupplierPickerOption[] {
  requirePermissionAnyOf([
    ["suppliers", "view"],
    ["sales", "view"],
    ["quotations", "view"],
    ["purchases", "view"],
    ["local_credit_purchases", "view"]
  ]);
  const { tenantId } = getCurrentTenant();
  const seesInternational = canSeeInternationalSuppliers();
  return supplierRepository
    .findAllSupplierRows(tenantId)
    .map(supplierRepository.mapSupplierRow)
    .filter((supplier) => seesInternational || supplier.supplierType === "local")
    .map(({ id, businessName, phone1, status, supplierType, currency }) => ({ id, businessName, phone1, status, supplierType, currency }));
}

/** Without this a role only ever sees local suppliers and their purchases, whatever else it's ticked for. */
export function canSeeInternationalSuppliers(): boolean {
  return hasPermission("international_suppliers", "view");
}

/** For filtering any row that names a supplier. */
export function isSupplierHidden(supplierId: string): boolean {
  return !canSeeInternationalSuppliers() && supplierRepository.findSupplierRowById(supplierId)?.supplier_type !== "local";
}

/** A hidden supplier reads as not existing, rather than announcing itself. */
export function assertSupplierVisible(supplierId: string): void {
  if (isSupplierHidden(supplierId)) throw new Error("Supplier not found");
}

export function getSupplier(id: string): Supplier {
  requirePermission("suppliers", "view");
  assertSupplierVisible(id);
  const row = supplierRepository.findSupplierRowById(id);
  if (!row) {
    throw new Error("Supplier not found");
  }
  const supplier = supplierRepository.mapSupplierRow(row);
  return { ...supplier, balanceUsd: supplier.currency === "USD" ? (supplierRepository.findSupplierUsdBalances(row.tenant_id, cachedUsdRate()?.rate ?? null).get(id) ?? 0) : null };
}

/** Also reachable via "sales:create"/"quotations:create" — the quick-create button inside the
 * local-supplier picker (see listSupplierPickerOptions above) lets a Cashier add a brand-new
 * supplier mid-sale without ever needing the full "suppliers" module. Creating exposes nothing about
 * any OTHER supplier (the response is just the one record they themselves just entered), unlike
 * listSuppliers, so this is safe to widen the same way. */
export function createSupplier(input: unknown): Supplier {
  requirePermissionAnyOf([
    ["suppliers", "create"],
    ["sales", "create"],
    ["quotations", "create"],
    ["local_credit_purchases", "create"]
  ]);
  const parsed = supplierInputSchema.parse(input);
  const { tenantId } = getCurrentTenant();

  assertUniqueBusinessName(tenantId, parsed.businessName);

  const row = supplierRepository.insertSupplierRow({
    ...parsed,
    supplierType: canSeeInternationalSuppliers() ? (parsed.supplierType ?? "local") : "local",
    id: `supplier_${randomUUID()}`,
    tenantId,
    supplierCode: generateSupplierCode(tenantId)
  });
  // International suppliers trade in dollars unless told otherwise.
  supplierRepository.setSupplierCurrencyRow(row.id, parsed.currency ?? (row.supplier_type === "international" ? "USD" : "KES"));
  return supplierRepository.mapSupplierRow(supplierRepository.findSupplierRowById(row.id) ?? row);
}

export function updateSupplier(id: string, input: unknown): Supplier {
  requirePermission("suppliers", "edit");
  assertSupplierVisible(id);
  const parsed = supplierInputSchema.parse(input);
  const existing = supplierRepository.findSupplierRowById(id);
  if (!existing) {
    throw new Error("Supplier not found");
  }

  assertUniqueBusinessName(existing.tenant_id, parsed.businessName, id);

  const row = supplierRepository.updateSupplierRow(id, {
    ...parsed,
    supplierType: canSeeInternationalSuppliers() ? (parsed.supplierType ?? (existing.supplier_type as SupplierType)) : "local"
  });
  supplierRepository.setSupplierCurrencyRow(id, parsed.currency ?? existing.currency);
  return supplierRepository.mapSupplierRow(supplierRepository.findSupplierRowById(id) ?? row);
}

/** Suppliers are never permanently deleted — Purchases and inventory records will reference them by
 * id, so only their visibility toggles. */
export function setSupplierStatus(id: string, status: SupplierStatus): Supplier {
  requirePermission("suppliers", "edit");
  assertSupplierVisible(id);
  const row = supplierRepository.setSupplierStatusRow(id, status);
  return supplierRepository.mapSupplierRow(row);
}
