import { useMayExport } from "@renderer/shared/hooks/use-may-export";
import { ExcelExportButton } from "@renderer/shared/components/ExcelExportModal";
import { presentDocumentPrices } from "@shared/lib/document-prices";
import { WITHHOLDING_VAT_METHOD_ID } from "@shared/lib/withholding-vat";
import { orderNeedsAttention } from "@shared/lib/order-request-attention";
import { PaymentDateFilter } from "@renderer/shared/components/PaymentDateFilter";
import { initialPaymentDateSelection, localDateKey, paymentDateRange, matchesPaymentDate } from "@shared/lib/payment-date-filter";
import { paymentDeadline } from "@shared/lib/payment-deadline";
import { usePaymentDay } from "@renderer/shared/hooks/use-payment-day";
import { InvoiceCreditNotes } from "./invoices/InvoiceCreditNotes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LineQuantityField } from "@renderer/shared/components/LineQuantityField";
import { baseToAmount, displayLine, displayPriceCents, priceUnitSuffix, unitFactor } from "@shared/lib/product-units";
import { motion } from "framer-motion";
import {
  Ban,
  CheckCircle2,
  Copy,
  Eye,
  FileBarChart,
  FilePen,
  FileText,
  Loader2,
  Package,
  PackagePlus,
  Plus,
  Printer,
  Receipt,
  Search,
  Share2,
  Trash2,
  Wallet,
  X
} from "lucide-react";
import { AttachDeliveryModal } from "@renderer/shared/components/AttachDeliveryModal";
import { Button } from "@renderer/shared/components/Button";
import { useConfirm } from "@renderer/shared/components/ConfirmModal";
import { DashedPill } from "@renderer/shared/components/DashedPill";
import { DeliveryNotePreview } from "@renderer/shared/components/DeliveryNotePreview";
import { ExportMenu } from "@renderer/shared/components/ExportMenu";
import {
  ExtraChargesSection,
  emptyLogistics,
  logisticsInput,
  type DeliveryDraft,
  type ServiceChargeDraft
} from "@renderer/shared/components/ExtraChargesSection";
import { CheckboxField, Field, SelectField, TextAreaField } from "@renderer/shared/components/form-fields";
import { Modal } from "@renderer/shared/components/Modal";
import { QuickCreateCustomerModal } from "@renderer/shared/components/QuickCreateCustomerModal";
import { QuickCreateProductModal } from "@renderer/shared/components/QuickCreateProductModal";
import { ShareModal } from "@renderer/shared/components/ShareModal";
import { StatementPreview } from "@renderer/shared/components/StatementPreview";
import { StatTile } from "@renderer/shared/components/StatTile";
import { StorefrontPicker } from "@renderer/shared/components/StorefrontPicker";
import { SupplierPicker } from "@renderer/shared/components/SupplierPicker";
import { TaxBreakdownTable } from "@renderer/shared/components/TaxBreakdownTable";
import {
  MpesaSaleCodeActions,
  MpesaVerifyControl,
  mpesaVerificationActive,
  useMpesaVerificationState
} from "@renderer/shared/components/MpesaVerification";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { useMainStoreAvailability } from "@renderer/shared/hooks/use-main-store-availability";
import { useProductStockOverview } from "@renderer/shared/hooks/use-product-stock-overview";
import { computeLinePricing, computeServiceChargeAmount, isPriceBelowMinimum, lineOverrideCents, linePriceInSaleUnit } from "@renderer/shared/lib/cart-pricing";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents, fromCents, toCents, totalCentsToUnitCostText, unitCostToTotalCents, toPriceCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { groupItemsBySections, type NotesSection } from "@shared/lib/document-sections";
import {
  computeAddedTaxCents,
  computeTaxBreakdown,
  resolveProductTaxConfig,
  taxModeBadgeLabel,
  withTaxableServiceCharges
} from "@shared/lib/tax-calculation";
import type { ServiceChargeTaxType } from "@shared/schemas/charges";
import {
  ALL_YEARS_VALUE,
  buildAvailableYears,
  currentYear,
  matchesYearFilter,
  yearFilterOptions
} from "@renderer/shared/lib/year-filter";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { useRecordsPayments } from "@renderer/shared/hooks/use-records-payments";
import { formatDocumentDate, formatDocumentDateTime } from "@shared/lib/date";
import type { Customer } from "@shared/types/customer";
import type { SupplierPickerOption } from "@shared/types/supplier";
import type { ExportListRequest } from "@shared/types/export";
import type { InvoiceListItem, InvoiceSummary } from "@shared/types/invoice";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import type {
  CustomerCreditStanding,
  OrderPaymentTermsInput,
  OrderRequestContent,
  OrderRequestDetail,
  OrderRequestListItem,
  OrderStockSource
} from "@shared/types/order-request";
import { useOrderRequestAlertsStore } from "@renderer/shared/stores/order-request-alerts-store";
import { OrderRequestModal, OrderRequestsPanel } from "./invoices/OrderRequests";
import type { InvoiceDraftListItem } from "@shared/types/invoice-draft";
import { mpesaCodeKey } from "@shared/lib/mpesa-verification";
import type { MpesaVerifications } from "@shared/types/mpesa";
import type { InvoiceCancellation } from "@shared/types/invoice-cancellation";
import { isStorefrontType, type Location } from "@shared/types/location";
import type { PaymentMethod } from "@shared/types/payment-method";
import type { ProductListItem } from "@shared/types/product";
import { VariantPickerModal } from "@renderer/shared/components/VariantPickerModal";
import { lineName, needsVariantPicker, pricedForVariant, variantSearchText, type VariantPick } from "@renderer/shared/lib/variant-cart";
import {
  INVOICE_STOCK_SOURCE_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
  TRANSACTION_TYPE_OPTIONS,
  type InvoiceStockSource,
  type PaymentStatus,
  type Sale,
  type SaleDelivery,
  type TransactionType
} from "@shared/types/sale";
import type { CustomerStatementViewModel } from "@shared/types/statement";

type FilterTab = "all" | "outstanding" | "partially_paid" | "overdue" | "paid" | "cancelled" | "recent";

const FILTER_TABS: Array<{ value: FilterTab; label: string }> = [
  { value: "all", label: "All" },
  { value: "outstanding", label: "Outstanding" },
  { value: "partially_paid", label: "Partially Paid" },
  { value: "overdue", label: "Overdue" },
  { value: "paid", label: "Paid" },
  { value: "cancelled", label: "Cancelled" },
];

type SortKey = "invoiceNumber" | "customerName" | "invoiceDate" | "dueDate" | "grandTotalCents" | "balanceDueCents";

/** The Invoices form's own state, saved verbatim as a local-only draft (see
 * shared/types/invoice-draft.ts — drafts are never synced, so they can always be deleted). `v` lets a
 * future build read an older snapshot; anything missing falls back to a blank form's default. */
type InvoiceDraftForm = {
  v: 1;
  customerId: string | null;
  storefrontId: string;
  transactionType: "invoice" | "wholesale_sale";
  dueDate: string;
  notes: string;
  includeTaxBreakdown: boolean;
  includeBusinessInfo: boolean;
  items: CartLine[];
  serviceCharges: ServiceChargeDraft[];
  delivery: DeliveryDraft | null;
  notesSections: Array<{ key: string; title: string; body: string }>;
  includeInitialPayment: boolean;
  initialPaymentMethodId: string;
  initialPaymentAmount: string;
  initialPaymentReference: string;
};

type CartLine = {
  /** Stable UI-only identity for this line, never sent to the backend — needed because the same
   * product can now appear as more than one line at once (once in each section it's added to), so
   * productId alone can no longer identify a line uniquely. Generated fresh whenever a line is
   * created or restored (addCreateLine/openEditInvoice); every per-line update handler matches on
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
  /** Cashier-entered price override for this line only (e.g. product is 450, cashier charges 600)
   * — never written back to the product's own selling price. Empty string means "use the normal/
   * wholesale price". Raw text on purpose (see money.ts's own fromCents/toCents split). */
  priceOverride: string;
  /** Same locally-sourced fields as CheckoutRoute's own CartLine — an invoice is a sale like any
   * other, and a customer wanting something this shop doesn't stock is just as likely to want it
   * billed on credit as paid for on the spot. */
  isLocallySourced: boolean;
  localCost: string;
  localSupplierId: string | null;
  /** Client request: switch THIS line between VAT-inclusive and VAT-exclusive pricing for this
   * invoice only — the product's own setting is never touched. null (the default) means "use this
   * product's own effective setting". See computeLinePricing's own doc comment (cart-pricing.ts) and
   * prepareCart's (sale-service.ts) for the shared renderer/server implementation. */
  taxInclusiveOverride: boolean | null;
  /** Client request: groups this line under a named section (e.g. "Lighting", "Sound") on the
   * printed invoice, each with its own subtotal — null means "no section", grouped as one implicit
   * leading bucket with no header. See groupItemsBySections's own doc comment
   * (shared/lib/document-sections.ts). */
  sectionLabel: string | null;
  /** Where THIS line's stock comes from — see SaleItem["stockSource"]. Only selectable (and only sent)
   * when the admin's "Invoice stock from Main Store" toggle is on. */
  stockSource: InvoiceStockSource;
};

function statusTone(status: PaymentStatus): "success" | "warning" | "danger" | "neutral" | "accent" {
  if (status === "paid") return "success";
  if (status === "overdue") return "danger";
  if (status === "partially_paid") return "warning";
  if (status === "cancelled") return "neutral";
  return "accent";
}

function statusLabel(status: PaymentStatus): string {
  return PAYMENT_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;
}

function invoiceCountdown(invoice: {paymentStatus: PaymentStatus; dueDate: string | null}) {
  return invoice.paymentStatus === "paid" || invoice.paymentStatus === "cancelled" ? null : paymentDeadline(invoice.dueDate);
}
function invoiceCountdownClass(invoice: {paymentStatus: PaymentStatus; dueDate: string | null}): string {
  const countdown = invoiceCountdown(invoice);
  return countdown ? countdown.overdue ? "border-dashed border-danger bg-transparent text-danger" : "border-dashed border-accent bg-transparent text-accent" : "";
}
/** Unsettled invoices count down to their deadline, then count overdue calendar days. */
function invoiceStatusLabel(invoice: { paymentStatus: PaymentStatus; dueDate: string | null }): string {
  return invoiceCountdown(invoice)?.label ?? statusLabel(invoice.paymentStatus);
}

function transactionTypeLabel(type: TransactionType): string {
  return TRANSACTION_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type;
}

function formatDate(value: string | null): string {
  return value ? formatDocumentDate(value) : "—";
}

function formatDateTime(value: string | null): string {
  return value ? formatDocumentDateTime(value) : "—";
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function Th({
  children,
  className,
  onClick,
  active,
  direction
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  active?: boolean;
  direction?: "asc" | "desc";
}): React.JSX.Element {
  return (
    <th
      onClick={onClick}
      className={cn(
        "px-3 py-2.5 text-left text-[10px] font-extrabold uppercase tracking-wider",
        onClick && "cursor-pointer select-none hover:text-white/80",
        className
      )}
    >
      {children}
      {active && <span className="ml-1">{direction === "asc" ? "▲" : "▼"}</span>}
    </th>
  );
}

export function InvoicesRoute(): React.JSX.Element {
  usePaymentDay();
  // Custom profile "superAdminExports": only a Super Admin generates a statement.
  const mayExport = useMayExport();
  const currency = useAppStore((state) => state.context?.tenant.currency ?? "");
  const tenantContext = useAppStore((state) => state.context?.tenant ?? null);
  const { can, session } = usePermissions();
  const showStorefrontFilter = session?.branch == null;
  const canCreate = can("sales", "create");
  const canEdit = can("sales", "edit");
  // Customer Order Requests: only someone who can approve them edits an invoice directly
  // (main's order-approvals-guard.ts refuses it anyway).
  const canEditInvoice =
    canEdit &&
    !tenantContext?.invoiceEditsDisabled &&
    (!hasProfileFeature(tenantContext?.customProfiles, "orderApprovals") || can("order_requests", "approve"));
  // Admin "Invoice stock from Main Store" toggle — only then does each line offer a Stock select.
  const canChooseStockSource = Boolean(tenantContext?.invoiceStockFromMainStore);
  // Customer Order Requests (custom profile "orderApprovals"): this screen shows the orders first
  // (invoices/OrderRequests.tsx) and its form places order requests — one stock source per order,
  // Cash before delivery or pay later instead of a due date and an initial payment.
  const orderMode = hasProfileFeature(tenantContext?.customProfiles, "orderApprovals");
  // Someone here only for orders (a storekeeper dispatching them, no Sales access) gets the orders
  // panel alone: no invoices, statements or earlier documents.
  const ordersOnly = orderMode && !can("sales", "view");
  // Custom profile feature "plainOrderDocuments": an order request never shows the tax breakdown or
  // the storefront's details, and its form doesn't offer either switch (SERVER enforces it too).
  const plainOrder = orderMode && hasProfileFeature(tenantContext?.customProfiles, "plainOrderDocuments");
  // Every invoice of such a business is plain: the switches are never shown.
  const plainDocs = hasProfileFeature(tenantContext?.customProfiles, "plainOrderDocuments");
  // Custom profile feature "formDeliveryNote": an order's delivery also takes the Logistic Details,
  // which the storekeeper finds prefilled when dispatching.
  const formNote = orderMode && hasProfileFeature(tenantContext?.customProfiles, "formDeliveryNote");
  // Custom profile feature "multipleRiders": an order's delivery can name more than one rider.
  const multipleRiders = orderMode && hasProfileFeature(tenantContext?.customProfiles, "multipleRiders");
  const lineStockChoice = canChooseStockSource && !orderMode;
  const canApproveOrders = can("order_requests", "approve");
  const recordsPayments = useRecordsPayments();
  const [paymentDateSelection, setPaymentDateSelection] = useState(initialPaymentDateSelection);
  const paymentToday = localDateKey();
  const paymentRange = useMemo(() => paymentDateRange(paymentDateSelection, new Date(paymentToday + "T12:00:00")), [paymentDateSelection, paymentToday]);
  const orderLoadSequence = useRef(0);
  const [orders, setOrders] = useState<OrderRequestListItem[] | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [orderRequestId, setOrderRequestId] = useState(() => crypto.randomUUID());
  const [orderStockSource, setOrderStockSource] = useState<OrderStockSource>("storefront");
  const [orderPayMode, setOrderPayMode] = useState<"cash_before_delivery" | "pay_later">("pay_later");
  const [orderPayDays, setOrderPayDays] = useState<number | "custom">(7);
  const [orderCustomDays, setOrderCustomDays] = useState("");
  // Editing an order already paid before delivery: its payment is fixed.
  const [orderPaidLocked, setOrderPaidLocked] = useState<{ paymentMethodId: string; methodName: string; reference: string | null; amountCents: number } | null>(null);
  // When the goods are planned to reach the customer, and what the chosen customer owes now ("B/C").
  const [orderDeliveryDate, setOrderDeliveryDate] = useState("");
  const [orderCustomerOwing, setOrderCustomerOwing] = useState<{ customerId: string; owesCents: number; credit: CustomerCreditStanding | null } | null>(null);
  // The edited order's total when it was opened: an edit that doesn't raise it passes the credit limit.
  const [orderOriginalTotalCents, setOrderOriginalTotalCents] = useState<number | null>(null);
  const notifiedOrderId = useOrderRequestAlertsStore((state) => state.openOrderId);
  const clearNotifiedOrder = useOrderRequestAlertsStore((state) => state.setOpenOrderId);

  const loadOrders = useCallback(async (): Promise<void> => {
    if (!orderMode) return;
    const sequence = ++orderLoadSequence.current;
    try {
      const list = await window.blueLedger.orderRequest.list(undefined, paymentRange);
      if (sequence !== orderLoadSequence.current) return;
      setOrders(list);
      // A payment-date filter must never narrow the sidebar's overall attention count.
      if (!paymentRange) useOrderRequestAlertsStore.getState().setNeedsMeCount(list.filter(orderNeedsAttention).length);
      setOrdersError(null);
    } catch (err) {
      if (sequence === orderLoadSequence.current) setOrdersError(getErrorMessage(err, "Could not load order requests"));
    }
  }, [orderMode, paymentRange]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  // A notification click (useOrderRequestAlerts) opens that order here.
  useEffect(() => {
    if (!notifiedOrderId) return;
    setOpenOrderId(notifiedOrderId);
    clearNotifiedOrder(null);
  }, [notifiedOrderId, clearNotifiedOrder]);

  const orderSaleIds = useMemo(() => new Set((orders ?? []).map((order) => order.saleId).filter((id): id is string => Boolean(id))), [orders]);
  const canExport = can("sales", "export");
  // Cancelling outright (no approval step) is gated the same as approving one — whoever can approve
  // someone else's cancellation request can just as well skip the request step themselves. Matches
  // Manager/Super Admin's default role grants; Cashier/Storekeeper have no "approvals" access at all,
  // so they only ever see the canEdit-gated Request Cancel button below.
  const canApproveDirectly = can("approvals", "approve");
  const confirm = useConfirm();

  const [summary, setSummary] = useState<InvoiceSummary | null>(null);
  const [invoices, setInvoices] = useState<InvoiceListItem[] | null>(null);
  const [invoiceCancellations, setInvoiceCancellations] = useState<InvoiceCancellation[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierPickerOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [yearFilter, setYearFilter] = useState<string>(String(currentYear()));
  const [filterLocations, setFilterLocations] = useState<Location[]>([]);
  const [locationFilter, setLocationFilter] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("invoiceDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [viewingSale, setViewingSale] = useState<Sale | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  const [cancelRequestSale, setCancelRequestSale] = useState<Sale | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelNotes, setCancelNotes] = useState("");
  const [cancelRequestSaving, setCancelRequestSaving] = useState(false);
  const [cancelRequestError, setCancelRequestError] = useState<string | null>(null);
  const [printingThermal, setPrintingThermal] = useState(false);
  const [sharing, setSharing] = useState(false);

  const [viewingDelivery, setViewingDelivery] = useState<{
    delivery: SaleDelivery;
    sourceNumber: string | null;
    locationId: string;
    saleId: string;
  } | null>(null);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [attachingDeliveryInvoice, setAttachingDeliveryInvoice] = useState<InvoiceListItem | null>(null);

  const [statementPickerOpen, setStatementPickerOpen] = useState(false);
  const [statementSearch, setStatementSearch] = useState("");
  const [statementVm, setStatementVm] = useState<CustomerStatementViewModel | null>(null);
  const [statementLoading, setStatementLoading] = useState(false);
  // Client request: a Statement used to always mean "what's still owed" — these let the user pull up
  // paid or full history too. "pending" (default) matches today's behavior exactly.
  const [statementStatusFilter, setStatementStatusFilter] = useState<"pending" | "paid" | "all">("pending");
  const [statementDateFrom, setStatementDateFrom] = useState("");
  const [statementDateTo, setStatementDateTo] = useState("");

  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false);
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  // Withholding VAT the customer keeps (shared/lib/withholding-vat.ts): pre-filled 2%, editable.
  // suggestedWithholding > 0 only for a withholding customer's invoice with none taken yet.
  const [suggestedWithholding, setSuggestedWithholding] = useState(0);
  const [withheldVat, setWithheldVat] = useState("");
  const [withholdingCertificate, setWithholdingCertificate] = useState("");
  const [certificateDraft, setCertificateDraft] = useState("");
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [markPaidOpen, setMarkPaidOpen] = useState(false);
  const [markPaidMethodId, setMarkPaidMethodId] = useState("");
  const [markPaidReference, setMarkPaidReference] = useState("");
  const [markPaidSaving, setMarkPaidSaving] = useState(false);
  const [markPaidError, setMarkPaidError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  // Non-null while the create modal is actually editing an existing invoice in place, rather than
  // creating a new one — reuses the same modal/state/submit-button rather than a second near-
  // identical form (the two only differ in a few gated sections, see the JSX below).
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  // Non-null while the form was opened from (or has been saved as) a local-only draft — "Save as
  // Draft" then updates that draft, and creating the invoice deletes it.
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<InvoiceDraftListItem[]>([]);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [createCustomerId, setCreateCustomerId] = useState<string | null>(null);
  // Only ever consulted when session.branch is null (see StorefrontPicker/requireActiveSession).
  const [createStorefrontId, setCreateStorefrontId] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [quickCreateCustomerOpen, setQuickCreateCustomerOpen] = useState(false);
  const [quickCreateProductOpen, setQuickCreateProductOpen] = useState(false);
  const [createTransactionType, setCreateTransactionType] = useState<"invoice" | "wholesale_sale">("invoice");
  const [createDueDate, setCreateDueDate] = useState(todayIsoDate());
  const [createNotes, setCreateNotes] = useState("");
  const [createIncludeTaxBreakdown, setCreateIncludeTaxBreakdown] = useState(true);
  const [createIncludeBusinessInfo, setCreateIncludeBusinessInfo] = useState(true);
  // Kept in sync by the effect below — openCreateModal() reads this synchronously when a brand-new
  // invoice form opens, same reasoning/pattern as CheckoutRoute's own identical ref.
  const defaultIncludeBusinessInfoRef = useRef(true);
  const [createItems, setCreateItems] = useState<CartLine[]>([]);
  const [createServiceCharges, setCreateServiceCharges] = useState<ServiceChargeDraft[]>([]);
  const [createDelivery, setCreateDelivery] = useState<DeliveryDraft | null>(null);
  const [productSearch, setProductSearch] = useState("");
  // Client request: organize this invoice's items into named sections (e.g. "Lighting", "Sound"),
  // each with its own subtotal — see CartLine["sectionLabel"]'s own doc comment. Setting this tags
  // every subsequently-ADDED product with the section automatically, matching the natural workflow
  // of finishing one area's products before moving to the next; "" means new lines stay ungrouped.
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
  const [includeInitialPayment, setIncludeInitialPayment] = useState(false);
  const [initialPaymentMethodId, setInitialPaymentMethodId] = useState("");
  const [initialPaymentAmount, setInitialPaymentAmount] = useState("");
  const [initialPaymentReference, setInitialPaymentReference] = useState("");
  const [createSaving, setCreateSaving] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // products is deliberately NOT fetched here — see the effectiveCreateLocationId-scoped effect
  // below, which owns that state exclusively so totalStock always reflects the actual storefront
  // this document is for, not a tenant-wide sum from whenever this page happened to mount.
  const loadAll = useCallback(async () => {
    setLoadError(null);
    if (ordersOnly) return;
    try {
      const [summaryResult, invoiceList, customerList, methodList, supplierList, cancellationList] =
        await Promise.all([
          window.blueLedger.invoice.summary(),
          window.blueLedger.invoice.list(),
          window.blueLedger.customer.list(),
          window.blueLedger.paymentMethod.list(),
          window.blueLedger.supplier.listPickerOptions(),
          window.blueLedger.invoiceCancellation.list()
        ]);
      setSuppliers(supplierList);
      setSummary(summaryResult);
      setInvoices(invoiceList);
      setCustomers(customerList);
      setPaymentMethods(methodList);
      setInvoiceCancellations(cancellationList);
    } catch (err) {
      setLoadError(getErrorMessage(err, "Failed to load invoices"));
    }
  }, [ordersOnly]);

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

  // An approved cancellation is already reflected by the invoice's own paymentStatus turning
  // "cancelled" (see invoice-cancellation-service.ts), so this only needs to surface the two states
  // that AREN'T visible anywhere else: a request still awaiting a decision, and one that was turned
  // down (same "Pending Approval"/"X Rejected" pattern ReceiptsRoute already uses for void/return).
  const cancellationStatusBySaleId = useMemo(() => {
    const map = new Map<string, { pending: boolean; rejected: boolean }>();
    for (const cancellation of invoiceCancellations) {
      const entry = map.get(cancellation.saleId) ?? { pending: false, rejected: false };
      if (cancellation.status === "pending_approval") entry.pending = true;
      if (cancellation.status === "rejected") entry.rejected = true;
      map.set(cancellation.saleId, entry);
    }
    return map;
  }, [invoiceCancellations]);
  // Shared by Record Payment, Mark as Paid and the new invoice's initial payment: only one is ever
  // open at a time, and each open starts this over (openings below).
  const [mpesaVerifications, setMpesaVerifications] = useState<MpesaVerifications>({});
  const [mpesaClaimKey, setMpesaClaimKey] = useState(() => `claim_${crypto.randomUUID()}`);
  const viewingMpesaState = useMpesaVerificationState(viewingSale?.locationId);

  function resetMpesaVerification(): void {
    setMpesaVerifications({});
    setMpesaClaimKey(`claim_${crypto.randomUUID()}`);
  }

  function attachMpesaClaim(saleId: string): void {
    if (Object.keys(mpesaVerifications).length === 0) return;
    void window.blueLedger.mpesa.attachClaim({ claimKey: mpesaClaimKey, saleId }).catch(() => undefined);
  }

  function renderMpesaVerify(
    state: ReturnType<typeof useMpesaVerificationState>,
    locationId: string | null | undefined,
    code: string,
    amountCents: number | null,
    onUseCode: (code: string) => void
  ): React.JSX.Element | null {
    if (!locationId || !state || !mpesaVerificationActive(state)) return null;
    return (
      <MpesaVerifyControl
        locationId={locationId}
        state={state}
        amountCents={amountCents}
        code={code}
        claimKey={mpesaClaimKey}
        verifications={mpesaVerifications}
        onUseCode={onUseCode}
        onVerified={(verifiedCode, record) => setMpesaVerifications((prev) => ({ ...prev, [mpesaCodeKey(verifiedCode)]: record }))}
      />
    );
  }

  const selectedRecordMethod = activePaymentMethods.find((method) => method.id === paymentMethodId) ?? null;
  const selectedMarkPaidMethod = activePaymentMethods.find((method) => method.id === markPaidMethodId) ?? null;
  const selectedInitialMethod = activePaymentMethods.find((method) => method.id === initialPaymentMethodId) ?? null;

  const availableYears = useMemo(
    () => buildAvailableYears((invoices ?? []).map((invoice) => invoice.invoiceDate)),
    [invoices]
  );

  const filteredInvoices = useMemo(() => {
    if (!invoices) return null;
    // With order requests on, an order's own invoice is shown on its order card, not again below.
    let list = orderMode ? invoices.filter((invoice) => !orderSaleIds.has(invoice.id)) : invoices;

    if (activeTab === "outstanding") {
      list = list.filter((invoice) => ["unpaid", "partially_paid", "overdue"].includes(invoice.paymentStatus));
    } else if (activeTab === "partially_paid") {
      list = list.filter((invoice) => invoice.paymentStatus === "partially_paid");
    } else if (activeTab === "overdue") {
      list = list.filter((invoice) => invoice.paymentStatus === "overdue");
    } else if (activeTab === "paid") {
      list = list.filter((invoice) => invoice.paymentStatus === "paid");
    } else if (activeTab === "cancelled") {
      list = list.filter((invoice) => invoice.paymentStatus === "cancelled");
    } else if (activeTab === "recent") {
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      list = list.filter((invoice) => new Date(invoice.createdAt).getTime() >= sevenDaysAgo);
    }

    list = list.filter((invoice) => paymentRange ? matchesPaymentDate(invoice.paymentRecordedAt, paymentRange) : matchesYearFilter(invoice.invoiceDate, yearFilter));

    if (locationFilter) {
      list = list.filter((invoice) => invoice.locationId === locationFilter);
    }

    const term = searchTerm.trim().toLowerCase();
    if (term) {
      list = list.filter((invoice) => {
        const haystack = `${invoice.invoiceNumber ?? ""} ${invoice.customerName ?? ""} ${invoice.receiptNumber ?? ""}`.toLowerCase();
        return haystack.includes(term);
      });
    }

    const sorted = [...list].sort((a, b) => {
      const direction = sortDir === "asc" ? 1 : -1;
      const aValue = a[sortKey];
      const bValue = b[sortKey];
      if (aValue === null && bValue === null) return 0;
      if (aValue === null) return 1;
      if (bValue === null) return -1;
      if (typeof aValue === "number" && typeof bValue === "number") {
        return (aValue - bValue) * direction;
      }
      return String(aValue).localeCompare(String(bValue)) * direction;
    });

    return sorted;
  }, [invoices, activeTab, searchTerm, yearFilter, locationFilter, sortKey, sortDir, orderMode, orderSaleIds, paymentRange]);

  const exportRequest = useMemo<ExportListRequest | null>(() => {
    if (!filteredInvoices) return null;
    const filterParts: string[] = [];
    if (activeTab !== "all") filterParts.push(`Filter: ${FILTER_TABS.find((tab) => tab.value === activeTab)?.label}`);
    if (searchTerm.trim()) filterParts.push(`Search: "${searchTerm.trim()}"`);
    if (!paymentRange && yearFilter !== ALL_YEARS_VALUE) filterParts.push(`Year: ${yearFilter}`);
    if (paymentRange) filterParts.push("Payment recorded on: " + (paymentDateSelection.mode === "today" ? paymentToday : paymentDateSelection.date));
    if (locationFilter) {
      filterParts.push(`Storefront: ${filterLocations.find((l) => l.id === locationFilter)?.locationName ?? locationFilter}`);
    }

    return {
      module: "sales",
      title: "Invoices",
      subtitle: filterParts.length > 0 ? filterParts.join(" · ") : "All invoices",
      columns: [
        { key: "invoiceNumber", header: "Invoice #" },
        { key: "customer", header: "Customer" },
        { key: "type", header: "Type" },
        { key: "issued", header: "Issued" },
        { key: "due", header: "Due" },
        { key: "amount", header: "Amount", align: "right" },
        { key: "paid", header: "Paid", align: "right" },
        { key: "balance", header: "Balance", align: "right" },
        { key: "status", header: "Status" }
      ],
      rows: filteredInvoices.map((invoice) => ({
        invoiceNumber: invoice.invoiceNumber ?? "—",
        customer: invoice.customerName ?? "Walk-in",
        type: transactionTypeLabel(invoice.transactionType),
        issued: formatDate(invoice.invoiceDate),
        due: formatDate(invoice.dueDate),
        amount: `${currency} ${formatCents(invoice.grandTotalCents)}`,
        paid: `${currency} ${formatCents(invoice.amountPaidCents)}`,
        balance: `${currency} ${formatCents(invoice.balanceDueCents)}`,
        status: invoiceStatusLabel(invoice)
      })),
      stats: summary
        ? [
          { label: "Total Outstanding", value: `${currency} ${formatCents(summary.totalOutstandingCents)}` },
          { label: "Total Overdue", value: `${currency} ${formatCents(summary.totalOverdueCents)}` },
          { label: "Total Paid", value: `${currency} ${formatCents(summary.totalPaidCents)}` },
          { label: "Total Invoices", value: String(summary.totalInvoices) },
          { label: "Total Invoice Value", value: `${currency} ${formatCents(summary.totalInvoiceValueCents)}` }
        ]
        : [],
      fileBaseName: `Invoices_${new Date().toISOString().slice(0, 10)}`
    };
  }, [filteredInvoices, summary, activeTab, searchTerm, yearFilter, locationFilter, filterLocations, currency, paymentRange, paymentDateSelection, paymentToday]);

  function toggleSort(key: SortKey): void {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  async function openView(saleId: string): Promise<void> {
    setViewLoading(true);
    setActionError(null);
    try {
      const sale = await window.blueLedger.sale.get(saleId);
      setViewingSale(sale);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to load invoice"));
    } finally {
      setViewLoading(false);
    }
  }

  function closeView(): void {
    setViewingSale(null);
  }

  async function openDeliveryNote(invoice: Pick<InvoiceListItem, "id" | "invoiceNumber" | "locationId">): Promise<void> {
    setDeliveryLoading(true);
    setActionError(null);
    try {
      const delivery = await window.blueLedger.deliveryNote.getForSale(invoice.id);
      if (delivery) setViewingDelivery({ delivery, sourceNumber: invoice.invoiceNumber, locationId: invoice.locationId, saleId: invoice.id });
      else showErrorToast("No delivery note is available for this order.");
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to load delivery note"));
      showErrorToast(getErrorMessage(err, "Failed to load delivery note"));
    } finally {
      setDeliveryLoading(false);
    }
  }

  async function refreshViewing(saleId: string): Promise<void> {
    const sale = await window.blueLedger.sale.get(saleId);
    setViewingSale(sale);
  }

  /** `overrides` lets a filter control pass its OWN fresh value in the same call that sets its own
   * state — see SupplierStatementModal.tsx's identical openStatement for the full reasoning. */
  async function openStatement(
    customerId: string,
    overrides?: { status?: "pending" | "paid" | "all"; dateFrom?: string; dateTo?: string }
  ): Promise<void> {
    const status = overrides?.status ?? statementStatusFilter;
    const from = overrides?.dateFrom ?? statementDateFrom;
    const to = overrides?.dateTo ?? statementDateTo;
    setStatementPickerOpen(false);
    setStatementLoading(true);
    setActionError(null);
    try {
      const vm = await window.blueLedger.statement.getForCustomer(customerId, {
        status,
        dateFrom: from || null,
        dateTo: to || null
      });
      setStatementVm(vm);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to generate statement"));
    } finally {
      setStatementLoading(false);
    }
  }

  function handleStatementStatusFilterChange(value: "pending" | "paid" | "all"): void {
    setStatementStatusFilter(value);
    if (statementVm) void openStatement(statementVm.customerId, { status: value });
  }

  function handleStatementDateFromChange(value: string): void {
    setStatementDateFrom(value);
    if (statementVm) void openStatement(statementVm.customerId, { dateFrom: value });
  }

  function handleStatementDateToChange(value: string): void {
    setStatementDateTo(value);
    if (statementVm) void openStatement(statementVm.customerId, { dateTo: value });
  }

  function openRecordPayment(): void {
    setPaymentMethodId("");
    setPaymentAmount(viewingSale ? fromCents(viewingSale.balanceDueCents) : "");
    setSuggestedWithholding(0);
    setWithheldVat("");
    setWithholdingCertificate("");
    // A withholding customer pays the balance less the 2% they keep.
    if (viewingSale) {
      const sale = viewingSale;
      void window.blueLedger.invoice
        .suggestedWithholding(sale.id)
        .then((cents) => {
          setSuggestedWithholding(cents);
          if (cents > 0) {
            setWithheldVat(fromCents(cents));
            setPaymentAmount(fromCents(sale.balanceDueCents - cents));
          }
        })
        .catch(() => {});
    }
    setPaymentReference("");
    resetMpesaVerification();
    setPaymentNotes("");
    setPaymentError(null);
    setRecordPaymentOpen(true);
  }

  /** A payment can't be taken back once recorded (only by cancelling the whole invoice), so both
   * Record Payment (pre-filled with the full balance) and Mark as Paid ask once more. */
  function confirmPayment(sale: Sale, amountCents: number, methodId: string, withheldCents = 0): Promise<boolean> {
    const methodName = activePaymentMethods.find((method) => method.id === methodId)?.name ?? "the selected method";
    const balanceAfterCents = Math.max(0, sale.balanceDueCents - amountCents - withheldCents);
    const withheldText = withheldCents > 0 ? ` Plus ${currency} ${formatCents(withheldCents)} withholding VAT kept by the customer.` : "";
    return confirm({
      title: "Record this payment?",
      message: `${currency} ${formatCents(amountCents)} received from ${sale.customerName ?? "the customer"} by ${methodName} on ${sale.invoiceNumber}.${withheldText} Balance after: ${currency} ${formatCents(balanceAfterCents)}${balanceAfterCents === 0 ? " (fully paid)" : ""}.`,
      tone: "primary",
      confirmLabel: "Yes, Record It",
      cancelLabel: "Go Back"
    });
  }

  async function submitRecordPayment(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!viewingSale) return;
    const withheldCents = suggestedWithholding > 0 && withheldVat.trim() ? toCents(withheldVat) : 0;
    if (!(await confirmPayment(viewingSale, toCents(paymentAmount), paymentMethodId, withheldCents))) return;
    setPaymentSaving(true);
    setPaymentError(null);
    try {
      await window.blueLedger.invoice.recordPayment(viewingSale.id, {
        paymentMethodId,
        amountCents: toCents(paymentAmount),
        reference: paymentReference,
        notes: paymentNotes,
        mpesaVerifications,
        // Always sent, so 0 means the customer kept nothing this time.
        withheldVatCents: withheldCents,
        withholdingCertificate: withholdingCertificate.trim() || null
      });
      attachMpesaClaim(viewingSale.id);
      setRecordPaymentOpen(false);
      await refreshViewing(viewingSale.id);
      await loadAll();
      showSuccessToast("Payment recorded");
    } catch (err) {
      const message = getErrorMessage(err, "Failed to record payment");
      setPaymentError(message);
      showErrorToast(message);
    } finally {
      setPaymentSaving(false);
    }
  }

  function openMarkPaid(): void {
    setMarkPaidMethodId("");
    setMarkPaidReference("");
    resetMpesaVerification();
    setMarkPaidError(null);
    setMarkPaidOpen(true);
  }

  async function submitMarkPaid(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!viewingSale) return;
    // A withholding customer pays the balance less the 2% they keep (recorded with it in main).
    const withheldCents = await window.blueLedger.invoice.suggestedWithholding(viewingSale.id).catch(() => 0);
    if (!(await confirmPayment(viewingSale, viewingSale.balanceDueCents - withheldCents, markPaidMethodId, withheldCents))) return;
    setMarkPaidSaving(true);
    setMarkPaidError(null);
    try {
      await window.blueLedger.invoice.markPaid(viewingSale.id, {
        paymentMethodId: markPaidMethodId,
        reference: markPaidReference,
        notes: null,
        mpesaVerifications
      });
      attachMpesaClaim(viewingSale.id);
      setMarkPaidOpen(false);
      await refreshViewing(viewingSale.id);
      await loadAll();
      showSuccessToast("Invoice marked as paid");
    } catch (err) {
      const message = getErrorMessage(err, "Failed to mark invoice as paid");
      setMarkPaidError(message);
      showErrorToast(message);
    } finally {
      setMarkPaidSaving(false);
    }
  }

  async function saveWithholdingCertificate(): Promise<void> {
    if (!viewingSale || !certificateDraft.trim()) return;
    try {
      await window.blueLedger.invoice.setWithholdingCertificate(viewingSale.id, certificateDraft.trim());
      setCertificateDraft("");
      await refreshViewing(viewingSale.id);
      showSuccessToast("Certificate saved");
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to save the certificate"));
    }
  }

  async function handleCancelInvoice(): Promise<void> {
    if (!viewingSale) return;
    const confirmed = await confirm({
      title: "Cancel this invoice?",
      message: `Cancel invoice ${viewingSale.invoiceNumber}? This restocks every item and, if anything was paid, records a refund. This can't be undone.`,
      tone: "danger",
      confirmLabel: "Cancel Invoice"
    });
    if (!confirmed) return;
    setActionError(null);
    try {
      await window.blueLedger.invoice.cancel(viewingSale.id, {});
      await refreshViewing(viewingSale.id);
      await loadAll();
      showSuccessToast("Invoice cancelled — stock restored and any payment reversed");
    } catch (err) {
      const message = getErrorMessage(err, "Failed to cancel invoice");
      setActionError(message);
      showErrorToast(message);
    }
  }

  function openCancelRequestModal(): void {
    if (!viewingSale) return;
    setCancelRequestSale(viewingSale);
    setCancelReason("");
    setCancelNotes("");
    setCancelRequestError(null);
  }

  async function handleSubmitCancelRequest(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!cancelRequestSale) return;
    setCancelRequestSaving(true);
    setCancelRequestError(null);
    try {
      await window.blueLedger.invoiceCancellation.request({
        saleId: cancelRequestSale.id,
        reason: cancelReason,
        notes: cancelNotes
      });
      setCancelRequestSale(null);
      await refreshViewing(cancelRequestSale.id);
      await loadAll();
      showSuccessToast("Cancellation request submitted");
    } catch (err) {
      const message = getErrorMessage(err, "Failed to submit cancellation request");
      setCancelRequestError(message);
      showErrorToast(message);
    } finally {
      setCancelRequestSaving(false);
    }
  }

  async function handlePrint(): Promise<void> {
    if (!viewingSale) return;
    setActionError(null);
    try {
      const result = await window.blueLedger.printer.printInvoiceDocument(viewingSale.id);
      if (!result.success) setActionError(result.message);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to print invoice"));
    }
  }

  async function handlePreview(): Promise<void> {
    if (!viewingSale) return;
    setActionError(null);
    try {
      await window.blueLedger.printer.previewInvoicePdf(viewingSale.id);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to open preview"));
    }
  }

  async function handleToggleTaxBreakdown(next: boolean): Promise<void> {
    if (!viewingSale) return;
    try {
      const updated = await window.blueLedger.sale.setIncludeTaxBreakdown(viewingSale.id, next);
      setViewingSale(updated);
      showSuccessToast(next ? "Tax breakdown will now show on this invoice" : "Tax breakdown hidden on this invoice");
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to update the tax breakdown setting"));
    }
  }

  async function handleToggleBusinessInfo(next: boolean): Promise<void> {
    if (!viewingSale) return;
    try {
      const updated = await window.blueLedger.sale.setIncludeBusinessInfo(viewingSale.id, next);
      setViewingSale(updated);
      showSuccessToast(next ? "Storefront information will now show on this invoice" : "Storefront information hidden on this invoice");
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to update the storefront information setting"));
    }
  }

  async function handlePrintThermal(): Promise<void> {
    if (!viewingSale) return;
    setPrintingThermal(true);
    setActionError(null);
    try {
      const result = await window.blueLedger.printer.printInvoiceThermal(viewingSale.id);
      if (!result.success) setActionError(result.message);
    } catch (err) {
      setActionError(getErrorMessage(err, "Failed to print invoice"));
    } finally {
      setPrintingThermal(false);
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

  const filteredStatementCustomers = useMemo(() => {
    const active = customers.filter((customer) => customer.status === "active");
    const term = statementSearch.trim().toLowerCase();
    if (!term) return active.slice(0, 20);
    return active
      .filter((customer) => `${customer.name} ${customer.phone}`.toLowerCase().includes(term))
      .slice(0, 20);
  }, [customers, statementSearch]);

  const selectedCreateCustomer = customers.find((customer) => customer.id === createCustomerId) ?? null;

  // Custom profile "customerPaymentTerms": a customer with default terms is always ordered on them;
  // nobody changes them on the order (SERVER refuses anything else). An older pay-later order of a
  // cash customer stays as it is on edit (payment can't be taken on an edit).
  const customerTermsDays =
    orderMode && !orderPaidLocked && hasProfileFeature(tenantContext?.customProfiles, "customerPaymentTerms")
      ? (selectedCreateCustomer?.paymentTermsDays ?? null)
      : null;
  const lockedOrderTerms = customerTermsDays !== null && !(editingOrderId && customerTermsDays === 0) ? customerTermsDays : null;
  // Applied while rendering, once each time the locked terms change.
  const [appliedOrderTerms, setAppliedOrderTerms] = useState<number | null>(null);
  if (lockedOrderTerms !== appliedOrderTerms) {
    setAppliedOrderTerms(lockedOrderTerms);
    if (lockedOrderTerms === 0) setOrderPayMode("cash_before_delivery");
    else if (lockedOrderTerms !== null) {
      setOrderPayMode("pay_later");
      if ([7, 14, 21, 30].includes(lockedOrderTerms)) setOrderPayDays(lockedOrderTerms);
      else {
        setOrderPayDays("custom");
        setOrderCustomDays(String(lockedOrderTerms));
      }
    }
  }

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
  // invoice will — see groupItemsBySections's own doc comment. A cart with no sections used at all
  // produces exactly one (label: null) group, so this renders identically to the old flat list.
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

  const initialPaymentCents = includeInitialPayment && initialPaymentAmount.trim() !== "" ? toCents(initialPaymentAmount) : 0;

  const effectiveCreateLocationId = session?.branch ? session.branch.id : createStorefrontId || null;
  const createMpesaState = useMpesaVerificationState(effectiveCreateLocationId);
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
  // the very first loadAll() call. Real field report: picking a storefront still showed stock summed
  // across every location, with no way to tell whether it was actually available where the sale is
  // happening. A branch-scoped employee already got this for free (product-service.ts's listProducts
  // always uses their own session branch regardless of what's passed), but a branch-less caller
  // (Super Admin) only gets it once they've picked a storefront here — effectiveCreateLocationId is
  // null until then, matching listProducts' own "null = tenant-wide" default, so nothing changes for
  // that brief window. Only ever touches `products` (the create form's own picker/pricing lookup —
  // see productById above), nothing else on this page reads it.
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

  useEffect(() => {
    if (!orderMode || !createOpen || !createCustomerId) return;
    let cancelled = false;
    void window.blueLedger.orderRequest
      .customerBalance(createCustomerId, editingOrderId)
      .then((result) => {
        if (!cancelled) setOrderCustomerOwing({ customerId: createCustomerId, owesCents: result.owesCents, credit: result.credit ?? null });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [orderMode, createOpen, createCustomerId, editingOrderId]);

  // Custom profile "creditLimitEnforced": what this order puts on credit, and whether that goes past the
  // customer's limit (SERVER refuses it too; checking here keeps the form as it is).
  const orderCreditCents = orderMode && !orderPaidLocked && orderPayMode !== "cash_before_delivery" ? createTotals.grandTotalCents : 0;
  const orderCredit = orderCustomerOwing?.customerId === createCustomerId ? orderCustomerOwing.credit : null;
  const orderOverCreditLimit =
    orderCredit !== null &&
    orderCredit.enforced &&
    orderCredit.limitCents !== null &&
    orderCreditCents > 0 &&
    orderCredit.usedCents + orderCreditCents > orderCredit.limitCents &&
    !(editingOrderId && orderOriginalTotalCents !== null && orderCreditCents <= orderOriginalTotalCents);

  function resetOrderForm(): void {
    setEditingOrderId(null);
    setOrderOriginalTotalCents(null);
    setOrderRequestId(crypto.randomUUID());
    setOrderStockSource("storefront");
    setOrderPayMode("pay_later");
    setOrderPayDays(7);
    setOrderCustomDays("");
    setOrderPaidLocked(null);
    setOrderDeliveryDate("");
  }

  function openCreateModal(): void {
    resetMpesaVerification();
    resetOrderForm();
    setEditingInvoiceId(null);
    setEditingDraftId(null);
    setCreateCustomerId(null);
    setCreateStorefrontId("");
    setCustomerSearch("");
    setCreateTransactionType("invoice");
    setCreateDueDate(todayIsoDate());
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
    setIncludeInitialPayment(false);
    setInitialPaymentMethodId("");
    setInitialPaymentAmount("");
    setInitialPaymentReference("");
    setCreateError(null);
    setCreateOpen(true);
  }

  /** Prefills the same create-invoice form/state in place of a blank one — only reachable while the
   * invoice is fully unpaid (see updateInvoice's own requireEditableUnpaidInvoice). The storefront and
   * "record an initial payment" sections stay hidden in this mode (see the JSX below) — a storefront
   * is fixed at creation, and a payment can't be recorded through an edit. */
  function openEditInvoice(sale: Sale): void {
    resetOrderForm();
    setEditingInvoiceId(sale.id);
    setEditingDraftId(null);
    setCreateCustomerId(sale.customerId);
    setCreateStorefrontId(sale.locationId);
    setCustomerSearch("");
    setCreateTransactionType(sale.transactionType === "wholesale_sale" ? "wholesale_sale" : "invoice");
    setCreateDueDate(sale.dueDate ?? todayIsoDate());
    setCreateNotes(sale.invoiceNotes ?? "");
    setCreateIncludeTaxBreakdown(sale.includeTaxBreakdown);
    setCreateIncludeBusinessInfo(sale.includeBusinessInfo);
    setCreateItems(
      sale.items.map((item) => ({
        key: crypto.randomUUID(),
        productId: item.productId,
        variantKey: item.variantKey,
        name: item.productName,
        sku: item.sku,
        quantity: item.quantity,
        unitCode: item.unitCode,
        discount: fromCents(item.discountAmountCents),
        // Pre-filled with the item's own current price so re-submitting without touching this line
        // keeps its price exactly as it was, never re-priced from the product's CURRENT price.
        priceOverride: fromCents(Math.round(item.unitPriceCents * (item.unitFactor ?? 1))),
        stockSource: item.stockSource,
        isLocallySourced: item.isLocallySourced,
        // item.localCostCents is stored as the TOTAL for this line (see money.ts's own doc comment
        // on the pair below) — back it out to the per-unit figure this field shows.
        localCost: totalCentsToUnitCostText(item.localCostCents, item.quantity / (item.unitFactor ?? 1)),
        localSupplierId: item.localSupplierId,
        // Same "keep exactly what it was" reasoning as priceOverride above — derive the frozen line's
        // inclusive/exclusive mode the same way computeTaxBreakdown does (tax-calculation.ts) so
        // re-submitting without touching this line keeps its VAT mode exactly as it was too.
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
      sale.notesSections.map((section) => ({ key: crypto.randomUUID(), title: section.title, body: section.body }))
    );
    setCreateServiceCharges(
      sale.serviceCharges.map((charge) => ({
        key: crypto.randomUUID(),
        name: charge.name,
        fee: fromCents(charge.feeCents),
        cost: fromCents(charge.costCents),
        taxType: charge.taxType,
        taxInclusive: charge.taxInclusive
      }))
    );
    setCreateDelivery(
      sale.delivery
        ? {
          riderId: sale.delivery.riderId,
          recipientName: sale.delivery.recipientName,
          country: sale.delivery.country ?? "",
          town: sale.delivery.town ?? "",
          physicalAddress: sale.delivery.physicalAddress,
          notes: sale.delivery.notes ?? "",
          fee: fromCents(sale.delivery.feeCents),
          cost: fromCents(sale.delivery.costCents)
        }
        : null
    );
    setProductSearch("");
    setIncludeInitialPayment(false);
    setInitialPaymentMethodId("");
    setInitialPaymentAmount("");
    setInitialPaymentReference("");
    setCreateError(null);
    setCreateOpen(true);
  }

  /** The same form, filled from a pending order request — its line prices were frozen by SERVER
   * when it was saved, so they come back as the lines' prices. Notes sections aren't part of a
   * request (SERVER doesn't keep them), so none are shown. */
  function openEditOrder(order: OrderRequestDetail): void {
    resetMpesaVerification();
    resetOrderForm();
    setOpenOrderId(null);
    setEditingInvoiceId(null);
    setEditingDraftId(null);
    setEditingOrderId(order.id);
    setOrderOriginalTotalCents(order.totalCents);
    const p = order.payload;
    setCreateCustomerId(p.customerId);
    setCreateStorefrontId(order.locationId);
    setCustomerSearch("");
    setCreateTransactionType(p.transactionType);
    setCreateNotes(p.invoiceNotes ?? "");
    setCreateIncludeTaxBreakdown(p.includeTaxBreakdown);
    setCreateIncludeBusinessInfo(p.includeBusinessInfo);
    setCreateItems(
      p.items.map((item) => {
        const product = productById.get(item.productId);
        const factor = unitFactor(product?.unitConfig ?? null, item.unitCode ?? null);
        return {
          key: crypto.randomUUID(),
          productId: item.productId,
          variantKey: item.variantKey ?? null,
          name: product?.name ?? "",
          sku: product?.sku ?? "",
          quantity: item.quantity,
          unitCode: item.unitCode ?? null,
          discount: fromCents(item.discountAmountCents ?? 0),
          priceOverride: item.unitPriceCents !== undefined ? fromCents(Math.round(item.unitPriceCents * factor)) : "",
          stockSource: "storefront" as const,
          isLocallySourced: item.isLocallySourced ?? false,
          localCost: totalCentsToUnitCostText(item.localCostCents ?? null, item.quantity / factor),
          localSupplierId: item.localSupplierId ?? null,
          taxInclusiveOverride: null,
          sectionLabel: item.sectionLabel ?? null
        };
      })
    );
    setActiveSectionLabel("");
    setNewSectionNameDraft("");
    setIsAddingNewSection(false);
    setCreateNotesSections([]);
    setCreateServiceCharges(
      p.serviceCharges.map((charge) => ({
        key: crypto.randomUUID(),
        name: charge.name,
        fee: fromCents(charge.feeCents),
        cost: fromCents(charge.costCents),
        taxType: "none" as const,
        taxInclusive: null
      }))
    );
    setCreateDelivery(
      p.delivery
        ? {
          riderId: p.delivery.riderId ?? null,
          recipientName: p.delivery.recipientName,
          country: p.delivery.country ?? "",
          town: p.delivery.town ?? "",
          physicalAddress: p.delivery.physicalAddress,
          notes: p.delivery.notes ?? "",
          fee: fromCents(p.delivery.feeCents),
          cost: fromCents(p.delivery.costCents),
          ...(p.delivery.logistics ? { logistics: { ...emptyLogistics, ...p.delivery.logistics } } : {}),
          ...(p.delivery.otherRiderIds?.length ? { otherRiderIds: p.delivery.otherRiderIds } : {})
        }
        : null
    );
    setOrderStockSource(p.stockSource);
    setOrderDeliveryDate(p.deliveryDate ?? "");
    if (p.paymentTerms.kind === "cash_before_delivery") {
      setOrderPayMode("cash_before_delivery");
      setOrderPaidLocked({
        paymentMethodId: p.paymentTerms.paymentMethodId,
        methodName: p.paymentTerms.paymentMethodName,
        reference: p.paymentTerms.reference,
        amountCents: p.paymentTerms.amountCents
      });
    } else if ([7, 14, 21, 30].includes(p.paymentTerms.days)) {
      setOrderPayDays(p.paymentTerms.days);
    } else {
      setOrderPayDays("custom");
      setOrderCustomDays(String(p.paymentTerms.days));
    }
    setProductSearch("");
    setIncludeInitialPayment(false);
    setInitialPaymentMethodId("");
    setInitialPaymentAmount("");
    setInitialPaymentReference("");
    setCreateError(null);
    setCreateOpen(true);
  }

  const loadDrafts = useCallback(async (): Promise<void> => {
    if (!canCreate) return;
    try {
      setDrafts(await window.blueLedger.invoiceDraft.list());
    } catch {
      // Drafts are a convenience — a failed read just shows none, never breaks the page.
    }
  }, [canCreate]);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

  function buildDraftForm(): InvoiceDraftForm {
    return {
      v: 1,
      customerId: createCustomerId,
      storefrontId: createStorefrontId,
      transactionType: createTransactionType,
      dueDate: createDueDate,
      notes: createNotes,
      includeTaxBreakdown: createIncludeTaxBreakdown,
      includeBusinessInfo: createIncludeBusinessInfo,
      items: createItems,
      serviceCharges: createServiceCharges,
      delivery: createDelivery,
      notesSections: createNotesSections,
      includeInitialPayment,
      initialPaymentMethodId,
      initialPaymentAmount,
      initialPaymentReference
    };
  }

  /** Lenient on purpose: an unfinished invoice (no customer, no lines yet) is exactly what a draft is.
   * Stays on this computer only — never synced. */
  async function saveAsDraft(): Promise<void> {
    if (!createCustomerId && createItems.length === 0 && createServiceCharges.length === 0) {
      showErrorToast("Pick a customer or add something before saving a draft");
      return;
    }
    setSavingDraft(true);
    try {
      const saved = await window.blueLedger.invoiceDraft.save({
        id: editingDraftId,
        customerId: createCustomerId,
        customerName: customers.find((customer) => customer.id === createCustomerId)?.name ?? null,
        storefrontId: createStorefrontId || null,
        itemCount: createItems.length + createServiceCharges.length,
        estimatedTotalCents: Math.max(0, createTotals.grandTotalCents),
        form: buildDraftForm()
      });
      setEditingDraftId(saved.id);
      setCreateOpen(false);
      showSuccessToast(editingDraftId ? "Draft updated" : "Saved as draft");
      await loadDrafts();
    } catch (err) {
      const message = getErrorMessage(err, "Failed to save draft");
      setCreateError(message);
      showErrorToast(message);
    } finally {
      setSavingDraft(false);
    }
  }

  /** Restores a draft into the same New Invoice form. Lines keep the prices typed into them; the
   * invoice is still fully re-priced and validated by createInvoice when it's actually created. */
  async function openDraft(id: string): Promise<void> {
    try {
      const draft = await window.blueLedger.invoiceDraft.get(id);
      const form = draft.form as Partial<InvoiceDraftForm>;
      openCreateModal();
      setEditingDraftId(draft.id);
      setCreateCustomerId(form.customerId ?? null);
      setCreateStorefrontId(form.storefrontId ?? "");
      setCreateTransactionType(form.transactionType === "wholesale_sale" ? "wholesale_sale" : "invoice");
      setCreateDueDate(form.dueDate ?? todayIsoDate());
      setCreateNotes(form.notes ?? "");
      setCreateIncludeTaxBreakdown(form.includeTaxBreakdown ?? true);
      setCreateIncludeBusinessInfo(form.includeBusinessInfo ?? defaultIncludeBusinessInfoRef.current);
      setCreateItems((form.items ?? []).map((line) => ({ ...line, key: line.key || crypto.randomUUID() })));
      setCreateServiceCharges(form.serviceCharges ?? []);
      setCreateDelivery(form.delivery ?? null);
      setCreateNotesSections(form.notesSections ?? []);
      setIncludeInitialPayment(form.includeInitialPayment ?? false);
      setInitialPaymentMethodId(form.initialPaymentMethodId ?? "");
      setInitialPaymentAmount(form.initialPaymentAmount ?? "");
      setInitialPaymentReference(form.initialPaymentReference ?? "");
      setDraftsOpen(false);
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to open draft"));
      void loadDrafts();
    }
  }

  async function deleteDraft(draft: InvoiceDraftListItem): Promise<void> {
    const ok = await confirm({
      title: "Delete this draft?",
      message: `${draft.customerName ?? "Draft"} — this can't be undone.`,
      tone: "danger",
      confirmLabel: "Delete Draft"
    });
    if (!ok) return;
    try {
      await window.blueLedger.invoiceDraft.delete(draft.id);
      if (editingDraftId === draft.id) setEditingDraftId(null);
      showSuccessToast("Draft deleted");
      await loadDrafts();
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to delete draft"));
    }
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
          sectionLabel: targetSectionLabel,
          stockSource: "storefront"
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

  function updateCreateStockSource(key: string, stockSource: InvoiceStockSource): void {
    setCreateItems((prev) => prev.map((line) => (line.key === key ? { ...line, stockSource } : line)));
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

  /** Order mode's save: the form's content as an order request (SERVER validates and prices it again). */
  async function submitOrderRequest(approveNow: boolean): Promise<void> {
    function fail(message: string): void {
      setCreateError(message);
      showErrorToast(message);
      setCreateSaving(false);
    }
    if (!orderDeliveryDate) return fail("Choose the delivery date");
    const days = orderPayDays === "custom" ? Number(orderCustomDays) : orderPayDays;
    let paymentTerms: OrderPaymentTermsInput;
    if (orderPaidLocked) {
      paymentTerms = { kind: "cash_before_delivery", paymentMethodId: orderPaidLocked.paymentMethodId, reference: orderPaidLocked.reference ?? undefined };
    } else if (orderPayMode === "pay_later") {
      if (!Number.isInteger(days) || days < 1 || days > 365) return fail("Enter how many days the customer has to pay (1–365)");
      paymentTerms = { kind: "pay_later", days };
    } else {
      if (!initialPaymentMethodId) return fail("Choose how the customer paid");
      if (selectedInitialMethod?.requiresReference && !initialPaymentReference.trim()) return fail(`${selectedInitialMethod.name} needs its reference`);
      paymentTerms = { kind: "cash_before_delivery", paymentMethodId: initialPaymentMethodId, reference: initialPaymentReference.trim() || undefined, mpesaClaimKey };
    }
    if (orderOverCreditLimit && orderCredit?.limitCents != null) {
      return fail(
        `Credit limit reached: this customer's limit is ${currency} ${formatCents(orderCredit.limitCents)} and they already owe ${currency} ${formatCents(orderCredit.usedCents)} (available ${currency} ${formatCents(orderCredit.availableCents ?? 0)}). This order would add ${currency} ${formatCents(orderCreditCents)}. Reduce the order or take payment before delivery.`
      );
    }

    const content: OrderRequestContent = {
      customerId: createCustomerId!,
      transactionType: "invoice",
      invoiceNotes: createNotes.trim() || undefined,
      includeTaxBreakdown: plainOrder ? false : createIncludeTaxBreakdown,
      includeBusinessInfo: plainOrder ? false : createIncludeBusinessInfo,
      locationId: session && !session.branch ? createStorefrontId || undefined : undefined,
      items: createItems.map((line) => {
        const factor = unitFactor(productById.get(line.productId)?.unitConfig ?? null, line.unitCode);
        return {
          productId: line.productId,
          quantity: line.quantity,
          discountAmountCents: toCents(line.discount),
          unitPriceCents: line.priceOverride.trim() ? toPriceCents(line.priceOverride) / factor : undefined,
          unitCode: line.unitCode,
          isLocallySourced: line.isLocallySourced,
          localCostCents: line.isLocallySourced && line.localCost.trim() ? unitCostToTotalCents(line.localCost, line.quantity / factor) : undefined,
          localSupplierId: line.localSupplierId,
          sectionLabel: line.sectionLabel,
          variantKey: line.variantKey
        };
      }),
      serviceCharges: createServiceCharges.map((charge) => ({ name: charge.name, feeCents: toCents(charge.fee), costCents: toCents(charge.cost) })),
      delivery: createDelivery
        ? {
          riderId: createDelivery.riderId,
          recipientName: createDelivery.recipientName,
          country: createDelivery.country,
          town: createDelivery.town,
          physicalAddress: createDelivery.physicalAddress,
          notes: createDelivery.notes,
          feeCents: toCents(createDelivery.fee),
          costCents: toCents(createDelivery.cost),
          ...(formNote ? { logistics: logisticsInput(createDelivery.logistics) } : {}),
          ...(multipleRiders && createDelivery.riderId
            ? { otherRiderIds: (createDelivery.otherRiderIds ?? []).filter((id) => id !== createDelivery.riderId) }
            : {})
        }
        : undefined,
      stockSource: orderStockSource,
      paymentTerms,
      deliveryDate: orderDeliveryDate
    };

    try {
      const saved = editingOrderId
        ? await window.blueLedger.orderRequest.update(editingOrderId, content)
        : await window.blueLedger.orderRequest.create({ ...content, id: orderRequestId, approveNow });
      setCreateOpen(false);
      setEditingOrderId(null);
      await loadOrders();
      setOpenOrderId(saved.id);
      showSuccessToast(
        editingOrderId ? "Order request updated" : saved.status === "approved" ? "Order approved: invoice created" : "Order request placed: waiting for approval"
      );
    } catch (err) {
      const message = getErrorMessage(err, editingOrderId ? "Failed to update the order request" : "Failed to place the order request");
      setCreateError(message);
      showErrorToast(message);
    } finally {
      setCreateSaving(false);
    }
  }

  async function submitCreateInvoice(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setCreateSaving(true);
    setCreateError(null);

    if (!createCustomerId) {
      setCreateError("Select a customer");
      setCreateSaving(false);
      return;
    }
    if (createItems.length === 0 && createServiceCharges.length === 0) {
      setCreateError("Add at least one product or service charge");
      setCreateSaving(false);
      return;
    }
    if (!editingInvoiceId && session && !session.branch && !createStorefrontId) {
      const message = "Choose a storefront for this invoice";
      setCreateError(message);
      showErrorToast(message);
      setCreateSaving(false);
      return;
    }
    // Checking this box with no cost is exactly how a real client's cashier accidentally skipped a
    // whole line's worth of stock tracking with zero margin recorded either — see
    // createInvoiceSchema's own refine (shared/schemas/invoice.ts) for the server-side backstop this
    // mirrors. Caught here first so the user sees it instantly instead of after a round trip.
    const missingLocalCost = createItems.find((line) => line.isLocallySourced && !line.localCost.trim());
    if (missingLocalCost) {
      const message = `Enter the buying price for "${missingLocalCost.name}" (sourced from another shop) before saving this invoice.`;
      setCreateError(message);
      showErrorToast(message);
      setCreateSaving(false);
      return;
    }

    if (orderMode) {
      const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
      await submitOrderRequest(submitter?.dataset.approve === "1");
      return;
    }

    const payload = {
      customerId: createCustomerId,
      transactionType: createTransactionType,
      dueDate: createDueDate,
      invoiceNotes: createNotes,
      includeTaxBreakdown: createIncludeTaxBreakdown,
      includeBusinessInfo: createIncludeBusinessInfo,
      locationId: session && !session.branch ? createStorefrontId : undefined,
      items: createItems.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        discountAmountCents: toCents(line.discount),
        unitPriceCents: line.priceOverride.trim() ? toPriceCents(line.priceOverride) / unitFactor(productById.get(line.productId)?.unitConfig ?? null, line.unitCode) : undefined,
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
        variantKey: line.variantKey,
        // Only sent when the per-line Stock select is shown — omitted keeps an edited line's current
        // source (and means "storefront" on create), so a tenant with the toggle off never sends it.
        stockSource: lineStockChoice ? line.stockSource : undefined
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
        : null,
      initialPayment:
        includeInitialPayment && initialPaymentMethodId && initialPaymentCents > 0
          ? {
            paymentMethodId: initialPaymentMethodId,
            amountCents: initialPaymentCents,
            reference: initialPaymentReference
          }
          : null,
      mpesaVerifications
    };

    try {
      if (editingInvoiceId) {
        const updated = await window.blueLedger.invoice.update(editingInvoiceId, payload);
        setCreateOpen(false);
        await loadAll();
        if (viewingSale?.id === editingInvoiceId) setViewingSale(updated);
        showSuccessToast("Invoice updated");
      } else {
        const created = await window.blueLedger.invoice.create(payload);
        attachMpesaClaim(created.id);
        setCreateOpen(false);
        if (editingDraftId) {
          // The draft has become a real (synced) invoice — remove it so it can't be created twice.
          try {
            await window.blueLedger.invoiceDraft.delete(editingDraftId);
          } catch {
            showErrorToast("Invoice created, but its draft could not be removed — delete it from Drafts");
          }
          setEditingDraftId(null);
          void loadDrafts();
        }
        await loadAll();
        showSuccessToast("Invoice created");
      }
    } catch (err) {
      const message = getErrorMessage(err, editingInvoiceId ? "Failed to update invoice" : "Failed to create invoice");
      setCreateError(message);
      showErrorToast(message);
    } finally {
      setCreateSaving(false);
    }
  }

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
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal">{orderMode ? "Sales" : "Invoices"}</p>
            <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold">
              <FileText className="size-5 text-primary" aria-hidden="true" />
              {orderMode ? "Customer Order Request" : "Billing & Receivables"}
            </h2>
            {!orderMode && <p className="mt-1 text-xs font-semibold text-muted">Wholesale invoices and credit sales.</p>}
          </div>
          <div className="flex items-center gap-2">
            {canExport && exportRequest && !ordersOnly && <ExportMenu request={exportRequest} />}
            {!ordersOnly && <ExcelExportButton />}
            {!ordersOnly && mayExport && (
              <Button
                type="button"
                onClick={() => {
                  setStatementSearch("");
                  setStatementPickerOpen(true);
                }}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                <FileBarChart className="mr-1.5 size-4" aria-hidden="true" />
                Statement
              </Button>
            )}
            {canCreate && !orderMode && (
              <Button
                type="button"
                onClick={() => {
                  void loadDrafts();
                  setDraftsOpen(true);
                }}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                <FilePen className="mr-1.5 size-4" aria-hidden="true" />
                Drafts
                {drafts.length > 0 && (
                  <span className="ml-1.5 grid min-w-5 place-items-center rounded-full bg-warning px-1.5 text-[10px] text-white">
                    {drafts.length}
                  </span>
                )}
              </Button>
            )}
            {(orderMode ? can("order_requests", "create") : canCreate) && (
              <Button type="button" onClick={openCreateModal} className="h-9 text-xs">
                <Plus className="mr-1.5 size-4" aria-hidden="true" />
                {orderMode ? "New Order Request" : "New Invoice"}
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
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-3"> 
            <StatTile
              icon={Wallet}
              label="Total Outstanding"
              value={`${currency} ${formatCents(summary.totalOutstandingCents)}`}
              tone="primary"
            />
            <StatTile
              icon={Ban}
              label="Total Overdue"
              value={`${currency} ${formatCents(summary.totalOverdueCents)}`}
              tone="danger"
            />

            <StatTile icon={FileText} label="Total Invoices" value={String(summary.totalInvoices)} tone="accent" />
          </div>
        )}

        <div className="mt-4">
          <PaymentDateFilter value={paymentDateSelection} onChange={(next) => {
            orderLoadSequence.current += 1;
            setPaymentDateSelection(next);
            setOrders(null);
            if (next.mode !== "all") setYearFilter(ALL_YEARS_VALUE);
          }} />
        </div>

        {orderMode && <OrderRequestsPanel orders={orders} error={ordersError} currency={currency} onOpen={setOpenOrderId} />}

        {!ordersOnly && (
          <>
        {orderMode && <p className="mt-8 text-[11px] font-extrabold uppercase tracking-wider text-muted">Earlier documents</p>}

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
                placeholder="Search by invoice number or customer"
                className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition placeholder:font-normal placeholder:text-muted/60 focus:border-accent focus:ring-4 focus:ring-accent/15"
              />
            </div>
          </label>
          <SelectField
            label="Year"
            disabled={Boolean(paymentRange)}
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
        </div>

        <div className="mt-5">
          {invoices === null ? (
            <div className="flex min-h-[240px] items-center justify-center text-muted">
              <Loader2 className="size-6 animate-spin" aria-hidden="true" />
            </div>
          ) : filteredInvoices && filteredInvoices.length === 0 ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-10 text-center">
              <div className="grid size-14 place-items-center rounded-2xl bg-soft text-primary">
                <FileText className="size-7" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-lg font-extrabold">No invoices found</h3>
              <p className="mt-1 max-w-sm text-sm font-semibold text-muted">
                {invoices.length === 0
                  ? "Create your first invoice to start tracking wholesale billing."
                  : "Try a different filter or search term."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full table-fixed border-collapse text-sm">
                <colgroup>
                  <col className="w-[7%]" />
                  <col className="w-[9%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                </colgroup>
                <thead>
                  <tr className="bg-primary text-white">
                    <Th onClick={() => toggleSort("invoiceNumber")} active={sortKey === "invoiceNumber"} direction={sortDir}>
                      Invoice #
                    </Th>
                    <Th onClick={() => toggleSort("invoiceDate")} active={sortKey === "invoiceDate"} direction={sortDir}>
                      Issued
                    </Th>
                    <Th onClick={() => toggleSort("grandTotalCents")} active={sortKey === "grandTotalCents"} direction={sortDir} className="text-right">
                      Amount
                    </Th>
                    <Th className="text-right">Paid</Th>
                    <Th onClick={() => toggleSort("balanceDueCents")} active={sortKey === "balanceDueCents"} direction={sortDir} className="text-right">
                      Balance
                    </Th>
                    <Th>Status</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {(filteredInvoices ?? []).map((invoice) => (
                    <tr key={invoice.id} className="border-t border-line odd:bg-white even:bg-soft/50">

                      <td className="truncate px-3 py-2.5 text-xs font-bold tabular-nums text-ink">
                        <div className="flex flex-col gap-0.5">
                          <span className="truncate font-bold text-muted">
                            {invoice.invoiceNumber}
                          </span>
                          <span>
                            {invoice.customerName ?? "—"}
                          </span>
                          <span className="text-primary">
                            {invoice.locationName ?? "—"}
                          </span>
                        </div>
                      </td>
                      <td className="truncate px-3 py-2.5 text-xs font-semibold text-muted">
                        <div className="flex flex-col gap-0.5">
                          <span>ISSUE: {formatDate(invoice.invoiceDate)}</span>
                          <span className="text-warning font-bold">DUE: {formatDate(invoice.dueDate)}</span>
                        </div>
                      </td>

                      <td className="px-3 py-2.5 text-right text-xs font-bold tabular-nums text-ink">
                        {formatCents(invoice.grandTotalCents)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-xs font-bold tabular-nums text-muted">
                        {formatCents(invoice.amountPaidCents)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-xs font-bold tabular-nums text-ink">
                        {formatCents(invoice.balanceDueCents)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <DashedPill tone={statusTone(invoice.paymentStatus)} className={invoiceCountdownClass(invoice)}>
                            {invoiceStatusLabel(invoice)}
                          </DashedPill>
                          {cancellationStatusBySaleId.get(invoice.id)?.pending && (
                            <DashedPill tone="accent">Cancellation Pending</DashedPill>
                          )}
                          {!cancellationStatusBySaleId.get(invoice.id)?.pending &&
                            cancellationStatusBySaleId.get(invoice.id)?.rejected && (
                              <DashedPill tone="neutral">Cancellation Rejected</DashedPill>
                            )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => void openView(invoice.id)}
                            aria-label="View invoice"
                            title="View Invoice"
                            className="grid size-8 place-items-center rounded-lg border border-line text-muted transition hover:bg-soft hover:text-ink cursor-pointer"
                          >
                            <Eye className="size-3.5" aria-hidden="true" />
                          </button>
                          {invoice.hasDeliveryNote && (
                            <button
                              type="button"
                              onClick={() => void openDeliveryNote(invoice)}
                              aria-label="View delivery note"
                              title="View Delivery Note"
                              className="grid size-8 place-items-center rounded-lg border border-line text-muted transition hover:bg-soft hover:text-primary cursor-pointer"
                            >
                              <Package className="size-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {!invoice.hasDeliveryNote && canEdit && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setAttachingDeliveryInvoice(invoice);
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
          </>
        )}
      </section>

      <Modal
        open={viewingSale !== null || viewLoading}
        onClose={closeView}
        title={viewingSale?.invoiceNumber ?? "Invoice"}
        description="Products sold, payment history, and outstanding balance."
        widthClassName="max-w-2xl"
      >
        {viewLoading ? (
          <div className="flex min-h-[220px] items-center justify-center text-muted">
            <Loader2 className="size-6 animate-spin" aria-hidden="true" />
          </div>
        ) : viewingSale ? (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <DashedPill tone={statusTone(viewingSale.paymentStatus)} className={invoiceCountdownClass(viewingSale)}>{invoiceStatusLabel(viewingSale)}</DashedPill>
              <DashedPill tone="accent">{transactionTypeLabel(viewingSale.transactionType)}</DashedPill>
              {cancellationStatusBySaleId.get(viewingSale.id)?.pending && (
                <DashedPill tone="accent">Cancellation Pending</DashedPill>
              )}
              {!cancellationStatusBySaleId.get(viewingSale.id)?.pending &&
                cancellationStatusBySaleId.get(viewingSale.id)?.rejected && (
                  <DashedPill tone="neutral">Cancellation Rejected</DashedPill>
                )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Customer</p>
                <p className="mt-0.5 truncate text-sm font-bold text-ink">{viewingSale.customerName ?? "—"}</p>
              </div>
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Storefront</p>
                <p className="mt-0.5 truncate text-sm font-bold text-ink">{viewingSale.locationName}</p>
              </div>
              {(() => {
                const mainStoreLines = viewingSale.items.filter((item) => item.stockSource === "main_store");
                if (mainStoreLines.length === 0) return null;
                const all = mainStoreLines.length === viewingSale.items.length;
                return (
                  <div
                    className="rounded-lg border border-line bg-soft px-3 py-2.5"
                    title={`From Main Store: ${mainStoreLines.map((item) => item.productName).join(", ")}`}
                  >
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Stock From</p>
                    <p className="mt-0.5 truncate text-sm font-bold text-ink">
                      {all ? "Main Store" : `Mixed — ${mainStoreLines.length} of ${viewingSale.items.length} lines from Main Store`}
                    </p>
                  </div>
                );
              })()}
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Issued By</p>
                <p className="mt-0.5 truncate text-sm font-bold text-ink">{viewingSale.employeeName}</p>
              </div>
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Invoice Date</p>
                <p className="mt-0.5 text-sm font-bold text-ink">{formatDate(viewingSale.invoiceDate)}</p>
              </div>
              <div className="rounded-lg border border-line bg-soft px-3 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Due Date</p>
                <p className="mt-0.5 text-sm font-bold text-ink">{formatDate(viewingSale.dueDate)}</p>
              </div>
            </div>

            {/* Custom profile feature "plainOrderDocuments": always off, never offered. */}
            {!plainDocs && (
<>
            <div className="mt-4">
              <CheckboxField
                label="Include tax information"
                description="Shows the Tax Breakdown section on this invoice's print, download, and share"
                checked={viewingSale.includeTaxBreakdown}
                onChange={(checked) => void handleToggleTaxBreakdown(checked)}
              />
            </div>

            <div className="mt-4">
              <CheckboxField
                label="Include storefront information"
                description="Shows the shop name, logo, address, contacts and header/footer text on this invoice. Turn off for a fully anonymous invoice."
                checked={viewingSale.includeBusinessInfo}
                onChange={(checked) => void handleToggleBusinessInfo(checked)}
              />
            </div>
</>
)}

            <div className="mt-4">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Products</p>
              <div className="mt-2 space-y-3">
                {groupItemsBySections(presentDocumentPrices(viewingSale).items).map((group) => (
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

            {viewingSale.items.some((item) => item.isLocallySourced) && (
              <div className="mt-4 rounded-lg border border-line bg-soft px-3.5 py-3">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                  Sourced From Another Shop
                </p>
                <p className="mt-0.5 text-[11px] font-semibold text-muted">
                  Internal record only — never shown on the printed/shared invoice.
                </p>
                <div className="mt-2 space-y-1.5">
                  {viewingSale.items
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

            {viewingSale.serviceCharges.length > 0 && (
              <div className="mt-4">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Service Charges</p>
                <div className="mt-2 space-y-1.5">
                  {viewingSale.serviceCharges.map((charge) => (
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

            {viewingSale.delivery && (
              <div className="mt-4 rounded-lg border border-dashed border-line bg-soft/50 p-3">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Delivery</p>
                <div className="mt-2 grid grid-cols-2 gap-2.5 text-sm">
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Recipient</p>
                    <p className="font-bold text-ink">{viewingSale.delivery.recipientName}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Fee</p>
                    <p className="font-bold text-ink">{formatCents(viewingSale.delivery.feeCents)}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Address</p>
                    <p className="font-semibold text-ink">
                      {[viewingSale.delivery.physicalAddress, viewingSale.delivery.town, viewingSale.delivery.country]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </div>
                  {viewingSale.delivery.riderName && (
                    <div className="col-span-2">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Rider</p>
                      <p className="font-semibold text-ink">
                        {viewingSale.delivery.riderName}
                        {viewingSale.delivery.riderPhone ? ` · ${viewingSale.delivery.riderPhone}` : ""}
                      </p>
                    </div>
                  )}
                </div>
                <p className="mt-2 text-[10px] font-semibold text-muted">
                  {viewingSale.delivery.isDelivered ? "Delivered" : "Not yet delivered"} — use the delivery note
                  button in the table to print, download, share, or update this.
                </p>
              </div>
            )}

            {viewingSale.invoiceNotes && (
              <div className="mt-4 rounded-lg border border-line bg-soft px-3.5 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
                  {hasProfileFeature(tenantContext?.customProfiles, "paymentInfoNotes") ? "Payment Information" : "Invoice Notes"}
                </p>
                <p className="mt-1 whitespace-pre-line text-sm font-semibold text-ink">{viewingSale.invoiceNotes}</p>
              </div>
            )}

            {viewingSale.notesSections.map((section, index) => (
              <div key={index} className="mt-4 rounded-lg border border-line bg-soft px-3.5 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">{section.title}</p>
                <p className="mt-1 whitespace-pre-line text-sm font-semibold text-ink">{section.body}</p>
              </div>
            ))}

            <div className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Subtotal</span>
                <span className="font-bold tabular-nums">{formatCents(viewingSale.includeTaxBreakdown ? viewingSale.subtotalCents : presentDocumentPrices(viewingSale).items.reduce((sum, item) => sum + item.lineTotalCents + item.discountAmountCents, 0))}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Discount</span>
                <span className="font-bold tabular-nums">-{formatCents(presentDocumentPrices(viewingSale).discountAmountCents)}</span>
              </div>
              {viewingSale.serviceCharges.length > 0 && (
                <div className="flex justify-between text-muted">
                  <span className="font-semibold">Service Charges</span>
                  <span className="font-bold tabular-nums">
                    {formatCents(viewingSale.serviceCharges.reduce((sum, charge) => sum + charge.lineTotalCents, 0))}
                  </span>
                </div>
              )}
              {viewingSale.delivery && viewingSale.delivery.feeCents > 0 && (
                <div className="flex justify-between text-muted">
                  <span className="font-semibold">Delivery Fee</span>
                  <span className="font-bold tabular-nums">{formatCents(viewingSale.delivery.feeCents)}</span>
                </div>
              )}
              {viewingSale.includeTaxBreakdown &&
                computeAddedTaxCents(withTaxableServiceCharges(viewingSale.items, viewingSale.serviceCharges)) > 0 && (
                  <div className="flex justify-between text-muted">
                    <span className="font-semibold">Total Tax</span>
                    <span className="font-bold tabular-nums">
                      {formatCents(computeAddedTaxCents(withTaxableServiceCharges(viewingSale.items, viewingSale.serviceCharges)))}
                    </span>
                  </div>
                )}
              <div className="flex justify-between text-base font-extrabold text-ink">
                <span>Total</span>
                <span>{formatCents(viewingSale.grandTotalCents)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span className="font-semibold">Amount Paid</span>
                <span className="font-bold tabular-nums">{formatCents(viewingSale.amountPaidCents)}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-danger-soft px-3 py-2 text-base font-extrabold text-danger">
                <span>Balance Due</span>
                <span>{formatCents(viewingSale.balanceDueCents)}</span>
              </div>
            </div>

            <TaxBreakdownTable
              breakdown={computeTaxBreakdown(withTaxableServiceCharges(viewingSale.items, viewingSale.serviceCharges))}
              tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
            />

            <div className="mt-4">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Payment History</p>
              {viewingSale.payments.length === 0 ? (
                <p className="mt-2 text-xs font-semibold text-muted">No payments recorded yet.</p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {viewingSale.payments.map((payment) => (
                    <div key={payment.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-ink">
                          {payment.paymentMethodName}
                          {payment.reference ? ` · ${payment.reference}` : ""}
                        </p>
                        <p className="text-[11px] font-semibold text-muted">
                          {formatDateTime(payment.receivedAt)} · {payment.receivedByName}
                        </p>
                        {payment.paymentMethodId === WITHHOLDING_VAT_METHOD_ID && (
                          <p className="text-[11px] font-bold text-warning">
                            Kept by the customer for KRA, not cash received{payment.reference ? "" : " · certificate not added yet"}
                          </p>
                        )}
                        {payment.reference && payment.paymentMethodId !== WITHHOLDING_VAT_METHOD_ID && (
                          <MpesaSaleCodeActions
                            saleId={viewingSale.id}
                            code={payment.reference}
                            verifications={viewingSale.mpesaVerifications}
                            onChanged={async () => {
                              await refreshViewing(viewingSale.id);
                              await loadAll();
                            }}
                          />
                        )}
                      </div>
                      <p className="flex-none text-sm font-extrabold text-success">{formatCents(payment.amountCents)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {canEdit && viewingSale.payments.some((p) => p.paymentMethodId === WITHHOLDING_VAT_METHOD_ID && !p.reference) && (
              <div className="mt-2 flex gap-2">
                <input
                  value={certificateDraft}
                  onChange={(event) => setCertificateDraft(event.target.value)}
                  placeholder="KRA withholding certificate no."
                  className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink outline-none focus:border-accent"
                />
                <Button type="button" onClick={() => void saveWithholdingCertificate()} disabled={!certificateDraft.trim()} className="h-9 text-xs disabled:opacity-50">
                  Save
                </Button>
              </div>
            )}

            {canEdit && recordsPayments && viewingSale.paymentStatus !== "cancelled" && viewingSale.paymentStatus !== "paid" && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button type="button" onClick={openRecordPayment} className="h-9 text-xs">
                  <Wallet className="mr-1.5 size-3.5" aria-hidden="true" />
                  Record Payment
                </Button>
                <Button
                  type="button"
                  onClick={openMarkPaid}
                  className="h-9 border border-success/40 bg-white text-xs text-success shadow-none hover:bg-success/10"
                >
                  <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                  Mark as Paid
                </Button>
              </div>
            )}

            <div className="mt-2 grid grid-cols-3 gap-2">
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
              <Button
                type="button"
                onClick={() => setSharing(true)}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                <Share2 className="mr-1.5 size-3.5" aria-hidden="true" />
                Share
              </Button>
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

            <InvoiceCreditNotes
              invoice={viewingSale}
              canRequest={canEdit}
              onChanged={() => void window.blueLedger.sale.get(viewingSale.id).then(setViewingSale).catch(() => undefined)}
            />

            <ShareModal
              open={sharing}
              onClose={() => setSharing(false)}
              entity="sale"
              entityId={viewingSale.id}
              documentLabel={`Invoice ${viewingSale.invoiceNumber ?? ""}`.trim()}
              customerId={viewingSale.customerId}
              hasDeliveryNote={viewingSale.delivery !== null}
            />

            {canEditInvoice && viewingSale.amountPaidCents === 0 && viewingSale.paymentStatus !== "cancelled" && (
              <div className="mt-2 grid grid-cols-1 gap-2">
                <Button
                  type="button"
                  onClick={() => openEditInvoice(viewingSale)}
                  className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
                >
                  <FileText className="mr-1.5 size-3.5" aria-hidden="true" />
                  Edit Invoice
                </Button>
              </div>
            )}

            {(canApproveDirectly || canEdit) && viewingSale.paymentStatus !== "cancelled" && (
              <div className={cn("mt-2 grid gap-2", canApproveDirectly && canEdit ? "grid-cols-2" : "grid-cols-1")}>
                {canApproveDirectly && (
                  <Button
                    type="button"
                    onClick={() => void handleCancelInvoice()}
                    className="h-9 border border-danger/30 bg-white text-xs text-danger shadow-none hover:bg-danger-soft"
                  >
                    <X className="mr-1.5 size-3.5" aria-hidden="true" />
                    Cancel Invoice
                  </Button>
                )}
                {canEdit && (
                  <Button
                    type="button"
                    onClick={openCancelRequestModal}
                    disabled={Boolean(cancellationStatusBySaleId.get(viewingSale.id)?.pending)}
                    className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Ban className="mr-1.5 size-3.5" aria-hidden="true" />
                    {cancellationStatusBySaleId.get(viewingSale.id)?.pending ? "Cancellation Requested" : "Request Cancel"}
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={cancelRequestSale !== null}
        onClose={() => setCancelRequestSale(null)}
        title="Request Invoice Cancellation"
        description="A manager must approve this before anything changes — stock and money both stay exactly as they are until then."
        widthClassName="max-w-md"
      >
        {cancelRequestSale && (
          <form onSubmit={handleSubmitCancelRequest}>
            {cancelRequestError && (
              <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
                {cancelRequestError}
              </div>
            )}

            <div className="rounded-lg border border-line bg-soft px-3.5 py-2.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Cancelling</p>
              <p className="mt-0.5 text-sm font-bold text-ink">
                {cancelRequestSale.invoiceNumber} · {formatCents(cancelRequestSale.grandTotalCents)}
              </p>
            </div>

            <Field
              label="Reason"
              value={cancelReason}
              onChange={setCancelReason}
              placeholder="e.g. Customer changed their mind"
              required
              className="mt-4"
            />
            <TextAreaField
              label="Notes"
              value={cancelNotes}
              onChange={setCancelNotes}
              placeholder="Optional additional detail"
              className="mt-4"
              rows={2}
            />

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
              <Button
                type="button"
                onClick={() => setCancelRequestSale(null)}
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={cancelRequestSaving}
                className="h-9 border border-danger bg-danger text-xs text-white shadow-none hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {cancelRequestSaving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
                {cancelRequestSaving ? "Submitting..." : "Submit Request"}
              </Button>
            </div>
          </form>
        )}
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
            sourceDocumentLabel="Invoice"
            sourceDocumentNumber={viewingDelivery.sourceNumber}
            parentEntity="sale"
            parentEntityId={viewingDelivery.saleId}
            onDeliveredChange={(next) => {
              setViewingDelivery((prev) => (prev ? { ...prev, delivery: next } : prev));
              if (orderMode) void loadOrders();
            }}
          />
        ) : null}
      </Modal>

      {attachingDeliveryInvoice && (
        <AttachDeliveryModal
          parentEntity="sale"
          parentId={attachingDeliveryInvoice.id}
          customerName={attachingDeliveryInvoice.customerName}
          onClose={() => setAttachingDeliveryInvoice(null)}
          onAttached={() => {
            setAttachingDeliveryInvoice(null);
            showSuccessToast("Delivery attached");
            void loadAll();
          }}
        />
      )}

      <Modal
        open={statementPickerOpen}
        onClose={() => setStatementPickerOpen(false)}
        title="Generate Statement"
        description="Search for a customer to see every invoice they haven't fully paid off yet."
        widthClassName="max-w-md"
      >
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            autoFocus
            type="text"
            value={statementSearch}
            onChange={(event) => setStatementSearch(event.target.value)}
            placeholder="Search customers..."
            className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
          />
        </div>
        <div className="mt-3 max-h-80 space-y-1.5 overflow-y-auto">
          {filteredStatementCustomers.length === 0 ? (
            <p className="px-1 py-4 text-center text-xs font-semibold text-muted">No customers found</p>
          ) : (
            filteredStatementCustomers.map((customer) => (
              <button
                key={customer.id}
                type="button"
                onClick={() => void openStatement(customer.id)}
                className="flex w-full items-center justify-between rounded-lg border border-line px-3.5 py-2.5 text-left transition hover:bg-soft cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-ink">{customer.name}</p>
                  <p className="text-[11px] font-semibold text-muted">{customer.phone}</p>
                </div>
              </button>
            ))
          )}
        </div>
      </Modal>

      <Modal
        open={statementVm !== null || statementLoading}
        onClose={() => {
          setStatementVm(null);
          setStatementStatusFilter("pending");
          setStatementDateFrom("");
          setStatementDateTo("");
        }}
        title={statementVm ? `Statement — ${statementVm.customerName}` : "Statement"}
        description="Print, download, share, or filter this customer's statement."
        widthClassName="max-w-5xl"
      >
        {statementLoading && !statementVm ? (
          <div className="flex min-h-[160px] items-center justify-center text-muted">
            <Loader2 className="size-6 animate-spin" aria-hidden="true" />
          </div>
        ) : statementVm ? (
          <StatementPreview
            vm={statementVm}
            statusFilter={statementStatusFilter}
            dateFrom={statementDateFrom}
            dateTo={statementDateTo}
            onStatusFilterChange={handleStatementStatusFilterChange}
            onDateFromChange={handleStatementDateFromChange}
            onDateToChange={handleStatementDateToChange}
            filtering={statementLoading}
            paymentMethods={paymentMethods}
            onPaid={(customerId) => {
              void loadAll();
              void openStatement(customerId);
            }}
          />
        ) : null}
      </Modal>

      <Modal
        open={recordPaymentOpen}
        onClose={() => setRecordPaymentOpen(false)}
        title="Record Payment"
        description="Multiple payments are supported — collect balances over several days or weeks."
        widthClassName="max-w-md"
      >
        <form onSubmit={submitRecordPayment}>
          {paymentError && (
            <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
              {paymentError}
            </div>
          )}
          <SelectField
            label="Payment Method"
            value={paymentMethodId}
            onChange={setPaymentMethodId}
            options={[
              { value: "", label: "Select payment method" },
              ...activePaymentMethods.map((method) => ({ value: method.id, label: method.name }))
            ]}
          />
          <Field
            label="Amount"
            type="number"
            value={paymentAmount}
            onChange={setPaymentAmount}
            placeholder="0.00"
            required
            className="mt-4"
          />
          {suggestedWithholding > 0 && viewingSale && (
            <div className="mt-4 rounded-lg border border-warning/30 bg-warning/10 p-3">
              <p className="text-xs font-extrabold text-ink">Withholding VAT kept by the customer (2%)</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field
                  label="Withheld"
                  type="number"
                  value={withheldVat}
                  onChange={(value) => {
                    // The cash due moves with it, so the two always add up to the balance.
                    setWithheldVat(value);
                    setPaymentAmount(fromCents(Math.max(0, viewingSale.balanceDueCents - (value.trim() ? toCents(value) : 0))));
                  }}
                  placeholder="0.00"
                />
                <Field label="Certificate No." value={withholdingCertificate} onChange={setWithholdingCertificate} placeholder="Later is fine" />
              </div>
              <p className="mt-1.5 text-[11px] font-semibold text-muted">Settles that much of the invoice; it isn&apos;t cash received. Set it to 0 if they didn&apos;t withhold.</p>
            </div>
          )}
          {selectedRecordMethod?.requiresReference && (
            <Field
              label="Reference"
              value={paymentReference}
              onChange={setPaymentReference}
              placeholder="e.g. M-Pesa code, transaction ID, cheque number"
              required
              className="mt-4"
            />
          )}
          {selectedRecordMethod?.code === "MPESA" &&
            renderMpesaVerify(
              viewingMpesaState,
              viewingSale?.locationId,
              paymentReference,
              paymentAmount.trim() ? toCents(paymentAmount) : null,
              setPaymentReference
            )}
          <TextAreaField label="Notes" value={paymentNotes} onChange={setPaymentNotes} className="mt-4" rows={2} />
          <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
            <Button
              type="button"
              onClick={() => setRecordPaymentOpen(false)}
              className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
            >
              Cancel
            </Button>
            <Button type="submit" disabled={paymentSaving || !paymentMethodId} className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50">
              {paymentSaving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
              {paymentSaving ? "Saving..." : "Record Payment"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={markPaidOpen}
        onClose={() => setMarkPaidOpen(false)}
        title="Mark as Paid"
        description="Records a final payment for the full remaining balance."
        widthClassName="max-w-sm"
      >
        <form onSubmit={submitMarkPaid}>
          {markPaidError && (
            <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
              {markPaidError}
            </div>
          )}
          {viewingSale && (
            <div className="mb-4 rounded-lg border border-line bg-soft px-3.5 py-2.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Remaining Balance</p>
              <p className="mt-0.5 text-lg font-extrabold text-ink">{formatCents(viewingSale.balanceDueCents)}</p>
            </div>
          )}
          <SelectField
            label="Payment Method"
            value={markPaidMethodId}
            onChange={setMarkPaidMethodId}
            options={[
              { value: "", label: "Select payment method" },
              ...activePaymentMethods.map((method) => ({ value: method.id, label: method.name }))
            ]}
          />
          {selectedMarkPaidMethod?.requiresReference && (
            <Field
              label="Reference"
              value={markPaidReference}
              onChange={setMarkPaidReference}
              placeholder="e.g. M-Pesa code, transaction ID"
              required
              className="mt-4"
            />
          )}
          {selectedMarkPaidMethod?.code === "MPESA" &&
            renderMpesaVerify(
              viewingMpesaState,
              viewingSale?.locationId,
              markPaidReference,
              viewingSale?.balanceDueCents ?? null,
              setMarkPaidReference
            )}
          <div className="mt-6 flex items-center justify-end gap-3 border-t border-line pt-5">
            <Button
              type="button"
              onClick={() => setMarkPaidOpen(false)}
              className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={markPaidSaving || !markPaidMethodId}
              className="h-9 bg-success text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {markPaidSaving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
              {markPaidSaving ? "Saving..." : "Confirm Paid"}
            </Button>
          </div>
        </form>
      </Modal>

      {openOrderId && !viewingDelivery && !deliveryLoading && (
        <OrderRequestModal
          id={openOrderId}
          currency={currency}
          onClose={() => setOpenOrderId(null)}
          onEdit={openEditOrder}
          onOpenDeliveryNote={(order) => {
            if (!order.saleId) return;
            void openDeliveryNote({ id: order.saleId, invoiceNumber: order.invoiceNumber ?? order.requestNumber, locationId: order.locationId });
          }}
          onOpenDocument={(saleId) => {
            setOpenOrderId(null);
            void openView(saleId);
          }}
          onChanged={() => {
            void loadOrders();
            void loadAll();
          }}
        />
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={
          orderMode
            ? editingOrderId
              ? "Edit Order Request"
              : "New Order Request"
            : editingInvoiceId
              ? "Edit Invoice"
              : editingDraftId
                ? "New Invoice (from draft)"
                : "New Invoice"
        }
        description={
          orderMode
            ? "Approval creates the invoice. No stock is taken until the goods are dispatched."
            : editingInvoiceId
              ? "Only available while nothing has been paid yet — the storefront and items are re-priced from scratch on save."
              : "Goods are considered delivered now — payment can be collected in full or over time."
        }
        widthClassName="max-w-7xl"
      >
        <form onSubmit={submitCreateInvoice}>
          <div className="grid gap-6 lg:h-[calc(88vh-9rem)] lg:grid-cols-[minmax(0,4fr)_minmax(0,6fr)] lg:grid-rows-1">
            <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:pr-2">
          {createError && (
            <div className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">
              {createError}
            </div>
          )}

          {!editingInvoiceId && session && !session.branch && (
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
            {selectedCreateCustomer ? (
              <div className="mt-1.5 flex items-center justify-between rounded-lg border border-line bg-soft px-3.5 py-2.5">
                <div>
                  <p className="text-sm font-extrabold text-ink">{selectedCreateCustomer.name}</p>
                  <p className="text-[11px] font-semibold text-muted">{selectedCreateCustomer.phone}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCreateCustomerId(null)}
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
                  placeholder="Search customer by name or phone"
                  className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
                />
                {filteredCustomers.length > 0 && (
                  <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-line bg-white shadow-soft">
                    {filteredCustomers.map((customer) => (
                      <button
                        key={customer.id}
                        type="button"
                        onClick={() => {
                          setCreateCustomerId(customer.id);
                          setCustomerSearch("");
                        }}
                        className="flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-soft cursor-pointer"
                      >
                        <span className="font-bold text-ink">{customer.name}</span>
                        <span className="text-xs font-semibold text-muted">{customer.phone}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Every order request is a Customer Order Request: no Type, and its due date follows from its payment terms. */}
          {!orderMode && (
          <div className="mt-4 grid grid-cols-2 gap-4">
            <SelectField
              label="Transaction Type"
              value={createTransactionType}
              onChange={(value) => setCreateTransactionType(value as "invoice" | "wholesale_sale")}
              options={[
                { value: "invoice", label: "Invoice" },
                { value: "wholesale_sale", label: "Wholesale Sale" }
              ]}
            />
            <Field label="Due Date" type="date" value={createDueDate} onChange={setCreateDueDate} required />
          </div>
          )}

          {orderMode && (
            <div className="mt-4 space-y-4 rounded-lg border border-line bg-soft/60 p-3.5">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Stock from</span>
                <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-white p-1">
                  {(["storefront", "main_store"] as const).map((source) => (
                    <button
                      key={source}
                      type="button"
                      onClick={() => setOrderStockSource(source)}
                      disabled={source === "main_store" && !canChooseStockSource}
                      className={cn(
                        "h-8 cursor-pointer rounded-md text-xs font-extrabold transition disabled:cursor-not-allowed disabled:opacity-40",
                        orderStockSource === source ? "bg-primary text-white" : "text-muted hover:bg-soft"
                      )}
                    >
                      {source === "storefront" ? "Storefront" : "Main Store"}
                    </button>
                  ))}
                </div>
                {!canChooseStockSource && (
                  <p className="mt-1 text-[11px] font-semibold text-muted">Main Store orders need the admin "Invoice stock from Main Store" setting.</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Delivery Date" type="date" value={orderDeliveryDate} onChange={setOrderDeliveryDate} required />
                {createCustomerId && orderCustomerOwing?.customerId === createCustomerId && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-white p-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-muted">B/C before delivery</p>
                      <p className="font-extrabold text-ink">
                        {currency} {formatCents(orderCustomerOwing.owesCents)}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-muted">B/C after delivery</p>
                      <p className="font-extrabold text-ink">
                        {currency}{" "}
                        {formatCents(
                          orderCustomerOwing.owesCents +
                            createTotals.grandTotalCents -
                            (orderPaidLocked ? orderPaidLocked.amountCents : orderPayMode === "cash_before_delivery" ? createTotals.grandTotalCents : 0)
                        )}
                      </p>
                    </div>
                  </div>
                )}
              </div>
              {orderCredit?.enforced && orderCredit.limitCents !== null && (
                <div className={`rounded-lg p-2.5 text-xs ${orderOverCreditLimit ? "bg-danger-soft text-danger" : "bg-white text-ink"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold opacity-70">Credit limit</span>
                    <span className="font-extrabold">
                      {currency} {formatCents(orderCredit.limitCents)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold opacity-70">Available credit</span>
                    <span className="font-extrabold">
                      {currency} {formatCents(orderCredit.availableCents ?? 0)}
                    </span>
                  </div>
                  {orderOverCreditLimit && (
                    <p className="mt-1 font-extrabold">
                      This order goes {currency} {formatCents(orderCredit.usedCents + orderCreditCents - orderCredit.limitCents)} over the limit. Reduce it or take payment before
                      delivery.
                    </p>
                  )}
                </div>
              )}

              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Payment</span>
                {orderPaidLocked ? (
                  <p className="mt-1.5 text-xs font-extrabold text-success">
                    Paid before delivery · {orderPaidLocked.methodName}
                    {orderPaidLocked.reference ? ` · ${orderPaidLocked.reference}` : ""} · {currency} {formatCents(orderPaidLocked.amountCents)}. The total can't change.
                  </p>
                ) : (
                  <>
                    {lockedOrderTerms !== null && (
                      <p className="mt-1.5 rounded-lg bg-white px-3 py-2 text-xs font-extrabold text-accent">
                        {lockedOrderTerms === 0 ? "Cash before delivery" : `Pay within ${lockedOrderTerms} days`} · this customer's terms
                      </p>
                    )}
                    <div className={cn("mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-white p-1", lockedOrderTerms !== null && "hidden")}>
                      {(
                        [
                          ["cash_before_delivery", "Cash before delivery"],
                          ["pay_later", "Pay later"]
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setOrderPayMode(mode)}
                          disabled={Boolean(editingOrderId) && mode === "cash_before_delivery"}
                          className={cn(
                            "h-8 cursor-pointer rounded-md text-xs font-extrabold transition disabled:cursor-not-allowed disabled:opacity-40",
                            orderPayMode === mode ? "bg-primary text-white" : "text-muted hover:bg-soft"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {orderPayMode === "pay_later" ? (
                      <div className="mt-2.5">
                        <div className={cn("flex flex-wrap gap-1.5", lockedOrderTerms !== null && "hidden")}>
                          {[7, 14, 21, 30].map((days) => (
                            <button
                              key={days}
                              type="button"
                              onClick={() => setOrderPayDays(days)}
                              className={cn(
                                "h-8 cursor-pointer rounded-full border px-3 text-xs font-extrabold",
                                orderPayDays === days ? "border-primary bg-primary text-white" : "border-line bg-white text-ink"
                              )}
                            >
                              {days} days
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setOrderPayDays("custom")}
                            className={cn(
                              "h-8 cursor-pointer rounded-full border px-3 text-xs font-extrabold",
                              orderPayDays === "custom" ? "border-primary bg-primary text-white" : "border-line bg-white text-ink"
                            )}
                          >
                            Custom
                          </button>
                        </div>
                        {orderPayDays === "custom" && lockedOrderTerms === null && (
                          <Field label="Days to pay" type="number" value={orderCustomDays} onChange={setOrderCustomDays} placeholder="e.g. 45" className="mt-2.5" />
                        )}
                      </div>
                    ) : (
                      <div className="mt-2.5 grid grid-cols-2 gap-3">
                        <p className="col-span-2 text-xs font-semibold text-ink">
                          The customer pays the full {currency} {formatCents(createTotals.grandTotalCents)} now.
                        </p>
                        <SelectField
                          label="Paid by"
                          value={initialPaymentMethodId}
                          onChange={setInitialPaymentMethodId}
                          options={[
                            { value: "", label: "Select payment method" },
                            ...activePaymentMethods.map((method) => ({ value: method.id, label: method.name }))
                          ]}
                        />
                        {selectedInitialMethod?.requiresReference && (
                          <Field label="Reference" value={initialPaymentReference} onChange={setInitialPaymentReference} placeholder="e.g. M-Pesa code" />
                        )}
                        {selectedInitialMethod?.code === "MPESA" && (
                          <div className="col-span-2">
                            {renderMpesaVerify(
                              createMpesaState,
                              effectiveCreateLocationId,
                              initialPaymentReference,
                              createTotals.grandTotalCents,
                              setInitialPaymentReference
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {lineStockChoice && (
            <p className="mt-3 text-[11px] font-semibold text-muted">
              Each product line can take its stock from this storefront or straight from the Main Store (this storefront's earmarked stock first, then unallocated) — use the line's Stock select. No transfer needed.
            </p>
          )}

          {/* Custom profile "paymentInfoNotes": an order's notes are its Payment Information. */}
          <TextAreaField
            label={hasProfileFeature(tenantContext?.customProfiles, "paymentInfoNotes") ? "Payment Information" : "Invoice Notes"}
            value={createNotes}
            onChange={setCreateNotes}
            className="mt-4"
            rows={2}
          />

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

          {!plainOrder && (
            <div className="mt-4">
            <CheckboxField
              label="Include tax information"
              description="Shows the Tax Breakdown section on this invoice's print, download, and share — can still be changed later from the invoice's own detail view"
              checked={createIncludeTaxBreakdown}
              onChange={setCreateIncludeTaxBreakdown}
            />
            </div>
          )}

          {!plainOrder && (
            <div className="mt-4">
            <CheckboxField
              label="Include storefront information"
              description="Shows the shop name, logo, address, contacts and header/footer text on this invoice — can still be changed later from the invoice's own detail view"
              checked={createIncludeBusinessInfo}
              onChange={setCreateIncludeBusinessInfo}
            />
            </div>
          )}

          <ExtraChargesSection
            serviceCharges={createServiceCharges}
            onServiceChargesChange={setCreateServiceCharges}
            delivery={createDelivery}
            onDeliveryChange={setCreateDelivery}
            customerName={selectedCreateCustomer?.name ?? ""}
            showLogistics={formNote}
            customerPhone={selectedCreateCustomer?.phone ?? null}
            showOtherRiders={multipleRiders}
            deliveryOnForm={orderMode && hasProfileFeature(tenantContext?.customProfiles, "orderDeliveryRequired")}
            hideRiders={orderMode && hasProfileFeature(tenantContext?.customProfiles, "ridersAtDispatch")}
            hideCost={orderMode && hasProfileFeature(tenantContext?.customProfiles, "deliveryCostAtDispatch")}
            tenantTaxConfig={{ vatRatePercent: tenantContext?.vatRatePercent ?? 16, pricesTaxInclusive: tenantContext?.pricesTaxInclusive ?? true }}
          />

          {!editingInvoiceId && !orderMode && (
            <div className="mt-4">
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-soft px-3.5 py-2.5">
                <input
                  type="checkbox"
                  checked={includeInitialPayment}
                  onChange={(event) => setIncludeInitialPayment(event.target.checked)}
                  className="size-4 accent-primary"
                />
                <span className="text-sm font-bold text-ink">Record an initial payment now</span>
              </label>

              {includeInitialPayment && (
                <div className="mt-3 grid grid-cols-2 gap-4">
                  <SelectField
                    label="Payment Method"
                    value={initialPaymentMethodId}
                    onChange={setInitialPaymentMethodId}
                    options={[
                      { value: "", label: "Select payment method" },
                      ...activePaymentMethods.map((method) => ({ value: method.id, label: method.name }))
                    ]}
                  />
                  <Field label="Amount" type="number" value={initialPaymentAmount} onChange={setInitialPaymentAmount} placeholder="0.00" />
                  {selectedInitialMethod?.requiresReference && (
                    <Field
                      label="Reference"
                      value={initialPaymentReference}
                      onChange={setInitialPaymentReference}
                      placeholder="e.g. M-Pesa code"
                      className="col-span-2"
                    />
                  )}
                  {selectedInitialMethod?.code === "MPESA" && (
                    <div className="col-span-2">
                      {renderMpesaVerify(
                        createMpesaState,
                        effectiveCreateLocationId,
                        initialPaymentReference,
                        initialPaymentCents > 0 ? initialPaymentCents : null,
                        setInitialPaymentReference
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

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
                  // QuickCreateProductModal's storefrontId prop), which looked like a random,
                  // unexplained bug rather than this. Same guard/message as submitting the
                  // invoice itself (below), just earlier.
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
                            const activeSource: InvoiceStockSource | null = line.isLocallySourced ? null : lineStockChoice ? line.stockSource : "storefront";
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
                                step="0.0001"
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
                                    title="Switch this line's VAT pricing for this invoice only"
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
                            {lineStockChoice && !line.isLocallySourced && (
                              <select
                                value={line.stockSource}
                                onChange={(event) => updateCreateStockSource(line.key, event.target.value as InvoiceStockSource)}
                                title="Where this line's stock is taken from — Main Store uses this storefront's earmarked stock first, then unallocated"
                                aria-label="Stock source"
                                className={cn(
                                  "h-7 w-[6.5rem] rounded-md border bg-white px-1 text-[11px] font-semibold outline-none focus:border-accent",
                                  line.stockSource === "main_store" ? "border-accent text-accent" : "border-line"
                                )}
                              >
                                {INVOICE_STOCK_SOURCE_OPTIONS.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            )}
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
            {includeInitialPayment && initialPaymentCents > 0 && (
              <>
                <div className="flex justify-between text-muted">
                  <span className="font-semibold">Initial Payment</span>
                  <span className="font-bold tabular-nums">{formatCents(initialPaymentCents)}</span>
                </div>
                <div className="flex justify-between text-base font-extrabold text-danger">
                  <span>Balance Due</span>
                  <span>{formatCents(Math.max(createTotals.grandTotalCents - initialPaymentCents, 0))}</span>
                </div>
              </>
            )}
          </div>
              <div className="mt-3 flex items-center justify-end gap-3">
            <Button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft"
            >
              Cancel
            </Button>
            {!editingInvoiceId && !orderMode && (
              <Button
                type="button"
                onClick={() => void saveAsDraft()}
                disabled={savingDraft || createSaving}
                title="Keep this invoice on this computer to finish later — drafts are never synced and can be deleted anytime"
                className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingDraft ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : <FilePen className="mr-1.5 size-4" aria-hidden="true" />}
                {editingDraftId ? "Update Draft" : "Save as Draft"}
              </Button>
            )}
            {orderMode && canApproveOrders && !editingOrderId && (
              <Button type="submit" data-approve="1" disabled={createSaving} className="h-9 bg-success text-xs hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
                {createSaving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
                Create &amp; Approve
              </Button>
            )}
            <Button type="submit" disabled={createSaving || savingDraft} className="h-9 text-xs disabled:cursor-not-allowed disabled:opacity-50">
              {createSaving ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
              {orderMode
                ? editingOrderId
                  ? createSaving
                    ? "Saving..."
                    : "Save Changes"
                  : createSaving
                    ? "Sending..."
                    : "Submit for Approval"
                : editingInvoiceId
                  ? createSaving
                    ? "Saving..."
                    : "Save Changes"
                  : createSaving
                    ? "Creating..."
                    : "Create Invoice"}
            </Button>
              </div>
            </div>
          </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={draftsOpen}
        onClose={() => setDraftsOpen(false)}
        title="Invoice Drafts"
        description="Held invoices saved on this computer. Drafts are never synced — open one to finish it, or delete it anytime."
        widthClassName="max-w-2xl"
      >
        {drafts.length === 0 ? (
          <div className="flex min-h-[160px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-soft/60 p-8 text-center">
            <FilePen className="size-7 text-muted" aria-hidden="true" />
            <p className="mt-2 text-sm font-bold text-ink">No drafts</p>
            <p className="mt-1 text-xs font-semibold text-muted">Use "Save as Draft" on the New Invoice form to hold one here.</p>
          </div>
        ) : (
          <div className="max-h-[60vh] space-y-1.5 overflow-y-auto">
            {drafts.map((draft) => (
              <div
                key={draft.id}
                onClick={() => void openDraft(draft.id)}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-line px-3.5 py-2.5 transition hover:border-accent hover:bg-soft/60"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-ink">{draft.customerName ?? "No customer yet"}</p>
                  <p className="text-[11px] font-semibold text-muted">
                    {draft.itemCount} line{draft.itemCount === 1 ? "" : "s"} · saved {formatDocumentDateTime(draft.updatedAt)} by{" "}
                    {draft.createdByName}
                  </p>
                </div>
                <div className="flex flex-none items-center gap-2">
                  <span className="text-sm font-extrabold tabular-nums text-ink">{formatCents(draft.estimatedTotalCents)}</span>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      void deleteDraft(draft);
                    }}
                    aria-label="Delete draft"
                    className="grid size-8 place-items-center rounded-md text-muted transition hover:bg-danger-soft hover:text-danger cursor-pointer"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <QuickCreateCustomerModal
        open={quickCreateCustomerOpen}
        onClose={() => setQuickCreateCustomerOpen(false)}
        onCreated={(customer) => {
          setCustomers((prev) => [...prev, customer]);
          setCreateCustomerId(customer.id);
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
