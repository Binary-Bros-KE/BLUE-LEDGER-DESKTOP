import { useMayExport } from "@renderer/shared/hooks/use-may-export";
import { presentDocumentPrices } from "@shared/lib/document-prices";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LineQuantityField } from "@renderer/shared/components/LineQuantityField";
import { baseToAmount, displayLine, displayPriceCents, priceUnitSuffix, unitFactor } from "@shared/lib/product-units";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileText,
  Loader2,
  Package,
  PackagePlus,
  Plus,
  Printer,
  Receipt,
  Search,
  Send,
  Share2,
  ShoppingCart,
  Trash2,
  X,
  XCircle
} from "lucide-react";
import { AttachDeliveryModal } from "@renderer/shared/components/AttachDeliveryModal";
import { Button } from "@renderer/shared/components/Button";
import { useConfirm } from "@renderer/shared/components/ConfirmModal";
import { DashedPill } from "@renderer/shared/components/DashedPill";
import { DeliveryNotePreview } from "@renderer/shared/components/DeliveryNotePreview";
import { ExportMenu } from "@renderer/shared/components/ExportMenu";
import {
  ExtraChargesSection,
  type DeliveryDraft,
  type ServiceChargeDraft
} from "@renderer/shared/components/ExtraChargesSection";
import { CheckboxField, Field, SelectField, TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { MpesaVerifyControl, mpesaVerificationActive, useMpesaVerificationState } from "@renderer/shared/components/MpesaVerification";
import { QuickCreateCustomerModal } from "@renderer/shared/components/QuickCreateCustomerModal";
import { QuickCreateProductModal } from "@renderer/shared/components/QuickCreateProductModal";
import { ShareModal } from "@renderer/shared/components/ShareModal";
import { StatTile } from "@renderer/shared/components/StatTile";
import { StorefrontPicker } from "@renderer/shared/components/StorefrontPicker";
import { SupplierPicker } from "@renderer/shared/components/SupplierPicker";
import { TaxBreakdownTable } from "@renderer/shared/components/TaxBreakdownTable";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { useMainStoreAvailability } from "@renderer/shared/hooks/use-main-store-availability";
import { useProductStockOverview } from "@renderer/shared/hooks/use-product-stock-overview";
import { computeLinePricing, computeServiceChargeAmount, isPriceBelowMinimum, lineOverrideCents, linePriceInSaleUnit } from "@renderer/shared/lib/cart-pricing";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents, fromCents, toCents, totalCentsToUnitCostText, unitCostToTotalCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { groupItemsBySections } from "@shared/lib/document-sections";
import {
  computeAddedTaxCents,
  computeTaxBreakdown,
  resolveProductTaxConfig,
  taxModeBadgeLabel,
  withTaxableServiceCharges
} from "@shared/lib/tax-calculation";
import {
  ALL_YEARS_VALUE,
  buildAvailableYears,
  currentYear,
  matchesYearFilter,
  yearFilterOptions
} from "@renderer/shared/lib/year-filter";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { formatDocumentDate } from "@shared/lib/date";
import type { Customer } from "@shared/types/customer";
import type { ExportListRequest } from "@shared/types/export";
import { isStorefrontType, type Location } from "@shared/types/location";
import { mpesaCodeKey, mpesaStatusForCode } from "@shared/lib/mpesa-verification";
import type { MpesaVerifications } from "@shared/types/mpesa";
import type { PaymentMethod } from "@shared/types/payment-method";
import type { ProductListItem } from "@shared/types/product";
import { VariantPickerModal } from "@renderer/shared/components/VariantPickerModal";
import { lineName, needsVariantPicker, pricedForVariant, variantSearchText, type VariantPick } from "@renderer/shared/lib/variant-cart";
import type { InvoiceStockSource, SaleDelivery } from "@shared/types/sale";
import type { SupplierPickerOption } from "@shared/types/supplier";
import {
  QUOTATION_STATUS_OPTIONS,
  type Quotation,
  type QuotationListItem,
  type QuotationStatus,
  type QuotationStockCheckItem,
  type QuotationSummary
} from "@shared/types/quotation";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

type FilterTab = "all" | QuotationStatus;

const FILTER_TABS: Array<{ value: FilterTab; label: string }> = [
  { value: "all", label: "All" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "accepted", label: "Accepted" },
  { value: "expired", label: "Expired" },
  { value: "rejected", label: "Rejected" },
  { value: "converted", label: "Converted" }
];

type CartLine = {
  /** Stable UI-only identity for this line, never sent to the backend — needed because the same
   * product can now appear as more than one line at once (once in each section it's added to), so
   * productId alone can no longer identify a line uniquely. Generated fresh whenever a line is
   * created or restored (addCreateLine/openEditQuotation); every per-line update handler matches on
   * this instead of productId. */
  key: string;
  productId: string;
  /** Shared-stock variant on this line (docs/VARIANTS.md) — null for a plain product. */
  variantKey: string | null;
  name: string;
  sku: string;
  /** The unit this line is sold in (kg, carton); quantity stays in base units. Null = the base unit. */
  unitCode: string | null;
  quantity: number;
  /** Raw decimal text, not cents — same reasoning as priceOverride below (see money.ts's own
   * fromCents/toCents split doc comment). Converted to cents only at the point of use
   * (computeLinePricing calls, the submit payload), never stored as cents in this component's state. */
  discount: string;
  /** Cashier-entered price override for this line only (e.g. product is 450, cashier quotes 600) —
   * never written back to the product's own selling price. Empty string means "use the normal/
   * wholesale price". Raw text on purpose (see money.ts's own fromCents/toCents split). */
  priceOverride: string;
  isLocallySourced: boolean;
  localCost: string;
  localSupplierId: string | null;
  /** Client request: switch THIS line between VAT-inclusive and VAT-exclusive pricing for this
   * quotation only — the product's own setting is never touched. null (the default) means "use this
   * product's own effective setting". See computeLinePricing's own doc comment (cart-pricing.ts) and
   * prepareCart's (sale-service.ts) for the shared renderer/server implementation. */
  taxInclusiveOverride: boolean | null;
  /** Client request: groups this line under a named section (e.g. "Lighting", "Sound") on the
   * printed quotation, each with its own subtotal — null means "no section", grouped as one
   * implicit leading bucket with no header. See groupItemsBySections's own doc comment
   * (shared/lib/document-sections.ts). */
  sectionLabel: string | null;
};

function statusTone(status: QuotationStatus): "success" | "warning" | "danger" | "neutral" | "accent" {
  if (status === "accepted" || status === "converted") return "success";
  if (status === "expired" || status === "rejected") return "danger";
  if (status === "sent") return "warning";
  return "neutral";
}

function statusLabel(status: QuotationStatus): string {
  return QUOTATION_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;
}

function formatDate(value: string | null): string {
  return value ? formatDocumentDate(value) : "—";
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function Th({ children, className }: { children: React.ReactNode; className?: string }): React.JSX.Element {
  return (
    <th className={cn("px-3 py-2.5 text-left text-[10px] font-extrabold uppercase tracking-wider", className)}>
      {children}
    </th>
  );
}

export function QuotationsRoute(): React.JSX.Element {
  // Custom profile "superAdminExports": only a Super Admin shares a document.
  const mayExport = useMayExport();
  const currency = useAppStore((state) => state.context?.tenant.currency ?? "");
  const tenantContext = useAppStore((state) => state.context?.tenant ?? null);
  // Admin "Invoice stock from Main Store" toggle — only then does Convert to Invoice offer a per-line Stock select.
  const canChooseStockSource = Boolean(tenantContext?.invoiceStockFromMainStore);
  const { can, session } = usePermissions();
  // Customer Order Requests: no quotation → sale, and quotation → invoice only for approvers (main's
  // order-approvals-guard.ts refuses both otherwise).
  const orderApprovals = hasProfileFeature(tenantContext?.customProfiles, "orderApprovals");
  // Custom profile feature "plainOrderDocuments": no tax breakdown or storefront details, never offered.
  const plainDocs = hasProfileFeature(tenantContext?.customProfiles, "plainOrderDocuments");
  const canDirectInvoice = !orderApprovals || can("order_requests", "approve");
  const showStorefrontFilter = session?.branch == null;
  const canCreate = can("quotations", "create");
  const canEdit = can("quotations", "edit");
  const canDelete = can("quotations", "delete");
  const canExport = can("quotations", "export");
  const confirm = useConfirm();

  const [summary, setSummary] = useState<QuotationSummary | null>(null);
  const [quotations, setQuotations] = useState<QuotationListItem[] | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierPickerOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [yearFilter, setYearFilter] = useState<string>(String(currentYear()));
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [filterLocations, setFilterLocations] = useState<Location[]>([]);
  const [locationFilter, setLocationFilter] = useState("");

  const [viewingQuotation, setViewingQuotation] = useState<Quotation | null>(null);
  const [sharing, setSharing] = useState(false);
  const [viewLoading, setViewLoading] = useState(false);
  const [printingThermal, setPrintingThermal] = useState(false);

  const [viewingDelivery, setViewingDelivery] = useState<{
    delivery: SaleDelivery;
    sourceNumber: string | null;
    locationId: string;
    quotationId: string;
  } | null>(null);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [attachingDeliveryQuotation, setAttachingDeliveryQuotation] = useState<{
    id: string;
    customerName: string | null;
  } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  // Non-null while the create modal is actually editing an existing draft in place — see
  // InvoicesRoute.tsx's identical pattern for the same reasoning (one form, not two near-duplicates).
  const [editingQuotationId, setEditingQuotationId] = useState<string | null>(null);
  const [createCustomerId, setCreateCustomerId] = useState<string | null>(null);
  // createCustomerId alone can't distinguish "hasn't picked yet" (show the search box) from
  // "explicitly chose Walk-in Customer" (both are null) — this tracks whether ANY choice (a real
  // customer OR Walk-in) has been made, so the picker collapses into a summary card either way.
  const [createCustomerChosen, setCreateCustomerChosen] = useState(false);
  // Only ever consulted when session.branch is null (see StorefrontPicker/requireActiveSession).
  const [createStorefrontId, setCreateStorefrontId] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [quickCreateCustomerOpen, setQuickCreateCustomerOpen] = useState(false);
  const [quickCreateProductOpen, setQuickCreateProductOpen] = useState(false);
  // Empty = no expiry date set, and the quotation never expires (client request — a quotation
  // shouldn't time out on its own just because the user didn't pick a date). Only set when the user
  // explicitly picks one.
  const [createValidUntil, setCreateValidUntil] = useState("");
  const [createNotes, setCreateNotes] = useState("");
  const [createIncludeTaxBreakdown, setCreateIncludeTaxBreakdown] = useState(true);
  const [createIncludeBusinessInfo, setCreateIncludeBusinessInfo] = useState(true);
  // Kept in sync by the effect below — openCreateModal() reads this synchronously, same pattern as
  // CheckoutRoute's/InvoicesRoute's own identical ref.
  const defaultIncludeBusinessInfoRef = useRef(true);
  const [createItems, setCreateItems] = useState<CartLine[]>([]);
  const [createServiceCharges, setCreateServiceCharges] = useState<ServiceChargeDraft[]>([]);
  const [createDelivery, setCreateDelivery] = useState<DeliveryDraft | null>(null);
  const [productSearch, setProductSearch] = useState("");
  // Client request: organize this quotation's items into named sections (e.g. "Lighting", "Sound"),
  // each with its own subtotal — see CartLine["sectionLabel"]'s own doc comment. Setting this tags
  // every subsequently-ADDED product with the section automatically; "" means new lines stay ungrouped.
  const [activeSectionLabel, setActiveSectionLabel] = useState("");
  const [newSectionNameDraft, setNewSectionNameDraft] = useState("");
  // Whether the "add to section" dropdown is showing its inline "type a new name" composer — a real
  // <select> (not a free-text+datalist input) fixes two real bugs: picking an EXISTING section from
  // a datalist required a separate "Start Section" click to actually take effect (so re-selecting a
  // section you'd already used silently did nothing until you remembered that extra click), and
  // Chromium's datalist filters its suggestions against whatever the input already contains — so a
  // line already tagged "Speakers" showed no OTHER options at all when you tried to change it. A
  // <select> has neither problem: choosing any option takes effect immediately, every time.
  const [isAddingNewSection, setIsAddingNewSection] = useState(false);
  // Client request: any number of additional titled note blocks below the plain Notes field (e.g.
  // "Installation Instructions") — see NotesSection's own doc comment (shared/lib/document-sections.ts).
  // `key` is a stable React list key only, never sent to the backend.
  const [createNotesSections, setCreateNotesSections] = useState<Array<{ key: string; title: string; body: string }>>(
    []
  );
  const [createSaving, setCreateSaving] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [convertSaleOpen, setConvertSaleOpen] = useState(false);
  const [convertInvoiceOpen, setConvertInvoiceOpen] = useState(false);
  const [stockCheck, setStockCheck] = useState<QuotationStockCheckItem[] | null>(null);
  const [stockCheckLoading, setStockCheckLoading] = useState(false);
  const [quantityEdits, setQuantityEdits] = useState<Record<string, number>>({});
  const [convertPaymentMethodId, setConvertPaymentMethodId] = useState("");
  const [convertPaymentReference, setConvertPaymentReference] = useState("");
  const [convertMpesaVerifications, setConvertMpesaVerifications] = useState<MpesaVerifications>({});
  const [convertClaimKey, setConvertClaimKey] = useState(() => `claim_${crypto.randomUUID()}`);
  const convertMpesaState = useMpesaVerificationState(convertSaleOpen ? viewingQuotation?.locationId : null);
  const [convertAmountReceived, setConvertAmountReceived] = useState("");
  const [convertDueDate, setConvertDueDate] = useState(addDaysIso(30));
  /** Who to bill when converting a walk-in quotation to an invoice — see convertToInvoiceSchema. */
  const [convertCustomerId, setConvertCustomerId] = useState("");
  /** Lines marked "Sourced from another shop" in either convert dialog, keyed by productId — the
   * per-unit cost the user typed (raw text, like the cart's own localCost) and the optional supplier. */
  const [convertSourced, setConvertSourced] = useState<Record<string, { unitCost: string; supplierId: string | null }>>({});
  /** Convert to Invoice's per-line stock source, keyed by productId (same keying as quantityEdits). */
  const [convertLineSources, setConvertLineSources] = useState<Record<string, InvoiceStockSource>>({});
  const [convertSaving, setConvertSaving] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);

  // products is deliberately NOT fetched here — see the effectiveCreateLocationId-scoped effect
  // below, which owns that state exclusively so totalStock always reflects the actual storefront
  // this document is for, not a tenant-wide sum from whenever this page happened to mount.
  const loadAll = useCallback(async () => {
    setLoadError(null);
    try {
      const [summaryResult, quotationList, customerList, methodList, supplierList] = await Promise.all([
        window.blueLedger.quotation.summary(),
        window.blueLedger.quotation.list(),
        window.blueLedger.customer.list(),
        window.blueLedger.paymentMethod.list(),
        window.blueLedger.supplier.listPickerOptions()
      ]);
      setSummary(summaryResult);
      setQuotations(quotationList);
      setCustomers(customerList);
      setPaymentMethods(methodList);
      setSuppliers(supplierList);
    } catch (err) {
      setLoadError(getErrorMessage(err, "Failed to load quotations"));
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!showStorefrontFilter) return;
    window.blueLedger.location
      .list()
      .then((list) => setFilterLocations(list.filter((location) => isStorefrontType(location.locationType))))
      .catch(() => undefined);
  }, [showStorefrontFilter]);

  const activePaymentMethods = useMemo(
    () => paymentMethods.filter((method) => method.isActive).sort((a, b) => a.sortOrder - b.sortOrder),
    [paymentMethods]
  );
  const selectedConvertMethod = activePaymentMethods.find((method) => method.id === convertPaymentMethodId) ?? null;

  const availableYears = useMemo(
    () => buildAvailableYears((quotations ?? []).map((quotation) => quotation.createdAt)),
    [quotations]
  );

  const filteredQuotations = useMemo(() => {
    if (!quotations) return null;
    let list = quotations;

    if (activeTab !== "all") {
      list = list.filter((quotation) => quotation.status === activeTab);
    }

    const term = searchTerm.trim().toLowerCase();
    if (term) {
      list = list.filter((quotation) => {
        const haystack =
          `${quotation.quotationNumber} ${quotation.customerName ?? "Walk-in Customer"} ${quotation.employeeName} ${quotation.createdAt}`.toLowerCase();
        return haystack.includes(term);
      });
    }

    if (dateFrom || dateTo) {
      list = list.filter((quotation) => {
        const quotationDate = quotation.createdAt.slice(0, 10);
        if (dateFrom && quotationDate < dateFrom) return false;
        if (dateTo && quotationDate > dateTo) return false;
        return true;
      });
    }

    list = list.filter((quotation) => matchesYearFilter(quotation.createdAt, yearFilter));

    if (locationFilter) {
      list = list.filter((quotation) => quotation.locationId === locationFilter);
    }

    return [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [quotations, activeTab, searchTerm, dateFrom, dateTo, yearFilter, locationFilter]);

  const exportRequest = useMemo<ExportListRequest | null>(() => {
    if (!filteredQuotations) return null;
    const filterParts: string[] = [];
    if (activeTab !== "all") filterParts.push(`Filter: ${FILTER_TABS.find((tab) => tab.value === activeTab)?.label}`);
    if (searchTerm.trim()) filterParts.push(`Search: "${searchTerm.trim()}"`);
    if (yearFilter !== ALL_YEARS_VALUE) filterParts.push(`Year: ${yearFilter}`);
    if (locationFilter) {
      filterParts.push(`Storefront: ${filterLocations.find((l) => l.id === locationFilter)?.locationName ?? locationFilter}`);
    }
    if (dateFrom || dateTo) filterParts.push(`Date: ${dateFrom || "…"} to ${dateTo || "…"}`);

    return {
      module: "quotations",
      title: "Quotations",
      subtitle: filterParts.length > 0 ? filterParts.join(" · ") : "All quotations",
      columns: [
        { key: "quotationNumber", header: "Quotation #" },
        { key: "customer", header: "Customer" },
        { key: "storefront", header: "Storefront" },
        { key: "salesperson", header: "Salesperson" },
        { key: "created", header: "Created" },
        { key: "validUntil", header: "Valid Until" },
        { key: "total", header: "Total Amount", align: "right" },
        { key: "status", header: "Status" }
      ],
      rows: filteredQuotations.map((quotation) => ({
        quotationNumber: quotation.quotationNumber,
        customer: quotation.customerName ?? "Walk-in Customer",
        storefront: quotation.locationName,
        salesperson: quotation.employeeName,
        created: formatDate(quotation.createdAt),
        validUntil: formatDate(quotation.validUntil),
        total: `${currency} ${formatCents(quotation.grandTotalCents)}`,
        status: statusLabel(quotation.status)
      })),
      stats: summary
        ? [
          { label: "Total Quotations", value: String(summary.totalQuotations) },
          { label: "Draft", value: String(summary.draftCount) },
          { label: "Sent", value: String(summary.sentCount) },
          { label: "Accepted", value: String(summary.acceptedCount) },
          { label: "Expired", value: String(summary.expiredCount) },
          { label: "Converted", value: String(summary.convertedCount) }
        ]
        : [],
      fileBaseName: `Quotations_${new Date().toISOString().slice(0, 10)}`
    };
  }, [filteredQuotations, summary, activeTab, searchTerm, yearFilter, locationFilter, filterLocations, dateFrom, dateTo, currency]);

  async function openView(id: string): Promise<void> {
    setViewLoading(true);
    setActionError(null);
    try {
      const quotation = await window.blueLedger.quotation.get(id);
      setViewingQuotation(quotation);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to load quotation"));
    } finally {
      setViewLoading(false);
    }
  }

  function closeView(): void {
    setViewingQuotation(null);
    setNotice(null);
  }

  async function openDeliveryNote(quotation: { id: string; quotationNumber: string; locationId: string }): Promise<void> {
    setDeliveryLoading(true);
    setActionError(null);
    try {
      const delivery = await window.blueLedger.deliveryNote.getForQuotation(quotation.id);
      if (delivery) {
        setViewingDelivery({
          delivery,
          sourceNumber: quotation.quotationNumber,
          locationId: quotation.locationId,
          quotationId: quotation.id
        });
      }
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to load delivery note"));
    } finally {
      setDeliveryLoading(false);
    }
  }

  async function refreshViewing(id: string): Promise<void> {
    const quotation = await window.blueLedger.quotation.get(id);
    setViewingQuotation(quotation);
  }

  async function handleSetStatus(status: QuotationStatus): Promise<void> {
    if (!viewingQuotation) return;
    setActionError(null);
    try {
      await window.blueLedger.quotation.setStatus(viewingQuotation.id, status);
      await refreshViewing(viewingQuotation.id);
      await loadAll();
      showSuccessToast(`Quotation marked as ${status}`);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to update status");
      setActionError(message);
      showErrorToast(message);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!viewingQuotation) return;
    const confirmed = await confirm({
      title: "Delete this draft?",
      message: `Delete draft quotation ${viewingQuotation.quotationNumber}? This can't be undone.`,
      tone: "danger",
      confirmLabel: "Delete"
    });
    if (!confirmed) return;
    setActionError(null);
    try {
      await window.blueLedger.quotation.delete(viewingQuotation.id);
      closeView();
      await loadAll();
      showSuccessToast("Draft quotation deleted");
    } catch (err) {
      const message = getErrorMessage(err, "Failed to delete quotation");
      setActionError(message);
      showErrorToast(message);
    }
  }

  async function handlePrint(): Promise<void> {
    if (!viewingQuotation) return;
    setActionError(null);
    try {
      const result = await window.blueLedger.printer.printQuotationDocument(viewingQuotation.id);
      if (!result.success) setActionError(result.message);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to print quotation"));
    }
  }

  async function handlePreview(): Promise<void> {
    if (!viewingQuotation) return;
    setActionError(null);
    try {
      await window.blueLedger.printer.previewQuotationPdf(viewingQuotation.id);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to open preview"));
    }
  }

  async function handleToggleTaxBreakdown(next: boolean): Promise<void> {
    if (!viewingQuotation) return;
    try {
      const updated = await window.blueLedger.quotation.setIncludeTaxBreakdown(viewingQuotation.id, next);
      setViewingQuotation(updated);
      showSuccessToast(next ? "Tax breakdown will now show on this quotation" : "Tax breakdown hidden on this quotation");
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to update the tax breakdown setting"));
    }
  }

  async function handleToggleBusinessInfo(next: boolean): Promise<void> {
    if (!viewingQuotation) return;
    try {
      const updated = await window.blueLedger.quotation.setIncludeBusinessInfo(viewingQuotation.id, next);
      setViewingQuotation(updated);
      showSuccessToast(next ? "Storefront information will now show on this quotation" : "Storefront information hidden on this quotation");
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to update the storefront information setting"));
    }
  }

  async function handlePrintThermal(): Promise<void> {
    if (!viewingQuotation) return;
    setPrintingThermal(true);
    setActionError(null);
    try {
      const result = await window.blueLedger.printer.printQuotationThermal(viewingQuotation.id);
      if (!result.success) setActionError(result.message);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to print quotation"));
    } finally {
      setPrintingThermal(false);
    }
  }

  async function openConvert(kind: "sale" | "invoice"): Promise<void> {
    if (!viewingQuotation) return;
    setConvertError(null);
    setConvertPaymentMethodId("");
    setConvertPaymentReference("");
    setConvertAmountReceived("");
    setConvertDueDate(addDaysIso(30));
    setConvertCustomerId("");
    setConvertLineSources({});
    setConvertSourced({});
    setQuantityEdits({});
    setStockCheck(null);
    if (kind === "sale") setConvertSaleOpen(true);
    else setConvertInvoiceOpen(true);

    setStockCheckLoading(true);
    try {
      const result = await window.blueLedger.quotation.checkStock(viewingQuotation.id);
      setStockCheck(result);
      const edits: Record<string, number> = {};
      for (const item of result) {
        if (!item.sufficient) edits[item.productId] = item.availableQuantity;
      }
      setQuantityEdits(edits);
    } catch (err) {
      setConvertError(getErrorMessage(err, "Failed to check stock"));
    } finally {
      setStockCheckLoading(false);
    }
  }

  function closeConvert(): void {
    setConvertSaleOpen(false);
    setConvertInvoiceOpen(false);
    setConvertMpesaVerifications({});
    setConvertClaimKey(`claim_${crypto.randomUUID()}`);
  }

  function buildQuantityOverrides(): Array<{ productId: string; quantity: number }> {
    if (!viewingQuotation) return [];
    return Object.entries(quantityEdits)
      .map(([productId, quantity]) => ({ productId, quantity }))
      .filter(({ productId, quantity }) => {
        const original = viewingQuotation.items.find((item) => item.productId === productId);
        // 0 is kept — it tells the backend to leave that line off (see buildConversionCart). A
        // sourced line keeps its full quoted quantity, so any cap typed before ticking it is dropped.
        return original && !convertSourced[productId] && quantity >= 0 && quantity !== original.quantity;
      });
  }

  type StockCheckLine = NonNullable<typeof stockCheck>[number];

  /** A line's chosen source — only ever "main_store" inside Convert to Invoice with the admin toggle on;
   * Convert to Sale always draws from the storefront. */
  function lineSourceFor(productId: string): InvoiceStockSource {
    return convertInvoiceOpen && canChooseStockSource ? (convertLineSources[productId] ?? "storefront") : "storefront";
  }

  /** Availability at the line's chosen source — the Main Store figure is already "earmark +
   * unallocated", the amount a Main Store line is actually held to at conversion. */
  function lineAvailable(item: StockCheckLine): number {
    return lineSourceFor(item.productId) === "main_store" ? (item.mainStoreAvailableQuantity ?? 0) : item.availableQuantity;
  }

  function lineSufficient(item: StockCheckLine): boolean {
    // A sourced line is bought elsewhere on the spot — it never needs stock.
    if (convertSourced[item.productId]) return true;
    return lineAvailable(item) >= item.requestedQuantity;
  }

  function toggleConvertSourced(productId: string): void {
    setConvertSourced((prev) => {
      const next = { ...prev };
      if (next[productId]) delete next[productId];
      else next[productId] = { unitCost: "", supplierId: null };
      return next;
    });
  }

  function updateConvertSourced(productId: string, patch: Partial<{ unitCost: string; supplierId: string | null }>): void {
    setConvertSourced((prev) => (prev[productId] ? { ...prev, [productId]: { ...prev[productId], ...patch } } : prev));
  }

  /** A sourced line needs its buying cost, same rule as any locally-sourced cart line. */
  const hasMissingSourcedCost = Object.values(convertSourced).some((entry) => !(toCents(entry.unitCost) > 0));

  function buildSourcedLines(): Array<{ productId: string; localCostCents: number; localSupplierId: string | undefined }> {
    return Object.entries(convertSourced).map(([productId, entry]) => {
      const quantity = stockCheck?.find((item) => item.productId === productId)?.requestedQuantity ?? 1;
      return {
        productId,
        localCostCents: unitCostToTotalCents(entry.unitCost, quantity),
        localSupplierId: entry.supplierId ?? undefined
      };
    });
  }

  /** Switching a line's source re-judges it against that source: cap the quantity to what's there,
   * or clear the cap if the new source has enough. */
  function setConvertLineSource(item: StockCheckLine, source: InvoiceStockSource): void {
    setConvertLineSources((prev) => ({ ...prev, [item.productId]: source }));
    const available = source === "main_store" ? (item.mainStoreAvailableQuantity ?? 0) : item.availableQuantity;
    setQuantityEdits((prev) => {
      const next = { ...prev };
      if (item.requestedQuantity > available) next[item.productId] = available;
      else delete next[item.productId];
      return next;
    });
  }

  const hasInsufficientStock =
    stockCheck?.some((item) => !lineSufficient(item) && (quantityEdits[item.productId] ?? item.requestedQuantity) > lineAvailable(item)) ?? false;

  async function submitConvertToSale(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!viewingQuotation) return;
    setConvertSaving(true);
    setConvertError(null);
    try {
      const claimKey = convertClaimKey;
      const verified = Object.keys(convertMpesaVerifications).length > 0;
      const sale = await window.blueLedger.quotation.convertToSale(viewingQuotation.id, {
        paymentMethodId: convertPaymentMethodId,
        paymentReference: convertPaymentReference,
        mpesaVerifications: convertMpesaVerifications,
        amountReceivedCents: convertAmountReceived.trim() !== "" ? toCents(convertAmountReceived) : null,
        quantityOverrides: buildQuantityOverrides(),
        sourcedLines: buildSourcedLines()
      });
      if (verified) void window.blueLedger.mpesa.attachClaim({ claimKey, saleId: sale.id }).catch(() => undefined);
      closeConvert();
      await refreshViewing(viewingQuotation.id);
      await loadAll();
      const message = `Converted to Sale — receipt ${sale.receiptNumber ?? sale.id}`;
      setNotice(message);
      showSuccessToast(message);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to convert to sale");
      setConvertError(message);
      showErrorToast(message);
    } finally {
      setConvertSaving(false);
    }
  }

  async function submitConvertToInvoice(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!viewingQuotation) return;
    setConvertSaving(true);
    setConvertError(null);
    try {
      const sale = await window.blueLedger.quotation.convertToInvoice(viewingQuotation.id, {
        dueDate: convertDueDate,
        quantityOverrides: buildQuantityOverrides(),
        sourcedLines: buildSourcedLines(),
        customerId: viewingQuotation.customerId ? undefined : convertCustomerId,
        stockSources: canChooseStockSource
          ? Object.entries(convertLineSources).map(([productId, stockSource]) => ({ productId, stockSource }))
          : []
      });
      closeConvert();
      await refreshViewing(viewingQuotation.id);
      await loadAll();
      const message = `Converted to Invoice ${sale.invoiceNumber ?? ""}`;
      setNotice(message);
      showSuccessToast(message);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to convert to invoice");
      setConvertError(message);
      showErrorToast(message);
    } finally {
      setConvertSaving(false);
    }
  }

  const filteredCustomers = useMemo(() => {
    const active = customers.filter((customer) => customer.status === "active");
    const term = customerSearch.trim().toLowerCase();
    if (!term) return active.slice(0, 20);
    return active
      .filter((customer) => `${customer.name} ${customer.phone}`.toLowerCase().includes(term))
      .slice(0, 20);
  }, [customers, customerSearch]);

  const selectedCreateCustomer = customers.find((customer) => customer.id === createCustomerId) ?? null;

  const filteredCreateProducts = useMemo(() => {
    const term = productSearch.trim().toLowerCase();
    if (!term) return [];
    return products
      .filter((product) => product.status === "active")
      .filter((product) => `${product.name} ${product.sku} ${product.barcode ?? ""} ${variantSearchText(product)}`.toLowerCase().includes(term))
      // Enough that a common word (e.g. a brand) never hides the product being searched for —
      // the old 8-result cap did, while Checkout showed every match. The list scrolls.
      .slice(0, 50);
  }, [products, productSearch]);

  const productById = useMemo(() => {
    const map = new Map<string, ProductListItem>();
    for (const product of products) map.set(product.id, product);
    return map;
  }, [products]);

  const createLinePricing = useMemo(
    () =>
      createItems
        .map((line) => {
          const baseProduct = productById.get(line.productId);
          if (!baseProduct) return null;
          // a variant line prices at the variant's own price, same as prepareCart
          const product = pricedForVariant(baseProduct, line.variantKey);
          return {
            line,
            product,
            pricing: computeLinePricing(
              product,
              line.quantity,
              toCents(line.discount),
              { vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true },
              lineOverrideCents(line, product, toCents),
              line.taxInclusiveOverride,
              line.unitCode
            )
          };
        })
        .filter((entry): entry is { line: CartLine; product: ProductListItem; pricing: ReturnType<typeof computeLinePricing> } => entry !== null),
    [createItems, productById, tenantContext]
  );

  const createLineStock = useProductStockOverview(createLinePricing.map((entry) => entry.line.productId));

  // Client request: group the cart preview by CartLine["sectionLabel"] the same way the printed
  // quotation will — see groupItemsBySections's own doc comment. A cart with no sections used at
  // all produces exactly one (label: null) group, so this renders identically to the old flat list.
  const groupedCreateLines = useMemo(
    () =>
      groupItemsBySections(
        createLinePricing.map((entry) => ({ ...entry, sectionLabel: entry.line.sectionLabel, lineTotalCents: entry.pricing.lineTotalCents }))
      ),
    [createLinePricing]
  );

  const existingSectionLabels = useMemo(
    () => Array.from(new Set(createItems.map((line) => line.sectionLabel).filter((label): label is string => Boolean(label)))),
    [createItems]
  );

  // The "add to section" <select>'s own option list — includes a brand-new section the user just
  // named (via startNewSection) even before any product has actually been tagged with it yet, so
  // the dropdown can show it as the selected value right away instead of falling back to blank.
  const sectionLabelOptions = useMemo(() => {
    const labels = new Set(existingSectionLabels);
    if (activeSectionLabel) labels.add(activeSectionLabel);
    return Array.from(labels);
  }, [existingSectionLabels, activeSectionLabel]);

  const createTotals = useMemo(() => {
    let subtotalCents = 0;
    let discountAmountCents = 0;
    let taxAmountCents = 0;
    let lineTotalCentsSum = 0;
    for (const entry of createLinePricing) {
      subtotalCents += entry.pricing.lineSubtotalCents;
      discountAmountCents += entry.pricing.discountAmountCents;
      taxAmountCents += entry.pricing.taxCents;
      lineTotalCentsSum += entry.pricing.lineTotalCents;
    }
    // Client request: each service charge gets the same tax treatment a product line would — see
    // CheckoutRoute.tsx's computeDraftTotals for the same reasoning.
    const preparedCharges = createServiceCharges.map((charge) => {
      const feeCents = toCents(charge.fee);
      const amount = computeServiceChargeAmount(
        feeCents,
        charge.taxType,
        charge.taxInclusive,
        { vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }
      );
      return { feeCents, taxType: charge.taxType, taxAmountCents: amount.taxAmountCents, lineTotalCents: amount.lineTotalCents };
    });
    const serviceChargesFeeCents = preparedCharges.reduce((sum, charge) => sum + charge.lineTotalCents, 0);
    taxAmountCents += preparedCharges.reduce((sum, charge) => sum + charge.taxAmountCents, 0);
    const deliveryFeeCents = createDelivery ? toCents(createDelivery.fee) : 0;
    // Sums each line's own lineTotalCents (already resolved per-product) rather than branching off
    // one global toggle — see CheckoutRoute.tsx's computeDraftTotals for the same reasoning.
    const grandTotalCents = lineTotalCentsSum + serviceChargesFeeCents + deliveryFeeCents;
    const addedTaxCents = computeAddedTaxCents(
      withTaxableServiceCharges(
        createLinePricing.map((entry) => ({
          unitPriceCents: entry.pricing.unitPriceCents,
          quantity: entry.line.quantity,
          discountAmountCents: entry.pricing.discountAmountCents,
          taxType: entry.product.taxType,
          taxAmountCents: entry.pricing.taxCents,
          lineTotalCents: entry.pricing.lineTotalCents
        })),
        preparedCharges
      )
    );
    return {
      subtotalCents,
      discountAmountCents,
      taxAmountCents,
      serviceChargesFeeCents,
      deliveryFeeCents,
      grandTotalCents,
      addedTaxCents,
      preparedCharges
    };
  }, [createLinePricing, createServiceCharges, createDelivery, tenantContext]);

  const effectiveCreateLocationId = session?.branch ? session.branch.id : createStorefrontId || null;
  // Main Store figure for each line's stock pills — only fetched with the admin's Main Store toggle on.
  const createMainStoreAvailability = useMainStoreAvailability(
    effectiveCreateLocationId,
    createLinePricing.map((entry) => entry.line.productId),
    canChooseStockSource
  );

  useEffect(() => {
    if (!effectiveCreateLocationId) {
      defaultIncludeBusinessInfoRef.current = true;
      return;
    }
    let cancelled = false;
    void window.blueLedger.location
      .get(effectiveCreateLocationId)
      .then((location) => {
        if (!cancelled) defaultIncludeBusinessInfoRef.current = location?.defaultIncludeBusinessInfo ?? true;
      })
      .catch(() => {
        if (!cancelled) defaultIncludeBusinessInfoRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveCreateLocationId]);

  // Re-fetches the product list scoped to whichever storefront this document is actually for, so
  // each product's totalStock reflects THAT location's own quantity — not the tenant-wide sum from
  // the very first loadAll() call. See InvoicesRoute's identical effect for the full reasoning (same
  // field report, same fix, same file shape).
  useEffect(() => {
    let cancelled = false;
    window.blueLedger.product
      .list(effectiveCreateLocationId)
      .then((productList) => {
        // Raw materials are never sold (custom profile feature "rawMaterials").
        if (!cancelled) setProducts(productList.filter((product) => !product.isRawMaterial));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [effectiveCreateLocationId]);

  function openCreateModal(): void {
    setEditingQuotationId(null);
    setCreateCustomerId(null);
    setCreateCustomerChosen(false);
    setCreateStorefrontId("");
    setCustomerSearch("");
    setCreateValidUntil("");
    setCreateNotes("");
    setCreateIncludeTaxBreakdown(true);
    setCreateIncludeBusinessInfo(defaultIncludeBusinessInfoRef.current);
    setCreateItems([]);
    setCreateServiceCharges([]);
    setCreateDelivery(null);
    setProductSearch("");
    setActiveSectionLabel("");
    setNewSectionNameDraft("");
    setIsAddingNewSection(false);
    setCreateNotesSections([]);
    setCreateError(null);
    setCreateOpen(true);
  }

  /** Prefills the same create-quotation form/state in place of a blank one — reachable while status
   * is "draft", or while it's "expired" so the user can push the expiry date out (or clear it) — see
   * updateQuotation's requireEditableOrExpired. The storefront section stays hidden in this mode — a
   * quotation's storefront is fixed at creation. */
  function openEditQuotation(quotation: Quotation): void {
    setEditingQuotationId(quotation.id);
    setCreateCustomerId(quotation.customerId);
    setCreateCustomerChosen(true);
    setCreateStorefrontId(quotation.locationId);
    setCustomerSearch("");
    setCreateValidUntil(quotation.validUntil ?? "");
    setCreateNotes(quotation.notes ?? "");
    setCreateIncludeTaxBreakdown(quotation.includeTaxBreakdown);
    setCreateIncludeBusinessInfo(quotation.includeBusinessInfo);
    setCreateItems(
      quotation.items.map((item) => ({
        key: crypto.randomUUID(),
        productId: item.productId,
        variantKey: item.variantKey,
        name: item.productName,
        sku: item.sku,
        quantity: item.quantity,
        unitCode: item.unitCode,
        discount: fromCents(item.discountAmountCents),
        // Pre-filled with the item's own current price so re-submitting without touching this line
        // keeps its price exactly as it was — same reasoning as InvoicesRoute's openEditInvoice.
        priceOverride: fromCents(Math.round(item.unitPriceCents * (item.unitFactor ?? 1))),
        isLocallySourced: item.isLocallySourced,
        // item.localCostCents is stored as the TOTAL for this line (see money.ts's own doc comment
        // on the pair below) — back it out to the per-unit figure this field shows.
        localCost: totalCentsToUnitCostText(item.localCostCents, item.quantity / (item.unitFactor ?? 1)),
        localSupplierId: item.localSupplierId,
        // Same "keep exactly what it was" reasoning as priceOverride above — see InvoicesRoute's
        // openEditInvoice for the identical derivation.
        taxInclusiveOverride:
          item.taxType === "vat"
            ? item.lineTotalCents <= Math.round(item.unitPriceCents * item.quantity) - item.discountAmountCents
            : null,
        sectionLabel: item.sectionLabel
      }))
    );
    setActiveSectionLabel("");
    setNewSectionNameDraft("");
    setIsAddingNewSection(false);
    setCreateNotesSections(
      quotation.notesSections.map((section) => ({ key: crypto.randomUUID(), title: section.title, body: section.body }))
    );
    setCreateServiceCharges(
      quotation.serviceCharges.map((charge) => ({
        key: crypto.randomUUID(),
        name: charge.name,
        fee: fromCents(charge.feeCents),
        cost: fromCents(charge.costCents),
        taxType: charge.taxType,
        taxInclusive: charge.taxInclusive
      }))
    );
    setCreateDelivery(
      quotation.delivery
        ? {
          riderId: quotation.delivery.riderId,
          recipientName: quotation.delivery.recipientName,
          country: quotation.delivery.country ?? "",
          town: quotation.delivery.town ?? "",
          physicalAddress: quotation.delivery.physicalAddress,
          notes: quotation.delivery.notes ?? "",
          fee: fromCents(quotation.delivery.feeCents),
          cost: fromCents(quotation.delivery.costCents)
        }
        : null
    );
    setProductSearch("");
    setCreateError(null);
    setCreateOpen(true);
  }

  const [variantPickerFor, setVariantPickerFor] = useState<ProductListItem | null>(null);

  /** A product with variants asks which one first (VariantPickerModal). */
  function addCreateLine(product: ProductListItem): void {
    if (needsVariantPicker(product, products)) {
      setVariantPickerFor(product);
      setProductSearch("");
      return;
    }
    addCreateLinePick({ product, variantKey: null, variantLabel: null });
  }

  function addCreateLinePick({ product, variantKey, variantLabel }: VariantPick): void {
    setVariantPickerFor(null);
    // Client correction: a product already in the cart under a DIFFERENT section must become its
    // own new line, not silently bump the quantity of the other section's line — the two are
    // meant to end up as separate rows with their own quantities (e.g. "TV" x2 in Bar Area AND
    // "TV" x1 in Gazebo). Only merge when both productId AND the currently-active section match.
    const targetSectionLabel = activeSectionLabel || null;
    setCreateItems((prev) => {
      const existing = prev.find(
        (line) => line.productId === product.id && line.variantKey === variantKey && line.sectionLabel === targetSectionLabel
      );
      if (existing) {
        return prev.map((line) => (line.key === existing.key ? { ...line, quantity: line.quantity + unitFactor(product.unitConfig, line.unitCode) } : line));
      }
      return [
        ...prev,
        {
          key: crypto.randomUUID(),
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
          taxInclusiveOverride: null,
          sectionLabel: targetSectionLabel
        }
      ];
    });
    setProductSearch("");
  }

  /** A typed price was per the old unit, so it goes when the unit changes. */
  function updateCreateLineUnit(key: string, unitCode: string | null, quantity: number): void {
    setCreateItems((prev) => prev.map((line) => (line.key === key ? { ...line, unitCode, quantity, priceOverride: "" } : line)));
  }

  function updateCreateQuantity(key: string, quantity: number): void {
    const next = Number.isFinite(quantity) && quantity > 0 ? Math.floor(quantity) : 1;
    setCreateItems((prev) => prev.map((line) => (line.key === key ? { ...line, quantity: next } : line)));
  }

  /** Permissive counterpart used only by the free-typing quantity input's onChange — allows 0
   * mid-edit (see the input's own value prop, which renders "" for 0) so clearing "1" to type "80"
   * isn't fought by an immediate re-clamp on every keystroke. updateCreateQuantity's own clamp still
   * applies on blur. */
  function updateCreateQuantityDraft(key: string, raw: string): void {
    const parsed = raw === "" ? 0 : Math.floor(Number(raw));
    const next = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    setCreateItems((prev) => prev.map((line) => (line.key === key ? { ...line, quantity: next } : line)));
  }

  function updateCreateDiscount(key: string, value: string): void {
    setCreateItems((prev) => prev.map((line) => (line.key === key ? { ...line, discount: value } : line)));
  }

  function updateCreatePriceOverride(key: string, value: string): void {
    setCreateItems((prev) =>
      prev.map((line) => (line.key === key ? { ...line, priceOverride: value } : line))
    );
  }

  function toggleCreateLocallySourced(key: string): void {
    setCreateItems((prev) =>
      prev.map((line) =>
        line.key === key
          ? {
            ...line,
            isLocallySourced: !line.isLocallySourced,
            ...(line.isLocallySourced ? { localCost: "", localSupplierId: null } : {})
          }
          : line
      )
    );
  }

  function updateCreateLocalCost(key: string, value: string): void {
    setCreateItems((prev) => prev.map((line) => (line.key === key ? { ...line, localCost: value } : line)));
  }

  function updateCreateLocalSupplier(key: string, supplierId: string | null): void {
    setCreateItems((prev) =>
      prev.map((line) => (line.key === key ? { ...line, localSupplierId: supplierId } : line))
    );
  }

  /** Same reasoning as CheckoutRoute's own toggleTaxInclusiveOverride — clicking always sets the
   * override to the OPPOSITE of whatever's currently showing (line override if set, else the product/
   * tenant default), so the badge always reflects what happens next. */
  function toggleCreateTaxInclusiveOverride(key: string, currentlyInclusive: boolean): void {
    setCreateItems((prev) =>
      prev.map((line) => (line.key === key ? { ...line, taxInclusiveOverride: !currentlyInclusive } : line))
    );
  }

  function removeCreateLine(key: string): void {
    setCreateItems((prev) => prev.filter((line) => line.key !== key));
  }

  /** Lets an already-added line be re-assigned to a different section (or cleared back to none)
   * without having to remove and re-add it. */
  function updateCreateSectionLabel(key: string, sectionLabel: string | null): void {
    setCreateItems((prev) => prev.map((line) => (line.key === key ? { ...line, sectionLabel } : line)));
  }

  /** Confirms the inline "new section" composer — sets the section every subsequently-added
   * product tags itself with (see activeSectionLabel's own doc comment) and closes the composer.
   * Does not touch any line already in the cart. */
  function startNewSection(): void {
    const name = newSectionNameDraft.trim();
    if (!name) return;
    setActiveSectionLabel(name);
    setNewSectionNameDraft("");
    setIsAddingNewSection(false);
  }

  /** The "add to section" <select>'s own onChange — "__new__" opens the inline name composer
   * (startNewSection confirms it); any other value (including "" for "No section") takes effect
   * immediately, no separate confirm step, fixing the client-reported bug where re-selecting an
   * already-used section from the old datalist input silently did nothing. */
  function handleSectionSelectChange(value: string): void {
    if (value === "__new__") {
      setIsAddingNewSection(true);
      setActiveSectionLabel("");
    } else {
      setIsAddingNewSection(false);
      setActiveSectionLabel(value);
    }
  }

  function addCreateNotesSection(): void {
    setCreateNotesSections((prev) => [...prev, { key: crypto.randomUUID(), title: "", body: "" }]);
  }

  function updateCreateNotesSectionTitle(key: string, title: string): void {
    setCreateNotesSections((prev) => prev.map((section) => (section.key === key ? { ...section, title } : section)));
  }

  function updateCreateNotesSectionBody(key: string, body: string): void {
    setCreateNotesSections((prev) => prev.map((section) => (section.key === key ? { ...section, body } : section)));
  }

  function removeCreateNotesSection(key: string): void {
    setCreateNotesSections((prev) => prev.filter((section) => section.key !== key));
  }

  async function submitCreateQuotation(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setCreateSaving(true);
    setCreateError(null);

    // No "select a customer" guard — a quotation is non-binding, so Walk-in Customer (createCustomerId
    // left null) is a valid, intentional choice here, unlike invoice creation.
    if (createItems.length === 0 && createServiceCharges.length === 0) {
      setCreateError("Add at least one product or service charge");
      setCreateSaving(false);
      return;
    }
    if (!editingQuotationId && session && !session.branch && !createStorefrontId) {
      const message = "Choose a storefront for this quotation";
      setCreateError(message);
      showErrorToast(message);
      setCreateSaving(false);
      return;
    }
    // Checking this box with no cost is exactly how a real client's cashier accidentally skipped a
    // whole line's worth of stock tracking with zero margin recorded either — see
    // quotationCreateSchema's own refine (shared/schemas/quotation.ts) for the server-side backstop
    // this mirrors. Caught here first so the user sees it instantly instead of after a round trip.
    const missingLocalCost = createItems.find((line) => line.isLocallySourced && !line.localCost.trim());
    if (missingLocalCost) {
      const message = `Enter the buying price for "${missingLocalCost.name}" (sourced from another shop) before saving this quotation.`;
      setCreateError(message);
      showErrorToast(message);
      setCreateSaving(false);
      return;
    }

    const payload = {
      customerId: createCustomerId,
      // Blank = no expiry; the quotation never goes "expired" on its own.
      validUntil: createValidUntil.trim() ? createValidUntil : null,
      notes: createNotes,
      includeTaxBreakdown: plainDocs ? false : createIncludeTaxBreakdown,
      includeBusinessInfo: plainDocs ? false : createIncludeBusinessInfo,
      locationId: session && !session.branch ? createStorefrontId : undefined,
      items: createItems.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        discountAmountCents: toCents(line.discount),
        unitPriceCents: line.priceOverride.trim() ? toCents(line.priceOverride) / unitFactor(productById.get(line.productId)?.unitConfig ?? null, line.unitCode) : undefined,
        unitCode: line.unitCode,
        isLocallySourced: line.isLocallySourced,
        // line.localCost is what the user typed as the PER-UNIT cost — localCostCents itself is
        // still stored/reported as the line's total (see money.ts's own doc comment), so multiply
        // here rather than changing anything downstream.
        localCostCents:
          line.isLocallySourced && line.localCost.trim() ? unitCostToTotalCents(line.localCost, line.quantity / unitFactor(productById.get(line.productId)?.unitConfig ?? null, line.unitCode)) : undefined,
        localSupplierId: line.localSupplierId,
        taxInclusiveOverride: line.taxInclusiveOverride,
        sectionLabel: line.sectionLabel,
        variantKey: line.variantKey
      })),
      serviceCharges: createServiceCharges.map((charge) => ({
        name: charge.name,
        feeCents: toCents(charge.fee),
        costCents: toCents(charge.cost),
        taxType: charge.taxType,
        taxInclusive: charge.taxInclusive
      })),
      notesSections: createNotesSections
        .filter((section) => section.title.trim())
        .map((section) => ({ title: section.title.trim(), body: section.body })),
      delivery: createDelivery
        ? {
          riderId: createDelivery.riderId,
          recipientName: createDelivery.recipientName,
          country: createDelivery.country,
          town: createDelivery.town,
          physicalAddress: createDelivery.physicalAddress,
          notes: createDelivery.notes,
          feeCents: toCents(createDelivery.fee),
          costCents: toCents(createDelivery.cost)
        }
        : null
    };

    try {
      if (editingQuotationId) {
        const updated = await window.blueLedger.quotation.update(editingQuotationId, payload);
        setCreateOpen(false);
        await loadAll();
        if (viewingQuotation?.id === editingQuotationId) setViewingQuotation(updated);
        showSuccessToast("Quotation updated");
      } else {
        await window.blueLedger.quotation.create(payload);
        setCreateOpen(false);
        await loadAll();
        showSuccessToast("Quotation created");
      }
    } catch (err) {
      const message = getErrorMessage(err, editingQuotationId ? "Failed to update quotation" : "Failed to create quotation");
      setCreateError(message);
      showErrorToast(message);
    } finally {
      setCreateSaving(false);
    }
  }

  const canConvert = viewingQuotation?.status === "accepted" && canEdit;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="relative mt-6 space-y-5 pb-10 pl-4"
    >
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
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal">Quotations</p>
            <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold">
              <ClipboardList className="size-5 text-primary" aria-hidden="true" />
              Price Offers
            </h2>
            <p className="mt-1 text-xs font-semibold text-muted">
              Prepare quotes for customers. 
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canExport && exportRequest && <ExportMenu request={exportRequest} />}
            {canCreate && (
              <Button type="button" onClick={openCreateModal} className="h-9 text-xs">
                <Plus className="mr-1.5 size-4" aria-hidden="true" />
                New Quotation
              </Button>
            )}
          </div>
        </div>

        {(loadError ?? actionError) && (
          <div className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
            {loadError ?? actionError}
          </div>
        )}

        {summary && (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatTile icon={ClipboardList} label="Total Quotations" value={String(summary.totalQuotations)} tone="primary" />
            <StatTile icon={FileText} label="Draft" value={String(summary.draftCount)} tone="warning" />
            <StatTile icon={Send} label="Sent" value={String(summary.sentCount)} tone="accent" />
            <StatTile icon={CheckCircle2} label="Accepted" value={String(summary.acceptedCount)} tone="success" />
            <StatTile icon={AlertTriangle} label="Expired" value={String(summary.expiredCount)} tone="danger" />
            <StatTile icon={ShoppingCart} label="Converted" value={String(summary.convertedCount)} tone="accent" />
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2 border-b border-line pb-3">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setActiveTab(tab.value)}
              className={cn(
                "h-8 rounded-lg px-3 text-xs font-extrabold transition cursor-pointer",
                activeTab === tab.value ? "bg-primary text-white" : "text-muted hover:bg-soft"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block sm:max-w-xs sm:flex-1">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Search</span>
            <div className="relative mt-1.5">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search by quotation #, customer, or salesperson"
                className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition placeholder:font-normal placeholder:text-muted/60 focus:border-accent focus:ring-4 focus:ring-accent/15"
              />
            </div>
          </label>
          <SelectField
            label="Year"
            value={yearFilter}
            onChange={setYearFilter}
            options={yearFilterOptions(availableYears)}
            className="w-32"
          />
          {showStorefrontFilter && (
            <SelectField
              label="Storefront"
              value={locationFilter}
              onChange={setLocationFilter}
              options={[
                { value: "", label: "All Storefronts" },
                ...filterLocations.map((location) => ({ value: location.id, label: location.locationName }))
              ]}
              className="w-44"
            />
          )}
          <label className="block">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">From</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              className="mt-1.5 h-10 rounded-lg border border-line bg-white px-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">To</span>
            <input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              className="mt-1.5 h-10 rounded-lg border border-line bg-white px-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
            />
          </label>
          {(dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom("");
                setDateTo("");
              }}
              className="h-10 rounded-lg border border-line bg-white px-3 text-xs font-bold text-ink shadow-none transition hover:bg-soft cursor-pointer"
            >
              Clear dates
            </button>
          )}
        </div>

        <div className="mt-5">
          {quotations === null ? (
            <div className="flex min-h-[240px] items-center justify-center text-muted">
              <Loader2 className="size-6 animate-spin" aria-hidden="true" />
            </div>
          ) : filteredQuotations && filteredQuotations.length === 0 ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-10 text-center">
              <div className="grid size-14 place-items-center rounded-2xl bg-soft text-primary">
                <ClipboardList className="size-7" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-lg font-extrabold">No quotations found</h3>
              <p className="mt-1 max-w-sm text-sm font-semibold text-muted">
                {quotations.length === 0
                  ? "Create your first quotation to start offering prices to customers."
                  : "Try a different filter or search term."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full table-fixed border-collapse text-sm">
                <colgroup>
                  <col className="w-[11%]" />
                  <col className="w-[11%]" />
                  <col className="w-[10%]" />
                  <col className="w-[8%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                </colgroup>
                <thead>
                  <tr className="bg-primary text-white">
                    <Th>Quotation #</Th>
                    <Th>Salesperson</Th> 
                    <Th>Created</Th>
                    <Th className="text-right">Total Amount</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {(filteredQuotations ?? []).map((quotation) => (
                    <tr
                      key={quotation.id}
                      onClick={() => void openView(quotation.id)}
                      className="cursor-pointer border-t border-line odd:bg-white even:bg-soft/50 hover:bg-soft"
                    >
                      <td className="truncate px-3 py-2.5 text-xs font-bold tabular-nums text-ink">
                        <div className="flex flex-col">
                          <span className="text-muted">{quotation.quotationNumber}</span>
                          <span>{quotation.customerName ?? "Walk-in Customer"}</span>
                        </div>
                      </td>
                      <td className="truncate px-3 py-2.5 text-xs font-semibold text-muted">
                        <div className="flex flex-col">
                          <span>{quotation.employeeName}</span>
                          <span className="text-xs font-bold text-primary">{quotation.locationName}</span>
                        </div>
                      </td>
                      <td className="truncate px-3 py-2.5 text-xs font-semibold text-muted">
                        <div className="flex flex-col">
                          <span>CREATED: {formatDate(quotation.createdAt)}</span>
                          <span>VALID: {formatDate(quotation.validUntil)}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right text-xs font-bold tabular-nums text-ink">
                        {formatCents(quotation.grandTotalCents)}
                      </td>
                      <td className="px-3 py-2.5">
                        <DashedPill tone={statusTone(quotation.status)}>{statusLabel(quotation.status)}</DashedPill>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              void openView(quotation.id);
                            }}
                            aria-label="View quotation"
                            className="grid size-8 place-items-center rounded-lg border border-line text-muted transition hover:bg-soft hover:text-ink cursor-pointer"
                          >
                            <Eye className="size-3.5" aria-hidden="true" />
                          </button>
                          {quotation.hasDeliveryNote && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void openDeliveryNote(quotation);
                              }}
                              aria-label="View delivery note"
                              title="View Delivery Note"
                              className="grid size-8 place-items-center rounded-lg border border-line text-muted transition hover:bg-soft hover:text-primary cursor-pointer"
                            >
                              <Package className="size-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {!quotation.hasDeliveryNote && canEdit && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setAttachingDeliveryQuotation(quotation);
                              }}
                              aria-label="Attach delivery"
                              title="Attach Delivery"
                              className="grid size-8 place-items-center rounded-lg border border-line text-muted transition hover:bg-soft hover:text-primary cursor-pointer"
                            >
                              <PackagePlus className="size-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <Modal
        open={viewingQuotation !== null || viewLoading}
        onClose={closeView}
        title={viewingQuotation?.quotationNumber ?? "Quotation"}
        description="Customer, products, totals, and validity for this price offer."
        widthClassName="max-w-2xl"
      >
        {viewLoading ? (
          <div className="flex min-h-[220px] items-center justify-center text-muted">
            <Loader2 className="size-6 animate-spin" aria-hidden="true" />
          </div>
        ) : viewingQuotation ? (
          <div>
            {notice && (
              <div className="mb-3 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs font-bold text-success">
                {notice}
              </div>
            )}
            {actionError && (
              <div className="mb-3 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">
                {actionError}
              </div>
            )}

            <DashedPill tone={statusTone(viewingQuotation.status)}>{statusLabel(viewingQuotation.status)}</DashedPill>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Customer</p>
                <p className="mt-0.5 truncate text-sm font-bold text-ink">{viewingQuotation.customerName ?? "Walk-in Customer"}</p>
              </div>
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Storefront</p>
                <p className="mt-0.5 truncate text-sm font-bold text-ink">{viewingQuotation.locationName}</p>
              </div>
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Prepared By</p>
                <p className="mt-0.5 truncate text-sm font-bold text-ink">{viewingQuotation.employeeName}</p>
              </div>
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Prepared On</p>
                <p className="mt-0.5 text-sm font-bold text-ink">{formatDate(viewingQuotation.createdAt)}</p>
              </div>
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Valid Until</p>
                <p className="mt-0.5 text-sm font-bold text-ink">{formatDate(viewingQuotation.validUntil)}</p>
              </div>
            </div>

            {!plainDocs && (
<>
            <div className="mt-4">
              <CheckboxField
                label="Include tax information"
                description="Shows the Tax Breakdown section on this quotation's print, download, and share"
                checked={viewingQuotation.includeTaxBreakdown}
                onChange={(checked) => void handleToggleTaxBreakdown(checked)}
              />
            </div>

            <div className="mt-4">
              <CheckboxField
                label="Include storefront information"
                description="Shows the shop name, logo, address, contacts and header/footer text on this quotation. Turn off for a fully anonymous quotation."
                checked={viewingQuotation.includeBusinessInfo}
                onChange={(checked) => void handleToggleBusinessInfo(checked)}
              />
            </div>
</>
)}

            <div className="mt-4">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Products</p>
              <div className="mt-2 space-y-3">
                {groupItemsBySections(presentDocumentPrices(viewingQuotation).items).map((group) => (
                  <div key={group.label ?? "__ungrouped"}>
                    {group.label && (
                      <p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted">{group.label}</p>
                    )}
                    <div className="space-y-1.5">
                      {group.items.map((item) => (
                        <div key={item.id} className="flex items-start justify-between gap-2 rounded-lg border border-line px-3 py-2">
                          <div className="min-w-0">
                            <p className="line-clamp-2 text-sm font-bold leading-snug text-ink" title={item.productName}>
                              {item.productName}
                            </p>
                            <p className="text-[11px] font-semibold text-muted">
                              {displayLine(item).quantity}{item.unitCode ? ` ${item.unitCode}` : ""} x {currency} {formatCents(displayLine(item).unitPriceCents)}{item.discountAmountCents > 0 && ` - ${formatCents(item.discountAmountCents)} discount`}
                            </p>
                          </div>
                          <p className="mt-0.5 flex-none text-sm font-extrabold text-ink">{formatCents(item.lineTotalCents)}</p>
                        </div>
                      ))}
                    </div>
                    {group.label && (
                      <p className="mt-1.5 text-right text-xs font-extrabold text-ink">
                        {group.label} Subtotal: {formatCents(group.subtotalCents)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {viewingQuotation.items.some((item) => item.isLocallySourced) && (
              <div className="mt-4 rounded-lg border border-line bg-soft px-3.5 py-3">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                  Sourced From Another Shop
                </p>
                <p className="mt-0.5 text-[11px] font-semibold text-muted">
                  Internal record only — never shown on the printed/shared quotation.
                </p>
                <div className="mt-2 space-y-1.5">
                  {viewingQuotation.items
                    .filter((item) => item.isLocallySourced)
                    .map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="line-clamp-2 font-bold leading-snug text-ink" title={item.productName}>
                            {item.productName}
                          </p>
                          <p className="truncate text-muted">{item.localSupplierName ?? "No supplier recorded"}</p>
                        </div>
                        <span className="mt-0.5 flex-none font-bold tabular-nums text-ink">
                          Unit Cost {item.localCostCents !== null ? formatCents(Math.round(item.localCostCents / displayLine(item).quantity)) : "—"}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {viewingQuotation.serviceCharges.length > 0 && (
              <div className="mt-4">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Service Charges</p>
                <div className="mt-2 space-y-1.5">
                  {viewingQuotation.serviceCharges.map((charge) => (
                    <div
                      key={charge.id}
                      className="flex items-center justify-between rounded-lg border border-dashed border-line px-3 py-2"
                    >
                      <p className="text-sm font-bold text-ink">{charge.name}</p>
                      <p className="text-sm font-extrabold text-ink">{formatCents(charge.feeCents)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {viewingQuotation.delivery && (
              <div className="mt-4 rounded-lg border border-dashed border-line bg-soft/50 p-3">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Delivery</p>
                <div className="mt-2 grid grid-cols-2 gap-2.5 text-sm">
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Recipient</p>
                    <p className="font-bold text-ink">{viewingQuotation.delivery.recipientName}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Fee</p>
                    <p className="font-bold text-ink">{formatCents(viewingQuotation.delivery.feeCents)}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Address</p>
                    <p className="font-semibold text-ink">
                      {[viewingQuotation.delivery.physicalAddress, viewingQuotation.delivery.town, viewingQuotation.delivery.country]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </div>
                  {viewingQuotation.delivery.riderName && (
                    <div className="col-span-2">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Rider</p>
                      <p className="font-semibold text-ink">
                        {viewingQuotation.delivery.riderName}
                        {viewingQuotation.delivery.riderPhone ? ` · ${viewingQuotation.delivery.riderPhone}` : ""}
                      </p>
                    </div>
                  )}
                </div>
                <Button
                  type="button"
                  onClick={() => void openDeliveryNote(viewingQuotation)}
                  className="mt-3 h-8 w-full border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
                >
                  <Package className="mr-1.5 size-3.5" aria-hidden="true" />
                  View Delivery Note
                </Button>
              </div>
            )}

            {!viewingQuotation.delivery && canEdit && (
              <div className="mt-4">
                <Button
                  type="button"
                  onClick={() => setAttachingDeliveryQuotation(viewingQuotation)}
                  className="h-9 w-full border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
                >
                  <PackagePlus className="mr-1.5 size-3.5" aria-hidden="true" />
                  Attach Delivery
                </Button>
              </div>
            )}

            {viewingQuotation.notes && (
              <div className="mt-4 rounded-lg border border-line bg-soft px-3.5 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Notes</p>
                <p className="mt-1 whitespace-pre-line text-sm font-semibold text-ink">{viewingQuotation.notes}</p>
              </div>
            )}

            {viewingQuotation.notesSections.map((section, index) => (
              <div key={index} className="mt-4 rounded-lg border border-line bg-soft px-3.5 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">{section.title}</p>
                <p className="mt-1 whitespace-pre-line text-sm font-semibold text-ink">{section.body}</p>
              </div>
            ))}

            <div className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Subtotal</span>
                <span className="font-bold tabular-nums">{formatCents(viewingQuotation.includeTaxBreakdown ? viewingQuotation.subtotalCents : presentDocumentPrices(viewingQuotation).items.reduce((sum, item) => sum + item.lineTotalCents + item.discountAmountCents, 0))}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Discount</span>
                <span className="font-bold tabular-nums">-{formatCents(presentDocumentPrices(viewingQuotation).discountAmountCents)}</span>
              </div>
              {viewingQuotation.serviceCharges.length > 0 && (
                <div className="flex justify-between text-muted">
                  <span className="font-semibold">Service Charges</span>
                  <span className="font-bold tabular-nums">
                    {formatCents(viewingQuotation.serviceCharges.reduce((sum, charge) => sum + charge.lineTotalCents, 0))}
                  </span>
                </div>
              )}
              {viewingQuotation.delivery && viewingQuotation.delivery.feeCents > 0 && (
                <div className="flex justify-between text-muted">
                  <span className="font-semibold">Delivery Fee</span>
                  <span className="font-bold tabular-nums">{formatCents(viewingQuotation.delivery.feeCents)}</span>
                </div>
              )}
              {viewingQuotation.includeTaxBreakdown &&
                computeAddedTaxCents(withTaxableServiceCharges(viewingQuotation.items, viewingQuotation.serviceCharges)) > 0 && (
                  <div className="flex justify-between text-muted">
                    <span className="font-semibold">Total Tax</span>
                    <span className="font-bold tabular-nums">
                      {formatCents(
                        computeAddedTaxCents(withTaxableServiceCharges(viewingQuotation.items, viewingQuotation.serviceCharges))
                      )}
                    </span>
                  </div>
                )}
              <div className="flex justify-between text-base font-extrabold text-ink">
                <span>Total</span>
                <span>{formatCents(viewingQuotation.grandTotalCents)}</span>
              </div>
            </div>

            <TaxBreakdownTable
              breakdown={computeTaxBreakdown(withTaxableServiceCharges(viewingQuotation.items, viewingQuotation.serviceCharges))}
              tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
            />

            <div className="mt-4 grid grid-cols-3 gap-2">
              <Button
                type="button"
                onClick={() => void handlePrint()}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                Print
              </Button>
              <Button
                type="button"
                onClick={() => void handlePreview()}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
                Preview
              </Button>
              {mayExport && (
              <Button
                type="button"
                onClick={() => setSharing(true)}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                <Share2 className="mr-1.5 size-3.5" aria-hidden="true" />
                Share
              </Button>
              )}
            </div>

            <Button
              type="button"
              onClick={() => void handlePrintThermal()}
              disabled={printingThermal}
              title="For shops with only a narrow thermal receipt printer — no A4 printer needed."
              className="mt-2 h-9 w-full border border-line bg-white text-xs text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
            >
              {printingThermal ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Receipt className="mr-1.5 size-3.5" aria-hidden="true" />
              )}
              Print via Receipt Printer
            </Button>

            <ShareModal
              open={sharing}
              onClose={() => setSharing(false)}
              entity="quotation"
              entityId={viewingQuotation.id}
              documentLabel={`Quotation ${viewingQuotation.quotationNumber}`}
              customerId={viewingQuotation.customerId}
              hasDeliveryNote={viewingQuotation.delivery !== null}
            />

            {canEdit && (viewingQuotation.status === "draft" || viewingQuotation.status === "expired") && (
              <div className={cn("mt-2 grid gap-2", viewingQuotation.status === "draft" ? "grid-cols-2" : "grid-cols-1")}>
                <Button
                  type="button"
                  onClick={() => openEditQuotation(viewingQuotation)}
                  className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
                >
                  <FileText className="mr-1.5 size-3.5" aria-hidden="true" />
                  {viewingQuotation.status === "expired" ? "Edit / Extend Expiry" : "Edit Quotation"}
                </Button>
                {viewingQuotation.status === "draft" && (
                  <Button type="button" onClick={() => void handleSetStatus("sent")} className="h-9 text-xs">
                    <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                    Mark as Sent
                  </Button>
                )}
              </div>
            )}

            {canEdit && (viewingQuotation.status === "sent" || viewingQuotation.status === "draft") && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  onClick={() => void handleSetStatus("accepted")}
                  className="h-9 border border-success/40 bg-white text-xs text-success shadow-none hover:bg-success/10"
                >
                  <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                  Accepted
                </Button>
                <Button
                  type="button"
                  onClick={() => void handleSetStatus("rejected")}
                  className="h-9 border border-danger/30 bg-white text-xs text-danger shadow-none hover:bg-danger-soft"
                >
                  <XCircle className="mr-1.5 size-3.5" aria-hidden="true" />
                  Rejected
                </Button>
              </div>
            )}

            {canConvert && canDirectInvoice && (
              <div className="mt-3 rounded-lg border border-line bg-soft p-3">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Convert Quotation</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {!orderApprovals && (
                  <Button type="button" onClick={() => void openConvert("sale")} className="h-9 text-xs">
                    <ShoppingCart className="mr-1.5 size-3.5" aria-hidden="true" />
                    Convert to Sale
                  </Button>
                  )}
                  <Button
                    type="button"
                    onClick={() => void openConvert("invoice")}
                    className="h-9 border border-primary/40 bg-white text-xs text-primary shadow-none hover:bg-primary/10"
                  >
                    <FileText className="mr-1.5 size-3.5" aria-hidden="true" />
                    Convert to Invoice
                  </Button>
                </div>
              </div>
            )}

            {viewingQuotation.status === "converted" && viewingQuotation.convertedAt && (
              <div className="mt-3 rounded-lg border border-success/30 bg-success/10 px-3.5 py-2.5 text-xs font-bold text-success">
                Converted on {formatDate(viewingQuotation.convertedAt)}.
              </div>
            )}

            {canDelete && viewingQuotation.status === "draft" && (
              <div className="mt-2">
                <Button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="h-9 w-full border border-danger/30 bg-white text-xs text-danger shadow-none hover:bg-danger-soft"
                >
                  <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                  Delete Draft
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={viewingDelivery !== null || deliveryLoading}
        onClose={() => setViewingDelivery(null)}
        title={viewingDelivery?.delivery.deliveryNoteNumber ?? "Delivery Note"}
        description="Print, download, share, or mark this delivery as delivered."
        widthClassName="max-w-lg"
      >
        {deliveryLoading ? (
          <div className="flex min-h-[160px] items-center justify-center text-muted">
            <Loader2 className="size-6 animate-spin" aria-hidden="true" />
          </div>
        ) : viewingDelivery && tenantContext ? (
          <DeliveryNotePreview
            delivery={viewingDelivery.delivery}
            tenant={tenantContext}
            locationId={viewingDelivery.locationId}
            sourceDocumentLabel="Quotation"
            sourceDocumentNumber={viewingDelivery.sourceNumber}
            parentEntity="quotation"
            parentEntityId={viewingDelivery.quotationId}
            onDeliveredChange={(next) => setViewingDelivery((prev) => (prev ? { ...prev, delivery: next } : prev))}
          />
        ) : null}
      </Modal>

      {attachingDeliveryQuotation && (
        <AttachDeliveryModal
          parentEntity="quotation"
          parentId={attachingDeliveryQuotation.id}
          customerName={attachingDeliveryQuotation.customerName}
          onClose={() => setAttachingDeliveryQuotation(null)}
          onAttached={() => {
            setAttachingDeliveryQuotation(null);
            showSuccessToast("Delivery attached");
            if (viewingQuotation?.id === attachingDeliveryQuotation.id) void refreshViewing(attachingDeliveryQuotation.id);
            void loadAll();
          }}
        />
      )}

      <Modal
        open={convertSaleOpen}
        onClose={closeConvert}
        title="Convert to Sale"
        description="Completes a retail sale now, using this quotation's quoted prices."
        widthClassName="max-w-lg"
      >
        <form onSubmit={submitConvertToSale}>
          {convertError && (
            <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
              {convertError}
            </div>
          )}

          {stockCheckLoading ? (
            <div className="flex min-h-[100px] items-center justify-center text-muted">
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            </div>
          ) : (
            stockCheck && (
              <div className="space-y-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Live Stock Check</p>
                {stockCheck.map((item) => (
                  <div
                    key={item.productId}
                    className={cn(
                      "flex items-start justify-between gap-2 rounded-lg border px-3 py-2",
                      lineSufficient(item) ? "border-line" : "border-danger/40 bg-danger-soft"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-bold leading-snug text-ink" title={item.productName}>
                        {item.productName}
                      </p>
                      <p className="text-[11px] font-semibold text-muted">
                        Requested {item.requestedQuantity} · Available {item.availableQuantity}
                        {!lineSufficient(item) && " · Insufficient stock"}
                        {!convertSourced[item.productId] && quantityEdits[item.productId] === 0 && " · Will be left off"}
                      </p>
                      {(() => {
                        const sourced = convertSourced[item.productId];
                        return (
                          <div className="mt-1">
                            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-muted" title="Buy this line from another shop on the spot instead of taking it from your own stock">
                              <input
                                type="checkbox"
                                checked={Boolean(sourced)}
                                onChange={() => toggleConvertSourced(item.productId)}
                                className="size-3.5 accent-accent"
                              />
                              Sourced from another shop
                            </label>
                            {sourced && (
                              <div className="mt-1.5 grid gap-2 rounded-md bg-soft/60 p-2 sm:grid-cols-2">
                                <label className="block text-[11px] font-extrabold text-ink">
                                  Unit Cost <span className="text-danger">*</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={sourced.unitCost}
                                    onChange={(event) => updateConvertSourced(item.productId, { unitCost: event.target.value })}
                                    placeholder="0.00"
                                    className="mt-1 h-8 w-full rounded-md border border-line bg-white px-2 text-xs font-semibold outline-none focus:border-accent"
                                  />
                                  {sourced.unitCost.trim() && (
                                    <span className="mt-0.5 block text-[10px] font-semibold text-muted">
                                      Total for {item.requestedQuantity}: {formatCents(unitCostToTotalCents(sourced.unitCost, item.requestedQuantity))}
                                    </span>
                                  )}
                                </label>
                                <div className="text-[11px]">
                                  <p className="font-extrabold text-ink">Local supplier</p>
                                  <SupplierPicker
                                    suppliers={suppliers}
                                    value={sourced.supplierId}
                                    onChange={(supplierId) => updateConvertSourced(item.productId, { supplierId })}
                                    onSupplierCreated={(supplier) => setSuppliers((prev) => [...prev, supplier])}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                    {!lineSufficient(item) && (
                      <input
                        type="number"
                        min={0}
                        max={item.availableQuantity}
                        value={quantityEdits[item.productId] ?? item.availableQuantity}
                        onChange={(event) =>
                          setQuantityEdits((prev) => ({ ...prev, [item.productId]: Number(event.target.value) }))
                        }
                        className="mt-0.5 h-8 w-16 flex-none rounded-md border border-danger/40 text-center text-xs font-bold outline-none focus:border-danger"
                      />
                    )}
                  </div>
                ))}
                {hasInsufficientStock && (
                  <p className="text-[11px] font-bold text-danger">
                    Adjust quantities to the available amount (0 leaves a line off), or mark it sourced from another shop, before completing the sale.
                  </p>
                )}
                {hasMissingSourcedCost && (
                  <p className="text-[11px] font-bold text-danger">Enter the unit cost for every line sourced from another shop.</p>
                )}
              </div>
            )
          )}

          <SelectField
            label="Payment Method"
            value={convertPaymentMethodId}
            onChange={setConvertPaymentMethodId}
            options={[
              { value: "", label: "Select payment method" },
              ...activePaymentMethods.map((method) => ({ value: method.id, label: method.name }))
            ]}
            className="mt-4"
          />
          {selectedConvertMethod?.requiresReference && (
            <Field
              label="Reference"
              value={convertPaymentReference}
              onChange={setConvertPaymentReference}
              placeholder="e.g. M-Pesa code, transaction ID"
              required
              className="mt-4"
            />
          )}
          {selectedConvertMethod?.code === "MPESA" && viewingQuotation && convertMpesaState && mpesaVerificationActive(convertMpesaState) && (
            <MpesaVerifyControl
              locationId={viewingQuotation.locationId}
              state={convertMpesaState}
              amountCents={viewingQuotation.grandTotalCents}
              code={convertPaymentReference}
              claimKey={convertClaimKey}
              verifications={convertMpesaVerifications}
              onUseCode={setConvertPaymentReference}
              onVerified={(code, record) => setConvertMpesaVerifications((prev) => ({ ...prev, [mpesaCodeKey(code)]: record }))}
            />
          )}
          {selectedConvertMethod?.code === "MPESA" &&
            convertMpesaState?.mode === "strict" &&
            convertMpesaState.available &&
            mpesaStatusForCode(convertMpesaVerifications, convertPaymentReference) !== "verified" && (
              <p className="mt-2 text-[11px] font-bold text-danger">Verify this M-Pesa code before converting.</p>
            )}
          <Field
            label="Amount Received (optional)"
            type="number"
            value={convertAmountReceived}
            onChange={setConvertAmountReceived}
            placeholder="0.00"
            className="mt-4"
          />

          <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
            <Button type="button" onClick={closeConvert} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={convertSaving || !convertPaymentMethodId || hasInsufficientStock || hasMissingSourcedCost}
              className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50"
            >
              {convertSaving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
              {convertSaving ? "Converting..." : "Complete Sale"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={convertInvoiceOpen}
        onClose={closeConvert}
        title="Convert to Invoice"
        description="Creates an unpaid invoice using this quotation's quoted prices."
        widthClassName="max-w-lg"
      >
        <form onSubmit={submitConvertToInvoice}>
          {convertError && (
            <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
              {convertError}
            </div>
          )}

          {canChooseStockSource && (
            <p className="mb-3 text-[11px] font-semibold text-muted">
              Choose where each line's stock comes from — this storefront, or straight from the Main Store (this storefront's earmarked stock first, then unallocated). No transfer needed.
            </p>
          )}

          {stockCheckLoading ? (
            <div className="flex min-h-[100px] items-center justify-center text-muted">
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            </div>
          ) : (
            stockCheck && (
              <div className="space-y-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Live Stock Check</p>
                {stockCheck.map((item) => (
                  <div
                    key={item.productId}
                    className={cn(
                      "flex items-start justify-between gap-2 rounded-lg border px-3 py-2",
                      lineSufficient(item) ? "border-line" : "border-danger/40 bg-danger-soft"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-bold leading-snug text-ink" title={item.productName}>
                        {item.productName}
                      </p>
                      <p className="text-[11px] font-semibold text-muted">
                        Requested {item.requestedQuantity} · Available {lineAvailable(item)}
                        {lineSourceFor(item.productId) === "main_store" ? " at Main Store" : ""}
                        {!lineSufficient(item) && " · Insufficient stock"}
                        {!convertSourced[item.productId] && quantityEdits[item.productId] === 0 && " · Will be left off the invoice"}
                      </p>
                      {canChooseStockSource && item.mainStoreAvailableQuantity !== null && !convertSourced[item.productId] && (
                        <select
                          value={lineSourceFor(item.productId)}
                          onChange={(event) => setConvertLineSource(item, event.target.value as InvoiceStockSource)}
                          aria-label={`Stock source for ${item.productName}`}
                          className="mt-1 h-7 rounded-md border border-line px-1 text-[11px] font-semibold outline-none focus:border-accent"
                        >
                          <option value="storefront">Storefront ({item.availableQuantity})</option>
                          <option value="main_store">Main Store ({item.mainStoreAvailableQuantity})</option>
                        </select>
                      )}
                      {(() => {
                        const sourced = convertSourced[item.productId];
                        return (
                          <div className="mt-1">
                            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-muted" title="Buy this line from another shop on the spot instead of taking it from your own stock">
                              <input
                                type="checkbox"
                                checked={Boolean(sourced)}
                                onChange={() => toggleConvertSourced(item.productId)}
                                className="size-3.5 accent-accent"
                              />
                              Sourced from another shop
                            </label>
                            {sourced && (
                              <div className="mt-1.5 grid gap-2 rounded-md bg-soft/60 p-2 sm:grid-cols-2">
                                <label className="block text-[11px] font-extrabold text-ink">
                                  Unit Cost <span className="text-danger">*</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={sourced.unitCost}
                                    onChange={(event) => updateConvertSourced(item.productId, { unitCost: event.target.value })}
                                    placeholder="0.00"
                                    className="mt-1 h-8 w-full rounded-md border border-line bg-white px-2 text-xs font-semibold outline-none focus:border-accent"
                                  />
                                  {sourced.unitCost.trim() && (
                                    <span className="mt-0.5 block text-[10px] font-semibold text-muted">
                                      Total for {item.requestedQuantity}: {formatCents(unitCostToTotalCents(sourced.unitCost, item.requestedQuantity))}
                                    </span>
                                  )}
                                </label>
                                <div className="text-[11px]">
                                  <p className="font-extrabold text-ink">Local supplier</p>
                                  <SupplierPicker
                                    suppliers={suppliers}
                                    value={sourced.supplierId}
                                    onChange={(supplierId) => updateConvertSourced(item.productId, { supplierId })}
                                    onSupplierCreated={(supplier) => setSuppliers((prev) => [...prev, supplier])}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                    {!lineSufficient(item) && (
                      <input
                        type="number"
                        min={0}
                        max={lineAvailable(item)}
                        value={quantityEdits[item.productId] ?? lineAvailable(item)}
                        onChange={(event) =>
                          setQuantityEdits((prev) => ({ ...prev, [item.productId]: Number(event.target.value) }))
                        }
                        className="mt-0.5 h-8 w-16 flex-none rounded-md border border-danger/40 text-center text-xs font-bold outline-none focus:border-danger"
                      />
                    )}
                  </div>
                ))}
                {hasInsufficientStock && (
                  <p className="text-[11px] font-bold text-danger">
                    Adjust quantities to the available amount (0 leaves a line off), or mark it sourced from another shop, before completing the invoice.
                  </p>
                )}
                {hasMissingSourcedCost && (
                  <p className="text-[11px] font-bold text-danger">Enter the unit cost for every line sourced from another shop.</p>
                )}
              </div>
            )
          )}

          {viewingQuotation && !viewingQuotation.customerId && (
            <div className="mt-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
                  Bill To <span className="text-danger">*</span>
                </span>
                <button
                  type="button"
                  onClick={() => setQuickCreateCustomerOpen(true)}
                  className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  New Customer
                </button>
              </div>
              <p className="mt-0.5 text-[11px] font-semibold text-muted">
                This quotation was for a walk-in — an invoice needs a real customer to bill and track the balance against.
              </p>
              <div className="mt-1.5 text-sm">
                <select
                  value={convertCustomerId}
                  onChange={(event) => setConvertCustomerId(event.target.value)}
                  className="h-10 w-full rounded-lg border border-line bg-white px-3 font-semibold text-ink outline-none transition focus:border-accent"
                >
                  <option value="">Select a customer…</option>
                  {customers
                    .filter((customer) => customer.status === "active")
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                        {customer.phone ? ` — ${customer.phone}` : ""}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          )}

          <Field label="Due Date" type="date" value={convertDueDate} onChange={setConvertDueDate} required className="mt-4" />

          <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
            <Button type="button" onClick={closeConvert} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={convertSaving || hasInsufficientStock || hasMissingSourcedCost || (!viewingQuotation?.customerId && !convertCustomerId)}
              className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50"
            >
              {convertSaving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
              {convertSaving ? "Converting..." : "Create Invoice"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={editingQuotationId ? "Edit Quotation" : "New Quotation"}
        description={
          editingQuotationId
            ? "Only available while this quotation is still a draft — items are re-priced from scratch on save."
            : "A price offer for a customer — nothing here affects stock or payments until it's converted."
        }
        widthClassName="max-w-7xl"
      >
        <form onSubmit={submitCreateQuotation}>
          <div className="grid gap-6 lg:h-[calc(88vh-9rem)] lg:grid-cols-[minmax(0,4fr)_minmax(0,6fr)] lg:grid-rows-1">
            <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:pr-2">
          {createError && (
            <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
              {createError}
            </div>
          )}

          {!editingQuotationId && session && !session.branch && (
            <div className="mb-4">
              <StorefrontPicker value={createStorefrontId} onChange={setCreateStorefrontId} />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Customer</span>
              <button
                type="button"
                onClick={() => setQuickCreateCustomerOpen(true)}
                className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
              >
                <Plus className="size-3" aria-hidden="true" />
                New Customer
              </button>
            </div>
            {createCustomerChosen ? (
              <div className="mt-1.5 flex items-center justify-between rounded-lg border border-line bg-soft px-3.5 py-2.5">
                <div>
                  <p className="text-sm font-extrabold text-ink">{selectedCreateCustomer ? selectedCreateCustomer.name : "Walk-in Customer"}</p>
                  {selectedCreateCustomer && <p className="text-[11px] font-semibold text-muted">{selectedCreateCustomer.phone}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCreateCustomerId(null);
                    setCreateCustomerChosen(false);
                  }}
                  className="text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
                >
                  Change
                </button>
              </div>
            ) : (
              <div className="relative mt-1.5">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(event) => setCustomerSearch(event.target.value)}
                  placeholder="Search by name or phone — or keep it as a walk-in quotation."
                  className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                />
                <div className="mt-1.5 max-h-48 overflow-y-auto rounded-lg border border-line bg-white shadow-soft">
                  <button
                    type="button"
                    onClick={() => {
                      setCreateCustomerId(null);
                      setCreateCustomerChosen(true);
                      setCustomerSearch("");
                    }}
                    className="flex w-full items-center px-3.5 py-2 text-left text-sm font-extrabold text-teal hover:bg-teal/10 cursor-pointer"
                  >
                    Walk-in Customer
                  </button>
                  {filteredCustomers.map((customer) => (
                    <button
                      key={customer.id}
                      type="button"
                      onClick={() => {
                        setCreateCustomerId(customer.id);
                        setCreateCustomerChosen(true);
                        setCustomerSearch("");
                      }}
                      className="flex w-full items-center justify-between border-t border-line px-3.5 py-2 text-left text-sm hover:bg-soft cursor-pointer"
                    >
                      <span className="font-bold text-ink">{customer.name}</span>
                      <span className="text-xs font-semibold text-muted">{customer.phone}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="mt-4">
            <Field label="Valid Until" type="date" value={createValidUntil} onChange={setCreateValidUntil} />
            <p className="mt-1 text-[11px] font-semibold text-muted">
              {createValidUntil
                ? "This quotation will show as expired after this date."
                : "Leave blank and this quotation never expires."}
              {createValidUntil && (
                <button
                  type="button"
                  onClick={() => setCreateValidUntil("")}
                  className="ml-2 font-extrabold uppercase tracking-wider text-accent hover:underline"
                >
                  Clear
                </button>
              )}
            </p>
          </div>

          <TextAreaField label="Notes" value={createNotes} onChange={setCreateNotes} className="mt-4" rows={2} />

          <div className="mt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Additional Notes Sections</span>
              <button
                type="button"
                onClick={addCreateNotesSection}
                className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
              >
                <Plus className="size-3" aria-hidden="true" />
                Add Section
              </button>
            </div>
            {createNotesSections.map((section) => (
              <div key={section.key} className="rounded-lg border border-line p-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={section.title}
                    onChange={(event) => updateCreateNotesSectionTitle(section.key, event.target.value)}
                    placeholder="Section title — e.g. Installation Instructions"
                    className="h-8 flex-1 rounded-md border border-line px-2.5 text-xs font-bold outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => removeCreateNotesSection(section.key)}
                    className="text-[11px] font-extrabold uppercase text-danger hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
                <textarea
                  value={section.body}
                  onChange={(event) => updateCreateNotesSectionBody(section.key, event.target.value)}
                  rows={2}
                  placeholder="One point per line"
                  className="mt-2 w-full rounded-md border border-line px-2.5 py-2 text-xs font-semibold outline-none focus:border-accent"
                />
              </div>
            ))}
          </div>

          {/* Custom profile feature "plainOrderDocuments": always off, never offered. */}
          {!plainDocs && (
<>
          <div className="mt-4">
            <CheckboxField
              label="Include tax information"
              description="Shows the Tax Breakdown section on this quotation's print, download, and share — can still be changed later from the quotation's own detail view"
              checked={createIncludeTaxBreakdown}
              onChange={setCreateIncludeTaxBreakdown}
            />
          </div>

          <div className="mt-4">
            <CheckboxField
              label="Include storefront information"
              description="Shows the shop name, logo, address, contacts and header/footer text on this quotation — can still be changed later from the quotation's own detail view"
              checked={createIncludeBusinessInfo}
              onChange={setCreateIncludeBusinessInfo}
            />
          </div>
</>
)}

          <ExtraChargesSection
            serviceCharges={createServiceCharges}
            onServiceChargesChange={setCreateServiceCharges}
            delivery={createDelivery}
            onDeliveryChange={setCreateDelivery}
            customerName={selectedCreateCustomer?.name ?? ""}
            tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
          />

          <TaxBreakdownTable
            breakdown={computeTaxBreakdown(
              withTaxableServiceCharges(
                createLinePricing.map((entry) => ({
                  unitPriceCents: entry.pricing.unitPriceCents,
                  quantity: entry.line.quantity,
                  discountAmountCents: entry.pricing.discountAmountCents,
                  taxType: entry.product.taxType,
                  taxAmountCents: entry.pricing.taxCents,
                  lineTotalCents: entry.pricing.lineTotalCents
                })),
                createTotals.preparedCharges
              )
            )}
            tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
          />
            </div>

          <div className="flex min-h-0 flex-col rounded-lg border border-line lg:h-full">
            <div className="flex-none space-y-1.5 border-b border-line bg-soft/60 px-3 py-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Items ({createLinePricing.length})</p>
                <button
                  type="button"
                  onClick={() => {
                  // Without a storefront, the popup has nowhere to seed opening stock — its own
                  // Stock Quantity field just silently doesn't render (see
                  // QuickCreateProductModal's storefrontId prop). Same guard/message as
                  // submitting the quotation itself (below), just earlier.
                  if (session && !session.branch && !createStorefrontId) {
                    const message = "Choose a storefront above before adding a new product";
                    setCreateError(message);
                    showErrorToast(message);
                    return;
                  }
                  setQuickCreateProductOpen(true);
                }}
                  className="flex items-center gap-1 text-[11px] font-extrabold uppercase text-accent hover:underline cursor-pointer"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  New Product
                </button>
              </div>
              {/* Search + the section new products land in, on one line. A real <select> (not a
                  free-text+datalist input) so picking any option — including one you'd already used —
                  always takes effect immediately; see isAddingNewSection's own doc comment. */}
              {/* text-xs/text-sm sit on wrappers: the global `select, input { font: inherit }` rule beats a control's own size utility. */}
              <div className="flex items-center gap-1.5 text-xs">
                <div className="relative min-w-0 flex-1 text-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(event) => setProductSearch(event.target.value)}
                    placeholder="Search product by name or SKU"
                    className="h-9 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                  />
                  {filteredCreateProducts.length > 0 && (
                    <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-line bg-white shadow-soft">
                      {filteredCreateProducts.map((product) => (
                        <button
                          key={product.id}
                          type="button"
                          onClick={() => addCreateLine(product)}
                          className="flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-soft cursor-pointer"
                        >
                          <span className="font-bold text-ink">{product.name}</span>
                          <span className="text-xs font-semibold text-muted">{formatCents(displayPriceCents(product.sellingPriceCents, product.unitConfig))}{priceUnitSuffix(product.unitConfig)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <select
                  value={isAddingNewSection ? "__new__" : activeSectionLabel}
                  onChange={(event) => handleSectionSelectChange(event.target.value)}
                  title="Section that newly added products go into"
                  className="h-9 w-40 flex-none rounded-lg border border-line bg-white px-2 text-xs font-semibold text-ink outline-none transition focus:border-accent"
                >
                  <option value="">No section</option>
                  {sectionLabelOptions.map((label) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                  <option value="__new__">+ New section…</option>
                </select>
              </div>
              {isAddingNewSection && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    autoFocus
                    value={newSectionNameDraft}
                    onChange={(event) => setNewSectionNameDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        startNewSection();
                      }
                    }}
                    placeholder="New section name — e.g. Lighting"
                    className="h-8 flex-1 rounded-md border border-line bg-white px-2.5 text-xs font-semibold text-ink outline-none transition focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={startNewSection}
                    disabled={!newSectionNameDraft.trim()}
                    className="text-[11px] font-extrabold uppercase text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>
            <div className="max-h-[24rem] min-h-[8rem] flex-1 space-y-3 overflow-y-auto bg-soft/30 p-2 lg:max-h-none">
              {createLinePricing.length === 0 ? (
                <p className="p-1 text-xs font-semibold text-muted">No products added yet — search above to add one.</p>
              ) : (
                groupedCreateLines.map((group) => (
                  <div key={group.label ?? "__ungrouped"} className="space-y-1.5">
                    {group.label && (
                      <p className="px-1 text-[10px] font-extrabold uppercase tracking-wide text-muted">
                        {group.label} — Subtotal {formatCents(group.subtotalCents)}
                      </p>
                    )}
                    {group.items.map(({ line, product, pricing }) => {
                      const belowMinimum =
                        line.priceOverride.trim() !== "" && isPriceBelowMinimum(lineOverrideCents(line, product, toCents) as number, product.minimumPriceCents);
                      const taxConfig = {
                        vatRatePercent: tenantContext?.vatRatePercent ?? 16,
                        pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true
                      };
                      return (
                        <div key={line.key} className="rounded-lg border border-line bg-white px-2.5 py-2 shadow-sm">
                          {/* Line 1: what it is, what it costs, what it totals — plus remove. */}
                          <div className="flex items-center gap-2">
                            <p className="min-w-0 flex-1 truncate text-xs leading-tight" title={line.name}>
                              <span className="font-extrabold text-ink">{line.name}</span>
                              <span className="ml-1.5 text-[10px] font-semibold text-muted">@ {formatCents(linePriceInSaleUnit(pricing.unitPriceCents, product, line.unitCode))}{line.unitCode ? `/${line.unitCode}` : ""}</span>
                              {belowMinimum && (
                                <span className="ml-1.5 text-[10px] font-bold text-danger">Below min {fromCents(product.minimumPriceCents)}</span>
                              )}
                            </p>
                            <span className="flex-none text-sm font-extrabold tabular-nums text-ink">{formatCents(pricing.lineTotalCents)}</span>
                            <button
                              type="button"
                              onClick={() => removeCreateLine(line.key)}
                              aria-label="Remove item"
                              title="Remove"
                              className="grid size-7 flex-none place-items-center rounded-md bg-danger/10 text-danger transition hover:bg-danger/20 cursor-pointer"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          {/* Line 2: stock at EACH location this line can draw from — never a combined total,
                              since the user picks the source right below. */}
                          {(() => {
                            const storefrontBalance = effectiveCreateLocationId
                              ? createLineStock.get(line.productId)?.find((b) => b.locationId === effectiveCreateLocationId)
                              : undefined;
                            const mainStoreQuantity = createMainStoreAvailability.get(line.productId);
                            const activeSource: InvoiceStockSource | null = line.isLocallySourced ? null : null;
                            const pills: Array<{ key: InvoiceStockSource; label: string; quantity: number; title: string }> = [];
                            if (storefrontBalance) {
                              pills.push({
                                key: "storefront",
                                label: storefrontBalance.locationName,
                                quantity: storefrontBalance.quantity,
                                title: `On ${storefrontBalance.locationName}'s own shelf`
                              });
                            }
                            if (mainStoreQuantity !== undefined) {
                              pills.push({
                                key: "main_store",
                                label: "Main Store",
                                quantity: mainStoreQuantity,
                                title: "What the Main Store can supply this storefront — its earmarked stock plus unallocated stock"
                              });
                            }
                            if (pills.length === 0) return null;
                            return (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                {pills.map((pill) => {
                                  const active = activeSource === pill.key;
                                  const short = active && pill.quantity < line.quantity;
                                  return (
                                    <span
                                      key={pill.key}
                                      title={pill.title}
                                      className={cn(
                                        "inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide",
                                        short ? "border-danger text-danger" : "border-accent text-accent",
                                        active ? (short ? "bg-danger/10" : "bg-accent/10") : "bg-white"
                                      )}
                                    >
                                      {pill.label}: <span className="tabular-nums">{pill.quantity}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            );
                          })()}
                          {/* Line 3: every per-line control. text-[11px] sits on the row because the
                              global `select { font: inherit }` rule (globals.css) beats a select's own
                              text size utility. */}
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                            <label className="flex items-center gap-1 text-[10px] font-bold text-muted">
                              Qty
                              <LineQuantityField
                                product={product}
                                quantity={line.quantity}
                                unitCode={line.unitCode}
                                onQuantityChange={(quantity) => updateCreateQuantity(line.key, quantity)}
                                onUnitChange={(unitCode, quantity) => updateCreateLineUnit(line.key, unitCode, quantity)}
                              />
                            </label>
                            <label
                              className="flex items-center gap-1 text-[10px] font-bold text-muted"
                              title="Override this line's unit price for this document only — the product's own price is never changed"
                            >
                              Price
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={line.priceOverride}
                                onChange={(event) => updateCreatePriceOverride(line.key, event.target.value)}
                                placeholder={fromCents(linePriceInSaleUnit(pricing.unitPriceCents, product, line.unitCode))}
                                className={cn(
                                  "h-7 w-20 rounded-md border px-1.5 text-right text-xs font-semibold outline-none focus:border-accent",
                                  belowMinimum ? "border-danger text-danger" : "border-line"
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
                                onChange={(event) => updateCreateDiscount(line.key, event.target.value)}
                                className="h-7 w-16 rounded-md border border-line px-1.5 text-right text-xs font-semibold outline-none focus:border-accent"
                              />
                            </label>
                            {product.taxType !== "vat" ? (
                              (() => {
                                const badge = taxModeBadgeLabel(product, taxConfig);
                                return <DashedPill tone={badge.tone}>{badge.label}</DashedPill>;
                              })()
                            ) : (
                              (() => {
                                const effectiveInclusive =
                                  line.taxInclusiveOverride ?? resolveProductTaxConfig(product, taxConfig).pricesTaxInclusive;
                                const badge = taxModeBadgeLabel({ ...product, pricesTaxInclusive: effectiveInclusive }, taxConfig);
                                return (
                                  <button
                                    type="button"
                                    onClick={() => toggleCreateTaxInclusiveOverride(line.key, effectiveInclusive)}
                                    title="Switch this line's VAT pricing for this quotation only"
                                    className="cursor-pointer"
                                  >
                                    <DashedPill tone={badge.tone}>{badge.label}</DashedPill>
                                  </button>
                                );
                              })()
                            )}
                            <label
                              className="flex cursor-pointer items-center gap-1 text-[10px] font-bold text-muted"
                              title="Sourced from another shop on the spot — not taken from this shop's own stock"
                            >
                              <input
                                type="checkbox"
                                checked={line.isLocallySourced}
                                onChange={() => toggleCreateLocallySourced(line.key)}
                                className="size-3.5 accent-accent"
                              />
                              Sourced
                            </label>
                            <select
                              value={line.sectionLabel ?? ""}
                              onChange={(event) => updateCreateSectionLabel(line.key, event.target.value || null)}
                              title="Section"
                              aria-label="Section"
                              className="h-7 w-[6.5rem] rounded-md border border-line bg-white px-1 text-[11px] font-semibold outline-none focus:border-accent"
                            >
                              <option value="">No section</option>
                              {existingSectionLabels.map((label) => (
                                <option key={label} value={label}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {line.isLocallySourced && (
                            <div className="mt-1.5 grid gap-2 rounded-md bg-soft/60 p-2 sm:grid-cols-2">
                              <label className="block text-xs font-extrabold text-ink">
                                Unit Cost
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={line.localCost}
                                  onChange={(event) => updateCreateLocalCost(line.key, event.target.value)}
                                  placeholder="0.00"
                                  className="mt-1 h-8 w-full rounded-md border border-line px-2 text-xs font-semibold outline-none focus:border-accent"
                                />
                                {line.localCost.trim() && (
                                  <span className="mt-0.5 block text-[10px] font-semibold text-muted">
                                    Total for {baseToAmount(line.quantity, product.unitConfig, line.unitCode)}: {formatCents(unitCostToTotalCents(line.localCost, baseToAmount(line.quantity, product.unitConfig, line.unitCode)))}
                                  </span>
                                )}
                              </label>
                              <div>
                                <p className="text-xs font-extrabold text-ink">Local supplier</p>
                                <SupplierPicker
                                  suppliers={suppliers}
                                  value={line.localSupplierId}
                                  onChange={(supplierId) => updateCreateLocalSupplier(line.key, supplierId)}
                                  onSupplierCreated={(supplier) => setSuppliers((prev) => [...prev, supplier])}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
            <div className="flex-none border-t border-line bg-soft/40 px-3 py-2">
              <div className="space-y-0.5 text-xs">
            <div className="flex justify-between text-muted">
              <span className="font-semibold">Subtotal</span>
              <span className="font-bold tabular-nums">{formatCents(createTotals.subtotalCents)}</span>
            </div>
            <div className="flex justify-between text-muted">
              <span className="font-semibold">Discount</span>
              <span className="font-bold tabular-nums">-{formatCents(createTotals.discountAmountCents)}</span>
            </div>
            {createTotals.serviceChargesFeeCents > 0 && (
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Service Charges</span>
                <span className="font-bold tabular-nums">{formatCents(createTotals.serviceChargesFeeCents)}</span>
              </div>
            )}
            {createTotals.deliveryFeeCents > 0 && (
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Delivery Fee</span>
                <span className="font-bold tabular-nums">{formatCents(createTotals.deliveryFeeCents)}</span>
              </div>
            )}
            {createIncludeTaxBreakdown && createTotals.addedTaxCents > 0 && (
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Total Tax</span>
                <span className="font-bold tabular-nums">{formatCents(createTotals.addedTaxCents)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-ink">
              <span>Total</span>
              <span>{formatCents(createTotals.grandTotalCents)}</span>
            </div>
          </div>
              <div className="mt-3 flex items-center justify-end gap-3">
            <Button type="button" onClick={() => setCreateOpen(false)} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
              Cancel
            </Button>
            <Button type="submit" disabled={createSaving} className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50">
              {createSaving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
              {editingQuotationId ? (createSaving ? "Saving..." : "Save Changes") : createSaving ? "Creating..." : "Create Quotation"}
            </Button>
              </div>
            </div>
          </div>
          </div>
        </form>
      </Modal>

      <QuickCreateCustomerModal
        open={quickCreateCustomerOpen}
        onClose={() => setQuickCreateCustomerOpen(false)}
        onCreated={(customer) => {
          setCustomers((prev) => [...prev, customer]);
          // Opened from Convert to Invoice (walk-in quotation) — bill the new customer straight away.
          if (convertInvoiceOpen) setConvertCustomerId(customer.id);
          setCreateCustomerId(customer.id);
          setCreateCustomerChosen(true);
          setCustomerSearch("");
          setQuickCreateCustomerOpen(false);
        }}
      />

      <QuickCreateProductModal
        open={quickCreateProductOpen}
        onClose={() => setQuickCreateProductOpen(false)}
        storefrontId={session?.branch ? session.branch.id : createStorefrontId || null}
        onCreated={(product) => {
          setProducts((prev) => [...prev, { ...product, categoryName: null, categoryColor: null, totalStock: 0 }]);
          addCreateLine({ ...product, categoryName: null, categoryColor: null, totalStock: 0 });
          setQuickCreateProductOpen(false);
        }}
      />
      {variantPickerFor && (
        <VariantPickerModal
          product={variantPickerFor}
          products={products}
          currency={currency}
          onPick={addCreateLinePick}
          onClose={() => setVariantPickerFor(null)}
        />
      )}
    </motion.div>
  );
}
