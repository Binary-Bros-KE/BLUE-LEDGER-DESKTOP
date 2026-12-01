import { assertStrictVerification, readProvidedVerifications, stampSaleVerifications } from "@main/services/mpesa-verification-local";
import { findUnit, parseUnitConfig } from "@shared/lib/product-units";
import { variantLabel } from "@shared/lib/variants";
import { randomUUID } from "node:crypto";
import * as customerRepository from "@main/database/repositories/customer-repository";
import * as deliveryNoteRepository from "@main/database/repositories/delivery-note-repository";
import * as locationRepository from "@main/database/repositories/location-repository";
import * as paymentMethodRepository from "@main/database/repositories/payment-method-repository";
import * as productRepository from "@main/database/repositories/product-repository";
import * as saleRepository from "@main/database/repositories/sale-repository";
import * as serviceChargeRepository from "@main/database/repositories/service-charge-repository";
import * as supplierRepository from "@main/database/repositories/supplier-repository";
import { runInTransaction } from "@main/database/connection";
import { applyValidatedStockMovement } from "@main/services/inventory-service";
import { getCurrentBranchScope, getSession, requirePermission } from "@main/services/auth-service";
import { generateDeliveryNoteNumber } from "@main/services/delivery-note-service";
import { generateDocumentNumber } from "@main/services/document-number-service";
import { createDeliveryCostExpenseIfNeeded } from "@main/services/expense-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import type { DeliveryInput, ServiceChargeInput } from "@shared/schemas/charges";
import {
  checkoutInputSchema,
  saleCartInputSchema,
  type CheckoutInput,
  type SaleCartInput
} from "@shared/schemas/sale";
import { computeLineTax, resolveProductTaxConfig, type TenantTaxConfig } from "@shared/lib/tax-calculation";
import { isStorefrontType, type LocationType } from "@shared/types/location";
import type { ProductTaxType } from "@shared/types/product";
import type { PendingSaleListItem, Sale, SaleListItem, SalePayment, SaleServiceCharge } from "@shared/types/sale";
import type { ProductRow } from "@main/database/repositories/product-repository";
import { assertCheckoutSelling } from "@main/services/order-approvals-guard";

export type PreparedItem = {
  product: ProductRow;
  quantity: number;
  unitPriceCents: number;
  discountAmountCents: number;
  taxType: ProductTaxType;
  taxAmountCents: number;
  lineTotalCents: number;
  isLocallySourced: boolean;
  localCostCents: number | null;
  localSupplierId: string | null;
  sectionLabel: string | null;
  /** shared-stock variant (docs/VARIANTS.md) — null for a plain line */
  variantKey: string | null;
  variantLabel: string | null;
  /** The unit it was sold in — see shared/lib/product-units.ts. Null = the base unit. */
  unitCode: string | null;
  unitFactor: number | null;
};

function parseUnitConfigRow(raw: string | null | undefined): ReturnType<typeof parseUnitConfig> {
  if (!raw) return null;
  try {
    return parseUnitConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export type PreparedCartExtras = {
  serviceCharges: ServiceChargeInput[];
  delivery: DeliveryInput | null;
};

export type PreparedCart = {
  items: PreparedItem[];
  subtotalCents: number;
  discountAmountCents: number;
  /** Includes each taxable service charge's own taxAmountCents — see prepareCart. */
  taxAmountCents: number;
  /** Includes serviceCharges (each charge's own lineTotalCents, not its raw feeCents — see
   * prepareCart)/delivery fees folded in. */
  grandTotalCents: number;
  /** `id` is always "" here — a real id only exists once persistServiceCharges actually inserts
   * the row; every other field (including the computed taxAmountCents/lineTotalCents) is real. */
  serviceCharges: SaleServiceCharge[];
  delivery: DeliveryInput | null;
};

/**
 * The employee/branch the POS screen always acts as. For anyone WITH an assigned branch (the
 * normal case), that branch is authoritative and `explicitLocationId` is never even looked at —
 * never taken from renderer input, exactly as before.
 *
 * Someone with no assigned branch (typically Super Admin) has no such default, so they used to be
 * flatly blocked from making sales/invoices/quotations at all — forcing a full logout/login as a
 * branch-assigned user just to record one transaction. Real user feedback: "annoying." Now, for
 * that case only, the caller must supply which storefront to act as (the renderer shows a picker —
 * see StorefrontPicker.tsx — only when the signed-in session itself has no branch); validated here
 * to be a real, active, genuine storefront (not the Main Store/warehouse, which nothing is ever
 * directly sold from).
 */
export function requireActiveSession(explicitLocationId?: string | null): { tenantId: string; employeeId: string; locationId: string } {
  const session = getSession();
  if (!session) {
    throw new Error("You must be signed in to use the POS");
  }
  const { tenantId } = getCurrentTenant();

  if (session.branch) {
    return { tenantId, employeeId: session.employee.id, locationId: session.branch.id };
  }

  if (!explicitLocationId) {
    throw new Error("Choose a storefront first — your account has no branch assigned.");
  }
  const location = locationRepository.findLocationRowById(explicitLocationId);
  if (!location || location.tenant_id !== tenantId) {
    throw new Error("Selected storefront not found");
  }
  if (!isStorefrontType(location.location_type as LocationType)) {
    throw new Error(`"${location.location_name}" isn't a storefront`);
  }
  if (location.status !== "active") {
    throw new Error(`"${location.location_name}" is not active`);
  }
  return { tenantId, employeeId: session.employee.id, locationId: location.id };
}

function assertCustomerExists(tenantId: string, customerId: string | null): void {
  if (!customerId) return;
  const customer = customerRepository.findCustomerRowById(customerId);
  if (!customer || customer.tenant_id !== tenantId) {
    throw new Error("Customer not found");
  }
}

/** The shared-stock variant a cart line names, validated against the product's own config. A line
 * with no key (or a product without shared variants) is a plain line. A key that no longer exists —
 * e.g. a held sale whose variant was since removed — is an error rather than silently selling the
 * plain product at the wrong price. */
function resolveCartVariant(
  product: ProductRow,
  variantKey: string | null | undefined
): { key: string; label: string; priceCents: number | null } | null {
  if (!variantKey) return null;
  const config = productRepository.parseVariantConfigJson(product.variant_config_json);
  const variant = config?.mode === "shared" ? config.variants.find((v) => v.key === variantKey) : undefined;
  if (!config || !variant) {
    throw new Error(`The chosen variant of "${product.name}" no longer exists — remove the line and add it again`);
  }
  if (!variant.active) {
    throw new Error(`"${product.name} — ${variantLabel(config.options, variant.values)}" is switched off and can't be sold`);
  }
  return { key: variant.key, label: variantLabel(config.options, variant.values), priceCents: variant.priceCents };
}

/** Prices and taxes every cart line from live product data — never trusts client-supplied money math.
 * extras (service charges + delivery) are optional so callers that never touch them (e.g. quotation
 * updateQuotation before this feature existed) don't need changes; their fees are folded straight
 * into grandTotalCents, while subtotal/discount/tax stay pure product math.
 *
 * The item shape is deliberately its own structural type rather than reusing SaleCartInput["items"]
 * directly — quotations/invoices/demo-seeding call this with their OWN item shapes (no local-sourcing
 * concept there), so isLocallySourced/localCostCents/localSupplierId stay optional here and default
 * inside the map below, instead of forcing every caller to pass them. */
export function prepareCart(
  tenantId: string,
  items: Array<{
    productId: string;
    quantity: number;
    discountAmountCents: number;
    unitPriceCents?: number | undefined;
    unitCode?: string | null | undefined;
    isLocallySourced?: boolean | undefined;
    localCostCents?: number | undefined;
    localSupplierId?: string | null | undefined;
    /** Client request: let a cashier/clerk switch a specific line between VAT-inclusive and
     * VAT-exclusive pricing for THIS document only, without touching the product's own setting —
     * a 16%-inclusive product can be sold as exclusive on one particular sale, adding tax on top of
     * the price instead of extracting it, and vice versa. null/undefined means "use this product's
     * own effective setting" (its own override if it has one, else the tenant default) exactly as
     * before; true/false wins over both. Meaningless for a non-"vat" product (computeLineTax already
     * ignores pricesTaxInclusive entirely for exempted/zero_rated), so it's simply never consulted
     * for those. */
    taxInclusiveOverride?: boolean | null | undefined;
    /** Client request: groups this line under a named section (e.g. "Lighting", "Sound") on the
     * printed invoice/quotation, each with its own subtotal — see SaleItem["sectionLabel"]'s own
     * doc comment (shared/types/sale.ts). Pure passthrough here, same as isLocallySourced/
     * localSupplierId — never affects pricing/tax math, only how items are grouped at render time
     * (groupItemsBySections, shared/lib/document-sections.ts). */
    sectionLabel?: string | null | undefined;
    /** Shared-stock variant (docs/VARIANTS.md): its own price (if it has one) replaces the product's
     * selling price as this line's starting price, and its name is snapshotted onto the line. */
    variantKey?: string | null | undefined;
  }>,
  extras?: PreparedCartExtras
): PreparedCart {
  const tenantTaxConfig = getCurrentTenant();

  let subtotalCents = 0;
  let discountAmountCents = 0;
  let taxAmountCents = 0;

  const preparedItems = items.map((item) => {
    const product = productRepository.findProductRowById(item.productId);
    if (!product || product.tenant_id !== tenantId) {
      throw new Error("One of the products in the cart could not be found");
    }
    if (product.status !== "active") {
      throw new Error(`"${product.name}" is not active and can't be sold`);
    }
    // Raw materials are bought and stocked, never sold (custom profile feature "rawMaterials").
    if (product.is_raw_material) {
      throw new Error(`"${product.name}" is a raw material and can't be sold`);
    }

    const useWholesale =
      product.wholesale_price_cents !== null &&
      product.wholesale_min_quantity > 0 &&
      item.quantity >= product.wholesale_min_quantity;
    // A cashier-entered override replaces the derived price outright for this line only — it's
    // never written back to the product's own selling_price_cents. Everything downstream (discount
    // clamping against minimum_price_cents, tax, line total) runs off this same value either way,
    // so an override needs no special-casing beyond picking the starting number.
    const variant = resolveCartVariant(product, item.variantKey);
    // Sold in another unit (kg, carton): a pack can carry its own price, which then beats wholesale;
    // otherwise the base price is already right for any unit (shared/lib/product-units.ts).
    const unitConfig = parseUnitConfigRow(product.unit_config_json);
    const saleUnit = findUnit(unitConfig, item.unitCode);
    if (item.unitCode && !saleUnit) {
      throw new Error(`"${product.name}" can't be sold in ${item.unitCode} any more — remove the line and add it again`);
    }
    if (saleUnit && unitConfig?.kind === "pack" && item.quantity % saleUnit.factor !== 0) {
      throw new Error(`"${product.name}" sells in whole ${saleUnit.code}s`);
    }
    const unitOwnPriceCents = saleUnit?.priceCents != null ? saleUnit.priceCents / saleUnit.factor : null;
    const unitPriceCents =
      item.unitPriceCents ??
      unitOwnPriceCents ??
      (useWholesale ? (product.wholesale_price_cents as number) : (variant?.priceCents ?? product.selling_price_cents));

    // Rounded: a fractional per-gram price times grams can land between cents.
    const lineSubtotalCents = Math.round(unitPriceCents * item.quantity);
    if (item.discountAmountCents > lineSubtotalCents) {
      throw new Error(`Discount for "${product.name}" can't exceed its subtotal`);
    }
    // Split into two distinct checks (was one combined "discount would drop it below minimum"
    // message) — a cashier typing a marked-up price straight below the floor, with zero discount
    // involved, used to see a confusing error blaming a discount that was never applied.
    if (product.minimum_price_cents !== null && unitPriceCents < product.minimum_price_cents) {
      throw new Error(
        `Price for "${product.name}" can't be below its minimum price of ${(product.minimum_price_cents / 100).toFixed(2)}`
      );
    }
    const minLineSubtotalCents =
      product.minimum_price_cents !== null ? Math.round(product.minimum_price_cents * item.quantity) : 0;
    if (lineSubtotalCents - item.discountAmountCents < minLineSubtotalCents) {
      throw new Error(`Discount for "${product.name}" would drop it below its minimum price`);
    }

    // Whether this base amount is the already-taxed gross or the pre-tax net depends on THIS
    // product's own effective setting (its own override, or the tenant default when it has none) —
    // resolveProductTaxConfig resolves that per line, since a single cart can mix inclusive and
    // exclusive products. lineTotalCents is always the result's grossCents (what's actually
    // charged): identical to the base amount when inclusive, base + tax when exclusive.
    // taxAmountCents is reporting-only either way, never re-added elsewhere (see grandTotalCents
    // below, which sums each line's own grossCents rather than re-branching globally).
    const taxableCents = lineSubtotalCents - item.discountAmountCents;
    const productTaxConfig = resolveProductTaxConfig(
      { pricesTaxInclusive: product.prices_tax_inclusive === null ? null : Boolean(product.prices_tax_inclusive) },
      tenantTaxConfig
    );
    // A per-line override wins over both the product's own setting and the tenant default — see
    // this function's own taxInclusiveOverride doc comment above.
    const effectiveTaxConfig =
      item.taxInclusiveOverride === undefined || item.taxInclusiveOverride === null
        ? productTaxConfig
        : { ...productTaxConfig, pricesTaxInclusive: item.taxInclusiveOverride };
    const { grossCents: lineGrossCents, taxCents: lineTaxCents } = computeLineTax(
      taxableCents,
      product.tax_type as ProductTaxType,
      effectiveTaxConfig
    );
    const lineTotalCents = lineGrossCents;

    subtotalCents += lineSubtotalCents;
    discountAmountCents += item.discountAmountCents;
    taxAmountCents += lineTaxCents;

    const isLocallySourced = item.isLocallySourced ?? false;
    let localSupplierId: string | null = null;
    if (isLocallySourced && item.localSupplierId) {
      const supplier = supplierRepository.findSupplierRowById(item.localSupplierId);
      if (!supplier || supplier.tenant_id !== tenantId) {
        throw new Error("Selected local supplier not found");
      }
      localSupplierId = supplier.id;
    }

    return {
      product,
      quantity: item.quantity,
      unitPriceCents,
      discountAmountCents: item.discountAmountCents,
      taxType: product.tax_type as ProductTaxType,
      taxAmountCents: lineTaxCents,
      lineTotalCents,
      isLocallySourced,
      // The customer is still charged unitPriceCents like any other line — this is purely a cost
      // figure for Reports, never folded into any total (see this file's own doc comment above).
      localCostCents: isLocallySourced ? (item.localCostCents ?? null) : null,
      localSupplierId: isLocallySourced ? localSupplierId : null,
      sectionLabel: item.sectionLabel ?? null,
      variantKey: variant?.key ?? null,
      variantLabel: variant?.label ?? null,
      unitCode: saleUnit?.code ?? null,
      unitFactor: saleUnit?.factor ?? null
    };
  });

  // Client request: each service charge gets the SAME tax treatment a product line would, except
  // there's no product/tenant-default fallback to resolve through first — "none" (no tax at all)
  // is the deliberate default, only overridden when the user actually picks a treatment. See
  // computeServiceChargeTax's own doc comment.
  const preparedServiceCharges: SaleServiceCharge[] = (extras?.serviceCharges ?? []).map((charge) => {
    const { taxAmountCents: chargeTaxAmountCents, lineTotalCents: chargeLineTotalCents } = computeServiceChargeTax(
      charge.feeCents,
      charge.taxType,
      charge.taxInclusive,
      tenantTaxConfig
    );
    taxAmountCents += chargeTaxAmountCents;
    return {
      id: "",
      name: charge.name,
      feeCents: charge.feeCents,
      costCents: charge.costCents,
      taxType: charge.taxType,
      taxInclusive: charge.taxInclusive,
      taxAmountCents: chargeTaxAmountCents,
      lineTotalCents: chargeLineTotalCents
    };
  });
  const delivery = extras?.delivery ?? null;
  const extraFeesCents =
    preparedServiceCharges.reduce((sum, charge) => sum + charge.lineTotalCents, 0) + (delivery?.feeCents ?? 0);

  // Summing each line's own grossCents (rather than branching subtotalCents - discount + tax off a
  // single global toggle) is what makes a cart with mixed inclusive/exclusive products total
  // correctly — each line already resolved its OWN effective mode above via resolveProductTaxConfig.
  // Service charges follow the identical principle: extraFeesCents already sums each charge's OWN
  // lineTotalCents (gross), not its raw feeCents, so a VAT-exclusive charge correctly adds MORE
  // than its typed fee here, same as an exclusive product line already does.
  const grandTotalCents = preparedItems.reduce((sum, item) => sum + item.lineTotalCents, 0) + extraFeesCents;

  return {
    items: preparedItems,
    subtotalCents,
    discountAmountCents,
    taxAmountCents,
    grandTotalCents,
    serviceCharges: preparedServiceCharges,
    delivery
  };
}

/** A service charge's own tax computation — mirrors computeLineTax's own contract, plus the "none"
 * short-circuit computeLineTax doesn't have (it only ever sees a PRODUCT's tax type, which is
 * always one of "vat"/"exempted"/"zero_rated" — never "none"). No product/tenant-default fallback
 * for WHETHER tax applies at all — that's the one deliberate divergence from
 * resolveProductTaxConfig, see ServiceChargeTaxType's own doc comment (shared/schemas/charges.ts).
 * taxInclusive falling back to the tenant's own inclusive/exclusive convention only matters for a
 * non-UI caller — the renderer's own select always sends an explicit true/false the moment taxType
 * is "vat" at all (see ExtraChargesSection.tsx), never a bare "vat" with no sub-mode chosen. */
function computeServiceChargeTax(
  feeCents: number,
  taxType: ServiceChargeInput["taxType"],
  taxInclusive: boolean | null,
  tenantTaxConfig: TenantTaxConfig
): { taxAmountCents: number; lineTotalCents: number } {
  if (taxType === "none") {
    return { taxAmountCents: 0, lineTotalCents: feeCents };
  }
  const effectiveConfig: TenantTaxConfig = {
    vatRatePercent: tenantTaxConfig.vatRatePercent,
    pricesTaxInclusive: taxInclusive ?? tenantTaxConfig.pricesTaxInclusive
  };
  const { grossCents, taxCents } = computeLineTax(feeCents, taxType, effectiveConfig);
  return { taxAmountCents: taxCents, lineTotalCents: grossCents };
}

function persistServiceCharges(
  tenantId: string,
  target: { saleId: string; quotationId?: undefined } | { saleId?: undefined; quotationId: string },
  serviceCharges: PreparedCart["serviceCharges"]
): void {
  const saleId = target.saleId ?? null;
  const quotationId = target.quotationId ?? null;

  for (const charge of serviceCharges) {
    serviceChargeRepository.insertServiceChargeRow({
      tenantId,
      saleId,
      quotationId,
      name: charge.name,
      feeCents: charge.feeCents,
      costCents: charge.costCents,
      taxType: charge.taxType,
      taxInclusive: charge.taxInclusive,
      taxAmountCents: charge.taxAmountCents,
      lineTotalCents: charge.lineTotalCents
    });
  }
}

/** Persists a cart's service charges + delivery (if any) against a sale or quotation — shared by every
 * cart-insertion site that represents a REAL, final document (checkout, invoice, quotation-create).
 * Deliberately NOT used for a merely-held sale (see suspendSale) — a delivery note number is only
 * ever minted once something has actually been sold, not just parked in a draft; a held sale's own
 * delivery info is stashed as a plain draft on the sale row itself instead (delivery_draft_json),
 * with no number allocated until/unless it's completed. Exactly one of saleId/quotationId is
 * provided, matching the sale_service_charges/delivery_notes CHECK constraint. */
export function persistCartExtras(
  tenantId: string,
  target: { saleId: string; quotationId?: undefined } | { saleId?: undefined; quotationId: string },
  cart: PreparedCart
): void {
  persistServiceCharges(tenantId, target, cart.serviceCharges);

  if (cart.delivery) {
    const saleId = target.saleId ?? null;
    const quotationId = target.quotationId ?? null;
    deliveryNoteRepository.insertDeliveryNoteRow({
      tenantId,
      deliveryNoteNumber: generateDeliveryNoteNumber(tenantId),
      saleId,
      quotationId,
      riderId: cart.delivery.riderId,
      recipientName: cart.delivery.recipientName,
      country: cart.delivery.country,
      town: cart.delivery.town,
      physicalAddress: cart.delivery.physicalAddress,
      notes: cart.delivery.notes,
      feeCents: cart.delivery.feeCents,
      costCents: cart.delivery.costCents
    });
  }
}

/** Removes a held sale being replaced — either resumed-then-resuspended, or resumed-then-completed. */
function discardResumedSale(tenantId: string, resumeSaleId: string | null | undefined): void {
  if (!resumeSaleId) return;
  const pending = saleRepository.findSaleRowById(resumeSaleId);
  if (pending && pending.tenant_id === tenantId && pending.sale_status === "pending") {
    serviceChargeRepository.deleteServiceChargesForSaleRow(pending.id);
    deliveryNoteRepository.deleteDeliveryNoteForSaleRow(pending.id);
    saleRepository.deleteSaleItemsForSaleRow(pending.id);
    saleRepository.deleteSaleRow(pending.id);
  }
}

function generateReceiptNumber(tenantId: string): string {
  return generateDocumentNumber({
    tenantId,
    prefix: "BL",
    digits: 7,
    existingNumbers: saleRepository.findMaxReceiptNumberRow(tenantId)
  });
}

export function getSaleDetail(id: string): Sale {
  const row = saleRepository.findSaleDetailRowById(id);
  if (!row) {
    throw new Error("Sale not found");
  }
  const items = saleRepository.findSaleItemDetailRows(id).map(saleRepository.mapSaleItemDetailRow);
  const serviceCharges = serviceChargeRepository
    .findServiceChargeRowsForSale(id)
    .map(serviceChargeRepository.mapServiceChargeRow);
  const deliveryRow = deliveryNoteRepository.findDeliveryNoteRowBySaleId(id);
  const delivery = deliveryRow ? deliveryNoteRepository.mapDeliveryNoteRow(deliveryRow) : null;
  return saleRepository.mapSaleDetailRow(row, items, serviceCharges, delivery);
}

export function listPendingSales(): PendingSaleListItem[] {
  requirePermission("sales", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  return saleRepository
    .findPendingSaleListRows(tenantId, locationId)
    .map(saleRepository.mapPendingSaleListRow);
}

export function getSale(id: string): Sale {
  requirePermission("sales", "view");
  return getSaleDetail(id);
}

/** Completed POS sales for the Receipts screen, latest first — invoices live on the Invoices screen instead. */
export function listSales(): SaleListItem[] {
  requirePermission("sales", "view");
  const { tenantId } = getCurrentTenant();
  const locationId = getCurrentBranchScope();
  return saleRepository.findAllSaleSummaryRows(tenantId, locationId).map(saleRepository.mapSaleSummaryRow);
}

/** Holds the current cart for later — no inventory impact, since nothing has been sold yet. */
/** A held sale keeps what was already verified, so resuming it doesn't mean verifying again. */
export function suspendSale(input: unknown): { id: string } {
  const result = suspendSaleCore(input);
  const verified = readProvidedVerifications(input);
  if (Object.keys(verified).length > 0) saleRepository.updateSaleMpesaVerificationsRow(result.id, verified);
  return result;
}

function suspendSaleCore(input: unknown): { id: string } {
  requirePermission("sales", "create");
  const parsed = saleCartInputSchema.parse(input);
  const { tenantId, employeeId, locationId } = requireActiveSession(parsed.locationId);

  assertCustomerExists(tenantId, parsed.customerId);
  const cart = prepareCart(tenantId, parsed.items, {
    serviceCharges: parsed.serviceCharges,
    delivery: parsed.delivery
  });

  return runInTransaction(() => {
    discardResumedSale(tenantId, parsed.resumeSaleId);

    const saleId = `sale_${randomUUID()}`;
    saleRepository.insertSaleRow({
      id: saleId,
      tenantId,
      receiptNumber: null,
      locationId,
      employeeId,
      customerId: parsed.customerId,
      // A real customer always wins — never store both, see SaleRow["walk_in_name"]'s own comment.
      walkInName: parsed.customerId ? null : parsed.walkInName,
      saleStatus: "pending",
      subtotalCents: cart.subtotalCents,
      discountAmountCents: cart.discountAmountCents,
      taxAmountCents: cart.taxAmountCents,
      grandTotalCents: cart.grandTotalCents,
      // A cashier may have already picked a payment method, jotted a reference, or entered an amount
      // before deciding to hold instead of complete — carried through so it's still there on resume,
      // same as everything else about the held cart.
      paymentMethodId: parsed.paymentMethodId ?? null,
      paymentReference: parsed.paymentReference ?? null,
      amountReceivedCents: parsed.amountReceivedCents ?? null,
      changeGivenCents: null,
      notes: parsed.notes,
      includeTaxBreakdown: parsed.includeTaxBreakdown,
      includeBusinessInfo: parsed.includeBusinessInfo,
      completedAt: null,
      // No delivery_notes row (and no number allocated) while merely held — see persistCartExtras'
      // own doc comment for why. Just the raw cart input, stashed for the Checkout screen to
      // restore on resume.
      deliveryDraftJson: cart.delivery ? JSON.stringify(cart.delivery) : null,
      // The extra rows of a split bill, kept in the same list a completed split sale uses — as-is
      // (possibly half-filled), since nothing has been paid yet. Only ever read back on resume.
      ...(parsed.heldPayments && parsed.heldPayments.length > 0
        ? {
            payments: parsed.heldPayments.map(
              (row): SalePayment => ({
                id: `held_payment_${randomUUID()}`,
                paymentMethodId: row.paymentMethodId,
                paymentMethodName: "",
                amountCents: row.amountCents,
                reference: row.reference,
                receivedBy: employeeId,
                receivedByName: "",
                receivedAt: new Date().toISOString(),
                notes: null
              })
            )
          }
        : {})
    });

    for (const item of cart.items) {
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
        // Always null on the retail Checkout path — sections are Invoices/Quotations-only, see
        // SaleItem["sectionLabel"]'s own doc comment (shared/types/sale.ts).
        sectionLabel: item.sectionLabel,
        variantKey: item.variantKey,
        variantLabel: item.variantLabel,
        unitCode: item.unitCode,
        unitFactor: item.unitFactor
      });
    }

    persistServiceCharges(tenantId, { saleId }, cart.serviceCharges);

    return { id: saleId };
  });
}

export function deletePendingSale(id: string): { id: string } {
  requirePermission("sales", "delete");
  const { tenantId } = getCurrentTenant();
  const row = saleRepository.findSaleRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Sale not found");
  }
  if (row.sale_status !== "pending") {
    throw new Error("Only pending sales can be deleted");
  }

  runInTransaction(() => {
    serviceChargeRepository.deleteServiceChargesForSaleRow(id);
    deliveryNoteRepository.deleteDeliveryNoteForSaleRow(id);
    saleRepository.deleteSaleItemsForSaleRow(id);
    saleRepository.deleteSaleRow(id);
  });
  return { id };
}

/** Toggles the "Tax Breakdown" section on/off for an already-created sale (receipt or invoice) —
 * the "toggle even after creation" half of this feature, for a cashier who forgot to set it up
 * front. Works regardless of sale status (pending/completed/cancelled), since even a historical
 * receipt might need re-printing/re-sharing without tax info. */
export function setSaleIncludeTaxBreakdown(id: string, includeTaxBreakdown: boolean): Sale {
  requirePermission("sales", "edit");
  const { tenantId } = getCurrentTenant();
  const row = saleRepository.findSaleRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Sale not found");
  }
  saleRepository.updateSaleIncludeTaxBreakdownRow(id, includeTaxBreakdown);
  return getSaleDetail(id);
}

/** Same as setSaleIncludeTaxBreakdown above, for the independent "Include storefront information"
 * toggle — see Sale["includeBusinessInfo"]'s own doc comment. */
export function setSaleIncludeBusinessInfo(id: string, includeBusinessInfo: boolean): Sale {
  requirePermission("sales", "edit");
  const { tenantId } = getCurrentTenant();
  const row = saleRepository.findSaleRowById(id);
  if (!row || row.tenant_id !== tenantId) {
    throw new Error("Sale not found");
  }
  saleRepository.updateSaleIncludeBusinessInfoRow(id, includeBusinessInfo);
  return getSaleDetail(id);
}

/**
 * Inserts a completed sale from an already-priced cart — shared by checkout (which prices the cart
 * itself from live product data) and quotation conversion (which carries over the quotation's frozen
 * prices instead of re-quoting). Always re-validates stock at insert time via applyValidatedStockMovement,
 * regardless of where the cart's prices came from.
 */
/**
 * Turns a split-payment request (2+ methods) into the stored SalePayment list. Rules: every method
 * must exist, be active, and carry a reference if it needs one; together the payments must cover the
 * grand total; anything tendered above the total is change, which can only come back out of a payment
 * whose method needs no reference (cash) — so the stored amounts always add up to EXACTLY the total,
 * which is what revenue reports, receipts and the Transactions tab then read. The largest payment is
 * returned first (it becomes the sale's primary payment method for anything still reading that column).
 */
function buildSplitPayments(
  tenantId: string,
  employeeId: string,
  requested: Array<{ paymentMethodId: string; amountCents: number; reference: string | null }>,
  grandTotalCents: number
): { payments: SalePayment[]; tenderedCents: number } {
  const session = getSession();
  const receivedByName = session ? `${session.employee.firstName} ${session.employee.lastName}` : "Unknown";
  const now = new Date().toISOString();

  const rows = requested.map((entry) => {
    const method = paymentMethodRepository.findPaymentMethodRowById(entry.paymentMethodId);
    if (!method || method.tenant_id !== tenantId) {
      throw new Error("Payment method not found");
    }
    if (!method.is_active) {
      throw new Error(`"${method.name}" is not active`);
    }
    if (method.requires_reference && !entry.reference) {
      throw new Error(`${method.name} requires a reference number`);
    }
    return { method, amountCents: entry.amountCents, reference: entry.reference };
  });

  const tenderedCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
  if (tenderedCents < grandTotalCents) {
    throw new Error(
      `Payments add up to ${(tenderedCents / 100).toFixed(2)} but the total is ${(grandTotalCents / 100).toFixed(2)}`
    );
  }

  const changeCents = tenderedCents - grandTotalCents;
  if (changeCents > 0) {
    const cashLike = rows
      .filter((row) => !row.method.requires_reference)
      .sort((a, b) => b.amountCents - a.amountCents)[0];
    if (!cashLike || cashLike.amountCents < changeCents) {
      throw new Error(
        "Payments add up to more than the total, and the extra can only be given back as change from a cash-type payment"
      );
    }
    cashLike.amountCents -= changeCents;
  }

  const payments: SalePayment[] = rows
    .filter((row) => row.amountCents > 0)
    .sort((a, b) => b.amountCents - a.amountCents)
    .map((row) => ({
      id: `payment_${randomUUID()}`,
      paymentMethodId: row.method.id,
      paymentMethodName: row.method.name,
      amountCents: row.amountCents,
      reference: row.reference,
      receivedBy: employeeId,
      receivedByName,
      receivedAt: now,
      notes: null
    }));

  return { payments, tenderedCents };
}

export function insertCompletedSaleFromCart(input: {
  tenantId: string;
  employeeId: string;
  locationId: string;
  customerId: string | null;
  /** See SaleRow["walk_in_name"]'s own doc comment. Caller is responsible for never passing both a
   * customerId and a walkInName (completeSale below enforces this). */
  walkInName: string | null;
  cart: PreparedCart;
  paymentMethodId: string;
  paymentReference: string | null;
  amountReceivedCents: number | null;
  notes: string | null;
  resumeSaleId?: string | null;
  /** Defaults to true (today's behavior) when omitted — see the include_tax_breakdown migration's
   * own doc comment. Quotation conversion passes the source quotation's own choice through instead
   * of defaulting, so converting doesn't silently reset it. */
  includeTaxBreakdown?: boolean;
  /** See includeTaxBreakdown above — same defaulting/quotation-conversion-passthrough rule. */
  includeBusinessInfo?: boolean;
  /** Set only for a split-payment sale (see buildSplitPayments) — the full list of payments, whose
   * amounts already add up to exactly the grand total. paymentMethodId/paymentReference above are
   * then the largest of them, kept so everything reading the single-method columns still works. */
  payments?: SalePayment[];
  /** Runs inside the sale's own transaction, before its stock movements — a completed web order
   * gives back its held stock here, so the release and the sale land (or fail) together. */
  beforeStockMovements?: () => void;
}): Sale {
  const { tenantId, employeeId, locationId, cart } = input;

  if (input.amountReceivedCents !== null && input.amountReceivedCents < cart.grandTotalCents) {
    throw new Error("Amount received is less than the total due");
  }
  const changeGivenCents =
    input.amountReceivedCents !== null ? input.amountReceivedCents - cart.grandTotalCents : null;

  const saleId = `sale_${randomUUID()}`;

  return runInTransaction(() => {
    discardResumedSale(tenantId, input.resumeSaleId ?? null);
    input.beforeStockMovements?.();

    const receiptNumber = generateReceiptNumber(tenantId);
    const now = new Date().toISOString();

    saleRepository.insertSaleRow({
      id: saleId,
      tenantId,
      receiptNumber,
      locationId,
      employeeId,
      customerId: input.customerId,
      walkInName: input.walkInName,
      saleStatus: "completed",
      subtotalCents: cart.subtotalCents,
      discountAmountCents: cart.discountAmountCents,
      taxAmountCents: cart.taxAmountCents,
      grandTotalCents: cart.grandTotalCents,
      paymentMethodId: input.paymentMethodId,
      paymentReference: input.paymentReference,
      amountReceivedCents: input.amountReceivedCents,
      changeGivenCents,
      notes: input.notes,
      includeTaxBreakdown: input.includeTaxBreakdown,
      includeBusinessInfo: input.includeBusinessInfo,
      completedAt: now,
      ...(input.payments ? { payments: input.payments } : {})
    });

    for (const item of cart.items) {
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
        // Always null on the retail Checkout path — sections are Invoices/Quotations-only, see
        // SaleItem["sectionLabel"]'s own doc comment (shared/types/sale.ts).
        sectionLabel: item.sectionLabel,
        variantKey: item.variantKey,
        variantLabel: item.variantLabel,
        unitCode: item.unitCode,
        unitFactor: item.unitFactor
      });

      // A locally-sourced line never touched this shop's own shelf — it went straight from the
      // other shop to the customer — so it skips the stock movement even if this product is
      // normally tracked (e.g. temporarily out of stock and bought elsewhere just this once).
      if (item.product.track_stock && !item.isLocallySourced) {
        applyValidatedStockMovement(
          {
            productId: item.product.id,
            locationId,
            movementType: "sale",
            quantityChange: -item.quantity,
            referenceType: "sale",
            referenceId: saleId,
            performedBy: employeeId,
            notes: null
          },
          tenantId
        );
      }
    }

    persistCartExtras(tenantId, { saleId }, cart);

    if (cart.delivery) {
      const customer = input.customerId ? customerRepository.findCustomerRowById(input.customerId) : undefined;
      createDeliveryCostExpenseIfNeeded({
        tenantId,
        documentNumber: receiptNumber,
        customerName: customer?.name ?? null,
        delivery: cart.delivery,
        locationId,
        employeeId,
        paymentMethodId: input.paymentMethodId,
        date: now
      });
    }

    return getSaleDetail(saleId);
  });
}

/**
 * Completes checkout: validates stock/payment/totals, then atomically creates the sale + items,
 * writes stock movements, and updates inventory balances. Everything happens in one transaction —
 * either the whole sale goes through, or none of it does.
 */
export function completeSale(input: unknown): Sale {
  assertCheckoutSelling();
  requirePermission("sales", "create");
  const parsed: CheckoutInput = checkoutInputSchema.parse(input);
  assertStrictVerification(requireActiveSession(parsed.locationId).locationId, input);
  return stampSaleVerifications(completeSaleCore(parsed), input);
}

function completeSaleCore(parsed: CheckoutInput): Sale {
  const { tenantId, employeeId, locationId } = requireActiveSession(parsed.locationId);

  if (parsed.payments && parsed.payments.length > 1) {
    assertCustomerExists(tenantId, parsed.customerId);
    const splitCart = prepareCart(tenantId, parsed.items, {
      serviceCharges: parsed.serviceCharges,
      delivery: parsed.delivery
    });
    const split = buildSplitPayments(tenantId, employeeId, parsed.payments, splitCart.grandTotalCents);
    const primary = split.payments[0]!;
    return insertCompletedSaleFromCart({
      tenantId,
      employeeId,
      locationId,
      customerId: parsed.customerId,
      walkInName: parsed.customerId ? null : parsed.walkInName,
      cart: splitCart,
      paymentMethodId: primary.paymentMethodId,
      paymentReference: primary.reference,
      amountReceivedCents: split.tenderedCents,
      notes: parsed.notes,
      resumeSaleId: parsed.resumeSaleId,
      includeTaxBreakdown: parsed.includeTaxBreakdown,
      includeBusinessInfo: parsed.includeBusinessInfo,
      payments: split.payments
    });
  }

  const paymentMethod = paymentMethodRepository.findPaymentMethodRowById(parsed.paymentMethodId);
  if (!paymentMethod || paymentMethod.tenant_id !== tenantId) {
    throw new Error("Payment method not found");
  }
  if (!paymentMethod.is_active) {
    throw new Error(`"${paymentMethod.name}" is not active`);
  }
  if (paymentMethod.requires_reference && !parsed.paymentReference) {
    throw new Error(`${paymentMethod.name} requires a reference number`);
  }

  assertCustomerExists(tenantId, parsed.customerId);
  const cart = prepareCart(tenantId, parsed.items, {
    serviceCharges: parsed.serviceCharges,
    delivery: parsed.delivery
  });

  return insertCompletedSaleFromCart({
    tenantId,
    employeeId,
    locationId,
    customerId: parsed.customerId,
    // A real customer always wins — never store both, see SaleRow["walk_in_name"]'s own comment.
    walkInName: parsed.customerId ? null : parsed.walkInName,
    cart,
    paymentMethodId: parsed.paymentMethodId,
    paymentReference: parsed.paymentReference,
    amountReceivedCents: parsed.amountReceivedCents,
    notes: parsed.notes,
    resumeSaleId: parsed.resumeSaleId,
    includeTaxBreakdown: parsed.includeTaxBreakdown,
    includeBusinessInfo: parsed.includeBusinessInfo
  });
}
