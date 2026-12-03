import { assertMayChangeStockByHand } from "@main/services/order-approvals-guard";
import { randomUUID } from "node:crypto";
import { runInTransaction } from "@main/database/connection";
import * as categoryRepository from "@main/database/repositories/category-repository";
import * as inventoryRepository from "@main/database/repositories/inventory-repository";
import * as locationRepository from "@main/database/repositories/location-repository";
import * as productRepository from "@main/database/repositories/product-repository";
import { getCurrentBranchScope, getCurrentEmployeeId, hasPermission, requirePermission } from "@main/services/auth-service";
import { generateDocumentNumber } from "@main/services/document-number-service";
import { deleteManagedProductImage, finalizeProductImagePath } from "@main/services/image-service";
import { applyValidatedStockMovement } from "@main/services/inventory-service";
import { deriveUnallocatedQuantity } from "@main/services/main-store-service";
import { findSharedVariantCodeOwner } from "@main/services/product-variant-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import { bulkSetTaxTypeSchema, productCreateSchema, productUpdateSchema } from "@shared/schemas/product";
import type { Product, ProductListItem, ProductStatus, ProductStockSummary } from "@shared/types/product";

function assertCategoryBelongsToTenant(categoryId: string | null, tenantId: string): void {
  if (!categoryId) return;
  const row = categoryRepository.findCategoryRowById(categoryId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Selected category was not found");
  }
}

/** null means "All Storefronts" — every storefront can see and sell this product. */
function assertStorefrontBelongsToTenant(storefrontId: string | null, tenantId: string): void {
  if (!storefrontId) return;
  const row = locationRepository.findLocationRowById(storefrontId);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Selected storefront was not found");
  }
}

/** A branch-scoped caller (a Manager) can only ever create a product for THEIR OWN storefront —
 * never "All Storefronts" (null, which shows it to every other branch too) and never a different
 * one. Only Super Admin (no branch assigned) can pick freely.
 *
 * NOT applied for a quick-create (see productCreateSchema's own isQuickCreate doc comment) — a
 * branch-scoped cashier/manager routinely needs to add a product Products has never seen before
 * right in the middle of building a Purchase/Invoice/Quotation/Borrow/Goods-Received, and this
 * check used to reject that outright (storefrontId comes back null from that mini form, which
 * never matches a real branchScope), the exact bug several real clients hit. A product created that
 * way is for every storefront by default instead — the deliberate, requested behavior, not just an
 * exemption from the restriction above. */
function assertProductStorefrontCreateAllowed(storefrontId: string | null, branchScope: string | null): void {
  if (!branchScope) return;
  if (storefrontId !== branchScope) {
    throw new Error("You can only create products for your own storefront");
  }
}

/** Same boundary for edits — a Manager can leave an existing product's storefront assignment
 * exactly as-is (even "All Storefronts", if a Super Admin set it that way), but can't reassign it to
 * anything other than their own branch. */
function assertProductStorefrontUpdateAllowed(
  nextStorefrontId: string | null,
  existingStorefrontId: string | null,
  branchScope: string | null
): void {
  if (!branchScope) return;
  if (nextStorefrontId === existingStorefrontId) return;
  if (nextStorefrontId !== branchScope) {
    throw new Error("You can only assign products to your own storefront");
  }
}

function assertUniqueFields(
  tenantId: string,
  fields: { name: string; sku: string; barcode: string | null },
  excludeId?: string
): void {
  if (productRepository.findProductByNameRow(tenantId, fields.name, excludeId)) {
    throw new Error(`A product named "${fields.name}" already exists`);
  }
  if (productRepository.findProductBySkuRow(tenantId, fields.sku, excludeId)) {
    throw new Error(`SKU "${fields.sku}" is already in use`);
  }
  if (fields.barcode && productRepository.findProductByBarcodeRow(tenantId, fields.barcode, excludeId)) {
    throw new Error(`Barcode "${fields.barcode}" is already in use`);
  }
  // A shared-stock variant's own SKU/barcode counts too — scanning must land on exactly one thing.
  const skuVariantOwner = findSharedVariantCodeOwner(tenantId, "sku", fields.sku);
  if (skuVariantOwner) {
    throw new Error(`SKU "${fields.sku}" is already used by a variant of "${skuVariantOwner}"`);
  }
  const barcodeVariantOwner = fields.barcode ? findSharedVariantCodeOwner(tenantId, "barcode", fields.barcode) : null;
  if (barcodeVariantOwner) {
    throw new Error(`Barcode "${fields.barcode}" is already used by a variant of "${barcodeVariantOwner}"`);
  }
}

/**
 * Pass a storefrontId to slice the catalog down to just that storefront's ACTUALLY STOCKED products
 * (a real inventory row at that location — the same membership test the Inventory Report's own
 * per-location sections use), with totalStock reflecting only that storefront's own quantity — used
 * by the Products tab's storefront filter. Only meaningful for a caller with full multi-storefront
 * visibility (no branch scope, typically Super Admin): a branch-scoped caller (e.g. a storefront
 * Manager) is always locked to their own storefront regardless of what's passed, same as before this
 * parameter existed — and that automatic restriction deliberately stays on the older, more lenient
 * "sellable here" test (storefront tag, or untagged) so Checkout/Invoices/Quotations keep showing a
 * product the moment it's created, before any stock has physically been distributed to it.
 */
/** `stockedOnly`: the Products tab's own storefront filter — "products actually stocked there"
 * (an inventory row exists). Everyone else picking products to SELL at a storefront (Invoices,
 * Quotations) gets Checkout's rule instead — "sold there" (tagged to it or All Storefronts), stock or
 * not; a branch-less Super Admin used to get the stocked-only list there, so a product never stocked
 * at that storefront could be found in Checkout but not on an invoice. */
export function listProducts(storefrontId?: string | null, stockedOnly = false): ProductListItem[] {
  requirePermission("products", "view");
  const { tenantId } = getCurrentTenant();
  const branchScope = getCurrentBranchScope();
  const requestedLocationId = storefrontId ?? null;
  if (!branchScope && requestedLocationId) {
    const location = locationRepository.findLocationRowById(requestedLocationId);
    if (!location || location.tenant_id !== tenantId) {
      throw new Error("Storefront not found");
    }
  }
  const locationId = branchScope ?? requestedLocationId;
  const requireInventoryRow = stockedOnly && !branchScope && requestedLocationId !== null;
  // Raw materials (custom profile feature "rawMaterials") only for whoever can see Purchases, so
  // sellers never find one anywhere.
  const seesRawMaterials = hasPermission("purchases", "view") || hasPermission("local_credit_purchases", "view");
  return productRepository
    .findAllProductRows(tenantId, locationId, requireInventoryRow)
    .map(productRepository.mapProductListRow)
    .filter((product) => seesRawMaterials || !product.isRawMaterial);
}

/** Just two numbers — this location's own stock and Main Store's — for a quick "do we have it, can
 * we get more" check from the Products list or Checkout. Deliberately not a per-storefront
 * breakdown (that's the Main Store screen's job, and requires "inventory" permission); this only
 * needs "products:view" so every role that can browse the catalog can use it. */
export function getProductStockSummary(productId: string): ProductStockSummary {
  requirePermission("products", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  const mainStore = locationRepository.findMainStoreLocationRow(tenantId);

  const ownLocation = locationId ? locationRepository.findLocationRowById(locationId) : undefined;
  const ownLocationQuantity = locationId
    ? (inventoryRepository.findInventoryRow(productId, locationId)?.quantity ?? 0)
    : null;
  const mainStoreQuantity = mainStore
    ? (inventoryRepository.findInventoryRow(productId, mainStore.id)?.quantity ?? 0)
    : 0;
  // Derived, not read from a stored bucket — see main-store-service.ts's deriveUnallocatedQuantity
  // doc comment for why "unallocated" is never its own independently-synced fact any more (migration
  // 77 removed the storefront_id IS NULL row this used to read directly).
  const mainStoreUnallocatedQuantity = mainStore ? deriveUnallocatedQuantity(productId, mainStore.id) : 0;

  return {
    ownLocationName: ownLocation?.location_name ?? null,
    ownLocationQuantity,
    mainStoreQuantity,
    mainStoreUnallocatedQuantity
  };
}

/**
 * The Main Store's cross-storefront catalog view — unlike listProducts(), this ISN'T restricted to
 * the caller's own assigned branch, since managing stock across every storefront is exactly what the
 * Main Store is for. Pass a specific storefront id to see just its tagged products and its own
 * quantity, or null to see the whole tenant catalog (every storefront tag) with stock summed everywhere.
 */
export function listProductsForStorefront(locationId: string | null): ProductListItem[] {
  requirePermission("inventory", "view");
  const { tenantId } = getCurrentTenant();

  if (locationId) {
    const location = locationRepository.findLocationRowById(locationId);
    if (!location || location.tenant_id !== tenantId) {
      throw new Error("Storefront not found");
    }
  }

  return productRepository.findAllProductRows(tenantId, locationId).map(productRepository.mapProductListRow);
}

export function getProduct(id: string): Product {
  requirePermission("products", "view");
  const row = productRepository.findProductRowById(id);
  if (!row) {
    throw new Error("Product not found");
  }
  return productRepository.mapProductRow(row);
}

/** A branch-scoped caller (i.e. not Super Admin) may only seed opening stock into their own
 * storefront or the Main Store — never another storefront they don't manage. Unrestricted callers
 * (null scope) can target anything, same as every other branch-scoped read/write in this app. */
function assertOpeningStockLocationsAllowed(
  entries: Array<{ locationId: string }>,
  tenantId: string,
  branchScope: string | null
): void {
  if (!branchScope || entries.length === 0) return;
  const mainStore = locationRepository.findMainStoreLocationRow(tenantId);
  for (const entry of entries) {
    if (entry.locationId === branchScope) continue;
    if (mainStore && entry.locationId === mainStore.id) continue;
    throw new Error("You can only set opening stock for your own storefront or Main Store");
  }
}

/** SKUs are always generated, never typed: the number carries this device's tag ("PROD-D8-000123"),
 * so two devices can never mint the same one, while a typed SKU could be used on two devices before
 * they sync. The cloud doesn't refuse that, and every desktop's UNIQUE(tenant_id, sku) then can't
 * pull the second product, nor any sale or stock movement of it. */
function mintProductSku(tenantId: string): string {
  return generateDocumentNumber({
    tenantId,
    prefix: "PROD",
    digits: 6,
    existingNumbers: productRepository.findMaxProductSkuNumberRow(tenantId)
  });
}

/** The SKU the Create Product form shows (read-only); createProduct mints its own when it saves. */
export function nextProductSku(): string {
  requirePermission("products", "create");
  return mintProductSku(getCurrentTenant().tenantId);
}

export function createProduct(input: unknown): Product {
  requirePermission("products", "create");
  const { tenantId } = getCurrentTenant();
  // Whatever SKU was sent (a form, an imported file) is ignored: see mintProductSku.
  const parsed = { ...productCreateSchema.parse(input), sku: mintProductSku(tenantId) };
  const performedBy = getCurrentEmployeeId();
  const branchScope = getCurrentBranchScope();

  // See productCreateSchema's own isQuickCreate doc comment and assertProductStorefrontCreateAllowed's
  // — a quick-created product is for every storefront by default, so storefrontId is forced to null
  // (defensive: the quick-create form never actually sends one) and the branch-scoped restriction
  // that would otherwise reject that null outright never runs.
  if (parsed.isQuickCreate) {
    parsed.storefrontId = null;
  } else {
    assertProductStorefrontCreateAllowed(parsed.storefrontId, branchScope);
  }
  assertCategoryBelongsToTenant(parsed.categoryId, tenantId);
  assertStorefrontBelongsToTenant(parsed.storefrontId, tenantId);
  assertUniqueFields(tenantId, parsed);
  assertOpeningStockLocationsAllowed(parsed.openingStock, tenantId, branchScope);
  if (parsed.openingStock.some((entry) => entry.quantity > 0)) assertMayChangeStockByHand();

  const productId = `product_${randomUUID()}`;
  // Client request: rename the picked image (still under its random pickAndStore filename — the
  // picker runs before this product has an id yet) to be named after this product's own id — see
  // finalizeProductImagePath's own doc comment for why (makes "copy the images folder to another
  // device" work without any synced path already pointing at the right file).
  const finalizedImagePath = finalizeProductImagePath(parsed.imagePath, productId);

  return runInTransaction(() => {
    const insertedRow = productRepository.insertProductRow({
      ...parsed,
      imagePath: finalizedImagePath,
      id: productId,
      tenantId,
      createdBy: performedBy
    });
    if (parsed.isRawMaterial) productRepository.setProductRawMaterialRow(productId, true);
    const row = parsed.isRawMaterial ? (productRepository.findProductRowById(productId) ?? insertedRow) : insertedRow;

    for (const entry of parsed.openingStock) {
      if (entry.quantity <= 0) continue;
      applyValidatedStockMovement(
        {
          productId,
          locationId: entry.locationId,
          movementType: "opening_stock",
          quantityChange: entry.quantity,
          referenceType: "product_creation",
          referenceId: productId,
          performedBy,
          notes: null,
          allocationStorefrontId: entry.allocationStorefrontId ?? null
        },
        tenantId
      );
    }

    return productRepository.mapProductRow(row);
  });
}

export function updateProduct(id: string, input: unknown): Product {
  requirePermission("products", "edit");
  const existing = productRepository.findProductRowById(id);
  if (!existing) {
    throw new Error("Product not found");
  }
  // A product keeps the SKU it was created with (see mintProductSku).
  const parsed = { ...productUpdateSchema.parse(input), sku: existing.sku };

  const { tenantId } = getCurrentTenant();
  assertCategoryBelongsToTenant(parsed.categoryId, tenantId);
  assertStorefrontBelongsToTenant(parsed.storefrontId, tenantId);
  assertProductStorefrontUpdateAllowed(parsed.storefrontId, existing.storefront_id, getCurrentBranchScope());
  assertUniqueFields(tenantId, parsed, id);
  if (parsed.unitConfig) {
    if (existing.variant_group_id !== null || existing.variant_config_json !== null) {
      throw new Error("A product with variants can't also be sold in several units");
    }
    // Stock is counted in the base unit: "2" would silently go from 2 kg to 2 g. A new base unit is
    // only safe before any stock has moved.
    if (parsed.unitOfMeasure !== existing.unit_of_measure && productRepository.hasStockMovementRows(id)) {
      throw new Error(
        `This product's stock is already counted in ${existing.unit_of_measure ?? "units"}, so it can't switch to counting in ${parsed.unitOfMeasure ?? "units"}. Create a new product for it instead.`
      );
    }
  }

  // Same rename-to-id treatment as createProduct — see finalizeProductImagePath's own doc comment.
  const finalizedImagePath = finalizeProductImagePath(parsed.imagePath, id);

  const updatedRow = productRepository.updateProductRow(id, { ...parsed, imagePath: finalizedImagePath, updatedBy: getCurrentEmployeeId() });
  if (parsed.isRawMaterial !== undefined) productRepository.setProductRawMaterialRow(id, parsed.isRawMaterial);
  const row = parsed.isRawMaterial !== undefined ? (productRepository.findProductRowById(id) ?? updatedRow) : updatedRow;

  if (existing.image_path && existing.image_path !== finalizedImagePath) {
    deleteManagedProductImage(existing.image_path);
  }

  return productRepository.mapProductRow(row);
}

export function setProductStatus(id: string, status: ProductStatus): Product {
  requirePermission("products", "edit");
  const row = productRepository.setProductStatusRow(id, status);
  return productRepository.mapProductRow(row);
}

/** Bulk tax-category backfill — built for a tenant onboarded before tax categories existed, whose
 * whole catalog needs re-classifying at once. Not scoped to the caller's own branch (unlike most
 * product actions) — tax classification is a catalog-wide business decision, not a per-storefront
 * one, same as every other product field. */
export function bulkSetProductTaxType(input: unknown): { updatedCount: number } {
  requirePermission("products", "edit");
  const parsed = bulkSetTaxTypeSchema.parse(input);
  const { tenantId } = getCurrentTenant();
  const updatedCount = productRepository.bulkSetTaxTypeRows(tenantId, parsed.productIds, parsed.taxType);
  return { updatedCount };
}

/** Brand suggestions for the product form. */
export function listBrands(): string[] {
  requirePermission("products", "view");
  const { tenantId } = getCurrentTenant();
  return productRepository.findDistinctBrandRows(tenantId);
}
