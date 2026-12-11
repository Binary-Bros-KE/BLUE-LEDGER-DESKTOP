// Customer Order Requests (custom profile "orderApprovals"). They live only on the cloud (SERVER
// services/order-request-service.ts): this PC reads and acts on them through main's
// order-request-service.ts. Mirrors SERVER's types; ids here are this PC's own (main translates).

export type OrderRequestStatus = "pending" | "rejected" | "approved" | "released" | "delivered" | "completed" | "cancelled";

export type OrderStockSource = "storefront" | "main_store";

/** What the signed-in employee may do with an order right now: the screens show exactly these. */
export type OrderRequestActions = {
  edit: boolean;
  approve: boolean;
  reject: boolean;
  release: boolean;
  deliver: boolean;
  complete: boolean;
  /** Cancel after approval, at any stage (absent from an older server). */
  cancel?: boolean;
  /** Record the refund on a rejected order paid before delivery. */
  markRefunded?: boolean;
  /** Attach (or remove) photos of the signed delivery note (absent from an older server). */
  attachProof?: boolean;
};

/** A photo of the signed delivery note (custom profile feature "deliveryProof"). */
export type OrderDeliveryProof = { id: string; at: string; by: string; byName: string; sizeBytes: number };

export type OrderRequestPayment =
  | { kind: "cash_before_delivery"; methodName: string; reference: string | null; amountCents: number }
  | { kind: "pay_later"; days: number };

export type OrderRequestListItem = {
  /** Saved deadline and live invoice state for payment countdowns. */
  dueDate?: string | null;
  invoicePaymentStatus?: string | null;
  id: string;
  requestNumber: string;
  status: OrderRequestStatus;
  customerId: string;
  customerName: string;
  locationId: string;
  locationName: string;
  stockSource: OrderStockSource;
  stockLocationId: string | null;
  stockLocationName: string;
  totalCents: number;
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  edited: boolean;
  decidedByName: string | null;
  decidedAt: string | null;
  rejectReason: string | null;
  saleId: string | null;
  invoiceNumber: string | null;
  deliveryNoteNumber: string | null;
  releasedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  invoiceCancelled: boolean;
  payment: OrderRequestPayment | null;
  refundDueCents: number;
  refundedAt?: string | null;
  refundReference?: string | null;
  /** Cancelled after approval: by whom, when, why. */
  cancelledByName?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  /** "B/C before / after delivery": live while pending, frozen at approval, null when rejected. */
  balanceBeforeCents: number | null;
  balanceAfterCents: number | null;
  deliveryDate: string | null;
  customerSalesRegion: string | null;
  customerLocation: string | null;
  /** To prefill the delivery note's customer contact. */
  customerPhone?: string | null;
  actions: OrderRequestActions;
};

/** How a request is paid, as sent: in full now (Cash before delivery), or within N days. */
export type OrderPaymentTermsInput =
  | { kind: "cash_before_delivery"; paymentMethodId: string; reference?: string | undefined; mpesaClaimKey?: string | undefined }
  | { kind: "pay_later"; days: number };

export type StoredOrderPaymentTerms =
  | { kind: "cash_before_delivery"; paymentMethodId: string; paymentMethodName: string; reference: string | null; amountCents: number }
  | { kind: "pay_later"; days: number };

export type OrderRequestItemInput = {
  productId: string;
  quantity: number;
  discountAmountCents: number;
  /** Per BASE unit (shared/lib/product-units.ts); omitted = the product's own price. */
  unitPriceCents?: number | undefined;
  unitCode?: string | null | undefined;
  isLocallySourced?: boolean | undefined;
  /** The line's total cost (money.ts convention). */
  localCostCents?: number | undefined;
  localSupplierId?: string | null | undefined;
  sectionLabel?: string | null | undefined;
  variantKey?: string | null | undefined;
};

export type OrderRequestDelivery = {
  riderId?: string | null | undefined;
  recipientName: string;
  country: string;
  town: string;
  physicalAddress: string;
  notes: string;
  feeCents: number;
  costCents: number;
  /** The delivery note's Logistic Details (custom profile feature "formDeliveryNote"). */
  logistics?: { mode?: string; vehicleNo?: string; driverName?: string; deliveryDate?: string; deliveryTime?: string; customerPhone?: string; customerPhone2?: string; contactPhone?: string; contactPhone2?: string } | null | undefined;
  /** Riders going out with the main one (custom profile feature "multipleRiders"). */
  otherRiderIds?: string[] | undefined;
};

/** A request's content as this PC sends it. */
export type OrderRequestContent = {
  customerId: string;
  transactionType: "invoice" | "wholesale_sale";
  invoiceNotes?: string | undefined;
  includeTaxBreakdown: boolean;
  includeBusinessInfo: boolean;
  items: OrderRequestItemInput[];
  serviceCharges: Array<{ name: string; feeCents: number; costCents: number }>;
  delivery?: OrderRequestDelivery | undefined;
  /** Only for someone with no branch: the storefront the order is billed from. */
  locationId?: string | undefined;
  stockSource: OrderStockSource;
  paymentTerms: OrderPaymentTermsInput;
  /** When the goods are planned to reach the customer (YYYY-MM-DD). */
  deliveryDate?: string | undefined;
};

/** SERVER's delivery note of an order still waiting for approval (POST /order-requests/delivery-note-preview):
 * built from the order itself, numbered "To be issued". */
export type OrderDeliveryNotePreview = {
  businessName: string;
  deliveryNoteNumber: string;
  sourceDocumentLabel: string;
  sourceDocumentNumber: string | null;
  dateLabel: string;
  recipientName: string;
  customerName: string | null;
  deliveryAddress: string;
  town: string | null;
  country: string | null;
  deliveryNotes: string | null;
  riderName: string | null;
  riderPhone: string | null;
  riderVehicleDescription: string | null;
  otherRiderDetails: Array<{ name: string; phone: string | null; company: string | null; vehicleDescription: string | null }>;
  goods: Array<{ name: string; detail: string | null; quantity: string }>;
  logistics: NonNullable<OrderRequestDelivery["logistics"]> | null;
  plannedDeliveryDate: string | null;
  isDelivered: boolean;
};

export type OrderRequestDetail = OrderRequestListItem & {
  dueDate: string;
  /** Photos of the signed delivery note, and whether delivered/completed need one (absent from an older server). */
  deliveryProofs?: OrderDeliveryProof[];
  proofRequired?: boolean;
  /** Once dispatched: every rider taking it, main one first (absent from an older server). */
  dispatchRiders?: string[];
  invoiceNotes: string | null;
  lines: Array<{
    productId: string;
    productName: string;
    brand?: string | null;
    categoryName?: string | null;
    quantity: number;
    unitCode: string | null;
    unitFactor: number | null;
    unitPriceCents: number;
    discountAmountCents: number;
    lineTotalCents: number;
  }>;
  serviceCharges: Array<{ name: string; feeCents: number }>;
  delivery: OrderRequestDelivery | null;
  payload: Omit<OrderRequestContent, "paymentTerms" | "items"> & {
    dueDate: string;
    paymentTerms: StoredOrderPaymentTerms;
    items: Array<OrderRequestItemInput & { stockSource?: OrderStockSource }>;
  };
  /** Pending only: why approving would fail right now (usually short stock), else null. */
  stockProblem: string | null;
  events: Array<{ at: string; by: string; byName: string; action: string; note: string | null }>;
};

/** The delivery note the stock location attaches on dispatch (its fee was fixed at approval). */
export type OrderReleaseInput = {
  riderId?: string | undefined;
  /** What the shop pays the rider/courier (custom profile feature "deliveryCostAtDispatch"); it waits for approval as an expense. */
  deliveryCostCents?: number | undefined;
  /** Riders going out with the main one (custom profile feature "multipleRiders"). */
  otherRiderIds?: string[] | undefined;
  /** The delivery note's Logistic Details (custom profile feature "formDeliveryNote"). */
  logistics?: { mode?: string; vehicleNo?: string; driverName?: string; deliveryDate?: string; deliveryTime?: string; customerPhone?: string; customerPhone2?: string; contactPhone?: string; contactPhone2?: string } | undefined;
  recipientName: string;
  country: string;
  town: string;
  physicalAddress: string;
  notes: string;
};

/** The phone dashboard's figures for a business with salesOnApproval (SERVER POST
 * /order-requests/dashboard): every order counts the day it is approved, paid or not. */
export type ApprovedSalesDashboard = {
  overview: {
    totalRevenueCents: number;
    moneyInCents: number;
    moneyInCount: number;
    moneyMovementCount: number;
    totalExpensesCents: number;
    netProfitCents: number;
    /** Purchases paid to suppliers in the period ("Total Capital Invested"), never an expense. */
    purchasesPaidCents: number;
    transactionCount: number;
    topProducts: Array<{ productId: string; productName: string; quantitySold: number; revenueCents: number }>;
  };
  byEmployee: Array<{ employeeId: string; employeeName: string; revenueCents: number }>;
};

/** SERVER lib/credit-limit.ts: custom profile "creditLimitEnforced". used = unpaid invoices + pending pay-later orders. */
export type CustomerCreditStanding = { enforced: boolean; limitCents: number | null; usedCents: number; availableCents: number | null };
