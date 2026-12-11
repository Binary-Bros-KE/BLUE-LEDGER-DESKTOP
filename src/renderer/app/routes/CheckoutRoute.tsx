import { useEffect, useMemo, useRef, useState } from "react";
import { LineQuantityField } from "@renderer/shared/components/LineQuantityField";
import { baseToAmount, displayPriceCents, formatQuantity, priceUnitSuffix, unitFactor } from "@shared/lib/product-units";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronDown,
  History,
  Info,
  Loader2,
  Minus,
  Package,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Smartphone,
  Store,
  Trash2,
  UserRound,
  XCircle
} from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { useConfirm } from "@renderer/shared/components/ConfirmModal";
import { DashedPill } from "@renderer/shared/components/DashedPill";
import { SupplierStockBadge } from "@renderer/shared/components/SupplierStockBadge";
import { DeliveryNotePreview } from "@renderer/shared/components/DeliveryNotePreview";
import {
  ExtraChargesSection,
  type DeliveryDraft,
  type ServiceChargeDraft
} from "@renderer/shared/components/ExtraChargesSection";
import { CheckboxField, Field, SelectField, TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { ProductInfoModal } from "@renderer/shared/components/ProductInfoModal";
import { QuickCreateCustomerModal } from "@renderer/shared/components/QuickCreateCustomerModal";
import { ReceiptPreview } from "@renderer/shared/components/ReceiptPreview";
import { MpesaVerifyControl, mpesaVerificationActive, useMpesaVerificationState } from "@renderer/shared/components/MpesaVerification";
import { StampBadge } from "@renderer/shared/components/StampBadge";
import { StorefrontPicker } from "@renderer/shared/components/StorefrontPicker";
import { useUiStore } from "@renderer/shared/stores/ui-store";
import { mpesaCodeKey, mpesaStatusForCode } from "@shared/lib/mpesa-verification";
import type { MpesaVerificationRecord, MpesaVerifications } from "@shared/types/mpesa";
import { SupplierPicker } from "@renderer/shared/components/SupplierPicker";
import { TaxBreakdownTable } from "@renderer/shared/components/TaxBreakdownTable";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { computeLinePricing, computeServiceChargeAmount, isPriceBelowMinimum, lineOverrideCents, linePriceInSaleUnit, type LinePricing } from "@renderer/shared/lib/cart-pricing";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents, fromCents, toCents, totalCentsToUnitCostText, unitCostToTotalCents, toPriceCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { useAppStore } from "@renderer/shared/stores/app-store";
import {
  computeAddedTaxCents,
  computeTaxBreakdown,
  resolveProductTaxConfig,
  taxModeBadgeLabel,
  withTaxableServiceCharges
} from "@shared/lib/tax-calculation";
import type { ServiceChargeTaxType } from "@shared/schemas/charges";
import type { Customer } from "@shared/types/customer";
import type { LocationStockLevel } from "@shared/types/inventory";
import type { MpesaTransactionStatus } from "@shared/types/mpesa";
import type { PaymentMethod } from "@shared/types/payment-method";
import type { ProductListItem } from "@shared/types/product";
import { VariantPickerModal } from "@renderer/shared/components/VariantPickerModal";
import {
  cartLineId,
  findVariantByCode,
  lineName,
  needsVariantPicker,
  pricedForVariant,
  variantSearchText,
  type VariantPick
} from "@renderer/shared/lib/variant-cart";
import type { Sale } from "@shared/types/sale";
import type { SupplierPickerOption } from "@shared/types/supplier";

type CartLine = {
  /** The unit this line is sold in (kg, carton); quantity stays in base units. Null = the base unit. */
  unitCode: string | null;
  /** Line identity — the product id, or product id + variant key for a shared-stock variant (the same
   * product in two colours is two lines). Every per-line handler matches on this. */
  lineId: string;
  productId: string;
  /** Shared-stock variant on this line (docs/VARIANTS.md) — null for a plain product. */
  variantKey: string | null;
  name: string;
  sku: string;
  quantity: number;
  /** Raw text the cashier typed (currency units, e.g. "250.00"), not cents — converted only at the
   * pricing/submission boundary, so the input never fights the user mid-type. */
  discount: string;
  /** Cashier-entered price override for this line only (e.g. product is 450, cashier charges 600)
   * — never written back to the product's own selling price. Empty string means "use the normal/
   * wholesale price", same convention as `discount`. */
  priceOverride: string;
  /** This line's product was bought from another shop on the spot (a customer wanted something this
   * shop doesn't carry) rather than pulled from its own stock — see sale-service.ts's prepareCart
   * for why this skips the usual stock movement. localCost is raw text like discount/priceOverride;
   * localSupplierId is null until a supplier is picked or quick-created. */
  isLocallySourced: boolean;
  localCost: string;
  localSupplierId: string | null;
  /** Client request: switch THIS line between VAT-inclusive and VAT-exclusive pricing for this sale
   * only — the product's own setting is never touched. null (the default) means "use this product's
   * own effective setting". See computeLinePricing's own doc comment (cart-pricing.ts) and
   * prepareCart's (sale-service.ts) for the shared renderer/server implementation. */
  taxInclusiveOverride: boolean | null;
};

type DraftStatus = "draft" | "suspended";

type SplitPaymentDraft = { key: string; methodId: string; amount: string; reference: string };

type OpenSaleDraft = {
  key: string;
  dbSaleId: string | null;
  displayNumber: number;
  status: DraftStatus;
  customerId: string | null;
  /** Free-text label for a walk-in sale ("Scott") — only meaningful while customerId is null; the
   * customer picker clears this the moment a real customer is picked (see selectCustomerForActiveDraft),
   * mirroring how sale-service.ts clears it server-side. See Sale["walkInName"]'s own doc comment. */
  walkInName: string;
  notes: string;
  items: CartLine[];
  serviceCharges: ServiceChargeDraft[];
  delivery: DeliveryDraft | null;
  // Per-draft, not global — every open ticket keeps its own payment choice, same as its own items/
  // customer/delivery, so switching between tabs (or holding and coming back) never wipes it.
  paymentMethodId: string;
  paymentReference: string;
  amountReceived: string;
  /** Extra payments when the customer splits the bill across methods (e.g. M-Pesa + cash). The
   * fields above are the FIRST payment (its amountReceived is then "amount paid with this method");
   * these are payments 2, 3, ... Empty means an ordinary single-method sale. Not saved when a sale
   * is suspended: saved as heldPayments and restored on resume. */
  splitPayments: SplitPaymentDraft[];
  /** M-Pesa codes verified for this sale so far, kept through hold/resume. */
  mpesaVerifications: MpesaVerifications;
  /** Reserves those codes on SERVER while the sale is being rung up. */
  mpesaClaimKey: string;
  // Per-draft, same reasoning as paymentMethodId above — carried through suspend/resume so a cashier
  // who already unchecked this before holding the sale doesn't have to redo it.
  includeTaxBreakdown: boolean;
  /** Same per-draft carry-through-suspend/resume treatment as includeTaxBreakdown above — see
   * Sale["includeBusinessInfo"]'s own doc comment. */
  includeBusinessInfo: boolean;
  createdAt: number;
};

/** SERVER's own `message` field is a short, stable label (used elsewhere/kept simple on purpose) —
 * this screen shows the cashier something more actionable instead. Frontend-only by design; SERVER's
 * wording is untouched. */
const MPESA_FRIENDLY_MESSAGES: Record<MpesaTransactionStatus, string> = {
  pending: "Waiting for the customer to enter their M-Pesa PIN...",
  success: "Payment completed successfully.",
  insufficient: "The customer has insufficient M-Pesa balance to complete this transaction.",
  cancelled: "The customer cancelled the payment request on their phone.",
  wrong_pin: "The customer entered an incorrect M-Pesa PIN. Please try again.",
  timeout: "Request timed out — please re-initiate the STK push and ask the customer to respond quicker.",
  failed: "The payment could not be completed. Please try again."
};

function mpesaFriendlyMessage(status: MpesaTransactionStatus): string {
  return MPESA_FRIENDLY_MESSAGES[status];
}

/** The typed price as a per-base-unit price for the submit payload. */
function submitOverrideCents(line: CartLine, product: ProductListItem | undefined): number | undefined {
  return line.priceOverride.trim() ? toPriceCents(line.priceOverride) / unitFactor(product?.unitConfig ?? null, line.unitCode) : undefined;
}

export function CheckoutRoute(): React.JSX.Element {
  const currency = useAppStore((state) => state.context?.tenant.currency ?? "");
  const tenantContext = useAppStore((state) => state.context?.tenant ?? null);
  const { can, session } = usePermissions();
  const canDeletePending = can("sales", "delete");
  const confirm = useConfirm();

  const [products, setProducts] = useState<ProductListItem[] | null>(null);
  const [stockLevels, setStockLevels] = useState<LocationStockLevel[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierPickerOption[]>([]);
  const [autoPrintOnSale, setAutoPrintOnSale] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [variantPickerFor, setVariantPickerFor] = useState<ProductListItem | null>(null);

  const [openSales, setOpenSales] = useState<OpenSaleDraft[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const ticketCounterRef = useRef(Math.floor(1000 + Math.random() * 8999));
  // Kept in sync by the effect below (not state) — createDraft() is synchronous and needs this
  // value immediately when a new ticket opens, no render/await round-trip. Defaults true until the
  // active storefront's own setting loads, matching Location["defaultIncludeBusinessInfo"]'s own
  // default (see that field's own doc comment).
  const defaultIncludeBusinessInfoRef = useRef(true);

  const [suspending, setSuspending] = useState(false);
  const [completing, setCompleting] = useState(false);

  const [mpesaConfigured, setMpesaConfigured] = useState(false);
  const [mpesaPhone, setMpesaPhone] = useState("");
  const [mpesaState, setMpesaState] = useState<"idle" | "sending" | "awaiting" | "success" | "error">("idle");
  const [mpesaMessage, setMpesaMessage] = useState<string | null>(null);
  const [mpesaCheckoutRequestId, setMpesaCheckoutRequestId] = useState<string | null>(null);
  const [mpesaManualChecking, setMpesaManualChecking] = useState(false);

  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [heldSalesOpen, setHeldSalesOpen] = useState(false);
  const checkoutLayout = useUiStore((state) => state.checkoutLayout);
  const [completeOpen, setCompleteOpen] = useState(false);
  // The Complete Sale modal always belongs to whichever sale was on screen when it opened.
  useEffect(() => {
    setCompleteOpen(false);
  }, [activeKey]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [quickCreateCustomerOpen, setQuickCreateCustomerOpen] = useState(false);

  const [completedSale, setCompletedSale] = useState<Sale | null>(null);
  const [showDeliveryNote, setShowDeliveryNote] = useState(false);
  // Only ever consulted when session.branch is null (see StorefrontPicker/requireActiveSession) —
  // otherwise the backend always uses the assigned branch regardless of this value.
  const [storefrontId, setStorefrontId] = useState("");

  const branchId = session?.branch?.id ?? null;
  // Same fallback the rest of checkout already uses for a session with no assigned branch — the
  // cashier's StorefrontPicker choice below stands in for it.
  const effectiveLocationId = branchId ?? (storefrontId || null);
  const mpesaVerification = useMpesaVerificationState(effectiveLocationId);

  // Client-reported bug: a cashier switching to another tab (or logging out) while a sale still had
  // items typed in but was never explicitly held/deleted lost that entire cart outright —
  // CheckoutRoute simply unmounts (App.tsx's activeNavKey ternary swaps in a different route
  // component; authStatus flipping to "unauthenticated" swaps in LoginRoute) and nothing had ever
  // persisted the draft. Rather than blocking navigation with a "hold or delete?" prompt (the other
  // option raised), auto-suspending every still-unsaved draft on unmount covers BOTH causes
  // uniformly with zero added friction on the happy path — a tab switch and a logout both just
  // unmount this component the same way, so one cleanup effect below handles both.
  //
  // These three refs exist only so that cleanup effect (which must use an EMPTY dependency array —
  // it should fire once, on true unmount, not on every openSales/session/storefrontId change) can
  // still read the LATEST values: an empty-deps effect's cleanup closure otherwise only ever sees
  // whatever these were on the component's very first render.
  const openSalesRef = useRef(openSales);
  const sessionRef = useRef(session);
  const storefrontIdRef = useRef(storefrontId);
  useEffect(() => {
    openSalesRef.current = openSales;
  }, [openSales]);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  useEffect(() => {
    storefrontIdRef.current = storefrontId;
  }, [storefrontId]);

  useEffect(() => {
    return () => {
      const currentSession = sessionRef.current;
      const locationId = currentSession && !currentSession.branch ? storefrontIdRef.current : undefined;
      // A session with no assigned branch that never picked a storefront can't be auto-held either
      // — same precondition handleSuspend enforces (there's no location to attach the sale to, and
      // nothing left to prompt for once we're already unmounting).
      if (currentSession && !currentSession.branch && !locationId) return;
      // Client-reported follow-up: an already-"suspended" draft that gets reopened and edited stays
      // "suspended" the whole time (nothing ever flips it back to "draft") — so filtering on status
      // here missed exactly the case that actually needed saving: the cashier's in-memory edits to a
      // resumed sale. Re-suspending EVERY open draft with items, regardless of status, is simpler
      // than tracking a separate "dirty since resume" flag and just as correct — resuming with
      // resumeSaleId already set (see buildSuspendPayload) updates that same row rather than
      // duplicating it, so re-saving an untouched suspended draft is a harmless no-op write, not a
      // second copy.
      const draftsToSave = openSalesRef.current.filter((draft) => draft.items.length > 0);
      if (draftsToSave.length === 0) return;
      void Promise.allSettled(
        draftsToSave.map((draft) => window.blueLedger.sale.suspend(buildSuspendPayload(draft, locationId)))
      ).then((results) => {
        const savedCount = results.filter((result) => result.status === "fulfilled").length;
        if (savedCount > 0) {
          showSuccessToast(`Saved ${savedCount} open sale${savedCount === 1 ? "" : "s"} automatically so nothing was lost`);
        }
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!effectiveLocationId) {
      defaultIncludeBusinessInfoRef.current = true;
      return;
    }
    let cancelled = false;
    void window.blueLedger.location
      .get(effectiveLocationId)
      .then((location) => {
        if (!cancelled) defaultIncludeBusinessInfoRef.current = location?.defaultIncludeBusinessInfo ?? true;
      })
      .catch(() => {
        if (!cancelled) defaultIncludeBusinessInfoRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveLocationId]);

  useEffect(() => {
    void (async () => {
      setLoadError(null);
      try {
        const [productList, customerList, methodList, supplierList, pendingList, printerSettings] = await Promise.all([
          window.blueLedger.product.list(),
          window.blueLedger.customer.list(),
          window.blueLedger.paymentMethod.list(),
          window.blueLedger.supplier.listPickerOptions(),
          window.blueLedger.sale.listPending(),
          window.blueLedger.printer.getSettings().catch(() => null)
        ]);
        // Raw materials are never sold (custom profile feature "rawMaterials").
        setProducts(productList.filter((product) => !product.isRawMaterial));
        setCustomers(customerList);
        setPaymentMethods(methodList);
        setSuppliers(supplierList);
        setAutoPrintOnSale(printerSettings?.enabled === true && printerSettings.autoPrintOnSale === true);

        const taxConfig = {
          vatRatePercent: tenantContext?.vatRatePercent ?? 16,
          pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true
        };
        const drafts = await Promise.all(
          pendingList.map(async (pending) => {
            const full = await window.blueLedger.sale.get(pending.id);
            const draft: OpenSaleDraft = {
              key: `db_${full.id}`,
              dbSaleId: full.id,
              displayNumber: ticketCounterRef.current++,
              status: "suspended",
              customerId: full.customerId,
              walkInName: full.walkInName ?? "",
              notes: full.notes ?? "",
              items: full.items.map((item) => {
                // Restored whenever the sale's frozen price differs from what the product would
                // naturally price at today (no override applied) — that gap can only come from a
                // deliberate cashier override, so it's sticky across hold/resume just like every
                // other line attribute. Equal-to-natural stays "" so the line still re-prices live
                // if the product's own price changes later, same as a brand-new cart line would.
                const product = productList.find((candidate) => candidate.id === item.productId);
                const naturalUnitPriceCents = product
                  ? computeLinePricing(pricedForVariant(product, item.variantKey), item.quantity, 0, taxConfig, null, null, item.unitCode).unitPriceCents
                  : item.unitPriceCents;
                const unitFactorOfItem = item.unitFactor ?? 1;
                // Same "restore only if it actually diverges from today's natural default" treatment
                // as priceOverride above — derive the frozen line's inclusive/exclusive mode the same
                // way computeTaxBreakdown does (tax-calculation.ts), then compare against what the
                // product's CURRENT effective config would produce. Only vat products have a mode at
                // all; other tax types never get a sticky override.
                const taxableCents = Math.round(item.unitPriceCents * item.quantity) - item.discountAmountCents;
                const frozenInclusive = item.taxType === "vat" ? item.lineTotalCents <= taxableCents : null;
                const currentDefaultInclusive =
                  item.taxType === "vat" && product ? resolveProductTaxConfig(product, taxConfig).pricesTaxInclusive : null;
                return {
                  lineId: cartLineId(item.productId, item.variantKey),
                  productId: item.productId,
                  variantKey: item.variantKey,
                  name: item.productName,
                  sku: item.sku,
                  quantity: item.quantity,
                  unitCode: item.unitCode,
                  discount: fromCents(item.discountAmountCents),
                  // With a tolerance — a fractional per-base price can differ in the last float digits.
                  priceOverride:
                    Math.abs(naturalUnitPriceCents - item.unitPriceCents) > 1e-6 ? fromCents(Math.round(item.unitPriceCents * unitFactorOfItem)) : "",
                  // Unlike priceOverride, this IS a sticky fact about the line, not a pricing decision
                  // — it was bought from another shop or it wasn't.
                  isLocallySourced: item.isLocallySourced,
                  // item.localCostCents is stored as the TOTAL for this line (see money.ts's own doc
                  // comment on the pair below) — back it out to the per-unit figure this field shows.
                  localCost: totalCentsToUnitCostText(item.localCostCents, item.quantity / unitFactorOfItem),
                  localSupplierId: item.localSupplierId,
                  taxInclusiveOverride:
                    frozenInclusive !== null && frozenInclusive !== currentDefaultInclusive ? frozenInclusive : null
                };
              }),
              serviceCharges: full.serviceCharges.map((charge) => ({
                key: charge.id,
                name: charge.name,
                fee: fromCents(charge.feeCents),
                cost: fromCents(charge.costCents),
                taxType: charge.taxType,
                taxInclusive: charge.taxInclusive
              })),
              // A held sale never has a real (numbered) delivery attached — see suspendSale in
              // sale-service.ts — so this restores from the plain draft it stashed instead.
              delivery: full.deliveryDraft
                ? {
                  riderId: full.deliveryDraft.riderId,
                  recipientName: full.deliveryDraft.recipientName,
                  country: full.deliveryDraft.country ?? "",
                  town: full.deliveryDraft.town ?? "",
                  physicalAddress: full.deliveryDraft.physicalAddress,
                  notes: full.deliveryDraft.notes ?? "",
                  fee: fromCents(full.deliveryDraft.feeCents),
                  cost: fromCents(full.deliveryDraft.costCents)
                }
                : null,
              paymentMethodId: full.paymentMethodId ?? "",
              paymentReference: full.paymentReference ?? "",
              mpesaVerifications: full.mpesaVerifications ?? {},
              mpesaClaimKey: `claim_${crypto.randomUUID()}`,
              amountReceived: full.amountReceivedCents !== null ? fromCents(full.amountReceivedCents) : "",
              splitPayments: full.payments.map((payment) => ({
                key: `split_${crypto.randomUUID()}`,
                methodId: payment.paymentMethodId,
                amount: payment.amountCents > 0 ? fromCents(payment.amountCents) : "",
                reference: payment.reference ?? ""
              })),
              includeTaxBreakdown: full.includeTaxBreakdown,
              includeBusinessInfo: full.includeBusinessInfo,
              createdAt: new Date(full.createdAt).getTime()
            };
            return draft;
          })
        );
        setOpenSales(drafts);
      } catch (err) {
        setLoadError(getErrorMessage(err, "Failed to load the POS screen"));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!effectiveLocationId) {
      setStockLevels([]);
      return;
    }
    void window.blueLedger.inventory.listForLocation(effectiveLocationId).then(setStockLevels);
  }, [effectiveLocationId]);

  // Cheap, secret-free check — decides whether the STK push flow even appears for this storefront's
  // payment section. Re-checked whenever the effective storefront changes (assigned branch, or the
  // one chosen via StorefrontPicker for a session with none).
  useEffect(() => {
    if (!effectiveLocationId) {
      setMpesaConfigured(false);
      return;
    }
    let cancelled = false;
    void window.blueLedger.mpesa
      .isConfigured(effectiveLocationId)
      .then((result) => {
        if (!cancelled) setMpesaConfigured(result.configured);
      })
      .catch(() => {
        if (!cancelled) setMpesaConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveLocationId]);

  const stockByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const level of stockLevels) map.set(level.productId, level.quantity);
    return map;
  }, [stockLevels]);

  const productById = useMemo(() => {
    const map = new Map<string, ProductListItem>();
    for (const product of products ?? []) map.set(product.id, product);
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const active = (products ?? []).filter((product) => product.status === "active");
    const term = searchTerm.trim().toLowerCase();
    if (!term) return active;
    return active.filter((product) => {
      const haystack = `${product.name} ${product.sku} ${product.barcode ?? ""} ${variantSearchText(product)}`.toLowerCase();
      return haystack.includes(term);
    });
  }, [products, searchTerm]);

  function computeDraftTotals(
    items: CartLine[],
    serviceCharges: ServiceChargeDraft[],
    delivery: DeliveryDraft | null
  ): {
    lines: Array<{ line: CartLine; product: ProductListItem; pricing: LinePricing }>;
    subtotalCents: number;
    discountAmountCents: number;
    taxAmountCents: number;
    addedTaxCents: number;
    serviceChargesFeeCents: number;
    deliveryFeeCents: number;
    grandTotalCents: number;
  } {
    let subtotalCents = 0;
    let discountAmountCents = 0;
    let taxAmountCents = 0;
    let lineTotalCentsSum = 0;
    const lines: Array<{ line: CartLine; product: ProductListItem; pricing: LinePricing }> = [];

    const tenantTaxConfig = {
      vatRatePercent: tenantContext?.vatRatePercent ?? 16,
      pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true
    };

    for (const line of items) {
      const baseProduct = productById.get(line.productId);
      if (!baseProduct) continue;
      const product = pricedForVariant(baseProduct, line.variantKey);
      const pricing = computeLinePricing(
        product,
        line.quantity,
        toCents(line.discount),
        tenantTaxConfig,
        lineOverrideCents(line, product, toCents),
        line.taxInclusiveOverride,
        line.unitCode
      );
      subtotalCents += pricing.lineSubtotalCents;
      discountAmountCents += pricing.discountAmountCents;
      taxAmountCents += pricing.taxCents;
      lineTotalCentsSum += pricing.lineTotalCents;
      lines.push({ line, product, pricing });
    }

    // Client request: each service charge gets the same tax treatment a product line would (see
    // computeServiceChargeAmount's own doc comment) — "none" (the default) contributes its raw
    // fee untaxed, same as before this feature; a taxed charge's own lineTotalCents can exceed its
    // typed fee (VAT-exclusive), same distinction a product line's lineTotalCents already draws.
    const preparedCharges = serviceCharges.map((charge) => {
      const feeCents = toCents(charge.fee);
      const amount = computeServiceChargeAmount(feeCents, charge.taxType, charge.taxInclusive, tenantTaxConfig);
      return { feeCents, taxType: charge.taxType, taxAmountCents: amount.taxAmountCents, lineTotalCents: amount.lineTotalCents };
    });
    const serviceChargesFeeCents = preparedCharges.reduce((sum, charge) => sum + charge.lineTotalCents, 0);
    taxAmountCents += preparedCharges.reduce((sum, charge) => sum + charge.taxAmountCents, 0);
    const deliveryFeeCents = delivery ? toCents(delivery.fee) : 0;

    // Sums each line's own lineTotalCents (already resolved per-product by computeLinePricing)
    // rather than branching off one global toggle — a cart can mix inclusive and exclusive
    // products via their own overrides, see cart-pricing.ts/tax-calculation.ts.
    const grandTotalCents = lineTotalCentsSum + serviceChargesFeeCents + deliveryFeeCents;
    const addedTaxCents = computeAddedTaxCents(
      withTaxableServiceCharges(
        lines.map(({ line, product, pricing }) => ({
          unitPriceCents: pricing.unitPriceCents,
          quantity: line.quantity,
          discountAmountCents: pricing.discountAmountCents,
          taxType: product.taxType,
          taxAmountCents: pricing.taxCents,
          lineTotalCents: pricing.lineTotalCents
        })),
        preparedCharges
      )
    );

    return {
      lines,
      subtotalCents,
      discountAmountCents,
      taxAmountCents,
      addedTaxCents,
      serviceChargesFeeCents,
      deliveryFeeCents,
      grandTotalCents
    };
  }

  const sortedOpenSales = useMemo(() => [...openSales].sort((a, b) => b.createdAt - a.createdAt), [openSales]);
  const activeDraft = openSales.find((draft) => draft.key === activeKey) ?? null;
  const activeTotals = activeDraft
    ? computeDraftTotals(activeDraft.items, activeDraft.serviceCharges, activeDraft.delivery)
    : null;

  const activePaymentMethods = useMemo(
    () => paymentMethods.filter((method) => method.isActive).sort((a, b) => a.sortOrder - b.sortOrder),
    [paymentMethods]
  );
  const selectedPaymentMethod = activePaymentMethods.find((method) => method.id === activeDraft?.paymentMethodId) ?? null;
  // Starts on the placeholder (never auto-picks a method) so a cashier can't charge without having
  // consciously chosen one — the Charge button also stays disabled until one is selected.
  const paymentMethodOptions = [
    { value: "", label: "Please select payment method" },
    ...activePaymentMethods.map((method) => ({ value: method.id, label: method.name }))
  ];

  // Resets the STK flow every time the payment method (or active draft) changes, so switching away
  // from M-Pesa and back never carries over a stale checkoutRequestId from a previous attempt.
  // Prefills the phone from the selected customer's own record as a convenience, same spirit as
  // customerLabel defaulting to "Walk-in Customer".
  useEffect(() => {
    setMpesaState("idle");
    setMpesaMessage(null);
    setMpesaCheckoutRequestId(null);
    setMpesaManualChecking(false);
    if (selectedPaymentMethod?.code === "MPESA" && activeDraft?.customerId) {
      setMpesaPhone(customers.find((customer) => customer.id === activeDraft.customerId)?.phone ?? "");
    } else {
      setMpesaPhone("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDraft?.paymentMethodId, activeKey]);

  // Passive auto-poll while showing "waiting for customer to enter PIN" — reads ONLY the
  // transaction's own current status as already written by SERVER's Safaricom callback. Deliberately
  // NEVER triggers an active Safaricom query itself (that's the separate, explicit "Check Status Now"
  // action below) — the callback is the source of truth; this just watches for it to land. Runs
  // indefinitely while awaiting since a passive DB read is cheap and harmless to keep polling.
  useEffect(() => {
    if (mpesaState !== "awaiting" || !mpesaCheckoutRequestId) return;
    const POLL_INTERVAL_MS = 3_000;
    let cancelled = false;
    const checkoutRequestId = mpesaCheckoutRequestId;
    const interval = setInterval(() => {
      void window.blueLedger.mpesa
        .getStkStatus(checkoutRequestId)
        .then((result) => {
          if (cancelled || result.status === "pending") return;
          if (result.status === "success") {
            setMpesaState("success");
            setMpesaMessage(mpesaFriendlyMessage(result.status));
            if (result.mpesaReceiptNumber) {
              updateActivePaymentReference(result.mpesaReceiptNumber);
              void claimStkReceipt(result.mpesaReceiptNumber);
            }
          } else {
            setMpesaState("error");
            setMpesaMessage(mpesaFriendlyMessage(result.status));
          }
        })
        .catch(() => {
          // A transient network hiccup between this device and SERVER — try again next tick rather
          // than ending the flow on one failed poll (the customer may still be entering their PIN).
        });
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mpesaState, mpesaCheckoutRequestId]);

  /** The explicit "STK is taking a while" recovery action — actively asks SERVER to re-query
   * Safaricom directly (throttled server-side), rather than just waiting on the callback. Only ever
   * called from a deliberate cashier click, never automatically. */
  async function handleCheckStatusNow(): Promise<void> {
    if (!mpesaCheckoutRequestId) return;
    setMpesaManualChecking(true);
    try {
      const result = await window.blueLedger.mpesa.checkStkStatus(mpesaCheckoutRequestId);
      if (result.status === "success") {
        setMpesaState("success");
        setMpesaMessage(mpesaFriendlyMessage(result.status));
        if (result.mpesaReceiptNumber) {
          updateActivePaymentReference(result.mpesaReceiptNumber);
          void claimStkReceipt(result.mpesaReceiptNumber);
        }
      } else if (result.status !== "pending") {
        setMpesaState("error");
        setMpesaMessage(mpesaFriendlyMessage(result.status));
      }
      // Still "pending" — stay in "awaiting", nothing to change; the passive poll keeps watching.
    } catch (err) {
      setMpesaMessage(getErrorMessage(err, "Failed to check payment status"));
    } finally {
      setMpesaManualChecking(false);
    }
  }

  async function handleSendStkPush(): Promise<void> {
    if (!effectiveLocationId || !activeTotals) return;
    const phone = mpesaPhone.trim();
    if (phone.length < 9) {
      setMpesaState("error");
      setMpesaMessage("Enter a valid phone number");
      return;
    }
    setMpesaState("sending");
    setMpesaMessage(null);
    try {
      const result = await window.blueLedger.mpesa.sendStkPush({
        locationId: effectiveLocationId,
        phone,
        // When the bill is split, the STK push is only for the first payment's amount (the one
        // entered next to the M-Pesa method), not the whole total.
        amountCents:
          isSplit && amountReceivedCents !== null && amountReceivedCents > 0
            ? Math.min(amountReceivedCents, activeTotals.grandTotalCents)
            : activeTotals.grandTotalCents
      });
      setMpesaCheckoutRequestId(result.checkoutRequestId);
      setMpesaState("awaiting");
      setMpesaMessage("STK push sent — waiting for the customer to enter their PIN...");
    } catch (err) {
      setMpesaState("error");
      setMpesaMessage(getErrorMessage(err, "Failed to send STK push"));
    }
  }

  const filteredCustomerResults = useMemo(() => {
    const active = customers.filter((customer) => customer.status === "active");
    const term = customerSearch.trim().toLowerCase();
    if (!term) return active.slice(0, 30);
    return active
      .filter((customer) => `${customer.name} ${customer.companyName ?? ""} ${customer.phone} ${customer.customerCode}`.toLowerCase().includes(term))
      .slice(0, 30);
  }, [customers, customerSearch]);

  function customerLabel(customerId: string | null, walkInName?: string): string {
    if (!customerId) return walkInName ? `Walk-in - ${walkInName}` : "Walk-in Customer";
    return customers.find((customer) => customer.id === customerId)?.name ?? "Walk-in Customer";
  }

  function createDraft(): OpenSaleDraft {
    const displayNumber = ticketCounterRef.current;
    ticketCounterRef.current += 1;
    return {
      key: `draft_${crypto.randomUUID()}`,
      dbSaleId: null,
      displayNumber,
      status: "draft",
      customerId: null,
      walkInName: "",
      notes: "",
      items: [],
      serviceCharges: [],
      delivery: null,
      paymentMethodId: "",
      paymentReference: "",
      amountReceived: "",
      splitPayments: [],
      mpesaVerifications: {},
      mpesaClaimKey: `claim_${crypto.randomUUID()}`,
      includeTaxBreakdown: true,
      includeBusinessInfo: defaultIncludeBusinessInfoRef.current,
      createdAt: Date.now()
    };
  }

  function withProductAdded(
    draft: OpenSaleDraft,
    product: ProductListItem,
    variantKey: string | null = null,
    variantLabel: string | null = null
  ): OpenSaleDraft {
    const lineId = cartLineId(product.id, variantKey);
    const existing = draft.items.find((line) => line.lineId === lineId);
    const items = existing
      ? draft.items.map((line) =>
        line.lineId === lineId ? { ...line, quantity: line.quantity + unitFactor(product.unitConfig, line.unitCode) } : line
      )
      : [
        ...draft.items,
        {
          lineId,
          productId: product.id,
          variantKey,
          name: lineName(product, variantLabel),
          sku: product.sku,
          // Starts at one of the product's usual selling unit: 1 kg is 1000 of a g-based product.
          quantity: unitFactor(product.unitConfig, product.unitConfig?.defaultSaleUnit),
          unitCode: product.unitConfig?.defaultSaleUnit ?? null,
          discount: "0.00",
          priceOverride: "",
          isLocallySourced: false,
          localCost: "",
          localSupplierId: null,
          taxInclusiveOverride: null
        }
      ];
    return { ...draft, items };
  }

  /** Tapping a product with variants asks which one first (VariantPickerModal); everything else
   * goes straight into the cart. */
  function addToCart(product: ProductListItem): void {
    if (needsVariantPicker(product, products ?? [])) {
      setVariantPickerFor(product);
      return;
    }
    addPickToCart({ product, variantKey: null, variantLabel: null });
  }

  function addPickToCart({ product, variantKey, variantLabel }: VariantPick): void {
    setVariantPickerFor(null);
    const existingDraft = openSales.find((draft) => draft.key === activeKey);
    if (existingDraft) {
      setOpenSales((prev) =>
        prev.map((draft) => (draft.key === activeKey ? withProductAdded(draft, product, variantKey, variantLabel) : draft))
      );
      return;
    }
    const draft = withProductAdded(createDraft(), product, variantKey, variantLabel);
    setOpenSales((prev) => [draft, ...prev]);
    setActiveKey(draft.key);
  }

  /** A barcode scanner is just a keyboard that types fast and finishes with Enter — no special
   * detection is needed as long as this field stays focused (it already auto-focuses). Enter either
   * resolves an exact SKU/barcode match or, for a typed search narrowed to one product, adds that —
   * then clears the field so the next scan lands on a clean input. */
  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const term = searchTerm.trim().toLowerCase();
    if (!term) return;

    const exactMatch = filteredProducts.find(
      (product) => product.sku.toLowerCase() === term || (product.barcode ?? "").toLowerCase() === term
    );
    const variantMatch = exactMatch ? null : findVariantByCode(products ?? [], term);
    const target = exactMatch ?? (variantMatch ? null : filteredProducts.length === 1 ? filteredProducts[0] : null);

    if (variantMatch) {
      addPickToCart(variantMatch);
      setSearchTerm("");
      return;
    }
    if (!target) {
      showErrorToast(`No product found for "${searchTerm.trim()}"`);
      return;
    }
    if (exactMatch && exactMatch.variantConfig?.mode !== "shared") addPickToCart({ product: exactMatch, variantKey: null, variantLabel: null });
    else addToCart(target);
    setSearchTerm("");
  }

  function updateActiveItems(updater: (items: CartLine[]) => CartLine[]): void {
    if (!activeKey) return;
    setOpenSales((prev) =>
      prev.map((draft) => (draft.key === activeKey ? { ...draft, items: updater(draft.items) } : draft))
    );
  }

  /** A typed price was per the old unit, so it goes when the unit changes. */
  function updateLineUnit(lineId: string, unitCode: string | null, quantity: number): void {
    updateActiveItems((items) => items.map((line) => (line.lineId === lineId ? { ...line, unitCode, quantity, priceOverride: "" } : line)));
  }

  function updateQuantity(lineId: string, quantity: number): void {
    const nextQuantity = Number.isFinite(quantity) && quantity > 0 ? Math.floor(quantity) : 1;
    updateActiveItems((items) =>
      items.map((line) => (line.lineId === lineId ? { ...line, quantity: nextQuantity } : line))
    );
  }

  /** Permissive counterpart used only by the free-typing quantity input's onChange — allows 0
   * mid-edit (see the input's own value prop, which renders "" for 0) so clearing "1" to type "80"
   * isn't fought by an immediate re-clamp on every keystroke. updateQuantity's own clamp still
   * applies on blur and to the +/- buttons, which never need this leniency. */
  function updateQuantityDraft(lineId: string, raw: string): void {
    const parsed = raw === "" ? 0 : Math.floor(Number(raw));
    const nextQuantity = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    updateActiveItems((items) =>
      items.map((line) => (line.lineId === lineId ? { ...line, quantity: nextQuantity } : line))
    );
  }

  function updateDiscount(lineId: string, value: string): void {
    updateActiveItems((items) =>
      items.map((line) => (line.lineId === lineId ? { ...line, discount: value } : line))
    );
  }

  function updatePriceOverride(lineId: string, value: string): void {
    updateActiveItems((items) =>
      items.map((line) => (line.lineId === lineId ? { ...line, priceOverride: value } : line))
    );
  }

  function toggleLocallySourced(lineId: string): void {
    updateActiveItems((items) =>
      items.map((line) =>
        line.lineId === lineId
          ? {
            ...line,
            isLocallySourced: !line.isLocallySourced,
            // Clears any half-entered cost/supplier when switching back off, so a stale value
            // can't silently ride along if the cashier re-enables it later for a different sale.
            ...(line.isLocallySourced ? { localCost: "", localSupplierId: null } : {})
          }
          : line
      )
    );
  }

  function updateLocalCost(lineId: string, value: string): void {
    updateActiveItems((items) =>
      items.map((line) => (line.lineId === lineId ? { ...line, localCost: value } : line))
    );
  }

  function updateLocalSupplier(lineId: string, supplierId: string | null): void {
    updateActiveItems((items) =>
      items.map((line) => (line.lineId === lineId ? { ...line, localSupplierId: supplierId } : line))
    );
  }

  /** Client request: let a cashier flip THIS line between VAT-inclusive/exclusive pricing without
   * touching the product's own setting. `currentlyInclusive` is the badge's own effective value (line
   * override if set, else the product/tenant default) — clicking always sets the override to the
   * OPPOSITE of whatever is currently showing, so the badge always reflects what happens next. */
  function toggleTaxInclusiveOverride(lineId: string, currentlyInclusive: boolean): void {
    updateActiveItems((items) =>
      items.map((line) => (line.lineId === lineId ? { ...line, taxInclusiveOverride: !currentlyInclusive } : line))
    );
  }

  function removeLine(lineId: string): void {
    updateActiveItems((items) => items.filter((line) => line.lineId !== lineId));
  }

  function updateActiveNotes(value: string): void {
    if (!activeKey) return;
    setOpenSales((prev) => prev.map((draft) => (draft.key === activeKey ? { ...draft, notes: value } : draft)));
  }

  function updateActiveServiceCharges(next: ServiceChargeDraft[]): void {
    if (!activeKey) return;
    setOpenSales((prev) =>
      prev.map((draft) => (draft.key === activeKey ? { ...draft, serviceCharges: next } : draft))
    );
  }

  function updateActiveDelivery(next: DeliveryDraft | null): void {
    if (!activeKey) return;
    setOpenSales((prev) => prev.map((draft) => (draft.key === activeKey ? { ...draft, delivery: next } : draft)));
  }

  function updateActivePaymentMethod(value: string): void {
    if (!activeKey) return;
    setOpenSales((prev) => prev.map((draft) => (draft.key === activeKey ? { ...draft, paymentMethodId: value } : draft)));
  }

  function recordMpesaVerification(code: string, record: MpesaVerificationRecord): void {
    setOpenSales((prev) =>
      prev.map((draft) =>
        draft.key === activeKey ? { ...draft, mpesaVerifications: { ...draft.mpesaVerifications, [mpesaCodeKey(code)]: record } } : draft
      )
    );
  }

  /** An STK receipt is already real money on this till, so claim it without the cashier doing anything.
   * The server records the receipt a moment after reporting success, hence the one retry. */
  async function claimStkReceipt(code: string): Promise<void> {
    if (!activeDraft || !effectiveLocationId || !mpesaVerificationActive(mpesaVerification)) return;
    const claim = { locationId: effectiveLocationId, code, amountCents: null, claimKey: activeDraft.mpesaClaimKey };
    try {
      let result = await window.blueLedger.mpesa.verifyCode(claim);
      if (result.outcome === "not_found") {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        result = await window.blueLedger.mpesa.verifyCode(claim);
      }
      if (result.outcome === "verified" && result.record) recordMpesaVerification(result.code, result.record);
    } catch {
      // The Verify button is still there; a blip here costs nothing.
    }
  }

  function updateActivePaymentReference(value: string): void {
    if (!activeKey) return;
    setOpenSales((prev) => prev.map((draft) => (draft.key === activeKey ? { ...draft, paymentReference: value } : draft)));
  }

  function updateActiveAmountReceived(value: string): void {
    if (!activeKey) return;
    setOpenSales((prev) => prev.map((draft) => (draft.key === activeKey ? { ...draft, amountReceived: value } : draft)));
  }

  function addSplitPayment(): void {
    if (!activeKey) return;
    // Pre-fills whatever is still unpaid so the cashier usually only has to pick the method.
    // Only when the first payment's amount was actually entered — otherwise "remaining" is just the
    // whole total, which would wrongly claim the new payment covers everything.
    const remainingCents = amountReceivedCents !== null && splitRemainingCents > 0 ? splitRemainingCents : 0;
    const row: SplitPaymentDraft = {
      key: `split_${crypto.randomUUID()}`,
      methodId: "",
      amount: remainingCents > 0 ? fromCents(remainingCents) : "",
      reference: ""
    };
    setOpenSales((prev) =>
      prev.map((draft) => (draft.key === activeKey ? { ...draft, splitPayments: [...draft.splitPayments, row] } : draft))
    );
  }

  function updateSplitPayment(rowKey: string, patch: Partial<SplitPaymentDraft>): void {
    if (!activeKey) return;
    setOpenSales((prev) =>
      prev.map((draft) =>
        draft.key === activeKey
          ? { ...draft, splitPayments: draft.splitPayments.map((row) => (row.key === rowKey ? { ...row, ...patch } : row)) }
          : draft
      )
    );
  }

  function removeSplitPayment(rowKey: string): void {
    if (!activeKey) return;
    setOpenSales((prev) =>
      prev.map((draft) =>
        draft.key === activeKey ? { ...draft, splitPayments: draft.splitPayments.filter((row) => row.key !== rowKey) } : draft
      )
    );
  }

  function updateActiveIncludeTaxBreakdown(value: boolean): void {
    if (!activeKey) return;
    setOpenSales((prev) => prev.map((draft) => (draft.key === activeKey ? { ...draft, includeTaxBreakdown: value } : draft)));
  }

  function updateActiveIncludeBusinessInfo(value: boolean): void {
    if (!activeKey) return;
    setOpenSales((prev) => prev.map((draft) => (draft.key === activeKey ? { ...draft, includeBusinessInfo: value } : draft)));
  }

  function selectCustomerForActiveDraft(customerId: string | null): void {
    if (!activeKey) return;
    setOpenSales((prev) =>
      // Picking a real customer always wins over any walk-in label already typed — sale-service.ts
      // enforces the same rule server-side (customerId present clears walkInName), so this keeps the
      // draft consistent with what would actually be saved rather than silently carrying a stale name.
      prev.map((draft) => (draft.key === activeKey ? { ...draft, customerId, walkInName: customerId ? "" : draft.walkInName } : draft))
    );
    setCustomerPickerOpen(false);
    setCustomerSearch("");
  }

  function updateActiveWalkInName(walkInName: string): void {
    if (!activeKey) return;
    setOpenSales((prev) => prev.map((draft) => (draft.key === activeKey ? { ...draft, walkInName } : draft)));
  }

  function buildExtrasPayload(draft: OpenSaleDraft): {
    serviceCharges: Array<{
      name: string;
      feeCents: number;
      costCents: number;
      taxType: ServiceChargeTaxType;
      taxInclusive: boolean | null;
    }>;
    delivery: {
      riderId: string | null;
      recipientName: string;
      country: string;
      town: string;
      physicalAddress: string;
      notes: string;
      feeCents: number;
      costCents: number;
    } | null;
  } {
    return {
      serviceCharges: draft.serviceCharges.map((charge) => ({
        name: charge.name,
        feeCents: toCents(charge.fee),
        costCents: toCents(charge.cost),
        taxType: charge.taxType,
        taxInclusive: charge.taxInclusive
      })),
      delivery: draft.delivery
        ? {
          riderId: draft.delivery.riderId,
          recipientName: draft.delivery.recipientName,
          country: draft.delivery.country,
          town: draft.delivery.town,
          physicalAddress: draft.delivery.physicalAddress,
          notes: draft.delivery.notes,
          feeCents: toCents(draft.delivery.fee),
          costCents: toCents(draft.delivery.cost)
        }
        : null
    };
  }

  // Classic layout only — Full Screen has no New Sale button (adding a product starts a sale).
  function handleNewSale(): void {
    const draft = createDraft();
    setOpenSales((prev) => [draft, ...prev]);
    setActiveKey(draft.key);
  }

  async function handleDeleteDraft(draft: OpenSaleDraft): Promise<void> {
    const confirmed = await confirm({
      title: "Delete this sale?",
      message: "This can't be undone.",
      tone: "danger",
      confirmLabel: "Delete"
    });
    if (!confirmed) return;
    setActionError(null);
    try {
      if (draft.dbSaleId) {
        await window.blueLedger.sale.deletePending(draft.dbSaleId);
      }
      setOpenSales((prev) => prev.filter((entry) => entry.key !== draft.key));
      if (activeKey === draft.key) setActiveKey(null);
      showSuccessToast("Sale deleted");
    } catch (err) {
      const message = getErrorMessage(err, "Failed to delete sale");
      setActionError(message);
      showErrorToast(message);
    }
  }

  // Shared by handleSuspend (the explicit "Hold" button) and the auto-suspend-on-unmount guard
  // below — pure function of a draft + resolved locationId, no other component state involved, so
  // it's safe to call from either place (including from an effect cleanup running after unmount).
  function buildSuspendPayload(draft: OpenSaleDraft, locationId: string | undefined) {
    return {
      resumeSaleId: draft.dbSaleId,
      customerId: draft.customerId,
      walkInName: draft.customerId ? undefined : draft.walkInName.trim() || undefined,
      notes: draft.notes,
      items: draft.items.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        variantKey: line.variantKey,
        discountAmountCents: toCents(line.discount),
        unitPriceCents: submitOverrideCents(line, productById.get(line.productId)),
        unitCode: line.unitCode,
        isLocallySourced: line.isLocallySourced,
        // line.localCost is what the cashier typed as the PER-UNIT cost — localCostCents itself is
        // still stored/reported as the line's total (see money.ts's own doc comment), so multiply
        // here rather than changing anything downstream.
        localCostCents:
          line.isLocallySourced && line.localCost.trim() ? unitCostToTotalCents(line.localCost, line.quantity / unitFactor(productById.get(line.productId)?.unitConfig ?? null, line.unitCode)) : undefined,
        localSupplierId: line.localSupplierId,
        taxInclusiveOverride: line.taxInclusiveOverride
      })),
      ...buildExtrasPayload(draft),
      paymentMethodId: draft.paymentMethodId || undefined,
      paymentReference: draft.paymentReference || undefined,
      amountReceivedCents: draft.amountReceived.trim() === "" ? null : toCents(draft.amountReceived),
      heldPayments: draft.splitPayments.map((row) => ({
        paymentMethodId: row.methodId,
        amountCents: row.amount.trim() ? toCents(row.amount) : 0,
        reference: row.reference.trim() || undefined
      })),
      includeTaxBreakdown: draft.includeTaxBreakdown,
      includeBusinessInfo: draft.includeBusinessInfo,
      mpesaVerifications: draft.mpesaVerifications,
      locationId
    };
  }

  async function handleSuspend(): Promise<void> {
    if (!activeDraft || activeDraft.items.length === 0) return;
    if (session && !session.branch && !storefrontId) {
      const message = "Choose a storefront before holding this sale.";
      setActionError(message);
      showErrorToast(message);
      return;
    }
    setSuspending(true);
    setActionError(null);
    try {
      const result = await window.blueLedger.sale.suspend(
        buildSuspendPayload(activeDraft, session && !session.branch ? storefrontId : undefined)
      );
      const suspendedKey = activeDraft.key;
      if (Object.keys(activeDraft.mpesaVerifications).length > 0) {
        void window.blueLedger.mpesa.attachClaim({ claimKey: activeDraft.mpesaClaimKey, saleId: result.id }).catch(() => undefined);
      }
      setOpenSales((prev) =>
        prev.map((draft) =>
          draft.key === suspendedKey ? { ...draft, key: `db_${result.id}`, dbSaleId: result.id, status: "suspended" } : draft
        )
      );
      setActiveKey(null);
      showSuccessToast("Sale held");
    } catch (err) {
      const message = getErrorMessage(err, "Failed to suspend sale");
      setActionError(message);
      showErrorToast(message);
    } finally {
      setSuspending(false);
    }
  }

  async function handleComplete(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!activeDraft) return;
    if (session && !session.branch && !storefrontId) {
      const message = "Choose a storefront before completing this sale.";
      setActionError(message);
      showErrorToast(message);
      return;
    }
    // Checking this box with no cost is exactly how a real client's cashier accidentally skipped a
    // whole line's worth of stock tracking with zero margin recorded either — see
    // checkoutInputSchema's own refine (shared/schemas/sale.ts) for the server-side backstop this
    // mirrors. Caught here first so the cashier sees it instantly instead of after a round trip.
    const missingLocalCost = activeDraft.items.find((line) => line.isLocallySourced && !line.localCost.trim());
    if (missingLocalCost) {
      const message = `Enter the buying price for "${missingLocalCost.name}" (sourced from another shop) before completing this sale.`;
      setActionError(message);
      showErrorToast(message);
      return;
    }
    let splitPaymentsPayload: Array<{ paymentMethodId: string; amountCents: number; reference: string | undefined }> | undefined;
    if (activeDraft.splitPayments.length > 0) {
      const rows = [
        { methodId: activeDraft.paymentMethodId, amount: activeDraft.amountReceived, reference: activeDraft.paymentReference },
        ...activeDraft.splitPayments
      ];
      if (rows.some((row) => !row.methodId || !row.amount.trim() || toCents(row.amount) <= 0)) {
        const message = "Choose a payment method and enter an amount for every payment.";
        setActionError(message);
        showErrorToast(message);
        return;
      }
      if (splitRemainingCents > 0) {
        const message = `The payments cover ${formatCents(splitPaidCents)} — ${formatCents(splitRemainingCents)} is still unpaid.`;
        setActionError(message);
        showErrorToast(message);
        return;
      }
      splitPaymentsPayload = rows.map((row) => ({
        paymentMethodId: row.methodId,
        amountCents: toCents(row.amount),
        reference: row.reference.trim() || undefined
      }));
    }
    setCompleting(true);
    setActionError(null);
    try {
      const sale = await window.blueLedger.sale.complete({
        resumeSaleId: activeDraft.dbSaleId,
        customerId: activeDraft.customerId,
        walkInName: activeDraft.customerId ? undefined : activeDraft.walkInName.trim() || undefined,
        notes: activeDraft.notes,
        items: activeDraft.items.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          variantKey: line.variantKey,
          discountAmountCents: toCents(line.discount),
          unitPriceCents: submitOverrideCents(line, productById.get(line.productId)),
        unitCode: line.unitCode,
          isLocallySourced: line.isLocallySourced,
          // line.localCost is what the cashier typed as the PER-UNIT cost — localCostCents itself is
          // still stored/reported as the line's total (see money.ts's own doc comment), so multiply
          // here rather than changing anything downstream.
          localCostCents:
            line.isLocallySourced && line.localCost.trim() ? unitCostToTotalCents(line.localCost, line.quantity / unitFactor(productById.get(line.productId)?.unitConfig ?? null, line.unitCode)) : undefined,
          localSupplierId: line.localSupplierId,
          taxInclusiveOverride: line.taxInclusiveOverride
        })),
        ...buildExtrasPayload(activeDraft),
        paymentMethodId: activeDraft.paymentMethodId,
        paymentReference: activeDraft.paymentReference,
        amountReceivedCents: activeDraft.amountReceived.trim() === "" ? null : toCents(activeDraft.amountReceived),
        payments: splitPaymentsPayload,
        mpesaVerifications: activeDraft.mpesaVerifications,
        includeTaxBreakdown: activeDraft.includeTaxBreakdown,
        includeBusinessInfo: activeDraft.includeBusinessInfo,
        locationId: session && !session.branch ? storefrontId : undefined
      });
      const completedKey = activeDraft.key;
      if (Object.keys(activeDraft.mpesaVerifications).length > 0) {
        void window.blueLedger.mpesa.attachClaim({ claimKey: activeDraft.mpesaClaimKey, saleId: sale.id }).catch(() => undefined);
      }
      setOpenSales((prev) => prev.filter((draft) => draft.key !== completedKey));
      setActiveKey(null);
      setCompletedSale(sale);
      setShowDeliveryNote(false);
      if (effectiveLocationId) void window.blueLedger.inventory.listForLocation(effectiveLocationId).then(setStockLevels);
      showSuccessToast(`Sale completed — ${sale.receiptNumber ?? formatCents(sale.grandTotalCents)}`);
      if (autoPrintOnSale) {
        void window.blueLedger.printer.printReceipt(sale.id).then((result) => {
          if (!result.success) showErrorToast(`Auto-print failed: ${result.message}`);
        });
      }
    } catch (err) {
      const message = getErrorMessage(err, "Failed to complete sale");
      setActionError(message);
      showErrorToast(message);
    } finally {
      setCompleting(false);
    }
  }

  const amountReceivedCents =
    activeDraft && activeDraft.amountReceived.trim() !== "" ? toCents(activeDraft.amountReceived) : null;
  const changeDueCents =
    activeTotals && amountReceivedCents !== null ? amountReceivedCents - activeTotals.grandTotalCents : null;

  // Split payment: the first payment (amountReceived above) plus every extra row. Remaining > 0 means
  // the bill isn't covered yet; < 0 means change is due (which the server only allows out of a payment
  // that needs no reference, e.g. cash).
  const isSplit = (activeDraft?.splitPayments.length ?? 0) > 0;
  const splitPaidCents =
    (amountReceivedCents ?? 0) +
    (activeDraft?.splitPayments ?? []).reduce((sum, row) => sum + (row.amount.trim() ? toCents(row.amount) : 0), 0);
  const splitRemainingCents = activeTotals ? activeTotals.grandTotalCents - splitPaidCents : 0;

  // Strict: every M-Pesa payment on this sale needs a verified code before Charge unlocks. The main
  // process enforces the same from its cached mode, which also covers this screen being offline.
  const mpesaStrictUnmet =
    mpesaVerification?.mode === "strict" &&
    mpesaVerification.available &&
    activeDraft !== null &&
    [
      { methodId: activeDraft.paymentMethodId, reference: activeDraft.paymentReference },
      ...activeDraft.splitPayments.map((row) => ({ methodId: row.methodId, reference: row.reference }))
    ].some(
      (entry) =>
        activePaymentMethods.find((method) => method.id === entry.methodId)?.code === "MPESA" &&
        mpesaStatusForCode(activeDraft.mpesaVerifications, entry.reference) !== "verified"
    );

  function renderMpesaVerify(code: string, amountCents: number | null, onUseCode: (code: string) => void): React.JSX.Element | null {
    if (!activeDraft || !effectiveLocationId || !mpesaVerification || !mpesaVerificationActive(mpesaVerification)) return null;
    return (
      <MpesaVerifyControl
        locationId={effectiveLocationId}
        state={mpesaVerification}
        amountCents={amountCents}
        code={code}
        claimKey={activeDraft.mpesaClaimKey}
        verifications={activeDraft.mpesaVerifications}
        onUseCode={onUseCode}
        onVerified={recordMpesaVerification}
      />
    );
  }

  // Everything open except the sale on screen — mostly held (suspended) sales, plus any unsaved
  // draft the cashier switched away from. Reached through the "Held Sales" button/modal.
  const otherOpenSales = sortedOpenSales.filter((draft) => draft.key !== activeKey);

  /** Picking a sale from the Held Sales modal. An untouched, never-saved draft on screen is simply
   * dropped rather than left behind as an empty entry in that list. */
  function resumeOpenSale(key: string): void {
    if (activeDraft && activeDraft.status === "draft" && !activeDraft.dbSaleId && activeDraft.items.length === 0) {
      const emptyKey = activeDraft.key;
      setOpenSales((prev) => prev.filter((draft) => draft.key !== emptyKey));
    }
    setActiveKey(key);
    setHeldSalesOpen(false);
  }

  // Not loaded yet (AppShell fetches it from app_settings on mount) — wait rather than flash the
  // wrong layout for a frame.
  if (checkoutLayout === null) {
    return (
      <div className="flex min-h-[300px] flex-1 items-center justify-center text-muted">
        <Loader2 className="size-6 animate-spin" aria-hidden="true" />
      </div>
    );
  }
  const isFocusLayout = checkoutLayout === "focus";

  // Two layouts over the SAME state and handlers above (Settings → Checkout Layout, saved per
  // machine). Classic is the original markup, kept as-is; Full Screen ("focus") is the redesign.
  // The modals at the bottom (customer picker, variant picker, …) are shared by both.
  return (
    <motion.div
      initial={{ opacity: 0, y: isFocusLayout ? 0 : 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: isFocusLayout ? 0.2 : 0.25 }}
      className={isFocusLayout ? "flex min-h-0 flex-1 flex-col" : "relative mt-6 space-y-5 pb-10 pl-4"}
    >
      {isFocusLayout ? (
        <>
      {/* Client request (second pass): Checkout is full-bleed — AppShell drops its page title, sync
          widget and padding for this route (see AppShell's isFullBleed), and this grid fills every
          pixel that's left. From lg: up nothing scrolls as a page: the product grid scrolls inside
          the left column, the sale's lines scroll inside the right panel, and the right panel's
          header, payment fields, Total Due and Hold/Charge stay pinned. There's no "New Sale"
          button: adding a product with no sale on screen starts one (addPickToCart), holding a sale
          clears the panel for the next customer, and held sales come back via the Held Sales modal. */}
      <div className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_440px] lg:grid-rows-[minmax(0,1fr)]">
        <section className="@container flex flex-col lg:min-h-0">
          <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
            <label className="block min-w-[16rem] flex-1">
              <span className="sr-only">Search Products</span>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  autoFocus
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Scan a barcode, or search by SKU / name"
                  className="h-11 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition placeholder:font-normal placeholder:text-muted/60 focus:border-accent focus:ring-4 focus:ring-accent/15"
                />
              </div>
            </label>
            {session && !session.branch && (
              <StorefrontPicker compact value={storefrontId} onChange={setStorefrontId} />
            )}
            <p className="flex flex-none items-center gap-x-3 text-xs font-semibold text-muted">
              {session?.branch && (
                <span className="inline-flex items-center gap-1">
                  <Store className="size-3.5 text-primary" aria-hidden="true" />
                  {session.branch.locationName}
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <UserRound className="size-3.5 text-primary" aria-hidden="true" />
                {session?.employee.firstName} {session?.employee.lastName}
              </span>
            </p>
          </div>

          {/* Two per row, three once this column itself is wide enough (container query on the
              section, so it follows the column's real width — screen size AND sidebar state — not
              the viewport). Scrollbar hidden on purpose (client request); wheel/touch/keyboard
              scrolling all still work. */}
          <div className="mt-3 grid max-h-[1640px] grid-cols-2 content-start gap-2.5 overflow-y-auto px-4 pb-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden @4xl:grid-cols-3 lg:max-h-none lg:min-h-0 lg:flex-1">
            {products === null ? (
              <div className="col-span-full flex min-h-[200px] items-center justify-center text-muted">
                <Loader2 className="size-6 animate-spin" aria-hidden="true" />
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="col-span-full flex min-h-[160px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-8 text-center">
                <Search className="size-6 text-muted" aria-hidden="true" />
                <p className="mt-3 text-sm font-bold text-ink">No products match your search</p>
              </div>
            ) : (
              filteredProducts.map((product) => (
                <FocusProductCard
                  key={product.id}
                  product={product}
                  currency={currency}
                  stock={stockByProductId.get(product.id) ?? 0}
                  onAdd={() => addToCart(product)}
                />
              ))
            )}
          </div>
        </section>

        <aside className="flex flex-col overflow-hidden rounded-lg border-2 border-primary bg-white shadow-[-8px_0_24px_-16px_rgba(0,0,0,0.25)] lg:min-h-0">
          <div className="flex flex-none items-center justify-between gap-3 border-b border-line px-4 py-3">
            {activeDraft ? (
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wider text-muted">
                  Current Sale · #{activeDraft.displayNumber}
                  <DashedPill tone={activeDraft.status === "suspended" ? "warning" : "success"}>
                    {activeDraft.status === "suspended" ? "Held" : "Open"}
                  </DashedPill>
                </p>
                <button
                  type="button"
                  onClick={() => setCustomerPickerOpen(true)}
                  className="mt-1 flex max-w-full items-center gap-1.5 text-sm font-extrabold text-ink transition hover:text-primary cursor-pointer"
                >
                  <UserRound className="size-4 flex-none text-primary" aria-hidden="true" />
                  <span className="truncate">{customerLabel(activeDraft.customerId, activeDraft.walkInName)}</span>
                  <ChevronDown className="size-3.5 flex-none text-muted" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Current Sale</p>
                <p className="mt-1 text-sm font-extrabold text-muted">New order</p>
              </div>
            )}

            <div className="flex flex-none items-center gap-1.5">
              <button
                type="button"
                onClick={() => setHeldSalesOpen(true)}
                className={cn(
                  "flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer",
                  otherOpenSales.length > 0
                    ? "border-warning/50 bg-warning/10 text-ink hover:bg-warning/20"
                    : "border-line text-muted hover:bg-soft"
                )}
              >
                <History className="size-4" aria-hidden="true" />
                Held
                {otherOpenSales.length > 0 && (
                  <span className="grid min-w-5 place-items-center rounded-full bg-warning px-1.5 text-[10px] text-white">
                    {otherOpenSales.length}
                  </span>
                )}
              </button>
              {/* Holding is a one-tap action mid-queue, so it stays on the panel too — not only inside
                  the Complete Sale modal. */}
              {activeDraft && (
                <button
                  type="button"
                  onClick={() => void handleSuspend()}
                  disabled={activeDraft.items.length === 0 || suspending}
                  aria-label="Suspend sale"
                  title="Suspend (hold) this sale"
                  className="grid size-9 place-items-center rounded-lg border border-line text-muted transition hover:bg-soft hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  {suspending ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <PauseCircle className="size-4" aria-hidden="true" />
                  )}
                </button>
              )}
              {activeDraft && (activeDraft.status === "draft" || canDeletePending) && (
                <button
                  type="button"
                  onClick={() => void handleDeleteDraft(activeDraft)}
                  aria-label="Delete sale"
                  className="grid size-9 place-items-center rounded-lg text-muted transition hover:bg-danger-soft hover:text-danger cursor-pointer"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {(loadError ?? actionError) && (
            <div className="flex-none border-b border-danger/30 bg-danger-soft px-4 py-2.5 text-sm font-bold text-danger">
              {loadError ?? actionError}
            </div>
          )}

          {!activeDraft || !activeTotals ? (
            // Same shape as a real sale (empty lines area, Total Due, Suspend/Charge) so the panel never
            // changes layout between customers — the first Add To Order just fills it in.
            <div className="flex flex-col lg:min-h-0 lg:flex-1">
              <div className="flex min-h-[200px] flex-col px-4 py-3 lg:flex-1">
                <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-6 text-center">
                  <ShoppingCart className="size-7 text-muted" aria-hidden="true" />
                  <p className="mt-2 text-sm font-bold text-ink">No items in this order yet</p>
                  <p className="mt-1 max-w-[16rem] text-xs font-semibold text-muted">
                    Tap Add To Order on any product (or scan a barcode) to start the sale.
                    {otherOpenSales.length > 0 && " Or open Held to continue one."}
                  </p>
                </div>
              </div>
              <div className="grid flex-none grid-cols-2 gap-2 border-t border-line p-3">
                <div className="flex h-10 items-center rounded-lg bg-ink px-3.5">
                  <span className="truncate text-lg font-extrabold tabular-nums text-white">{currency} {formatCents(0)}</span>
                </div>
                <Button
                  type="button"
                  disabled={true}
                  className="h-10 bg-teal text-sm hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
                  Complete
                </Button>
              </div>
            </div>
          ) : (
            (() => {
              const draft = activeDraft;
              const totals = activeTotals;

              return (
                <div key={draft.key} className="flex flex-col lg:min-h-0 lg:flex-1">
                  {/* The only part of the sale that scrolls: its lines, plus the rarely-touched extras
                      (notes, service/delivery charges, tax table, receipt options) underneath them. */}
                  <div className="px-4 py-3 lg:min-h-[8rem] lg:flex-1 lg:overflow-y-auto">
                  <div className="space-y-2">
                    {totals.lines.length === 0 ? (
                      <div className="flex min-h-[100px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-6 text-center">
                        <p className="text-xs font-bold text-muted">Search and add products to this sale</p>
                      </div>
                    ) : (
                      totals.lines.map(({ line, product, pricing }) => (
                        <div key={line.lineId} className="rounded-lg border border-line p-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="line-clamp-2 text-sm font-extrabold leading-snug text-ink" title={line.name}>
                                {line.name}
                              </p>
                              <p className="text-[11px] font-semibold tabular-nums text-muted">
                                {baseToAmount(line.quantity, product.unitConfig, line.unitCode)}{line.unitCode ? ` ${line.unitCode}` : ""} × {formatCents(linePriceInSaleUnit(pricing.unitPriceCents, product, line.unitCode))}
                              </p>
                            </div>
                            <div className="flex-none text-right">
                              <p className="text-sm font-extrabold tabular-nums text-ink">
                                {formatCents(pricing.lineTotalCents)}
                              </p>
                              <div className="mt-0.5 flex items-center justify-end gap-1">
                                <DashedPill
                                  tone={pricing.unitPriceCents === product.sellingPriceCents ? "neutral" : "accent"}
                                >
                                  {line.priceOverride.trim() ? "Custom Price" : pricing.unitPriceCents === product.sellingPriceCents ? "Unit Rate" : "Bulk Rate"}
                                </DashedPill>
                                {(() => {
                                  const config = {
                                    vatRatePercent: tenantContext?.vatRatePercent ?? 16,
                                    pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true
                                  };
                                  // Client request: let a cashier switch this ONE line between
                                  // inclusive/exclusive VAT for this sale only — see
                                  // toggleTaxInclusiveOverride's own doc comment. Non-vat products keep
                                  // the plain static badge, same as before, since there's no mode to flip.
                                  if (product.taxType !== "vat") {
                                    const badge = taxModeBadgeLabel(product, config);
                                    return <DashedPill tone={badge.tone}>{badge.label}</DashedPill>;
                                  }
                                  const effectiveInclusive =
                                    line.taxInclusiveOverride ?? resolveProductTaxConfig(product, config).pricesTaxInclusive;
                                  const badge = taxModeBadgeLabel({ ...product, pricesTaxInclusive: effectiveInclusive }, config);
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => toggleTaxInclusiveOverride(line.lineId, effectiveInclusive)}
                                      title="Switch this line's VAT pricing for this sale only"
                                      className="cursor-pointer"
                                    >
                                      <DashedPill tone={badge.tone}>{badge.label}</DashedPill>
                                    </button>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <LineQuantityField
                              product={product}
                              quantity={line.quantity}
                              unitCode={line.unitCode}
                              stepper
                              onQuantityChange={(quantity) => updateQuantity(line.lineId, quantity)}
                              onUnitChange={(unitCode, quantity) => updateLineUnit(line.lineId, unitCode, quantity)}
                            />
                            <div className="flex items-center gap-2">
                              <label
                                className="flex items-center gap-1 text-[10px] font-bold text-muted"
                                title="Override this line's unit price for this sale only — the product's own price is never changed"
                              >
                                Price
                                <input
                                  type="number"
                                  min={0}
                                  step="0.0001"
                                  value={line.priceOverride}
                                  onChange={(event) => updatePriceOverride(line.lineId, event.target.value)}
                                  placeholder={fromCents(pricing.unitPriceCents)}
                                  className={cn(
                                    "h-7 w-16 rounded-md border px-1.5 text-right text-xs font-semibold outline-none focus:border-accent",
                                    line.priceOverride.trim() && isPriceBelowMinimum(lineOverrideCents(line, product, toCents) as number, product.minimumPriceCents)
                                      ? "border-danger text-danger"
                                      : "border-line"
                                  )}
                                />
                              </label>
                              <label className="flex items-center gap-1 text-[10px] font-bold text-muted">
                                Disc.
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={line.discount}
                                  onChange={(event) => updateDiscount(line.lineId, event.target.value)}
                                  className="h-7 w-16 rounded-md border border-line px-1.5 text-right text-xs font-semibold outline-none focus:border-accent"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => removeLine(line.lineId)}
                                aria-label={`Remove ${line.name}`}
                                className="grid size-7 place-items-center rounded-md text-muted transition hover:bg-danger-soft hover:text-danger cursor-pointer"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {line.priceOverride.trim() && isPriceBelowMinimum(lineOverrideCents(line, product, toCents) as number, product.minimumPriceCents) && (
                            <p className="mt-1 text-right text-[10px] font-bold text-danger">
                              Below minimum price of {fromCents(product.minimumPriceCents)}
                            </p>
                          )}

                          <label className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-muted cursor-pointer">
                            <input
                              type="checkbox"
                              checked={line.isLocallySourced}
                              onChange={() => toggleLocallySourced(line.lineId)}
                              className="size-3.5 accent-accent"
                            />
                            Sourced from another shop
                          </label>

                          {line.isLocallySourced && (
                            <div className="mt-2 flex flex-col gap-2.5 rounded-md bg-soft/60 p-2.5">
                              <label className="block text-sm font-extrabold text-ink">
                                Unit Cost
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={line.localCost}
                                  onChange={(event) => updateLocalCost(line.lineId, event.target.value)}
                                  placeholder="0.00"
                                  className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm font-semibold outline-none focus:border-accent"
                                />
                              </label>
                              {line.localCost.trim() && (
                                <p className="text-[10px] font-semibold text-muted">
                                  Total for {baseToAmount(line.quantity, product.unitConfig, line.unitCode)}: {formatCents(unitCostToTotalCents(line.localCost, baseToAmount(line.quantity, product.unitConfig, line.unitCode)))}
                                </p>
                              )}
                              <div>
                                <p className="text-sm font-extrabold text-ink">Local supplier</p>
                                <SupplierPicker
                                  suppliers={suppliers}
                                  value={line.localSupplierId}
                                  onChange={(supplierId) => updateLocalSupplier(line.lineId, supplierId)}
                                  onSupplierCreated={(supplier) => setSuppliers((prev) => [...prev, supplier])}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                  </div>
              <div className="grid flex-none grid-cols-2 gap-2 border-t border-line p-3">
                <div className="flex h-10 items-center rounded-lg bg-ink px-3.5">
                  <span className="truncate text-lg font-extrabold tabular-nums text-white">{currency} {formatCents(totals.grandTotalCents)}</span>
                </div>
                <Button
                  type="button"
                  onClick={() => setCompleteOpen(true)}
                  disabled={totals.lines.length === 0}
                  className="h-10 bg-teal text-sm hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
                  Complete
                </Button>
              </div>
                </div>
              );
            })()
          )}
        </aside>
      </div>

      {/* Client request: the sale panel shows only the items + Total/Complete; everything needed to
          actually finish the sale (notes, service/delivery charges, tax, receipt options, payment,
          M-Pesa STK push, split payments, Suspend/Charge) lives here instead. Closes itself whenever
          the active sale changes — completed, held, deleted or switched (see the activeKey effect). */}
      <Modal
        open={completeOpen && Boolean(activeDraft && activeTotals)}
        onClose={() => setCompleteOpen(false)}
        title={activeDraft ? `Complete Sale · #${activeDraft.displayNumber}` : "Complete Sale"}
        description={activeDraft ? customerLabel(activeDraft.customerId, activeDraft.walkInName) : ""}
        widthClassName="max-w-4xl"
      >
        {activeDraft &&
          activeTotals &&
          (() => {
            const draft = activeDraft;
            const totals = activeTotals;
            return (
              <form onSubmit={handleComplete} className="grid gap-6 md:grid-cols-2">
                <div>
                  <ExtraChargesSection
                    className="mt-0 border-t-0 pt-0"
                    serviceCharges={draft.serviceCharges}
                    onServiceChargesChange={updateActiveServiceCharges}
                    delivery={draft.delivery}
                    onDeliveryChange={updateActiveDelivery}
                    customerName={draft.customerId ? customerLabel(draft.customerId) : draft.walkInName}
                    tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
                  />

                  <TaxBreakdownTable
                    breakdown={computeTaxBreakdown(
                      totals.lines.map(({ line, product, pricing }) => ({
                        unitPriceCents: pricing.unitPriceCents,
                        quantity: line.quantity,
                        discountAmountCents: pricing.discountAmountCents,
                        taxType: product.taxType,
                        taxAmountCents: pricing.taxCents,
                        lineTotalCents: pricing.lineTotalCents
                      }))
                    )}
                    tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
                  />

                  <div className="mt-3">
                    <CheckboxField
                      label="Include tax information"
                      description="Shows the Tax Breakdown section on this sale's receipt (print, download, and share)"
                      checked={activeDraft?.includeTaxBreakdown ?? true}
                      onChange={updateActiveIncludeTaxBreakdown}
                    />
                  </div>

                  <div className="mt-3">
                    <CheckboxField
                      label="Include storefront information"
                      description="Shows the shop name, logo, address, contacts and header/footer text on this receipt. Turn off for a fully anonymous receipt."
                      checked={activeDraft?.includeBusinessInfo ?? true}
                      onChange={updateActiveIncludeBusinessInfo}
                    />
                  </div>
                </div>

                <div>
                  <TextAreaField
                    label="Notes"
                    value={draft.notes}
                    onChange={updateActiveNotes}
                    placeholder="Optional note for this sale"
                    rows={2}
                  />

                  <div className="mt-3 space-y-0.5 text-xs text-muted">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Subtotal</span>
                      <span className="font-bold tabular-nums">{formatCents(totals.subtotalCents)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Discount</span>
                      <span className="font-bold tabular-nums">-{formatCents(totals.discountAmountCents)}</span>
                    </div>
                    {totals.serviceChargesFeeCents > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">Service Charges</span>
                        <span className="font-bold tabular-nums">{formatCents(totals.serviceChargesFeeCents)}</span>
                      </div>
                    )}
                    {totals.deliveryFeeCents > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">Delivery Fee</span>
                        <span className="font-bold tabular-nums">{formatCents(totals.deliveryFeeCents)}</span>
                      </div>
                    )}
                    {draft.includeTaxBreakdown && totals.addedTaxCents > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">Total Tax</span>
                        <span className="font-bold tabular-nums">{formatCents(totals.addedTaxCents)}</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-3">
                    <SelectField
                      label="Payment Method"
                      value={activeDraft?.paymentMethodId ?? ""}
                      onChange={updateActivePaymentMethod}
                      options={paymentMethodOptions}
                    />
                    <Field
                      label={isSplit ? `Paid by ${selectedPaymentMethod?.name ?? "this method"}` : "Amount Received"}
                      type="number"
                      value={activeDraft?.amountReceived ?? ""}
                      onChange={updateActiveAmountReceived}
                      placeholder={isSplit ? "0.00" : fromCents(totals.grandTotalCents)}
                    />
                  </div>

                  {selectedPaymentMethod?.code === "MPESA" && mpesaConfigured && (
                    <div className="mt-3 rounded-lg border border-line bg-soft/60 p-3">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                        M-Pesa STK Push
                      </p>
                      {(mpesaState === "idle" || mpesaState === "error") && (
                        <div className="mt-2 flex items-end gap-2">
                          <Field
                            label="Phone Number"
                            value={mpesaPhone}
                            onChange={setMpesaPhone}
                            placeholder="e.g. 0712 345 678"
                            className="flex-1"
                          />
                          <Button
                            type="button"
                            onClick={() => void handleSendStkPush()}
                            disabled={!mpesaPhone.trim() || totals.lines.length === 0}
                            className="h-10 shrink-0 bg-teal text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Smartphone className="mr-1.5 size-3.5" aria-hidden="true" />
                            Send STK Push
                          </Button>
                        </div>
                      )}
                      {mpesaState === "sending" && (
                        <div className="mt-2 flex items-center gap-2 text-sm font-bold text-muted">
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          Sending STK push...
                        </div>
                      )}
                      {mpesaState === "awaiting" && (
                        <div className="mt-2 space-y-2">
                          <div className="flex items-center gap-2 text-sm font-bold text-teal">
                            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                            Waiting for customer to enter PIN...
                          </div>
                          <Button
                            type="button"
                            onClick={() => void handleCheckStatusNow()}
                            disabled={mpesaManualChecking}
                            className="h-8 border border-line bg-white px-2.5 text-[11px] text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {mpesaManualChecking ? (
                              <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                            )}
                            {mpesaManualChecking ? "Checking..." : "Taking long? Check Status Now"}
                          </Button>
                        </div>
                      )}
                      {mpesaState === "success" && (
                        <div className="mt-2 flex items-center gap-2 text-sm font-extrabold text-success">
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          {mpesaMessage ?? "Payment successful"}
                        </div>
                      )}
                      {mpesaState === "error" && mpesaMessage && (
                        <div className="mt-2 flex items-center gap-2 text-sm font-bold text-danger">
                          <XCircle className="size-4 flex-none" aria-hidden="true" />
                          {mpesaMessage}
                        </div>
                      )}
                    </div>
                  )}

                  {selectedPaymentMethod?.requiresReference && (
                    <Field
                      label="Reference"
                      value={activeDraft?.paymentReference ?? ""}
                      onChange={updateActivePaymentReference}
                      placeholder="e.g. M-Pesa code, transaction ID"
                      required
                      className="mt-3"
                    />
                  )}
                  {selectedPaymentMethod?.code === "MPESA" &&
                    renderMpesaVerify(
                      activeDraft?.paymentReference ?? "",
                      isSplit ? amountReceivedCents : (activeTotals?.grandTotalCents ?? null),
                      updateActivePaymentReference
                    )}

                  {(activeDraft?.splitPayments ?? []).map((row, index) => {
                    const rowMethod = activePaymentMethods.find((method) => method.id === row.methodId) ?? null;
                    return (
                      <div key={row.key} className="mt-3 rounded-lg border border-line p-3">
                        <div className="flex items-center justify-between">
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                            Payment {index + 2}
                          </p>
                          <button
                            type="button"
                            onClick={() => removeSplitPayment(row.key)}
                            className="text-[11px] font-extrabold uppercase text-danger hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                        <SelectField
                          label="Payment Method"
                          value={row.methodId}
                          onChange={(value) => updateSplitPayment(row.key, { methodId: value })}
                          options={paymentMethodOptions}
                          className="mt-1.5"
                        />
                        <div className={cn("mt-2 grid gap-3", rowMethod?.requiresReference ? "grid-cols-2" : "grid-cols-1")}>
                          <Field
                            label="Amount"
                            type="number"
                            value={row.amount}
                            onChange={(value) => updateSplitPayment(row.key, { amount: value })}
                            placeholder="0.00"
                          />
                          {rowMethod?.requiresReference && (
                            <Field
                              label="Reference"
                              value={row.reference}
                              onChange={(value) => updateSplitPayment(row.key, { reference: value })}
                              placeholder="e.g. M-Pesa code"
                              required
                            />
                          )}
                        </div>
                        {rowMethod?.code === "MPESA" &&
                          renderMpesaVerify(row.reference, row.amount.trim() ? toCents(row.amount) : null, (code) =>
                            updateSplitPayment(row.key, { reference: code })
                          )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={addSplitPayment}
                    disabled={totals.lines.length === 0}
                    className="mt-3 flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                    Split payment
                  </button>

                  <div className="mt-4 border-t border-line pt-4">
                  <div className="flex items-center justify-between rounded-lg bg-ink px-3.5 py-2">
                    <div>
                      <span className="block text-[11px] font-extrabold uppercase tracking-wide text-white/70">
                        Total Due
                      </span>
                      {!isSplit && changeDueCents !== null && (
                        <span
                          className={cn(
                            "block text-[11px] font-bold tabular-nums",
                            changeDueCents < 0 ? "text-red-300" : "text-white/80"
                          )}
                        >
                          Change Due {formatCents(changeDueCents)}
                        </span>
                      )}
                    </div>
                    <span className="text-lg font-extrabold text-white">
                      {formatCents(totals.grandTotalCents)}
                    </span>
                  </div>

                  {isSplit && splitRemainingCents !== 0 && (
                    <div
                      className={cn(
                        "mt-2 flex items-center justify-between rounded-lg border px-3.5 py-2",
                        splitRemainingCents > 0 ? "border-danger/30 bg-danger-soft" : "border-line bg-soft"
                      )}
                    >
                      <span className="text-xs font-extrabold uppercase tracking-wide text-muted">
                        {splitRemainingCents > 0 ? "Still to pay" : "Change due"}
                      </span>
                      <span
                        className={cn(
                          "text-base font-extrabold tabular-nums",
                          splitRemainingCents > 0 ? "text-danger" : "text-ink"
                        )}
                      >
                        {formatCents(Math.abs(splitRemainingCents))}
                      </span>
                    </div>
                  )}

                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      onClick={() => void handleSuspend()}
                      disabled={totals.lines.length === 0 || suspending}
                      className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {suspending ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <PauseCircle className="mr-1.5 size-4" aria-hidden="true" />
                      )}
                      Suspend
                    </Button>
                    <Button
                      type="submit"
                      disabled={
                        totals.lines.length === 0 ||
                        completing ||
                        !activeDraft?.paymentMethodId ||
                        mpesaStrictUnmet ||
                        (isSplit && splitRemainingCents > 0)
                      }
                      className="h-9 bg-teal text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {completing ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        `Charge ${formatCents(totals.grandTotalCents)}`
                      )}
                    </Button>
                  </div>
                  </div>
                  {actionError && (
                    <div className="mt-3 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">
                      {actionError}
                    </div>
                  )}
                </div>
              </form>
            );
          })()}
      </Modal>

      <Modal
        open={heldSalesOpen}
        onClose={() => setHeldSalesOpen(false)}
        title="Held Sales"
        description="Pick a sale to bring it back to the checkout."
        widthClassName="max-w-lg"
      >
        {otherOpenSales.length === 0 ? (
          <div className="flex min-h-[140px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-6 text-center">
            <PauseCircle className="size-6 text-muted" aria-hidden="true" />
            <p className="mt-2 text-sm font-bold text-ink">No held sales</p>
            <p className="mt-1 text-xs font-semibold text-muted">Sales you hold with the Suspend button show up here.</p>
          </div>
        ) : (
          <div className="max-h-[60vh] space-y-1.5 overflow-y-auto">
            {otherOpenSales.map((draft) => {
              const totals = computeDraftTotals(draft.items, draft.serviceCharges, draft.delivery);
              const canRemove = draft.status === "draft" || canDeletePending;
              return (
                <div
                  key={draft.key}
                  onClick={() => resumeOpenSale(draft.key)}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-line px-3.5 py-2.5 transition hover:border-accent hover:bg-soft/60"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-ink">
                      #{draft.displayNumber} · {customerLabel(draft.customerId, draft.walkInName)}
                    </p>
                    <p className="text-[11px] font-semibold text-muted">
                      {draft.items.length} item{draft.items.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="flex flex-none items-center gap-2">
                    <DashedPill tone={draft.status === "suspended" ? "warning" : "neutral"}>
                      {draft.status === "suspended" ? "Held" : "Unsaved"}
                    </DashedPill>
                    <span className="text-sm font-extrabold tabular-nums text-ink">
                      {formatCents(totals.grandTotalCents)}
                    </span>
                    {canRemove && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleDeleteDraft(draft);
                        }}
                        aria-label="Delete sale"
                        className="grid size-7 place-items-center rounded-md text-muted transition hover:bg-danger-soft hover:text-danger cursor-pointer"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>

        </>
      ) : (
        <>
      <span
        className="pointer-events-none absolute -left-[5px] top-2 size-2.5 rounded-full border-2 border-line bg-app"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute bottom-2 left-0 top-2 border-l-2 border-dashed border-line"
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute -left-[5px] bottom-2 size-2.5 rounded-full border-2 border-line bg-app"
        aria-hidden="true"
      />

      <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal">Checkout</p>
            <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold">
              <ShoppingCart className="size-5 text-primary" aria-hidden="true" />
              Point of Sale
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-muted">
              <span className="inline-flex items-center gap-1">
                <Store className="size-3.5 text-primary" aria-hidden="true" />
                {session?.branch?.locationName ?? "No branch assigned"}
              </span>
              <span className="inline-flex items-center gap-1">
                <UserRound className="size-3.5 text-primary" aria-hidden="true" />
                {session?.employee.firstName} {session?.employee.lastName}
              </span>
            </p>
          </div>
        </div>

        {session && !session.branch && (
          <div className="mt-4">
            <StorefrontPicker value={storefrontId} onChange={setStorefrontId} />
          </div>
        )}

        {(loadError ?? actionError) && (
          <div className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
            {loadError ?? actionError}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_420px]">
        <section className="rounded-lg border border-line bg-white p-5 shadow-soft">
          <label className="block">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
              Search Products
            </span>
            <div className="relative mt-1.5">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                type="text"
                autoFocus
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Scan a barcode, or search by SKU / name"
                className="h-11 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition placeholder:font-normal placeholder:text-muted/60 focus:border-accent focus:ring-4 focus:ring-accent/15"
              />
            </div>
          </label>

          <div className="mt-4 flex max-h-[1640px] flex-col gap-2 overflow-y-auto pr-1">
            {products === null ? (
              <div className="flex min-h-[200px] items-center justify-center text-muted">
                <Loader2 className="size-6 animate-spin" aria-hidden="true" />
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="flex min-h-[160px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-8 text-center">
                <Search className="size-6 text-muted" aria-hidden="true" />
                <p className="mt-3 text-sm font-bold text-ink">No products match your search</p>
              </div>
            ) : (
              filteredProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  currency={currency}
                  stock={stockByProductId.get(product.id) ?? 0}
                  onAdd={() => addToCart(product)}
                />
              ))
            )}
          </div>
        </section>

        {/* Client request: the active order used to scroll away with the rest of the page whenever
            it grew tall (many lines + totals + payment fields), forcing a cashier to keep scrolling
            down to check quantities/totals then back up to add another product. Pinning this whole
            column (sticky, same row as the search bar so it starts at that same level) with its own
            internal scroll means it's always fully reachable without ever touching the page's own
            scroll — same idea already used for the product list on the left (search bar fixed, list
            scrolls beneath it). Only active from lg: up, matching the breakpoint the two-column grid
            itself switches on at — below that everything already stacks in one natural scrolling
            column, where a sticky/capped sidebar would fight the layout instead of helping it. */}
        <div className="space-y-3 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
          <Button type="button" onClick={handleNewSale} className="h-10 w-full text-xs">
            <Plus className="mr-1.5 size-4" aria-hidden="true" />
            New Sale
          </Button>

          {sortedOpenSales.length === 0 ? (
            <div className="flex min-h-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-8 text-center">
              <ShoppingCart className="size-6 text-muted" aria-hidden="true" />
              <p className="mt-3 text-sm font-bold text-ink">No open sales</p>
              <p className="mt-1 text-xs font-semibold text-muted">
                Start a new sale, or add a product to begin one automatically.
              </p>
            </div>
          ) : (
            sortedOpenSales.map((draft) => {
              const isActive = draft.key === activeKey;
              const totals = isActive
                ? activeTotals!
                : computeDraftTotals(draft.items, draft.serviceCharges, draft.delivery);
              const canRemove = draft.status === "draft" || canDeletePending;

              if (!isActive) {
                return (
                  <div
                    key={draft.key}
                    onClick={() => setActiveKey(draft.key)}
                    className="cursor-pointer rounded-xl border border-line bg-white p-3.5 shadow-soft transition hover:border-accent"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold text-ink">
                          #{draft.displayNumber} · {customerLabel(draft.customerId, draft.walkInName)}
                        </p>
                        <p className="text-[11px] font-semibold text-muted">
                          {draft.items.length} item{draft.items.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <div className="flex flex-none items-center gap-2">
                        {draft.status === "suspended" && <DashedPill tone="warning">Held</DashedPill>}
                        <span className="text-sm font-extrabold tabular-nums text-ink">
                          {formatCents(totals.grandTotalCents)}
                        </span>
                        {canRemove && (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleDeleteDraft(draft);
                            }}
                            aria-label="Delete sale"
                            className="grid size-7 place-items-center rounded-md text-muted transition hover:bg-danger-soft hover:text-danger cursor-pointer"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <form
                  key={draft.key}
                  onSubmit={handleComplete}
                  className="rounded-xl border-2 border-primary bg-white p-4 shadow-soft"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                        Current Sale · #{draft.displayNumber}
                      </p>
                      <button
                        type="button"
                        onClick={() => setCustomerPickerOpen(true)}
                        className="mt-1 flex items-center gap-1.5 text-sm font-extrabold text-ink transition hover:text-primary cursor-pointer"
                      >
                        <UserRound className="size-4 text-primary" aria-hidden="true" />
                        {customerLabel(draft.customerId, draft.walkInName)}
                        <ChevronDown className="size-3.5 text-muted" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex flex-none items-center gap-2">
                      <StampBadge
                        label={draft.status === "suspended" ? "Held" : "Open"}
                        sublabel="Sale"
                        tone={draft.status === "suspended" ? "warning" : "success"}
                        className="w-16"
                      />
                      {canRemove && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDraft(draft)}
                          aria-label="Delete sale"
                          className="grid size-7 place-items-center rounded-md text-muted transition hover:bg-danger-soft hover:text-danger cursor-pointer"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 space-y-2 pr-1">
                    {totals.lines.length === 0 ? (
                      <div className="flex min-h-[100px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-6 text-center">
                        <p className="text-xs font-bold text-muted">Search and add products to this sale</p>
                      </div>
                    ) : (
                      totals.lines.map(({ line, product, pricing }) => (
                        <div key={line.lineId} className="rounded-lg border border-line p-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="line-clamp-2 text-sm font-extrabold leading-snug text-ink" title={line.name}>
                                {line.name}
                              </p>
                              <p className="text-[11px] font-semibold tabular-nums text-muted">
                                {baseToAmount(line.quantity, product.unitConfig, line.unitCode)}{line.unitCode ? ` ${line.unitCode}` : ""} × {formatCents(linePriceInSaleUnit(pricing.unitPriceCents, product, line.unitCode))}
                              </p>
                            </div>
                            <div className="flex-none text-right">
                              <p className="text-sm font-extrabold tabular-nums text-ink">
                                {formatCents(pricing.lineTotalCents)}
                              </p>
                              <div className="mt-0.5 flex items-center justify-end gap-1">
                                <DashedPill
                                  tone={pricing.unitPriceCents === product.sellingPriceCents ? "neutral" : "accent"}
                                >
                                  {line.priceOverride.trim() ? "Custom Price" : pricing.unitPriceCents === product.sellingPriceCents ? "Unit Rate" : "Bulk Rate"}
                                </DashedPill>
                                {(() => {
                                  const config = {
                                    vatRatePercent: tenantContext?.vatRatePercent ?? 16,
                                    pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true
                                  };
                                  // Client request: let a cashier switch this ONE line between
                                  // inclusive/exclusive VAT for this sale only — see
                                  // toggleTaxInclusiveOverride's own doc comment. Non-vat products keep
                                  // the plain static badge, same as before, since there's no mode to flip.
                                  if (product.taxType !== "vat") {
                                    const badge = taxModeBadgeLabel(product, config);
                                    return <DashedPill tone={badge.tone}>{badge.label}</DashedPill>;
                                  }
                                  const effectiveInclusive =
                                    line.taxInclusiveOverride ?? resolveProductTaxConfig(product, config).pricesTaxInclusive;
                                  const badge = taxModeBadgeLabel({ ...product, pricesTaxInclusive: effectiveInclusive }, config);
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => toggleTaxInclusiveOverride(line.lineId, effectiveInclusive)}
                                      title="Switch this line's VAT pricing for this sale only"
                                      className="cursor-pointer"
                                    >
                                      <DashedPill tone={badge.tone}>{badge.label}</DashedPill>
                                    </button>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <LineQuantityField
                              product={product}
                              quantity={line.quantity}
                              unitCode={line.unitCode}
                              stepper
                              onQuantityChange={(quantity) => updateQuantity(line.lineId, quantity)}
                              onUnitChange={(unitCode, quantity) => updateLineUnit(line.lineId, unitCode, quantity)}
                            />
                            <div className="flex items-center gap-2">
                              <label
                                className="flex items-center gap-1 text-[10px] font-bold text-muted"
                                title="Override this line's unit price for this sale only — the product's own price is never changed"
                              >
                                Price
                                <input
                                  type="number"
                                  min={0}
                                  step="0.0001"
                                  value={line.priceOverride}
                                  onChange={(event) => updatePriceOverride(line.lineId, event.target.value)}
                                  placeholder={fromCents(pricing.unitPriceCents)}
                                  className={cn(
                                    "h-7 w-16 rounded-md border px-1.5 text-right text-xs font-semibold outline-none focus:border-accent",
                                    line.priceOverride.trim() && isPriceBelowMinimum(lineOverrideCents(line, product, toCents) as number, product.minimumPriceCents)
                                      ? "border-danger text-danger"
                                      : "border-line"
                                  )}
                                />
                              </label>
                              <label className="flex items-center gap-1 text-[10px] font-bold text-muted">
                                Disc.
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={line.discount}
                                  onChange={(event) => updateDiscount(line.lineId, event.target.value)}
                                  className="h-7 w-16 rounded-md border border-line px-1.5 text-right text-xs font-semibold outline-none focus:border-accent"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => removeLine(line.lineId)}
                                aria-label={`Remove ${line.name}`}
                                className="grid size-7 place-items-center rounded-md text-muted transition hover:bg-danger-soft hover:text-danger cursor-pointer"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {line.priceOverride.trim() && isPriceBelowMinimum(lineOverrideCents(line, product, toCents) as number, product.minimumPriceCents) && (
                            <p className="mt-1 text-right text-[10px] font-bold text-danger">
                              Below minimum price of {fromCents(product.minimumPriceCents)}
                            </p>
                          )}

                          <label className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-muted cursor-pointer">
                            <input
                              type="checkbox"
                              checked={line.isLocallySourced}
                              onChange={() => toggleLocallySourced(line.lineId)}
                              className="size-3.5 accent-accent"
                            />
                            Sourced from another shop
                          </label>

                          {line.isLocallySourced && (
                            <div className="mt-2 flex flex-col gap-2.5 rounded-md bg-soft/60 p-2.5">
                              <label className="block text-sm font-extrabold text-ink">
                                Unit Cost
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={line.localCost}
                                  onChange={(event) => updateLocalCost(line.lineId, event.target.value)}
                                  placeholder="0.00"
                                  className="mt-1 h-10 w-full rounded-md border border-line px-3 text-sm font-semibold outline-none focus:border-accent"
                                />
                              </label>
                              {line.localCost.trim() && (
                                <p className="text-[10px] font-semibold text-muted">
                                  Total for {baseToAmount(line.quantity, product.unitConfig, line.unitCode)}: {formatCents(unitCostToTotalCents(line.localCost, baseToAmount(line.quantity, product.unitConfig, line.unitCode)))}
                                </p>
                              )}
                              <div>
                                <p className="text-sm font-extrabold text-ink">Local supplier</p>
                                <SupplierPicker
                                  suppliers={suppliers}
                                  value={line.localSupplierId}
                                  onChange={(supplierId) => updateLocalSupplier(line.lineId, supplierId)}
                                  onSupplierCreated={(supplier) => setSuppliers((prev) => [...prev, supplier])}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <TextAreaField
                    label="Notes"
                    value={draft.notes}
                    onChange={updateActiveNotes}
                    placeholder="Optional note for this sale"
                    rows={2}
                    className="mt-3"
                  />

                  {isActive && (
                    <ExtraChargesSection
                      serviceCharges={draft.serviceCharges}
                      onServiceChargesChange={updateActiveServiceCharges}
                      delivery={draft.delivery}
                      onDeliveryChange={updateActiveDelivery}
                      customerName={draft.customerId ? customerLabel(draft.customerId) : draft.walkInName}
                      tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
                    />
                  )}

                  <div className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                    <div className="flex items-center justify-between text-muted">
                      <span className="font-semibold">Subtotal</span>
                      <span className="font-bold tabular-nums">{formatCents(totals.subtotalCents)}</span>
                    </div>
                    <div className="flex items-center justify-between text-muted">
                      <span className="font-semibold">Discount</span>
                      <span className="font-bold tabular-nums">-{formatCents(totals.discountAmountCents)}</span>
                    </div>
                    {totals.serviceChargesFeeCents > 0 && (
                      <div className="flex items-center justify-between text-muted">
                        <span className="font-semibold">Service Charges</span>
                        <span className="font-bold tabular-nums">{formatCents(totals.serviceChargesFeeCents)}</span>
                      </div>
                    )}
                    {totals.deliveryFeeCents > 0 && (
                      <div className="flex items-center justify-between text-muted">
                        <span className="font-semibold">Delivery Fee</span>
                        <span className="font-bold tabular-nums">{formatCents(totals.deliveryFeeCents)}</span>
                      </div>
                    )}
                    {draft.includeTaxBreakdown && totals.addedTaxCents > 0 && (
                      <div className="flex items-center justify-between text-muted">
                        <span className="font-semibold">Total Tax</span>
                        <span className="font-bold tabular-nums">{formatCents(totals.addedTaxCents)}</span>
                      </div>
                    )}
                  </div>

                  <TaxBreakdownTable
                    breakdown={computeTaxBreakdown(
                      totals.lines.map(({ line, product, pricing }) => ({
                        unitPriceCents: pricing.unitPriceCents,
                        quantity: line.quantity,
                        discountAmountCents: pricing.discountAmountCents,
                        taxType: product.taxType,
                        taxAmountCents: pricing.taxCents,
                        lineTotalCents: pricing.lineTotalCents
                      }))
                    )}
                    tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
                  />

                  <div className="mt-3">
                    <CheckboxField
                      label="Include tax information"
                      description="Shows the Tax Breakdown section on this sale's receipt (print, download, and share)"
                      checked={activeDraft?.includeTaxBreakdown ?? true}
                      onChange={updateActiveIncludeTaxBreakdown}
                    />
                  </div>

                  <div className="mt-3">
                    <CheckboxField
                      label="Include storefront information"
                      description="Shows the shop name, logo, address, contacts and header/footer text on this receipt. Turn off for a fully anonymous receipt."
                      checked={activeDraft?.includeBusinessInfo ?? true}
                      onChange={updateActiveIncludeBusinessInfo}
                    />
                  </div>

                  <SelectField
                    label="Payment Method"
                    value={activeDraft?.paymentMethodId ?? ""}
                    onChange={updateActivePaymentMethod}
                    options={paymentMethodOptions}
                    className="mt-3"
                  />

                  {selectedPaymentMethod?.code === "MPESA" && mpesaConfigured && (
                    <div className="mt-3 rounded-lg border border-line bg-soft/60 p-3">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                        M-Pesa STK Push
                      </p>
                      {(mpesaState === "idle" || mpesaState === "error") && (
                        <div className="mt-2 flex items-end gap-2">
                          <Field
                            label="Phone Number"
                            value={mpesaPhone}
                            onChange={setMpesaPhone}
                            placeholder="e.g. 0712 345 678"
                            className="flex-1"
                          />
                          <Button
                            type="button"
                            onClick={() => void handleSendStkPush()}
                            disabled={!mpesaPhone.trim() || totals.lines.length === 0}
                            className="h-10 shrink-0 bg-teal text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Smartphone className="mr-1.5 size-3.5" aria-hidden="true" />
                            Send STK Push
                          </Button>
                        </div>
                      )}
                      {mpesaState === "sending" && (
                        <div className="mt-2 flex items-center gap-2 text-sm font-bold text-muted">
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          Sending STK push...
                        </div>
                      )}
                      {mpesaState === "awaiting" && (
                        <div className="mt-2 space-y-2">
                          <div className="flex items-center gap-2 text-sm font-bold text-teal">
                            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                            Waiting for customer to enter PIN...
                          </div>
                          <Button
                            type="button"
                            onClick={() => void handleCheckStatusNow()}
                            disabled={mpesaManualChecking}
                            className="h-8 border border-line bg-white px-2.5 text-[11px] text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {mpesaManualChecking ? (
                              <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                            )}
                            {mpesaManualChecking ? "Checking..." : "Taking long? Check Status Now"}
                          </Button>
                        </div>
                      )}
                      {mpesaState === "success" && (
                        <div className="mt-2 flex items-center gap-2 text-sm font-extrabold text-success">
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          {mpesaMessage ?? "Payment successful"}
                        </div>
                      )}
                      {mpesaState === "error" && mpesaMessage && (
                        <div className="mt-2 flex items-center gap-2 text-sm font-bold text-danger">
                          <XCircle className="size-4 flex-none" aria-hidden="true" />
                          {mpesaMessage}
                        </div>
                      )}
                    </div>
                  )}

                  {selectedPaymentMethod?.requiresReference && (
                    <Field
                      label="Reference"
                      value={activeDraft?.paymentReference ?? ""}
                      onChange={updateActivePaymentReference}
                      placeholder="e.g. M-Pesa code, transaction ID"
                      required
                      className="mt-3"
                    />
                  )}
                  {selectedPaymentMethod?.code === "MPESA" &&
                    renderMpesaVerify(
                      activeDraft?.paymentReference ?? "",
                      isSplit ? amountReceivedCents : (activeTotals?.grandTotalCents ?? null),
                      updateActivePaymentReference
                    )}

                  <div className={cn("mt-3 grid gap-3", isSplit ? "grid-cols-1" : "grid-cols-2")}>
                    <Field
                      label={isSplit ? `Amount paid by ${selectedPaymentMethod?.name ?? "this method"}` : "Amount Received"}
                      type="number"
                      value={activeDraft?.amountReceived ?? ""}
                      onChange={updateActiveAmountReceived}
                      placeholder={isSplit ? "0.00" : fromCents(totals.grandTotalCents)}
                    />
                    {!isSplit && (
                      <div>
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Change Due</span>
                        <div
                          className={cn(
                            "mt-1.5 flex h-10 items-center rounded-lg border border-line bg-soft px-3 text-sm font-bold",
                            changeDueCents !== null && changeDueCents < 0 ? "text-danger" : "text-ink"
                          )}
                        >
                          {changeDueCents === null ? "—" : formatCents(changeDueCents)}
                        </div>
                      </div>
                    )}
                  </div>

                  {(activeDraft?.splitPayments ?? []).map((row, index) => {
                    const rowMethod = activePaymentMethods.find((method) => method.id === row.methodId) ?? null;
                    return (
                      <div key={row.key} className="mt-3 rounded-lg border border-line p-3">
                        <div className="flex items-center justify-between">
                          <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                            Payment {index + 2}
                          </p>
                          <button
                            type="button"
                            onClick={() => removeSplitPayment(row.key)}
                            className="text-[11px] font-extrabold uppercase text-danger hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                        <SelectField
                          label="Payment Method"
                          value={row.methodId}
                          onChange={(value) => updateSplitPayment(row.key, { methodId: value })}
                          options={paymentMethodOptions}
                          className="mt-1.5"
                        />
                        <div className={cn("mt-2 grid gap-3", rowMethod?.requiresReference ? "grid-cols-2" : "grid-cols-1")}>
                          <Field
                            label="Amount"
                            type="number"
                            value={row.amount}
                            onChange={(value) => updateSplitPayment(row.key, { amount: value })}
                            placeholder="0.00"
                          />
                          {rowMethod?.requiresReference && (
                            <Field
                              label="Reference"
                              value={row.reference}
                              onChange={(value) => updateSplitPayment(row.key, { reference: value })}
                              placeholder="e.g. M-Pesa code"
                              required
                            />
                          )}
                        </div>
                        {rowMethod?.code === "MPESA" &&
                          renderMpesaVerify(row.reference, row.amount.trim() ? toCents(row.amount) : null, (code) =>
                            updateSplitPayment(row.key, { reference: code })
                          )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={addSplitPayment}
                    disabled={totals.lines.length === 0}
                    className="mt-3 flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                    Split payment
                  </button>

                  <div className="mt-4 flex items-center justify-between rounded-lg bg-ink px-4 py-3">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-white/70">
                      Total Due
                    </span>
                    <span className="text-xl font-extrabold text-white">
                      {formatCents(totals.grandTotalCents)}
                    </span>
                  </div>

                  {isSplit && splitRemainingCents !== 0 && (
                    <div
                      className={cn(
                        "mt-2 flex items-center justify-between rounded-lg border px-4 py-2.5",
                        splitRemainingCents > 0 ? "border-danger/30 bg-danger-soft" : "border-line bg-soft"
                      )}
                    >
                      <span className="text-xs font-extrabold uppercase tracking-wide text-muted">
                        {splitRemainingCents > 0 ? "Still to pay" : "Change due"}
                      </span>
                      <span
                        className={cn(
                          "text-base font-extrabold tabular-nums",
                          splitRemainingCents > 0 ? "text-danger" : "text-ink"
                        )}
                      >
                        {formatCents(Math.abs(splitRemainingCents))}
                      </span>
                    </div>
                  )}

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      onClick={() => void handleSuspend()}
                      disabled={totals.lines.length === 0 || suspending}
                      className="h-10 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {suspending ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <PauseCircle className="mr-1.5 size-4" aria-hidden="true" />
                      )}
                      Suspend
                    </Button>
                    <Button
                      type="submit"
                      disabled={
                        totals.lines.length === 0 ||
                        completing ||
                        !activeDraft?.paymentMethodId ||
                        mpesaStrictUnmet ||
                        (isSplit && splitRemainingCents > 0)
                      }
                      className="h-10 bg-teal text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {completing ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        `Charge ${formatCents(totals.grandTotalCents)}`
                      )}
                    </Button>
                  </div>
                </form>
              );
            })
          )}
        </div>
      </div>
        </>
      )}

      <Modal
        open={customerPickerOpen}
        onClose={() => setCustomerPickerOpen(false)}
        title="Choose Customer"
        description="Search by name or phone — or keep it as a walk-in sale."
        widthClassName="max-w-md"
      >
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setQuickCreateCustomerOpen(true)}
            className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
          >
            <Plus className="size-3" aria-hidden="true" />
            New Customer
          </button>
        </div>
        <div className="relative mt-1.5">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            autoFocus
            type="text"
            value={customerSearch}
            onChange={(event) => setCustomerSearch(event.target.value)}
            placeholder="Search customers..."
            className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
          />
        </div>
        <div className="mt-3 max-h-80 space-y-1.5 overflow-y-auto">
          <button
            type="button"
            onClick={() => selectCustomerForActiveDraft(null)}
            className={cn(
              "flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition cursor-pointer",
              !activeDraft?.customerId ? "border-teal bg-teal/10" : "border-line hover:bg-soft"
            )}
          >
            <span className="text-sm font-extrabold text-ink">Walk-in Customer</span>
            <DashedPill tone="neutral">Default</DashedPill>
          </button>
          {!activeDraft?.customerId && (
            <input
              type="text"
              value={activeDraft?.walkInName ?? ""}
              onChange={(event) => updateActiveWalkInName(event.target.value)}
              placeholder="Optional: attach a name (e.g. Scott) — not saved as a customer"
              maxLength={120}
              className="h-9 w-full rounded-lg border border-dashed border-line bg-soft px-3 text-xs font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
            />
          )}
          {filteredCustomerResults.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onClick={() => selectCustomerForActiveDraft(customer.id)}
              className={cn(
                "flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition cursor-pointer",
                activeDraft?.customerId === customer.id ? "border-teal bg-teal/10" : "border-line hover:bg-soft"
              )}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-ink">{customer.name}</p>
                <p className="text-[11px] font-semibold text-muted">{customer.phone}</p>
              </div>
              <DashedPill tone="accent">{customer.customerCode}</DashedPill>
            </button>
          ))}
          {filteredCustomerResults.length === 0 && (
            <p className="py-6 text-center text-xs font-semibold text-muted">No customers match your search</p>
          )}
        </div>
      </Modal>

      <QuickCreateCustomerModal
        open={quickCreateCustomerOpen}
        onClose={() => setQuickCreateCustomerOpen(false)}
        onCreated={(customer) => {
          setCustomers((prev) => [...prev, customer]);
          selectCustomerForActiveDraft(customer.id);
          setQuickCreateCustomerOpen(false);
        }}
      />

      <Modal
        open={completedSale !== null}
        onClose={() => setCompletedSale(null)}
        title="Sale Complete"
        widthClassName="max-w-sm"
      >
        {completedSale && (
          <div>
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-success/15 text-success">
              <CheckCircle2 className="size-7" aria-hidden="true" />
            </div>
            {tenantContext && (
              <div className="mt-4">
                <ReceiptPreview sale={completedSale} tenant={tenantContext} />
              </div>
            )}
            {completedSale.delivery && (
              <Button
                type="button"
                onClick={() => setShowDeliveryNote(true)}
                className="mt-3 h-9 w-full border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                <Package className="mr-1.5 size-3.5" aria-hidden="true" />
                View Delivery Note
              </Button>
            )}
            <Button type="button" onClick={() => setCompletedSale(null)} className="mt-2 h-9 w-full text-xs">
              Done
            </Button>
          </div>
        )}
      </Modal>

      <Modal
        open={showDeliveryNote && completedSale?.delivery !== null && completedSale?.delivery !== undefined}
        onClose={() => setShowDeliveryNote(false)}
        title={completedSale?.delivery?.deliveryNoteNumber ?? "Delivery Note"}
        description="Print, download, share, or mark this delivery as delivered."
        widthClassName="max-w-lg"
      >
        {completedSale?.delivery && tenantContext && (
          <DeliveryNotePreview
            delivery={completedSale.delivery}
            tenant={tenantContext}
            locationId={completedSale.locationId}
            sourceDocumentLabel="Receipt"
            sourceDocumentNumber={completedSale.receiptNumber}
            parentEntity="sale"
            parentEntityId={completedSale.id}
            onDeliveredChange={(next) =>
              setCompletedSale((prev) => (prev ? { ...prev, delivery: next } : prev))
            }
          />
        )}
      </Modal>

      {variantPickerFor && (
        <VariantPickerModal
          product={variantPickerFor}
          products={products ?? []}
          currency={currency}
          stockOf={(productId) => stockByProductId.get(productId) ?? 0}
          onPick={addPickToCart}
          onClose={() => setVariantPickerFor(null)}
        />
      )}
    </motion.div>
  );
}

function FocusProductCard({
  product,
  stock,
  currency,
  onAdd
}: {
  product: ProductListItem;
  stock: number;
  currency: string;
  onAdd: () => void;
}): React.JSX.Element {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!product.imagePath) {
      setImageUrl(null);
      return undefined;
    }
    void window.blueLedger.product.readImagePreview(product.imagePath).then((url) => {
      if (!cancelled) setImageUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [product.imagePath]);

  const outOfStock = product.trackStock && stock <= 0 && !product.allowNegativeStock;

  return (
    // Laid out for a ~165px-wide grid cell (three per row on a laptop): name on top, meta below it,
    // then price + info, then the Add button pinned to the bottom (mt-auto) so every card in a row
    // lines its buttons up regardless of how many lines its name wraps to.
    <div className="flex flex-col gap-2 rounded-xl border-2 border-gray-400 bg-white p-2.5 shadow-soft transition hover:shadow-md">
      {showInfo && <ProductInfoModal product={product} onClose={() => setShowInfo(false)} />}
      <div className="flex items-start gap-2.5">
        <div
          className="relative grid size-9 flex-none place-items-center overflow-hidden rounded-lg"
          style={{ backgroundColor: imageUrl ? undefined : (product.categoryColor ?? "#83795f") }}
        >
          {imageUrl ? (
            // Absolute (not size-full) — see ProductThumbnail.tsx's own doc comment for why a
            // percentage height inside a place-items-center grid cell can't be trusted otherwise.
            <img src={imageUrl} alt="" className="absolute inset-0 size-full object-contain" />
          ) : (
            <Package className="size-4 text-white/90" aria-hidden="true" />
          )}
        </div>
        <p className="line-clamp-3 min-w-0 text-[13px] font-extrabold leading-snug text-ink" title={product.name}>
          {product.name}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-bold text-muted">
        <span className="truncate">{product.sku}</span>
        {(product.variantConfig?.mode === "shared" || product.variantGroupId) && (
          <span className="text-accent">Has variants</span>
        )}
        {product.trackStock && <span className={cn(outOfStock && "text-danger")}>Stock: {formatQuantity(stock, product.unitOfMeasure, product.unitConfig)}</span>}
        {product.wholesalePriceCents !== null && product.wholesaleMinQuantity > 0 && (
          <span className="text-teal">
            Bulk {product.wholesaleMinQuantity}+ @ {currency} {formatCents(product.wholesalePriceCents)}
          </span>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between gap-1">
        <p className="min-w-0 truncate text-base font-extrabold tabular-nums text-warning">
          {currency} {formatCents(displayPriceCents(product.sellingPriceCents, product.unitConfig))}{priceUnitSuffix(product.unitConfig)}
        </p>
        <button
          type="button"
          onClick={() => setShowInfo(true)}
          aria-label={`View details for ${product.name}`}
          className="grid size-7 flex-none place-items-center rounded-md text-muted transition hover:bg-soft hover:text-primary cursor-pointer"
        >
          <Info className="size-4" aria-hidden="true" />
        </button>
      </div>

      <SupplierStockBadge productId={product.id} />
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onAdd}
          disabled={outOfStock}
          className={cn(
            "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[11px] font-extrabold uppercase tracking-wide transition",
            outOfStock ? "cursor-not-allowed bg-soft text-muted" : "cursor-pointer bg-teal text-white hover:brightness-110"
          )}
        >
          {outOfStock ? (
            "Out of Stock"
          ) : (
            <>
              <Plus className="size-3.5" aria-hidden="true" />
              Add To Order
            </>
          )}
        </button>
        {outOfStock && (
          <button
            type="button"
            onClick={onAdd}
            title="Add anyway — source this one from another shop"
            aria-label="Add anyway — source this one from another shop"
            className="grid size-9 flex-none cursor-pointer place-items-center rounded-lg border border-teal text-teal transition hover:bg-teal hover:text-white"
          >
            <Store className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

/** Classic layout's product row — the original card, unchanged. */
function ProductCard({
  product,
  stock,
  currency,
  onAdd
}: {
  product: ProductListItem;
  stock: number;
  currency: string;
  onAdd: () => void;
}): React.JSX.Element {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!product.imagePath) {
      setImageUrl(null);
      return undefined;
    }
    void window.blueLedger.product.readImagePreview(product.imagePath).then((url) => {
      if (!cancelled) setImageUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [product.imagePath]);

  const outOfStock = product.trackStock && stock <= 0 && !product.allowNegativeStock;

  return (
    <div className="flex flex-col gap-3 rounded-xl border-2 border-gray-400 bg-white p-2.5 shadow-soft transition hover:shadow-md">
      <div className="flex items-center gap-3">

        <div
          className="relative grid size-10 flex-none place-items-center overflow-hidden rounded-lg"
          style={{ backgroundColor: imageUrl ? undefined : (product.categoryColor ?? "#83795f") }}
        >
          {imageUrl ? (
            // Absolute (not size-full) — see ProductThumbnail.tsx's own doc comment for why a
            // percentage height inside a place-items-center grid cell can't be trusted otherwise.
            <img src={imageUrl} alt="" className="absolute inset-0 size-full object-contain" />
          ) : (
            <Package className="size-4 text-white/90" aria-hidden="true" />
          )}
        </div>
        <p className="text-sm font-extrabold leading-snug text-ink">{product.name}</p>
      </div>
      <div className="flex justify-between gap-2 items-center">
        <button
          type="button"
          onClick={() => setShowInfo(true)}
          aria-label={`View details for ${product.name}`}
          className="grid size-8 flex-none place-items-center rounded-md text-muted transition hover:bg-soft hover:text-primary cursor-pointer"
        >
          <Info className="size-4" aria-hidden="true" />
        </button>

        <div className="flex flex-col items-center gap-3">
          {showInfo && <ProductInfoModal product={product} onClose={() => setShowInfo(false)} />}

        </div>
        <div className="min-w-0 flex-1">
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-bold text-muted">
            <span>{product.sku}</span>
            {(product.variantConfig?.mode === "shared" || product.variantGroupId) && (
              <span className="text-accent">Has variants</span>
            )}
            {product.trackStock && <span className={cn(outOfStock && "text-danger")}>Stock: {formatQuantity(stock, product.unitOfMeasure, product.unitConfig)}</span>}
            {product.wholesalePriceCents !== null && product.wholesaleMinQuantity > 0 && (
              <span className="text-teal">
                Bulk {product.wholesaleMinQuantity}+ @ {currency} {formatCents(product.wholesalePriceCents)}
              </span>
            )}
          </div>
        </div>

        <p className="flex-none text-lg font-extrabold tabular-nums text-warning">
          {currency} {formatCents(displayPriceCents(product.sellingPriceCents, product.unitConfig))}{priceUnitSuffix(product.unitConfig)}
        </p>
      </div>

      <SupplierStockBadge productId={product.id} />
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onAdd}
          disabled={outOfStock}
          className={cn(
            "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[11px] font-extrabold uppercase tracking-wide transition",
            outOfStock ? "cursor-not-allowed bg-soft text-muted" : "cursor-pointer bg-teal text-white hover:brightness-110"
          )}
        >
          {outOfStock ? (
            "Out of Stock"
          ) : (
            <>
              <Plus className="size-3.5" aria-hidden="true" />
              Add To Order
            </>
          )}
        </button>
        {outOfStock && (
          <button
            type="button"
            onClick={onAdd}
            title="Add anyway — source this one from another shop"
            aria-label="Add anyway — source this one from another shop"
            className="grid size-9 flex-none cursor-pointer place-items-center rounded-lg border border-teal text-teal transition hover:bg-teal hover:text-white"
          >
            <Store className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
