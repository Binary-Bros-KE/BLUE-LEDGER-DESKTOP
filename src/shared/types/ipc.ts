import type { OrderDeliveryNotePreview } from "@shared/types/order-request";
import type { CustomerBalanceHistory } from "./customer-balance-history";
import type { TeamDashboard } from "./team-dashboard";
import type { CloudApprovalDecision } from "./approval-history";
import type { Colleague, ExcelExportRequest, OrderComment } from "./order-comment";
import type { GoodsReceiptRequest } from "./goods-receipt-request";
import type { AfterSalesCase, AfterSalesLookups } from "./after-sales";
import type { PaymentDateRange } from "../lib/payment-date-filter";
import type { AppContext, TenantContext, TenantRecord } from "./tenant";
import type {
  ApprovedSalesDashboard,
  CustomerCreditStanding,
  OrderReleaseInput,
  OrderRequestContent,
  OrderRequestDetail,
  OrderRequestListItem,
  OrderRequestStatus
} from "./order-request";
import type { UpdateStatusResult } from "./update";
import type { PaymentHistoryResult, PaymentScheduleResult, WalletSummary } from "./subscription-payment";
import type { BillingMpesaStatusResult, BillingStkPushResult } from "./billing-mpesa";
import type { BillingPesapalStatusResult, BillingPesapalSubmitOrderResult } from "./billing-pesapal";
import type { BrandTheme } from "./theme";
import type { AuthSession } from "./auth";
import type { Category, CategoryStatus } from "./category";
import type { Customer, CustomerStatus } from "./customer";
import type { Employee, EmployeeListItem, EmployeeStatus } from "./employee";
import type { DropshipPriceReport, DropshipPriceReportQuery, DropshipState } from "./dropship";
import type { InventoryBalance, LocationStockLevel } from "./inventory";
import type { InventoryReportData, StockAsOfDateData } from "./inventory-report";
import type { InvoiceListItem, InvoiceSummary } from "./invoice";
import type { Location, LocationStatus } from "./location";
import type {
  MpesaPaymentMatch,
  MpesaStatusResult,
  MpesaStkPushResult,
  MpesaTillSettings,
  MpesaVerificationMode,
  MpesaVerificationState,
  MpesaVerifyResult
} from "./mpesa";
import type { PaymentMethod } from "./payment-method";
import type { WorkingHoursLockStatus } from "../lib/working-hours-lock";
import type { WorkingHours, WorkingHoursStorefrontEntry } from "./working-hours";
import type { MyShiftState, ShiftItem, ShiftList, ShiftSummary } from "./shift";
import type {
  MainStoreAllocationSummary,
  MainStoreProductDetail,
  MainStoreProductRow,
  StockRequestAvailability
} from "./main-store";
import type { MarkPointPreview, Product, ProductListItem, ProductStatus, ProductStockSummary, VariantGroupView } from "./product";
import type {
  DeliveryMethodInput,
  NewsletterSubscriber, OnlinePaymentsReport, PesapalSettingsInput, PesapalSettingsView, RefundOnlineOrderInput,
  ProductOnlinePatch,
  StoreConfigPatch,
  StoreOwnerView,
  ThemeUpdatePatch,
  WebDeliveryMethod,
  ConvertOnlineOrderInput,
  ConvertOnlineOrderResult,
  EditOnlineOrderItemsInput,
  OnlineOrder,
  OnlineOrderFulfilmentInput,
  OnlineOrderList,
  OnlineOrderListQuery,
  OnlineOrderStatus,
  OnlineOrderStatusChange,
  OnlineOrderSummary,
  RecordOnlineOrderPaymentInput
} from "./online-store";
import type { ProductSalesHistoryEntry, ProductsPerformanceReport } from "./product-report";
import type { CustomerPurchaseHistoryEntry, OutstandingInvoicesSummary, TopCustomerRow } from "./customer-report";
import type { OutstandingPurchasesSummary, SupplierPurchaseHistoryEntry, SupplierSpendRow } from "./supplier-report";
import type { LocalSourcingReport } from "./local-sourcing-report";
import type { TaxReport } from "./tax-report";
import type { PrinterActionResult, PrinterSettings } from "./printer";
import type { PriceTagPrinters } from "./price-tags";
import type { Expense, ExpenseSummary } from "./expense";
import type { ExportListRequest } from "./export";
import type { ReportExportRequest } from "./report-export";
import type { ExpenseCategory, ExpenseCategoryStatus } from "./expense-category";
import type { Purchase, PurchaseListItem, PurchaseSummary } from "./purchase";
import type { Borrow, BorrowListItem, BorrowSummary } from "./borrow";
import type { Salary } from "./salary";
import type {
  CancelledPurchasesReport,
  DateRangeInput,
  LocationScopeInput,
  MySaleEntry,
  PaymentTransactionRow,
  SalesByEmployeeRow,
  SalesByPaymentMethodRow,
  SalesByStorefrontFinancials,
  SalesByStorefrontRow,
  SalesFinancialOverview,
  SalesTransactionRow,
  SalesTrendWindowInput,
  SalesTrendWindowResult,
  StockAsOfDateInput,
} from "./report";
import type { Quotation, QuotationListItem, QuotationStatus, QuotationStockCheckItem, QuotationSummary } from "./quotation";
import type { Role, RoleListItem, RolePickerItem } from "./role";
import type { Supplier, SupplierPickerOption, SupplierStatus, SupplierType } from "./supplier";
import type { SupplierBalanceEntry } from "./supplier-balance";
import type { Rider, RiderStatus } from "./rider";
import type { DeliveryInput } from "../schemas/charges";
import type { StatementFiltersInput } from "../schemas/statement";
import type { PendingSaleListItem, Sale, SaleDelivery, SaleListItem } from "./sale";
import type { CreditNoteDocument, SaleReturn } from "./sale-return";
import type { SaleVoid } from "./sale-void";
import type { InvoiceCancellation } from "./invoice-cancellation";
import type { RecurringBill } from "./recurring-bill";
import type { Subscription, SubscriptionServiceSuggestion } from "./subscription";
import type {
  StockLedgerFeed,
  StockMovement,
  StockMovementWithUnitPrice,
  StockTransferResult
} from "./stock-movement";
import type { StockReceipt, StockReceiptListItem } from "./stock-receipt";
import type { StockRequest, StockRequestListItem } from "./stock-request";
import type { PurchaseRequisition, PurchaseRequisitionListItem } from "./purchase-requisition";
import type { InvoiceDraft, InvoiceDraftListItem } from "./invoice-draft";
import type {
  BlockedSyncRecord,
  ConflictResolution,
  EntitySyncOverviewRow,
  SyncConflictItem,
  SyncDiagnostics,
  SyncQueueItem,
  SyncReconciliationItem,
  SyncSnapshot
} from "./sync";
import type {
  ImportCommitRequest,
  ImportCommitResult,
  ImportEntityType,
  ImportParsedFile,
  ImportPreviewRequest,
  ImportPreviewResult
} from "./import";
import type { ShareDocumentEntity } from "./share";
import type { CheckoutLayout } from "./checkout-layout";
import type { CatalogueProduct } from "./catalogue";
import type { CustomerStatementViewModel } from "./statement";
import type { SupplierStatementViewModel } from "./supplier-statement";

export type IpcInvokeMap = {
  "order-request:list": { args: [OrderRequestStatus | undefined, PaymentDateRange?]; result: OrderRequestListItem[] };
  "order-request:get": { args: [string]; result: OrderRequestDetail };
  "order-request:preview-delivery-note": { args: [string]; result: OrderDeliveryNotePreview };
  "expense:decide": { args: [string, "approved" | "rejected", string | null, (string | null)?]; result: Expense };
  "order-request:customer-balance": { args: [string, (string | null | undefined)?]; result: { owesCents: number; credit?: CustomerCreditStanding } };
  "order-request:create": { args: [OrderRequestContent & { id: string; approveNow?: boolean | undefined }]; result: OrderRequestDetail };
  "order-request:update": { args: [string, OrderRequestContent]; result: OrderRequestDetail };
  "order-request:approve": { args: [string]; result: OrderRequestDetail };
  "order-request:reject": { args: [string, string]; result: OrderRequestDetail };
  "order-request:cancel": { args: [string, string]; result: OrderRequestDetail };
  "order-request:refunded": { args: [string, string]; result: OrderRequestDetail };
  "order-request:release": { args: [string, OrderReleaseInput]; result: OrderRequestDetail };
  "order-request:deliver": { args: [string]; result: OrderRequestDetail };
  "order-request:complete": { args: [string]; result: OrderRequestDetail };
  "order-request:proof-add": { args: [string, string]; result: OrderRequestDetail };
  "order-request:proof-remove": { args: [string, string]; result: OrderRequestDetail };
  "order-request:proof-image": { args: [string, string]; result: string };
  "order-request:dashboard": { args: [string]; result: ApprovedSalesDashboard };
  "order-request:team-dashboard": { args: []; result: TeamDashboard };
  "order-request:recent-decisions": { args: []; result: CloudApprovalDecision[] };
  "exchange-rate:latest": { args: []; result: { rate: number; rateDate: string } | null };
  "catalogue:search": { args: [query: string]; result: CatalogueProduct[] };
  "catalogue:download-image": { args: [url: string]; result: string | null };
  "order-request:comments": { args: [string]; result: OrderComment[] };
  "order-request:add-comment": { args: [string, string, string[]]; result: OrderComment[] };
  "order-request:colleagues": { args: []; result: Colleague[] };
  "order-request:export-excel": { args: [ExcelExportRequest]; result: string | null };
  "app:get-context": {
    args: [];
    result: AppContext;
  };
  "update:get-status": {
    args: [];
    result: UpdateStatusResult;
  };
  "update:check-now": {
    args: [];
    result: void;
  };
  "update:install-now": {
    args: [];
    result: void;
  };
  "activation:activate": {
    args: [string];
    result: TenantContext;
  };
  "activation:heartbeat": {
    args: [];
    result: TenantContext;
  };
  "activation:payments": {
    args: [];
    result: PaymentHistoryResult | null;
  };
  "activation:payment-schedule": {
    args: [];
    result: PaymentScheduleResult | null;
  };
  "activation:wallet": {
    args: [];
    result: WalletSummary | null;
  };
  "billing-mpesa:send-topup": {
    args: [{ phone: string; amountKes: number }];
    result: BillingStkPushResult;
  };
  "billing-pesapal:submit-topup": {
    args: [{ amountKes: number }];
    result: BillingPesapalSubmitOrderResult;
  };
  "billing-mpesa:send-stk-push": {
    args: [{ phone: string; periodCount: number }];
    result: BillingStkPushResult;
  };
  "billing-mpesa:get-stk-status": {
    args: [string];
    result: BillingMpesaStatusResult;
  };
  "billing-mpesa:check-stk-status": {
    args: [string];
    result: BillingMpesaStatusResult;
  };
  "billing-pesapal:submit-order": {
    args: [{ periodCount: number; enrollAutoBilling: boolean }];
    result: BillingPesapalSubmitOrderResult;
  };
  "billing-pesapal:get-status": {
    args: [string];
    result: BillingPesapalStatusResult;
  };
  "billing-pesapal:check-status": {
    args: [string];
    result: BillingPesapalStatusResult;
  };
  "billing-pesapal:open-redirect": {
    args: [string];
    result: void;
  };
  "auth:login": {
    args: [Record<string, unknown>];
    result: AuthSession;
  };
  "auth:logout": {
    args: [];
    result: { success: true };
  };
  "auth:get-session": {
    args: [];
    result: AuthSession | null;
  };
  "tenant:get-current": {
    args: [];
    result: AppContext["tenant"];
  };
  "tenant:get-profile": {
    args: [];
    result: TenantRecord;
  };
  "tenant:update-profile": {
    args: [Record<string, unknown>];
    result: TenantRecord;
  };
  "tenant:pick-logo": {
    args: [];
    result: string | null;
  };
  "tenant:read-image-preview": {
    args: [string];
    result: string | null;
  };
  "location:list": {
    args: [];
    result: Location[];
  };
  "location:get": {
    args: [string];
    result: Location;
  };
  "location:create": {
    args: [Record<string, unknown>];
    result: Location;
  };
  "location:update": {
    args: [string, Record<string, unknown>];
    result: Location;
  };
  "location:set-status": {
    args: [string, LocationStatus];
    result: Location;
  };
  "location:pick-logo": {
    args: [];
    result: string | null;
  };
  "location:read-logo-preview": {
    args: [string];
    result: string | null;
  };
  "mpesa:verification-state": { args: [string]; result: MpesaVerificationState };
  "mpesa:verification-save-mode": { args: [string, MpesaVerificationMode]; result: MpesaVerificationState };
  "mpesa:verification-connect": { args: [string]; result: MpesaVerificationState };
  "mpesa:check-payment": { args: [{ locationId: string; amountCents: number; claimKey: string }]; result: MpesaPaymentMatch[] };
  "mpesa:verify-code": { args: [{ locationId: string; code: string; amountCents: number | null; claimKey: string }]; result: MpesaVerifyResult };
  "mpesa:attach-claim": { args: [{ claimKey: string; saleId: string }]; result: void };
  "mpesa:verify-sale-code": { args: [{ saleId: string; code: string; replacesCode: string | null }]; result: MpesaVerifyResult };
  "mpesa:get-settings": {
    args: [string];
    result: MpesaTillSettings | null;
  };
  "mpesa:save-settings": {
    args: [string, Record<string, unknown>];
    result: { ok: true };
  };
  "mpesa:is-configured": {
    args: [string];
    result: { configured: boolean };
  };
  "mpesa:send-stk-push": {
    args: [{ locationId: string; phone: string; amountCents: number }];
    result: MpesaStkPushResult;
  };
  "mpesa:get-stk-status": {
    args: [string];
    result: MpesaStatusResult;
  };
  "mpesa:check-stk-status": {
    args: [string];
    result: MpesaStatusResult;
  };
  "category:list": {
    args: [];
    result: Category[];
  };
  "category:get": {
    args: [string];
    result: Category;
  };
  "category:create": {
    args: [Record<string, unknown>];
    result: Category;
  };
  "category:update": {
    args: [string, Record<string, unknown>];
    result: Category;
  };
  "category:set-status": {
    args: [string, CategoryStatus];
    result: Category;
  };
  "category:delete": {
    args: [string];
    result: { id: string };
  };
  "product:list": {
    /** stockedOnly: only products with stock at that storefront (the Products tab's filter). */
    args: [storefrontId?: string | null, stockedOnly?: boolean];
    result: ProductListItem[];
  };
  "product:next-sku": {
    args: [];
    result: string;
  };
  "product:stock-summary": {
    args: [string];
    result: ProductStockSummary;
  };
  "product:get": {
    args: [string];
    result: Product;
  };
  "product:create": {
    args: [Record<string, unknown>];
    result: Product;
  };
  "product:update": {
    args: [string, Record<string, unknown>];
    result: Product;
  };
  "product:set-status": {
    args: [string, ProductStatus];
    result: Product;
  };
  "product:bulk-set-tax-type": {
    args: [Record<string, unknown>];
    result: { updatedCount: number };
  };
  "product:mark-point-preview": {
    args: [Record<string, unknown>];
    result: MarkPointPreview;
  };
  "product:mark-point-apply": {
    args: [Record<string, unknown>];
    result: MarkPointPreview;
  };
  "product:pick-image": {
    args: [];
    result: string | null;
  };
  "product:brand-list": {
    args: [];
    result: string[];
  };
  "product:variant-get": {
    args: [string];
    result: VariantGroupView;
  };
  "product:variant-save-shared": {
    args: [Record<string, unknown>];
    result: VariantGroupView;
  };
  "product:variant-save-separate": {
    args: [Record<string, unknown>];
    result: VariantGroupView;
  };
  "product:variant-merge": {
    args: [Record<string, unknown>];
    result: VariantGroupView;
  };
  "product:variant-remove": {
    args: [string];
    result: VariantGroupView;
  };
  "product:read-image-preview": {
    args: [string];
    result: string | null;
  };
  "online-store:overview": {
    args: [];
    result: StoreOwnerView;
  };
  "online-store:set-product-online": {
    args: [productId: string, patch: ProductOnlinePatch];
    result: Product;
  };
  "online-store:upload-image": {
    args: [productId: string];
    result: Product;
  };
  "online-store:delete-image": {
    args: [productId: string, url: string];
    result: Product;
  };
  "online-store:update-config": {
    args: [patch: StoreConfigPatch];
    result: StoreOwnerView;
  };
  "online-store:theme-update": {
    args: [patch: ThemeUpdatePatch];
    result: StoreOwnerView;
  };
  "online-store:bulk-publish": {
    args: [productIds: string[], published: boolean];
    result: { changed: number };
  };
  "online-store:newsletter-list": {
    args: [];
    result: NewsletterSubscriber[];
  };
  "online-store:pesapal-get": {
    args: [];
    result: PesapalSettingsView;
  };
  "online-store:pesapal-save": {
    args: [input: PesapalSettingsInput];
    result: PesapalSettingsView;
  };
  "online-store:theme-upload": {
    args: [slot: string];
    result: { url: string; thumbUrl: string } | null;
  };
  "online-store:theme-delete-image": {
    args: [url: string];
    result: { ok: true };
  };
  "online-store:delivery-list": {
    args: [];
    result: WebDeliveryMethod[];
  };
  "online-store:delivery-create": {
    args: [input: DeliveryMethodInput];
    result: WebDeliveryMethod[];
  };
  "online-store:delivery-update": {
    args: [id: string, patch: Partial<DeliveryMethodInput>];
    result: WebDeliveryMethod[];
  };
  "online-store:delivery-delete": {
    args: [id: string];
    result: WebDeliveryMethod[];
  };
  "online-store:delivery-reorder": {
    args: [orderedIds: string[]];
    result: WebDeliveryMethod[];
  };
  "online-orders:list": {
    args: [query: OnlineOrderListQuery];
    result: OnlineOrderList;
  };
  "online-orders:summary": {
    args: [];
    result: OnlineOrderSummary;
  };
  "online-orders:set-status": {
    args: [input: OnlineOrderStatusChange];
    result: OnlineOrder;
  };
  "online-orders:add-payment": {
    args: [input: RecordOnlineOrderPaymentInput];
    result: OnlineOrder;
  };
  "online-orders:remove-payment": {
    args: [orderId: string, paymentId: string];
    result: OnlineOrder;
  };
  "online-orders:refund": {
    args: [input: RefundOnlineOrderInput];
    result: OnlineOrder;
  };
  "online-store:payments-report": {
    args: [from: string, to: string];
    result: OnlinePaymentsReport;
  };
  "online-orders:set-fulfilment": {
    args: [input: OnlineOrderFulfilmentInput];
    result: OnlineOrder;
  };
  "online-orders:edit-items": {
    args: [input: EditOnlineOrderItemsInput];
    result: OnlineOrder;
  };
  "online-orders:mark-seen": {
    args: [ids?: string[]];
    result: { marked: number };
  };
  "online-orders:convert-to-sale": {
    args: [input: ConvertOnlineOrderInput];
    result: ConvertOnlineOrderResult;
  };
  "main-store:product-list": {
    args: [string | null];
    result: ProductListItem[];
  };
  "main-store:allocation-summary": {
    args: [];
    result: MainStoreAllocationSummary[];
  };
  "main-store:availability-for-stock-request": {
    args: [string | null];
    result: StockRequestAvailability[];
  };
  "main-store:product-rows": {
    args: [];
    result: MainStoreProductRow[];
  };
  "main-store:product-detail": {
    args: [string];
    result: MainStoreProductDetail;
  };
  "main-store:receive": {
    args: [Record<string, unknown>];
    result: MainStoreProductDetail;
  };
  "main-store:distribute": {
    args: [Record<string, unknown>];
    result: MainStoreProductDetail;
  };
  "main-store:return": {
    args: [Record<string, unknown>];
    result: MainStoreProductDetail;
  };
  "main-store:reallocate": {
    args: [Record<string, unknown>];
    result: MainStoreProductDetail;
  };
  "main-store:damage": {
    args: [Record<string, unknown>];
    result: MainStoreProductDetail;
  };
  "main-store:adjust": {
    args: [Record<string, unknown>];
    result: MainStoreProductDetail;
  };
  "dropship:state": {
    args: [];
    result: DropshipState;
  };
  /** Null when the server can't be reached — the report is fetched live, never cached. */
  "dropship:price-report": {
    args: [DropshipPriceReportQuery];
    result: DropshipPriceReport | null;
  };
  "inventory:overview": {
    args: [string];
    result: InventoryBalance[];
  };
  "inventory:list-for-location": {
    args: [string];
    result: LocationStockLevel[];
  };
  "stock-movement:list": {
    args: [string, { limit?: number; startDate?: string; endDate?: string; locationId?: string | null }];
    result: StockMovementWithUnitPrice[];
  };
  "stock-movement:list-all": {
    args: [{ startDate?: string; endDate?: string; limit?: number; locationId?: string | null }];
    result: StockLedgerFeed;
  };
  "stock-movement:create": {
    args: [Record<string, unknown>];
    result: StockMovement;
  };
  "stock-movement:transfer": {
    args: [Record<string, unknown>];
    result: StockTransferResult;
  };
  "role:list": {
    args: [];
    result: RoleListItem[];
  };
  "role:list-for-picker": {
    args: [];
    result: RolePickerItem[];
  };
  "role:get": {
    args: [string];
    result: Role;
  };
  "role:create": {
    args: [Record<string, unknown>];
    result: Role;
  };
  "role:update": {
    args: [string, Record<string, unknown>];
    result: Role;
  };
  "role:delete": {
    args: [string];
    result: { id: string };
  };
  "employee:list": {
    args: [];
    result: EmployeeListItem[];
  };
  "employee:list-for-salary-picker": {
    args: [];
    result: EmployeeListItem[];
  };
  "employee:get": {
    args: [string];
    result: Employee;
  };
  "employee:create": {
    args: [Record<string, unknown>];
    result: Employee;
  };
  "employee:update": {
    args: [string, Record<string, unknown>];
    result: Employee;
  };
  "employee:set-status": {
    args: [string, EmployeeStatus];
    result: Employee;
  };
  "employee:delete": {
    args: [string];
    result: { id: string };
  };
  "employee:pick-photo": {
    args: [];
    result: string | null;
  };
  "employee:read-photo-preview": {
    args: [string];
    result: string | null;
  };
  "payment-method:list": {
    args: [];
    result: PaymentMethod[];
  };
  "payment-method:get": {
    args: [string];
    result: PaymentMethod;
  };
  "payment-method:create": {
    args: [Record<string, unknown>];
    result: PaymentMethod;
  };
  "payment-method:update": {
    args: [string, Record<string, unknown>];
    result: PaymentMethod;
  };
  "payment-method:set-active": {
    args: [string, boolean];
    result: PaymentMethod;
  };
  "payment-method:delete": {
    args: [string];
    result: { id: string };
  };
  "working-hours:list": {
    args: [];
    result: WorkingHoursStorefrontEntry[];
  };
  "working-hours:get": {
    args: [string];
    result: WorkingHours | null;
  };
  "working-hours:upsert": {
    args: [string, Record<string, unknown>];
    result: WorkingHours;
  };
  "working-hours:set-manual-lock": {
    args: [string, boolean];
    result: WorkingHours;
  };
  "working-hours:get-my-lock-status": {
    args: [];
    result: WorkingHoursLockStatus;
  };
  "shift:get-mine": { args: []; result: MyShiftState };
  "shift:start": { args: []; result: MyShiftState };
  "shift:end": { args: [{ shiftId: string; finishedAt?: string | null }]; result: { state: MyShiftState; shift: ShiftItem; summary: ShiftSummary } };
  "shift:my-summary": { args: [string]; result: { shift: ShiftItem; summary: ShiftSummary } };
  "shift:list": { args: [{ from?: string; to?: string }?]; result: ShiftList };
  "shift:get": { args: [string]; result: { shift: ShiftItem; summary: ShiftSummary } };
  "shift:reopen": { args: [string]; result: ShiftItem };
  "customer:list": {
    args: [];
    result: Customer[];
  };
  "customer:get": {
    args: [string];
    result: Customer;
  };
  "customer:create": {
    args: [Record<string, unknown>];
    result: Customer;
  };
  "customer:update": {
    args: [string, Record<string, unknown>];
    result: Customer;
  };
  "customer:balance-forward": {
    args: [string, { id?: string; amountCents: number; asOfDate: string; notes: string }];
    result: { id: string; invoiceNumber: string };
  };
  "customer:balance-history": {
    args: [string];
    result: CustomerBalanceHistory;
  };
  "customer:set-status": {
    args: [string, CustomerStatus];
    result: Customer;
  };
  "supplier:list": {
    args: [];
    result: Supplier[];
  };
  "supplier:list-picker-options": {
    args: [];
    result: SupplierPickerOption[];
  };
  "supplier:get": {
    args: [string];
    result: Supplier;
  };
  "supplier:create": {
    args: [Record<string, unknown>];
    result: Supplier;
  };
  "supplier:update": {
    args: [string, Record<string, unknown>];
    result: Supplier;
  };
  "supplier:set-status": {
    args: [string, SupplierStatus];
    result: Supplier;
  };
  "supplier:balance-adjust": {
    args: [string, Record<string, unknown>];
    result: SupplierBalanceEntry;
  };
  "supplier:balance-history": {
    args: [string];
    result: SupplierBalanceEntry[];
  };
  "after-sales:list": { args: []; result: AfterSalesCase[] };
  "after-sales:lookups": { args: []; result: AfterSalesLookups };
  "after-sales:create": { args: [unknown]; result: AfterSalesCase };
  "after-sales:update": { args: [unknown]; result: AfterSalesCase };
  "after-sales:advance": { args: [unknown]; result: AfterSalesCase };
  "rider:list": {
    args: [];
    result: Rider[];
  };
  "rider:get": {
    args: [string];
    result: Rider;
  };
  "rider:create": {
    args: [Record<string, unknown>];
    result: Rider;
  };
  "rider:update": {
    args: [string, Record<string, unknown>];
    result: Rider;
  };
  "rider:set-status": {
    args: [string, RiderStatus];
    result: Rider;
  };
  "purchase:list": {
    args: [];
    result: PurchaseListItem[];
  };
  "purchase:summary": {
    args: [SupplierType?];
    result: PurchaseSummary;
  };
  "purchase:get": {
    args: [string];
    result: Purchase;
  };
  "purchase:create": {
    args: [Record<string, unknown>];
    result: Purchase;
  };
  "purchase:update": {
    args: [string, Record<string, unknown>];
    result: Purchase;
  };
  "purchase:mark-ordered": {
    args: [string];
    result: Purchase;
  };
  "purchase:cancel": {
    args: [string];
    result: Purchase;
  };
  "purchase:receive-goods": {
    args: [string, Record<string, unknown>];
    result: Purchase;
  };
  "purchase:credit-line": {
    args: [string, { purchaseItemId: string; quantity: number; reason: string }];
    result: Purchase;
  };
  "purchase:record-payment": {
    args: [string, Record<string, unknown>];
    result: Purchase;
  };
  "purchase:mark-paid": {
    args: [string, Record<string, unknown>];
    result: Purchase;
  };
  "purchase:pick-attachment": {
    args: [];
    result: string | null;
  };
  "purchase:open-attachment": {
    args: [string];
    result: { success: true };
  };
  "expense-category:list": {
    args: [];
    result: ExpenseCategory[];
  };
  "expense-category:create": {
    args: [Record<string, unknown>];
    result: ExpenseCategory;
  };
  "expense-category:update": {
    args: [string, Record<string, unknown>];
    result: ExpenseCategory;
  };
  "expense-category:set-status": {
    args: [string, ExpenseCategoryStatus];
    result: ExpenseCategory;
  };
  "expense:list": {
    args: [];
    result: Expense[];
  };
  "expense:summary": {
    args: [];
    result: ExpenseSummary;
  };
  "expense:get": {
    args: [string];
    result: Expense;
  };
  "expense:create": {
    args: [Record<string, unknown>];
    result: Expense;
  };
  "expense:update": {
    args: [string, Record<string, unknown>];
    result: Expense;
  };
  "expense:archive": {
    args: [string];
    result: Expense;
  };
  "expense:restore": {
    args: [string];
    result: Expense;
  };
  "expense:delete": {
    args: [string];
    result: { id: string };
  };
  "expense:pick-attachment": {
    args: [];
    result: string | null;
  };
  "expense:open-attachment": {
    args: [string];
    result: { success: true };
  };
  "local-purchase:list": {
    args: [];
    result: Expense[];
  };
  "local-purchase:summary": {
    args: [];
    result: ExpenseSummary;
  };
  "local-purchase:get": {
    args: [string];
    result: Expense;
  };
  "local-purchase:create": {
    args: [Record<string, unknown>];
    result: Expense;
  };
  "local-purchase:update": {
    args: [string, Record<string, unknown>];
    result: Expense;
  };
  "local-purchase:archive": {
    args: [string];
    result: Expense;
  };
  "local-purchase:restore": {
    args: [string];
    result: Expense;
  };
  "local-purchase:delete": {
    args: [string];
    result: { id: string };
  };
  "local-purchase:pick-attachment": {
    args: [];
    result: string | null;
  };
  "borrow:list": {
    args: [];
    result: BorrowListItem[];
  };
  "borrow:summary": {
    args: [];
    result: BorrowSummary;
  };
  "borrow:get": {
    args: [string];
    result: Borrow;
  };
  "borrow:create": {
    args: [Record<string, unknown>];
    result: Borrow;
  };
  "borrow:record-return": {
    args: [string, Record<string, unknown>];
    result: Borrow;
  };
  "local-purchase:open-attachment": {
    args: [string];
    result: { success: true };
  };
  "salary:list": {
    args: [];
    result: Salary[];
  };
  "salary:get": {
    args: [string];
    result: Salary;
  };
  "salary:create": {
    args: [Record<string, unknown>];
    result: Salary;
  };
  "salary:create-advance": {
    args: [Record<string, unknown>];
    result: Salary;
  };
  "salary:complete": {
    args: [string, Record<string, unknown>];
    result: Salary;
  };
  "salary:delete-advance": {
    args: [string];
    result: void;
  };
  "salary:void": {
    args: [string];
    result: Salary;
  };
  "salary:restore": {
    args: [string];
    result: Salary;
  };
  "sale:list": {
    args: [];
    result: SaleListItem[];
  };
  "sale:list-pending": {
    args: [];
    result: PendingSaleListItem[];
  };
  "sale:get": {
    args: [string];
    result: Sale;
  };
  "sale:suspend": {
    args: [Record<string, unknown>];
    result: { id: string };
  };
  "sale:delete-pending": {
    args: [string];
    result: { id: string };
  };
  "sale:complete": {
    args: [Record<string, unknown>];
    result: Sale;
  };
  "sale:set-include-tax-breakdown": {
    args: [string, boolean];
    result: Sale;
  };
  "sale:set-include-business-info": {
    args: [string, boolean];
    result: Sale;
  };
  "sale-void:list": {
    args: [];
    result: SaleVoid[];
  };
  "sale-void:get": {
    args: [string];
    result: SaleVoid;
  };
  "sale-void:request": {
    args: [Record<string, unknown>];
    result: SaleVoid;
  };
  "sale-void:approve": {
    args: [string, Record<string, unknown>];
    result: SaleVoid;
  };
  "sale-void:reject": {
    args: [string, Record<string, unknown>];
    result: SaleVoid;
  };
  "sale-return:list": {
    args: [];
    result: SaleReturn[];
  };
  "sale-return:get": {
    args: [string];
    result: SaleReturn;
  };
  "sale-return:request": {
    args: [Record<string, unknown>];
    result: SaleReturn;
  };
  "sale-return:approve": {
    args: [string, Record<string, unknown>];
    result: SaleReturn;
  };
  "sale-return:issue-credit-note": {
    args: [string];
    result: CreditNoteDocument;
  };
  "sale-return:credit-note": {
    args: [string];
    result: CreditNoteDocument;
  };
  "printer:preview-credit-note-pdf": {
    args: [string];
    result: void;
  };
  "sale-return:reject": {
    args: [string, Record<string, unknown>];
    result: SaleReturn;
  };
  "invoice:list": {
    args: [];
    result: InvoiceListItem[];
  };
  "invoice:main-store-availability": {
    args: [string | null, string[]];
    result: StockRequestAvailability[];
  };
  "invoice:summary": {
    args: [];
    result: InvoiceSummary;
  };
  "invoice:create": {
    args: [Record<string, unknown>];
    result: Sale;
  };
  "invoice:update": {
    args: [string, Record<string, unknown>];
    result: Sale;
  };
  "invoice:record-payment": {
    args: [string, Record<string, unknown>];
    result: Sale;
  };
  "invoice:cancel": {
    args: [string, Record<string, unknown>];
    result: Sale;
  };
  "invoice:mark-paid": {
    args: [string, Record<string, unknown>];
    result: Sale;
  };
  "invoice:withholding-certificate": { args: [string, string]; result: Sale };
  "invoice:suggested-withholding": { args: [string]; result: number };
  "invoice-cancellation:list": {
    args: [];
    result: InvoiceCancellation[];
  };
  "invoice-cancellation:get": {
    args: [string];
    result: InvoiceCancellation;
  };
  "invoice-cancellation:request": {
    args: [Record<string, unknown>];
    result: InvoiceCancellation;
  };
  "invoice-cancellation:approve": {
    args: [string, Record<string, unknown>];
    result: InvoiceCancellation;
  };
  "invoice-cancellation:reject": {
    args: [string, Record<string, unknown>];
    result: InvoiceCancellation;
  };
  "quotation:list": {
    args: [];
    result: QuotationListItem[];
  };
  "quotation:summary": {
    args: [];
    result: QuotationSummary;
  };
  "quotation:get": {
    args: [string];
    result: Quotation;
  };
  "quotation:create": {
    args: [Record<string, unknown>];
    result: Quotation;
  };
  "quotation:update": {
    args: [string, Record<string, unknown>];
    result: Quotation;
  };
  "quotation:delete": {
    args: [string];
    result: { id: string };
  };
  "quotation:set-status": {
    args: [string, QuotationStatus];
    result: Quotation;
  };
  "quotation:set-include-tax-breakdown": {
    args: [string, boolean];
    result: Quotation;
  };
  "quotation:set-include-business-info": {
    args: [string, boolean];
    result: Quotation;
  };
  "quotation:check-stock": {
    args: [string];
    result: QuotationStockCheckItem[];
  };
  "quotation:convert-to-sale": {
    args: [string, Record<string, unknown>];
    result: Sale;
  };
  "quotation:convert-to-invoice": {
    args: [string, Record<string, unknown>];
    result: Sale;
  };
  "printer:get-settings": {
    args: [];
    result: PrinterSettings;
  };
  "printer:save-settings": {
    args: [Record<string, unknown>];
    result: PrinterSettings;
  };
  "printer:test-connection": {
    args: [];
    result: PrinterActionResult;
  };
  "printer:print-receipt": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:generate-receipt-pdf": {
    args: [string];
    result: string | null;
  };
  "printer:preview-receipt-pdf": {
    args: [string];
    result: void;
  };
  "printer:generate-invoice-pdf": {
    args: [string];
    result: string | null;
  };
  "printer:preview-invoice-pdf": {
    args: [string];
    result: void;
  };
  "printer:print-invoice-document": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:print-invoice-thermal": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:generate-statement-pdf": {
    args: [string, StatementFiltersInput?];
    result: string | null;
  };
  "printer:preview-statement-pdf": {
    args: [string, StatementFiltersInput?];
    result: void;
  };
  "printer:print-statement-document": {
    args: [string, StatementFiltersInput?];
    result: PrinterActionResult;
  };
  "printer:generate-supplier-statement-pdf": {
    args: [string, StatementFiltersInput?];
    result: string | null;
  };
  "printer:preview-supplier-statement-pdf": {
    args: [string, StatementFiltersInput?];
    result: void;
  };
  "printer:print-supplier-statement-document": {
    args: [string, StatementFiltersInput?];
    result: PrinterActionResult;
  };
  "printer:generate-stock-receipt-pdf": {
    args: [string];
    result: string | null;
  };
  "printer:preview-stock-receipt-pdf": {
    args: [string];
    result: void;
  };
  "printer:print-stock-receipt-document": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:generate-stock-request-pdf": {
    args: [string];
    result: string | null;
  };
  "printer:preview-stock-request-pdf": {
    args: [string];
    result: void;
  };
  "printer:print-stock-request-document": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:get-pdf-preview-data": {
    args: [string];
    result: { data: string; filename: string; title: string } | null;
  };
  "printer:print-pdf-preview": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:download-pdf-preview": {
    args: [string];
    result: PrinterActionResult;
  };
  "price-tags:printers": {
    args: [];
    result: PriceTagPrinters;
  };
  "price-tags:print": {
    args: [Record<string, unknown>];
    result: PrinterActionResult;
  };
  "printer:generate-quotation-pdf": {
    args: [string];
    result: string | null;
  };
  "printer:preview-quotation-pdf": {
    args: [string];
    result: void;
  };
  "printer:print-quotation-document": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:print-quotation-thermal": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:generate-salary-pdf": {
    args: [string];
    result: string | null;
  };
  "printer:preview-salary-pdf": {
    args: [string];
    result: void;
  };
  "printer:share-salary-payslip": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:print-delivery-note": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:print-delivery-note-thermal": {
    args: [string];
    result: PrinterActionResult;
  };
  "printer:generate-delivery-note-pdf": {
    args: [string];
    result: string | null;
  };
  "printer:preview-delivery-note-pdf": {
    args: [string];
    result: void;
  };
  "delivery-note:get": {
    args: [string];
    result: SaleDelivery;
  };
  "delivery-note:get-for-sale": {
    args: [string];
    result: SaleDelivery | null;
  };
  "delivery-note:get-for-quotation": {
    args: [string];
    result: SaleDelivery | null;
  };
  "statement:get-for-customer": {
    args: [string, StatementFiltersInput?];
    result: CustomerStatementViewModel;
  };
  "supplier-statement:get-for-supplier": {
    args: [string, StatementFiltersInput?];
    result: SupplierStatementViewModel;
  };
  "delivery-note:set-delivered": {
    args: [string, boolean];
    result: SaleDelivery;
  };
  "delivery-note:attach-to-sale": {
    args: [string, DeliveryInput];
    result: SaleDelivery;
  };
  "delivery-note:attach-to-quotation": {
    args: [string, DeliveryInput];
    result: SaleDelivery;
  };
  "export:to-pdf": {
    args: [ExportListRequest];
    result: void;
  };
  "export:to-csv": {
    args: [ExportListRequest];
    result: string | null;
  };
  "export:to-excel": {
    args: [ExportListRequest];
    result: string | null;
  };
  "report-export:to-pdf": {
    args: [ReportExportRequest];
    result: void;
  };
  "report-export:to-excel": {
    args: [ReportExportRequest];
    result: string | null;
  };
  "stock-request:list": {
    args: [];
    result: StockRequestListItem[];
  };
  "stock-request:list-pending": {
    args: [];
    result: StockRequestListItem[];
  };
  "stock-request:get": {
    args: [string];
    result: StockRequest;
  };
  "stock-request:create": {
    args: [Record<string, unknown>];
    result: StockRequest;
  };
  "stock-request:approve": {
    args: [string, Record<string, unknown>];
    result: StockRequest;
  };
  "stock-request:reject": {
    args: [string, Record<string, unknown>];
    result: StockRequest;
  };
  "purchase-requisition:list": {
    args: [];
    result: PurchaseRequisitionListItem[];
  };
  "purchase-requisition:list-pending": {
    args: [];
    result: PurchaseRequisitionListItem[];
  };
  "purchase-requisition:get": {
    args: [string];
    result: PurchaseRequisition;
  };
  "purchase-requisition:create": {
    args: [Record<string, unknown>];
    result: PurchaseRequisition;
  };
  "purchase-requisition:cancel": {
    args: [string];
    result: PurchaseRequisition;
  };
  "purchase-requisition:update": {
    args: [string, Record<string, unknown>];
    result: PurchaseRequisition;
  };
  "purchase-requisition:reject": {
    args: [string, Record<string, unknown>];
    result: PurchaseRequisition;
  };
  "purchase-requisition:link-item": {
    args: [string, Record<string, unknown>];
    result: PurchaseRequisition;
  };
  "purchase-requisition:approve": {
    args: [string, Record<string, unknown>];
    result: PurchaseRequisition;
  };
  "invoice-draft:list": {
    args: [];
    result: InvoiceDraftListItem[];
  };
  "invoice-draft:get": {
    args: [string];
    result: InvoiceDraft;
  };
  "invoice-draft:save": {
    args: [Record<string, unknown>];
    result: InvoiceDraft;
  };
  "invoice-draft:delete": {
    args: [string];
    result: void;
  };
  "stock-receipt:list": {
    args: [];
    result: StockReceiptListItem[];
  };
  "stock-receipt:get": {
    args: [string];
    result: StockReceipt;
  };
  "stock-receipt:create": {
    args: [Record<string, unknown>];
    /** pendingApproval: custom profile "receiptApprovals", sent to SERVER for a Super Admin's approval. */
    result: StockReceipt | { pendingApproval: GoodsReceiptRequest };
  };
  "stock-receipt:requests": { args: []; result: GoodsReceiptRequest[] };
  "stock-receipt:approve": { args: [string]; result: GoodsReceiptRequest };
  "stock-receipt:reject": { args: [string, string]; result: GoodsReceiptRequest };
  "recurring-bill:list": {
    args: [];
    result: RecurringBill[];
  };
  "recurring-bill:get": {
    args: [string];
    result: RecurringBill;
  };
  "recurring-bill:create": {
    args: [Record<string, unknown>];
    result: RecurringBill;
  };
  "recurring-bill:update": {
    args: [string, Record<string, unknown>];
    result: RecurringBill;
  };
  "recurring-bill:set-status": {
    args: [string, "active" | "paused"];
    result: RecurringBill;
  };
  "recurring-bill:advance": {
    args: [string];
    result: RecurringBill;
  };
  "recurring-bill:mark-paid": {
    args: [string, Record<string, unknown>];
    result: { bill: RecurringBill; expense: Expense };
  };
  "recurring-bill:delete": {
    args: [string];
    result: void;
  };
  "subscription:list": {
    args: [];
    result: Subscription[];
  };
  "subscription:pending-count": {
    args: [];
    result: number;
  };
  "subscription:get": {
    args: [string];
    result: Subscription;
  };
  "subscription:customer-history": {
    args: [string];
    result: Subscription[];
  };
  "subscription:service-suggestions": {
    args: [];
    result: SubscriptionServiceSuggestion[];
  };
  "subscription:create": {
    args: [Record<string, unknown>];
    result: Subscription;
  };
  "subscription:update": {
    args: [string, Record<string, unknown>];
    result: Subscription;
  };
  "subscription:renewal-defaults": {
    args: [string];
    result: { startDate: string; periodDays: number; amountCents: number | null };
  };
  "subscription:renew": {
    args: [string, Record<string, unknown>];
    result: Subscription;
  };
  "subscription:set-status": {
    args: [string, "active" | "cancelled"];
    result: Subscription;
  };
  "subscription:delete": {
    args: [string];
    result: void;
  };
  "subscription:record-notice": {
    args: [string, Record<string, unknown>];
    result: Subscription;
  };
  "sync:get-snapshot": {
    args: [];
    result: SyncSnapshot;
  };
  "sync:list-queue": {
    args: [{ limit?: number }];
    result: SyncQueueItem[];
  };
  "sync:run-now": {
    args: [];
    result: SyncSnapshot;
  };
  "sync:retry-orphans": {
    args: [];
    result: SyncSnapshot;
  };
  "sync:repair": {
    args: [];
    result: SyncSnapshot;
  };
  "sync:get-diagnostics": {
    args: [];
    result: SyncDiagnostics;
  };
  "sync:list-blocked": {
    args: [];
    result: BlockedSyncRecord[];
  };
  "sync:list-conflicts": {
    args: [];
    result: SyncConflictItem[];
  };
  "sync:resolve-conflict": {
    args: [string, ConflictResolution];
    result: { success: true };
  };
  "sync:list-reconciliations": {
    args: [];
    result: SyncReconciliationItem[];
  };
  "sync:get-entity-overview": {
    args: [];
    result: EntitySyncOverviewRow[];
  };
  "import:pick-file": {
    args: [ImportEntityType];
    result: ImportParsedFile | null;
  };
  "import:preview": {
    args: [ImportPreviewRequest];
    result: ImportPreviewResult;
  };
  "import:commit": {
    args: [ImportCommitRequest];
    result: ImportCommitResult;
  };
  "share:create-link": {
    args: [ShareDocumentEntity, string, boolean];
    result: { url: string; message: string };
  };
  "share:create-delivery-link": {
    args: [ShareDocumentEntity, string, boolean];
    result: { url: string; message: string };
  };
  "theme:save": {
    args: [BrandTheme];
    result: BrandTheme;
  };
  "preferences:get-checkout-layout": {
    args: [];
    result: CheckoutLayout;
  };
  "preferences:save-checkout-layout": {
    args: [CheckoutLayout];
    result: CheckoutLayout;
  };
  "report:sales-financial-overview": {
    args: [DateRangeInput];
    result: SalesFinancialOverview;
  };
  "report:sales-transactions": {
    args: [DateRangeInput];
    result: SalesTransactionRow[];
  };
  "report:cancelled-purchases": {
    args: [DateRangeInput];
    result: CancelledPurchasesReport;
  };
  "report:payment-transactions": {
    args: [DateRangeInput];
    result: PaymentTransactionRow[];
  };
  "report:my-sales": {
    args: [DateRangeInput];
    result: MySaleEntry[];
  };
  "report:sales-trend-window": {
    args: [SalesTrendWindowInput];
    result: SalesTrendWindowResult;
  };
  "report:sales-by-storefront": {
    args: [DateRangeInput];
    result: SalesByStorefrontRow[];
  };
  "report:financials-by-storefront": {
    args: [DateRangeInput];
    result: SalesByStorefrontFinancials[];
  };
  "report:sales-by-employee": {
    args: [DateRangeInput];
    result: SalesByEmployeeRow[];
  };
  "report:sales-by-payment-method": {
    args: [DateRangeInput];
    result: SalesByPaymentMethodRow[];
  };
  "report:inventory-data": {
    args: [LocationScopeInput];
    result: InventoryReportData;
  };
  "report:stock-as-of-date": {
    args: [StockAsOfDateInput];
    result: StockAsOfDateData;
  };
  "report:products-performance": {
    args: [DateRangeInput & { slowMovingLimit?: number }];
    result: ProductsPerformanceReport;
  };
  "report:product-sales-history": {
    args: [{ productId: string }];
    result: ProductSalesHistoryEntry[];
  };
  "report:top-customers": {
    args: [DateRangeInput];
    result: TopCustomerRow[];
  };
  "report:customer-purchase-history": {
    args: [{ customerId: string }];
    result: CustomerPurchaseHistoryEntry[];
  };
  "report:outstanding-invoices": {
    args: [LocationScopeInput];
    result: OutstandingInvoicesSummary;
  };
  "report:outstanding-purchases": {
    args: [LocationScopeInput];
    result: OutstandingPurchasesSummary;
  };
  "report:supplier-purchase-history": {
    args: [{ supplierId: string }];
    result: SupplierPurchaseHistoryEntry[];
  };
  "report:supplier-spend-breakdown": {
    args: [DateRangeInput];
    result: SupplierSpendRow[];
  };
  "report:tax-breakdown": {
    args: [DateRangeInput];
    result: TaxReport;
  };
  "report:local-sourcing": {
    args: [DateRangeInput];
    result: LocalSourcingReport;
  };
};

export type IpcChannel = keyof IpcInvokeMap;

export type BlueLedgerApi = {
  app: {
    getContext: () => Promise<IpcInvokeMap["app:get-context"]["result"]>;
  };
  update: {
    getStatus: () => Promise<IpcInvokeMap["update:get-status"]["result"]>;
    checkNow: () => Promise<IpcInvokeMap["update:check-now"]["result"]>;
    installNow: () => Promise<IpcInvokeMap["update:install-now"]["result"]>;
  };
  activation: {
    activate: (licenseKey: string) => Promise<IpcInvokeMap["activation:activate"]["result"]>;
    heartbeat: () => Promise<IpcInvokeMap["activation:heartbeat"]["result"]>;
    payments: () => Promise<IpcInvokeMap["activation:payments"]["result"]>;
    paymentSchedule: () => Promise<IpcInvokeMap["activation:payment-schedule"]["result"]>;
    wallet: () => Promise<IpcInvokeMap["activation:wallet"]["result"]>;
  };
  billingMpesa: {
    sendStkPush: (input: {
      phone: string;
      periodCount: number;
    }) => Promise<IpcInvokeMap["billing-mpesa:send-stk-push"]["result"]>;
    sendTopUp: (input: { phone: string; amountKes: number }) => Promise<IpcInvokeMap["billing-mpesa:send-topup"]["result"]>;
    getStkStatus: (checkoutRequestId: string) => Promise<IpcInvokeMap["billing-mpesa:get-stk-status"]["result"]>;
    checkStkStatus: (checkoutRequestId: string) => Promise<IpcInvokeMap["billing-mpesa:check-stk-status"]["result"]>;
  };
  billingPesapal: {
    submitOrder: (input: {
      periodCount: number;
      enrollAutoBilling: boolean;
    }) => Promise<IpcInvokeMap["billing-pesapal:submit-order"]["result"]>;
    submitTopUp: (input: { amountKes: number }) => Promise<IpcInvokeMap["billing-pesapal:submit-topup"]["result"]>;
    getStatus: (orderTrackingId: string) => Promise<IpcInvokeMap["billing-pesapal:get-status"]["result"]>;
    checkStatus: (orderTrackingId: string) => Promise<IpcInvokeMap["billing-pesapal:check-status"]["result"]>;
    openRedirect: (redirectUrl: string) => Promise<IpcInvokeMap["billing-pesapal:open-redirect"]["result"]>;
  };
  auth: {
    login: (input: Record<string, unknown>) => Promise<IpcInvokeMap["auth:login"]["result"]>;
    logout: () => Promise<IpcInvokeMap["auth:logout"]["result"]>;
    getSession: () => Promise<IpcInvokeMap["auth:get-session"]["result"]>;
  };
  tenant: {
    getCurrent: () => Promise<IpcInvokeMap["tenant:get-current"]["result"]>;
    getProfile: () => Promise<IpcInvokeMap["tenant:get-profile"]["result"]>;
    updateProfile: (
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["tenant:update-profile"]["result"]>;
    pickLogo: () => Promise<IpcInvokeMap["tenant:pick-logo"]["result"]>;
    readImagePreview: (
      path: string
    ) => Promise<IpcInvokeMap["tenant:read-image-preview"]["result"]>;
  };
  location: {
    list: () => Promise<IpcInvokeMap["location:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["location:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["location:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["location:update"]["result"]>;
    setStatus: (
      id: string,
      status: LocationStatus
    ) => Promise<IpcInvokeMap["location:set-status"]["result"]>;
    pickLogo: () => Promise<IpcInvokeMap["location:pick-logo"]["result"]>;
    readLogoPreview: (relativePath: string) => Promise<IpcInvokeMap["location:read-logo-preview"]["result"]>;
  };
  mpesa: {
    getSettings: (locationId: string) => Promise<IpcInvokeMap["mpesa:get-settings"]["result"]>;
    saveSettings: (
      locationId: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["mpesa:save-settings"]["result"]>;
    isConfigured: (locationId: string) => Promise<IpcInvokeMap["mpesa:is-configured"]["result"]>;
    verificationState: (locationId: string) => Promise<MpesaVerificationState>;
    saveVerificationMode: (locationId: string, mode: MpesaVerificationMode) => Promise<MpesaVerificationState>;
    connectVerification: (locationId: string) => Promise<MpesaVerificationState>;
    checkPayment: (input: { locationId: string; amountCents: number; claimKey: string }) => Promise<MpesaPaymentMatch[]>;
    verifyCode: (input: { locationId: string; code: string; amountCents: number | null; claimKey: string }) => Promise<MpesaVerifyResult>;
    attachClaim: (input: { claimKey: string; saleId: string }) => Promise<void>;
    /** replacesCode set = an admin trying a different code; the sale keeps its old code unless the new one verifies. */
    verifySaleCode: (input: { saleId: string; code: string; replacesCode: string | null }) => Promise<MpesaVerifyResult>;
    sendStkPush: (input: {
      locationId: string;
      phone: string;
      amountCents: number;
    }) => Promise<IpcInvokeMap["mpesa:send-stk-push"]["result"]>;
    getStkStatus: (checkoutRequestId: string) => Promise<IpcInvokeMap["mpesa:get-stk-status"]["result"]>;
    checkStkStatus: (checkoutRequestId: string) => Promise<IpcInvokeMap["mpesa:check-stk-status"]["result"]>;
  };
  category: {
    list: () => Promise<IpcInvokeMap["category:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["category:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["category:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["category:update"]["result"]>;
    setStatus: (
      id: string,
      status: CategoryStatus
    ) => Promise<IpcInvokeMap["category:set-status"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["category:delete"]["result"]>;
  };
  product: {
    list: (storefrontId?: string | null, stockedOnly?: boolean) => Promise<IpcInvokeMap["product:list"]["result"]>;
    nextSku: () => Promise<IpcInvokeMap["product:next-sku"]["result"]>;
    stockSummary: (id: string) => Promise<IpcInvokeMap["product:stock-summary"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["product:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["product:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["product:update"]["result"]>;
    setStatus: (
      id: string,
      status: ProductStatus
    ) => Promise<IpcInvokeMap["product:set-status"]["result"]>;
    bulkSetTaxType: (
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["product:bulk-set-tax-type"]["result"]>;
    previewMarkPoint: (input: Record<string, unknown>) => Promise<IpcInvokeMap["product:mark-point-preview"]["result"]>;
    applyMarkPoint: (input: Record<string, unknown>) => Promise<IpcInvokeMap["product:mark-point-apply"]["result"]>;
    pickImage: () => Promise<IpcInvokeMap["product:pick-image"]["result"]>;
    brandList: () => Promise<IpcInvokeMap["product:brand-list"]["result"]>;
    variantGet: (productId: string) => Promise<IpcInvokeMap["product:variant-get"]["result"]>;
    variantSaveShared: (input: Record<string, unknown>) => Promise<IpcInvokeMap["product:variant-save-shared"]["result"]>;
    variantSaveSeparate: (
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["product:variant-save-separate"]["result"]>;
    variantMerge: (input: Record<string, unknown>) => Promise<IpcInvokeMap["product:variant-merge"]["result"]>;
    variantRemove: (productId: string) => Promise<IpcInvokeMap["product:variant-remove"]["result"]>;
    readImagePreview: (
      relativePath: string
    ) => Promise<IpcInvokeMap["product:read-image-preview"]["result"]>;
  };
  onlineStore: {
    overview: () => Promise<IpcInvokeMap["online-store:overview"]["result"]>;
    setProductOnline: (
      productId: string,
      patch: ProductOnlinePatch
    ) => Promise<IpcInvokeMap["online-store:set-product-online"]["result"]>;
    uploadImage: (productId: string) => Promise<IpcInvokeMap["online-store:upload-image"]["result"]>;
    deleteImage: (
      productId: string,
      url: string
    ) => Promise<IpcInvokeMap["online-store:delete-image"]["result"]>;
    updateConfig: (
      patch: StoreConfigPatch
    ) => Promise<IpcInvokeMap["online-store:update-config"]["result"]>;
    themeUpdate: (
      patch: ThemeUpdatePatch
    ) => Promise<IpcInvokeMap["online-store:theme-update"]["result"]>;
    themeUpload: (slot: string) => Promise<IpcInvokeMap["online-store:theme-upload"]["result"]>;
    newsletterList: () => Promise<IpcInvokeMap["online-store:newsletter-list"]["result"]>;
    pesapalGet: () => Promise<IpcInvokeMap["online-store:pesapal-get"]["result"]>;
    pesapalSave: (input: PesapalSettingsInput) => Promise<IpcInvokeMap["online-store:pesapal-save"]["result"]>;
    bulkPublish: (
      productIds: string[],
      published: boolean
    ) => Promise<IpcInvokeMap["online-store:bulk-publish"]["result"]>;
    themeDeleteImage: (
      url: string
    ) => Promise<IpcInvokeMap["online-store:theme-delete-image"]["result"]>;
    deliveryList: () => Promise<IpcInvokeMap["online-store:delivery-list"]["result"]>;
    deliveryCreate: (
      input: DeliveryMethodInput
    ) => Promise<IpcInvokeMap["online-store:delivery-create"]["result"]>;
    deliveryUpdate: (
      id: string,
      patch: Partial<DeliveryMethodInput>
    ) => Promise<IpcInvokeMap["online-store:delivery-update"]["result"]>;
    deliveryDelete: (id: string) => Promise<IpcInvokeMap["online-store:delivery-delete"]["result"]>;
    deliveryReorder: (
      orderedIds: string[]
    ) => Promise<IpcInvokeMap["online-store:delivery-reorder"]["result"]>;
  };
  onlineOrders: {
    list: (query: OnlineOrderListQuery) => Promise<IpcInvokeMap["online-orders:list"]["result"]>;
    summary: () => Promise<IpcInvokeMap["online-orders:summary"]["result"]>;
    setStatus: (
      input: OnlineOrderStatusChange
    ) => Promise<IpcInvokeMap["online-orders:set-status"]["result"]>;
    addPayment: (
      input: RecordOnlineOrderPaymentInput
    ) => Promise<IpcInvokeMap["online-orders:add-payment"]["result"]>;
    removePayment: (
      orderId: string,
      paymentId: string
    ) => Promise<IpcInvokeMap["online-orders:remove-payment"]["result"]>;
    refund: (input: RefundOnlineOrderInput) => Promise<IpcInvokeMap["online-orders:refund"]["result"]>;
    paymentsReport: (from: string, to: string) => Promise<IpcInvokeMap["online-store:payments-report"]["result"]>;
    setFulfilment: (
      input: OnlineOrderFulfilmentInput
    ) => Promise<IpcInvokeMap["online-orders:set-fulfilment"]["result"]>;
    editItems: (input: EditOnlineOrderItemsInput) => Promise<IpcInvokeMap["online-orders:edit-items"]["result"]>;
    markSeen: (ids?: string[]) => Promise<IpcInvokeMap["online-orders:mark-seen"]["result"]>;
    convertToSale: (
      input: ConvertOnlineOrderInput
    ) => Promise<IpcInvokeMap["online-orders:convert-to-sale"]["result"]>;
  };
  mainStore: {
    listProducts: (
      locationId: string | null
    ) => Promise<IpcInvokeMap["main-store:product-list"]["result"]>;
    allocationSummary: () => Promise<IpcInvokeMap["main-store:allocation-summary"]["result"]>;
    availabilityForStockRequest: (
      storefrontId: string | null
    ) => Promise<IpcInvokeMap["main-store:availability-for-stock-request"]["result"]>;
    listProductRows: () => Promise<IpcInvokeMap["main-store:product-rows"]["result"]>;
    getProductDetail: (productId: string) => Promise<IpcInvokeMap["main-store:product-detail"]["result"]>;
    receive: (input: Record<string, unknown>) => Promise<IpcInvokeMap["main-store:receive"]["result"]>;
    distribute: (input: Record<string, unknown>) => Promise<IpcInvokeMap["main-store:distribute"]["result"]>;
    returnStock: (input: Record<string, unknown>) => Promise<IpcInvokeMap["main-store:return"]["result"]>;
    reallocate: (input: Record<string, unknown>) => Promise<IpcInvokeMap["main-store:reallocate"]["result"]>;
    damage: (input: Record<string, unknown>) => Promise<IpcInvokeMap["main-store:damage"]["result"]>;
    adjust: (input: Record<string, unknown>) => Promise<IpcInvokeMap["main-store:adjust"]["result"]>;
  };
  dropship: {
    state: () => Promise<IpcInvokeMap["dropship:state"]["result"]>;
    priceReport: (query: DropshipPriceReportQuery) => Promise<IpcInvokeMap["dropship:price-report"]["result"]>;
  };
  inventory: {
    overview: (productId: string) => Promise<IpcInvokeMap["inventory:overview"]["result"]>;
    listForLocation: (
      locationId: string
    ) => Promise<IpcInvokeMap["inventory:list-for-location"]["result"]>;
  };
  stockMovement: {
    list: (
      productId: string,
      input?: { limit?: number; startDate?: string; endDate?: string; locationId?: string | null }
    ) => Promise<IpcInvokeMap["stock-movement:list"]["result"]>;
    listAll: (
      input?: { startDate?: string; endDate?: string; limit?: number; locationId?: string | null }
    ) => Promise<IpcInvokeMap["stock-movement:list-all"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["stock-movement:create"]["result"]>;
    transfer: (
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["stock-movement:transfer"]["result"]>;
  };
  role: {
    list: () => Promise<IpcInvokeMap["role:list"]["result"]>;
    listForPicker: () => Promise<IpcInvokeMap["role:list-for-picker"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["role:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["role:create"]["result"]>;
    update: (id: string, input: Record<string, unknown>) => Promise<IpcInvokeMap["role:update"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["role:delete"]["result"]>;
  };
  employee: {
    list: () => Promise<IpcInvokeMap["employee:list"]["result"]>;
    listForSalaryPicker: () => Promise<IpcInvokeMap["employee:list-for-salary-picker"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["employee:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["employee:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["employee:update"]["result"]>;
    setStatus: (
      id: string,
      status: EmployeeStatus
    ) => Promise<IpcInvokeMap["employee:set-status"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["employee:delete"]["result"]>;
    pickPhoto: () => Promise<IpcInvokeMap["employee:pick-photo"]["result"]>;
    readPhotoPreview: (
      relativePath: string
    ) => Promise<IpcInvokeMap["employee:read-photo-preview"]["result"]>;
  };
  paymentMethod: {
    list: () => Promise<IpcInvokeMap["payment-method:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["payment-method:get"]["result"]>;
    create: (
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["payment-method:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["payment-method:update"]["result"]>;
    setActive: (
      id: string,
      isActive: boolean
    ) => Promise<IpcInvokeMap["payment-method:set-active"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["payment-method:delete"]["result"]>;
  };
  workingHours: {
    list: () => Promise<IpcInvokeMap["working-hours:list"]["result"]>;
    get: (locationId: string) => Promise<IpcInvokeMap["working-hours:get"]["result"]>;
    upsert: (
      locationId: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["working-hours:upsert"]["result"]>;
    setManualLock: (
      locationId: string,
      locked: boolean
    ) => Promise<IpcInvokeMap["working-hours:set-manual-lock"]["result"]>;
    getMyLockStatus: () => Promise<IpcInvokeMap["working-hours:get-my-lock-status"]["result"]>;
  };
  shifts: {
    getMine: () => Promise<IpcInvokeMap["shift:get-mine"]["result"]>;
    start: () => Promise<IpcInvokeMap["shift:start"]["result"]>;
    end: (input: { shiftId: string; finishedAt?: string | null }) => Promise<IpcInvokeMap["shift:end"]["result"]>;
    mySummary: (shiftId: string) => Promise<IpcInvokeMap["shift:my-summary"]["result"]>;
    list: (query?: { from?: string; to?: string }) => Promise<IpcInvokeMap["shift:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["shift:get"]["result"]>;
    reopen: (id: string) => Promise<IpcInvokeMap["shift:reopen"]["result"]>;
  };
  customer: {
    list: () => Promise<IpcInvokeMap["customer:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["customer:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["customer:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["customer:update"]["result"]>;
    balanceForward: (
      id: string,
      input: { id?: string; amountCents: number; asOfDate: string; notes: string }
    ) => Promise<IpcInvokeMap["customer:balance-forward"]["result"]>;
    balanceHistory: (id: string) => Promise<IpcInvokeMap["customer:balance-history"]["result"]>;
    setStatus: (
      id: string,
      status: CustomerStatus
    ) => Promise<IpcInvokeMap["customer:set-status"]["result"]>;
  };
  supplier: {
    list: () => Promise<IpcInvokeMap["supplier:list"]["result"]>;
    listPickerOptions: () => Promise<IpcInvokeMap["supplier:list-picker-options"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["supplier:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["supplier:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["supplier:update"]["result"]>;
    setStatus: (
      id: string,
      status: SupplierStatus
    ) => Promise<IpcInvokeMap["supplier:set-status"]["result"]>;
    adjustBalance: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["supplier:balance-adjust"]["result"]>;
    balanceHistory: (id: string) => Promise<IpcInvokeMap["supplier:balance-history"]["result"]>;
  };
  afterSales: {
    list: () => Promise<AfterSalesCase[]>;
    lookups: () => Promise<AfterSalesLookups>;
    create: (input: unknown) => Promise<AfterSalesCase>;
    update: (input: unknown) => Promise<AfterSalesCase>;
    advance: (input: unknown) => Promise<AfterSalesCase>;
  };
  rider: {
    list: () => Promise<IpcInvokeMap["rider:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["rider:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["rider:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["rider:update"]["result"]>;
    setStatus: (
      id: string,
      status: RiderStatus
    ) => Promise<IpcInvokeMap["rider:set-status"]["result"]>;
  };
  purchase: {
    list: () => Promise<IpcInvokeMap["purchase:list"]["result"]>;
    summary: (supplierType?: SupplierType) => Promise<IpcInvokeMap["purchase:summary"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["purchase:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["purchase:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["purchase:update"]["result"]>;
    markOrdered: (id: string) => Promise<IpcInvokeMap["purchase:mark-ordered"]["result"]>;
    cancel: (id: string) => Promise<IpcInvokeMap["purchase:cancel"]["result"]>;
    /** A purchase credit note: take some or all of one product off the purchase. */
    creditLine: (id: string, input: { purchaseItemId: string; quantity: number; reason: string }) => Promise<Purchase>;
    receiveGoods: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["purchase:receive-goods"]["result"]>;
    recordPayment: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["purchase:record-payment"]["result"]>;
    markPaid: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["purchase:mark-paid"]["result"]>;
    pickAttachment: () => Promise<IpcInvokeMap["purchase:pick-attachment"]["result"]>;
    openAttachment: (relativePath: string) => Promise<IpcInvokeMap["purchase:open-attachment"]["result"]>;
  };
  expenseCategory: {
    list: () => Promise<IpcInvokeMap["expense-category:list"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["expense-category:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["expense-category:update"]["result"]>;
    setStatus: (
      id: string,
      status: ExpenseCategoryStatus
    ) => Promise<IpcInvokeMap["expense-category:set-status"]["result"]>;
  };
  expense: {
    /** Custom profile feature "expenseApprovals": approve or reject (with a reason) a pending expense. */
    decide: (id: string, decision: "approved" | "rejected", note: string | null, paymentMessage?: string | null) => Promise<Expense>;
    list: () => Promise<IpcInvokeMap["expense:list"]["result"]>;
    summary: () => Promise<IpcInvokeMap["expense:summary"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["expense:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["expense:create"]["result"]>;
    update: (id: string, input: Record<string, unknown>) => Promise<IpcInvokeMap["expense:update"]["result"]>;
    archive: (id: string) => Promise<IpcInvokeMap["expense:archive"]["result"]>;
    restore: (id: string) => Promise<IpcInvokeMap["expense:restore"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["expense:delete"]["result"]>;
    pickAttachment: () => Promise<IpcInvokeMap["expense:pick-attachment"]["result"]>;
    openAttachment: (relativePath: string) => Promise<IpcInvokeMap["expense:open-attachment"]["result"]>;
  };
  localPurchase: {
    list: () => Promise<IpcInvokeMap["local-purchase:list"]["result"]>;
    summary: () => Promise<IpcInvokeMap["local-purchase:summary"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["local-purchase:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["local-purchase:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["local-purchase:update"]["result"]>;
    archive: (id: string) => Promise<IpcInvokeMap["local-purchase:archive"]["result"]>;
    restore: (id: string) => Promise<IpcInvokeMap["local-purchase:restore"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["local-purchase:delete"]["result"]>;
    pickAttachment: () => Promise<IpcInvokeMap["local-purchase:pick-attachment"]["result"]>;
    openAttachment: (relativePath: string) => Promise<IpcInvokeMap["local-purchase:open-attachment"]["result"]>;
  };
  borrow: {
    list: () => Promise<IpcInvokeMap["borrow:list"]["result"]>;
    summary: () => Promise<IpcInvokeMap["borrow:summary"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["borrow:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["borrow:create"]["result"]>;
    recordReturn: (id: string, input: Record<string, unknown>) => Promise<IpcInvokeMap["borrow:record-return"]["result"]>;
  };
  salary: {
    list: () => Promise<IpcInvokeMap["salary:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["salary:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["salary:create"]["result"]>;
    createAdvance: (input: Record<string, unknown>) => Promise<IpcInvokeMap["salary:create-advance"]["result"]>;
    complete: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["salary:complete"]["result"]>;
    deleteAdvance: (id: string) => Promise<IpcInvokeMap["salary:delete-advance"]["result"]>;
    void: (id: string) => Promise<IpcInvokeMap["salary:void"]["result"]>;
    restore: (id: string) => Promise<IpcInvokeMap["salary:restore"]["result"]>;
  };
  sale: {
    list: () => Promise<IpcInvokeMap["sale:list"]["result"]>;
    listPending: () => Promise<IpcInvokeMap["sale:list-pending"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["sale:get"]["result"]>;
    suspend: (input: Record<string, unknown>) => Promise<IpcInvokeMap["sale:suspend"]["result"]>;
    deletePending: (id: string) => Promise<IpcInvokeMap["sale:delete-pending"]["result"]>;
    complete: (input: Record<string, unknown>) => Promise<IpcInvokeMap["sale:complete"]["result"]>;
    setIncludeTaxBreakdown: (
      id: string,
      includeTaxBreakdown: boolean
    ) => Promise<IpcInvokeMap["sale:set-include-tax-breakdown"]["result"]>;
    setIncludeBusinessInfo: (
      id: string,
      includeBusinessInfo: boolean
    ) => Promise<IpcInvokeMap["sale:set-include-business-info"]["result"]>;
  };
  saleVoid: {
    list: () => Promise<IpcInvokeMap["sale-void:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["sale-void:get"]["result"]>;
    request: (input: Record<string, unknown>) => Promise<IpcInvokeMap["sale-void:request"]["result"]>;
    approve: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["sale-void:approve"]["result"]>;
    reject: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["sale-void:reject"]["result"]>;
  };
  saleReturn: {
    list: () => Promise<IpcInvokeMap["sale-return:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["sale-return:get"]["result"]>;
    request: (input: Record<string, unknown>) => Promise<IpcInvokeMap["sale-return:request"]["result"]>;
    issueCreditNote: (id: string) => Promise<IpcInvokeMap["sale-return:issue-credit-note"]["result"]>;
    creditNote: (id: string) => Promise<IpcInvokeMap["sale-return:credit-note"]["result"]>;
    approve: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["sale-return:approve"]["result"]>;
    reject: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["sale-return:reject"]["result"]>;
  };
  invoice: {
    list: () => Promise<IpcInvokeMap["invoice:list"]["result"]>;
    summary: () => Promise<IpcInvokeMap["invoice:summary"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["invoice:create"]["result"]>;
    mainStoreAvailability: (
      storefrontId: string | null,
      productIds: string[]
    ) => Promise<IpcInvokeMap["invoice:main-store-availability"]["result"]>;
    update: (id: string, input: Record<string, unknown>) => Promise<IpcInvokeMap["invoice:update"]["result"]>;
    recordPayment: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["invoice:record-payment"]["result"]>;
    cancel: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["invoice:cancel"]["result"]>;
    markPaid: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["invoice:mark-paid"]["result"]>;
    /** The KRA certificate number for the invoice's withholding VAT. */
    setWithholdingCertificate: (id: string, certificate: string) => Promise<Sale>;
    /** Withholding VAT Record Payment pre-fills (0 unless the customer withholds and none taken yet). */
    suggestedWithholding: (id: string) => Promise<number>;
  };
  invoiceCancellation: {
    list: () => Promise<IpcInvokeMap["invoice-cancellation:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["invoice-cancellation:get"]["result"]>;
    request: (
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["invoice-cancellation:request"]["result"]>;
    approve: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["invoice-cancellation:approve"]["result"]>;
    reject: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["invoice-cancellation:reject"]["result"]>;
  };
  quotation: {
    list: () => Promise<IpcInvokeMap["quotation:list"]["result"]>;
    summary: () => Promise<IpcInvokeMap["quotation:summary"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["quotation:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["quotation:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["quotation:update"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["quotation:delete"]["result"]>;
    setStatus: (
      id: string,
      status: QuotationStatus
    ) => Promise<IpcInvokeMap["quotation:set-status"]["result"]>;
    setIncludeTaxBreakdown: (
      id: string,
      includeTaxBreakdown: boolean
    ) => Promise<IpcInvokeMap["quotation:set-include-tax-breakdown"]["result"]>;
    setIncludeBusinessInfo: (
      id: string,
      includeBusinessInfo: boolean
    ) => Promise<IpcInvokeMap["quotation:set-include-business-info"]["result"]>;
    checkStock: (id: string) => Promise<IpcInvokeMap["quotation:check-stock"]["result"]>;
    convertToSale: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["quotation:convert-to-sale"]["result"]>;
    convertToInvoice: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["quotation:convert-to-invoice"]["result"]>;
  };
  printer: {
    getSettings: () => Promise<IpcInvokeMap["printer:get-settings"]["result"]>;
    saveSettings: (input: Record<string, unknown>) => Promise<IpcInvokeMap["printer:save-settings"]["result"]>;
    testConnection: () => Promise<IpcInvokeMap["printer:test-connection"]["result"]>;
    printReceipt: (saleId: string) => Promise<IpcInvokeMap["printer:print-receipt"]["result"]>;
    generateReceiptPdf: (saleId: string) => Promise<IpcInvokeMap["printer:generate-receipt-pdf"]["result"]>;
    previewReceiptPdf: (saleId: string) => Promise<IpcInvokeMap["printer:preview-receipt-pdf"]["result"]>;
    generateInvoicePdf: (saleId: string) => Promise<IpcInvokeMap["printer:generate-invoice-pdf"]["result"]>;
    previewInvoicePdf: (saleId: string) => Promise<IpcInvokeMap["printer:preview-invoice-pdf"]["result"]>;
    previewCreditNotePdf: (returnId: string) => Promise<IpcInvokeMap["printer:preview-credit-note-pdf"]["result"]>;
    printInvoiceDocument: (
      saleId: string
    ) => Promise<IpcInvokeMap["printer:print-invoice-document"]["result"]>;
    printInvoiceThermal: (saleId: string) => Promise<IpcInvokeMap["printer:print-invoice-thermal"]["result"]>;
    generateQuotationPdf: (
      quotationId: string
    ) => Promise<IpcInvokeMap["printer:generate-quotation-pdf"]["result"]>;
    previewQuotationPdf: (
      quotationId: string
    ) => Promise<IpcInvokeMap["printer:preview-quotation-pdf"]["result"]>;
    printQuotationDocument: (
      quotationId: string
    ) => Promise<IpcInvokeMap["printer:print-quotation-document"]["result"]>;
    printQuotationThermal: (
      quotationId: string
    ) => Promise<IpcInvokeMap["printer:print-quotation-thermal"]["result"]>;
    generateSalaryPdf: (salaryId: string) => Promise<IpcInvokeMap["printer:generate-salary-pdf"]["result"]>;
    previewSalaryPdf: (salaryId: string) => Promise<IpcInvokeMap["printer:preview-salary-pdf"]["result"]>;
    shareSalaryPayslip: (salaryId: string) => Promise<IpcInvokeMap["printer:share-salary-payslip"]["result"]>;
    printDeliveryNote: (
      deliveryNoteId: string
    ) => Promise<IpcInvokeMap["printer:print-delivery-note"]["result"]>;
    printDeliveryNoteThermal: (
      deliveryNoteId: string
    ) => Promise<IpcInvokeMap["printer:print-delivery-note-thermal"]["result"]>;
    generateDeliveryNotePdf: (
      deliveryNoteId: string
    ) => Promise<IpcInvokeMap["printer:generate-delivery-note-pdf"]["result"]>;
    previewDeliveryNotePdf: (
      deliveryNoteId: string
    ) => Promise<IpcInvokeMap["printer:preview-delivery-note-pdf"]["result"]>;
    generateStatementPdf: (
      customerId: string,
      filters?: StatementFiltersInput
    ) => Promise<IpcInvokeMap["printer:generate-statement-pdf"]["result"]>;
    previewStatementPdf: (
      customerId: string,
      filters?: StatementFiltersInput
    ) => Promise<IpcInvokeMap["printer:preview-statement-pdf"]["result"]>;
    printStatementDocument: (
      customerId: string,
      filters?: StatementFiltersInput
    ) => Promise<IpcInvokeMap["printer:print-statement-document"]["result"]>;
    generateSupplierStatementPdf: (
      supplierId: string,
      filters?: StatementFiltersInput
    ) => Promise<IpcInvokeMap["printer:generate-supplier-statement-pdf"]["result"]>;
    previewSupplierStatementPdf: (
      supplierId: string,
      filters?: StatementFiltersInput
    ) => Promise<IpcInvokeMap["printer:preview-supplier-statement-pdf"]["result"]>;
    printSupplierStatementDocument: (
      supplierId: string,
      filters?: StatementFiltersInput
    ) => Promise<IpcInvokeMap["printer:print-supplier-statement-document"]["result"]>;
    generateStockReceiptPdf: (
      stockReceiptId: string
    ) => Promise<IpcInvokeMap["printer:generate-stock-receipt-pdf"]["result"]>;
    previewStockReceiptPdf: (
      stockReceiptId: string
    ) => Promise<IpcInvokeMap["printer:preview-stock-receipt-pdf"]["result"]>;
    printStockReceiptDocument: (
      stockReceiptId: string
    ) => Promise<IpcInvokeMap["printer:print-stock-receipt-document"]["result"]>;
    generateStockRequestPdf: (
      stockRequestId: string
    ) => Promise<IpcInvokeMap["printer:generate-stock-request-pdf"]["result"]>;
    previewStockRequestPdf: (
      stockRequestId: string
    ) => Promise<IpcInvokeMap["printer:preview-stock-request-pdf"]["result"]>;
    printStockRequestDocument: (
      stockRequestId: string
    ) => Promise<IpcInvokeMap["printer:print-stock-request-document"]["result"]>;
    getPdfPreviewData: (previewId: string) => Promise<IpcInvokeMap["printer:get-pdf-preview-data"]["result"]>;
    printPdfPreview: (previewId: string) => Promise<IpcInvokeMap["printer:print-pdf-preview"]["result"]>;
    downloadPdfPreview: (previewId: string) => Promise<IpcInvokeMap["printer:download-pdf-preview"]["result"]>;
    priceTagPrinters: () => Promise<IpcInvokeMap["price-tags:printers"]["result"]>;
    printPriceTags: (input: Record<string, unknown>) => Promise<IpcInvokeMap["price-tags:print"]["result"]>;
  };
  statement: {
    getForCustomer: (
      customerId: string,
      filters?: StatementFiltersInput
    ) => Promise<IpcInvokeMap["statement:get-for-customer"]["result"]>;
  };
  supplierStatement: {
    getForSupplier: (
      supplierId: string,
      filters?: StatementFiltersInput
    ) => Promise<IpcInvokeMap["supplier-statement:get-for-supplier"]["result"]>;
  };
  deliveryNote: {
    get: (id: string) => Promise<IpcInvokeMap["delivery-note:get"]["result"]>;
    getForSale: (saleId: string) => Promise<IpcInvokeMap["delivery-note:get-for-sale"]["result"]>;
    getForQuotation: (
      quotationId: string
    ) => Promise<IpcInvokeMap["delivery-note:get-for-quotation"]["result"]>;
    setDelivered: (
      id: string,
      delivered: boolean
    ) => Promise<IpcInvokeMap["delivery-note:set-delivered"]["result"]>;
    attachToSale: (
      saleId: string,
      input: DeliveryInput
    ) => Promise<IpcInvokeMap["delivery-note:attach-to-sale"]["result"]>;
    attachToQuotation: (
      quotationId: string,
      input: DeliveryInput
    ) => Promise<IpcInvokeMap["delivery-note:attach-to-quotation"]["result"]>;
  };
  export: {
    toPdf: (request: ExportListRequest) => Promise<IpcInvokeMap["export:to-pdf"]["result"]>;
    toCsv: (request: ExportListRequest) => Promise<IpcInvokeMap["export:to-csv"]["result"]>;
    toExcel: (request: ExportListRequest) => Promise<IpcInvokeMap["export:to-excel"]["result"]>;
  };
  reportExport: {
    toPdf: (request: ReportExportRequest) => Promise<IpcInvokeMap["report-export:to-pdf"]["result"]>;
    toExcel: (request: ReportExportRequest) => Promise<IpcInvokeMap["report-export:to-excel"]["result"]>;
  };
  stockRequest: {
    list: () => Promise<IpcInvokeMap["stock-request:list"]["result"]>;
    listPending: () => Promise<IpcInvokeMap["stock-request:list-pending"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["stock-request:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["stock-request:create"]["result"]>;
    approve: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["stock-request:approve"]["result"]>;
    reject: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["stock-request:reject"]["result"]>;
  };
  /** Local-only held invoices — never synced (see shared/types/invoice-draft.ts). */
  invoiceDraft: {
    list: () => Promise<InvoiceDraftListItem[]>;
    get: (id: string) => Promise<InvoiceDraft>;
    save: (input: Record<string, unknown>) => Promise<InvoiceDraft>;
    delete: (id: string) => Promise<void>;
  };
  purchaseRequisition: {
    list: () => Promise<PurchaseRequisitionListItem[]>;
    listPending: () => Promise<PurchaseRequisitionListItem[]>;
    get: (id: string) => Promise<PurchaseRequisition>;
    create: (input: Record<string, unknown>) => Promise<PurchaseRequisition>;
    cancel: (id: string) => Promise<PurchaseRequisition>;
    /** Requester or Super Admin, pending only. */
    update: (id: string, input: Record<string, unknown>) => Promise<PurchaseRequisition>;
    reject: (id: string, input: Record<string, unknown>) => Promise<PurchaseRequisition>;
    linkItem: (id: string, input: Record<string, unknown>) => Promise<PurchaseRequisition>;
    /** input = the same payload the Purchase form sends for a new purchase (locationId is ignored —
     * always the requisition's own storefront). */
    approve: (id: string, input: Record<string, unknown>) => Promise<PurchaseRequisition>;
  };
  stockReceipt: {
    list: () => Promise<IpcInvokeMap["stock-receipt:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["stock-receipt:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["stock-receipt:create"]["result"]>;
    requests: () => Promise<GoodsReceiptRequest[]>;
    approve: (id: string) => Promise<GoodsReceiptRequest>;
    reject: (id: string, reason: string) => Promise<GoodsReceiptRequest>;
  };
  recurringBill: {
    list: () => Promise<IpcInvokeMap["recurring-bill:list"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["recurring-bill:get"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["recurring-bill:create"]["result"]>;
    update: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["recurring-bill:update"]["result"]>;
    setStatus: (
      id: string,
      status: "active" | "paused"
    ) => Promise<IpcInvokeMap["recurring-bill:set-status"]["result"]>;
    advance: (id: string) => Promise<IpcInvokeMap["recurring-bill:advance"]["result"]>;
    markPaid: (
      id: string,
      input: Record<string, unknown>
    ) => Promise<IpcInvokeMap["recurring-bill:mark-paid"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["recurring-bill:delete"]["result"]>;
  };
  subscription: {
    list: () => Promise<IpcInvokeMap["subscription:list"]["result"]>;
    pendingCount: () => Promise<IpcInvokeMap["subscription:pending-count"]["result"]>;
    get: (id: string) => Promise<IpcInvokeMap["subscription:get"]["result"]>;
    customerHistory: (customerId: string) => Promise<IpcInvokeMap["subscription:customer-history"]["result"]>;
    serviceSuggestions: () => Promise<IpcInvokeMap["subscription:service-suggestions"]["result"]>;
    create: (input: Record<string, unknown>) => Promise<IpcInvokeMap["subscription:create"]["result"]>;
    update: (id: string, input: Record<string, unknown>) => Promise<IpcInvokeMap["subscription:update"]["result"]>;
    renewalDefaults: (id: string) => Promise<IpcInvokeMap["subscription:renewal-defaults"]["result"]>;
    renew: (id: string, input: Record<string, unknown>) => Promise<IpcInvokeMap["subscription:renew"]["result"]>;
    setStatus: (id: string, status: "active" | "cancelled") => Promise<IpcInvokeMap["subscription:set-status"]["result"]>;
    delete: (id: string) => Promise<IpcInvokeMap["subscription:delete"]["result"]>;
    recordNotice: (id: string, input: Record<string, unknown>) => Promise<IpcInvokeMap["subscription:record-notice"]["result"]>;
  };
  sync: {
    getSnapshot: () => Promise<IpcInvokeMap["sync:get-snapshot"]["result"]>;
    listQueue: (input?: { limit?: number }) => Promise<IpcInvokeMap["sync:list-queue"]["result"]>;
    runNow: () => Promise<IpcInvokeMap["sync:run-now"]["result"]>;
    retryOrphans: () => Promise<IpcInvokeMap["sync:retry-orphans"]["result"]>;
    repair: () => Promise<IpcInvokeMap["sync:repair"]["result"]>;
    getDiagnostics: () => Promise<IpcInvokeMap["sync:get-diagnostics"]["result"]>;
    listBlocked: () => Promise<IpcInvokeMap["sync:list-blocked"]["result"]>;
    listConflicts: () => Promise<IpcInvokeMap["sync:list-conflicts"]["result"]>;
    resolveConflict: (
      id: string,
      resolution: ConflictResolution
    ) => Promise<IpcInvokeMap["sync:resolve-conflict"]["result"]>;
    listReconciliations: () => Promise<IpcInvokeMap["sync:list-reconciliations"]["result"]>;
    getEntityOverview: () => Promise<IpcInvokeMap["sync:get-entity-overview"]["result"]>;
  };
  import: {
    pickFile: (entityType: ImportEntityType) => Promise<IpcInvokeMap["import:pick-file"]["result"]>;
    preview: (request: ImportPreviewRequest) => Promise<IpcInvokeMap["import:preview"]["result"]>;
    commit: (request: ImportCommitRequest) => Promise<IpcInvokeMap["import:commit"]["result"]>;
  };
  share: {
    createLink: (
      entity: ShareDocumentEntity,
      entityId: string,
      includePreview: boolean
    ) => Promise<IpcInvokeMap["share:create-link"]["result"]>;
    createDeliveryLink: (
      entity: ShareDocumentEntity,
      entityId: string,
      includePreview: boolean
    ) => Promise<IpcInvokeMap["share:create-delivery-link"]["result"]>;
  };
  theme: {
    save: (theme: BrandTheme) => Promise<BrandTheme>;
  };
  preferences: {
    getCheckoutLayout: () => Promise<CheckoutLayout>;
    saveCheckoutLayout: (layout: CheckoutLayout) => Promise<CheckoutLayout>;
  };
  /** Customer Order Requests — on the cloud, through main's order-request-service.ts (needs internet). */
  /** Today's USD → KES rate for purchase forms (last known when offline). */
  exchangeRate: {
    latest: () => Promise<{ rate: number; rateDate: string } | null>;
  };
  /** The shared product catalogue (SERVER lib/product-catalogue.ts) for Create Product; needs internet. */
  catalogue: {
    search: (query: string) => Promise<CatalogueProduct[]>;
    /** Saves a catalogue photo as a product image; null when it can't be fetched. */
    downloadImage: (url: string) => Promise<string | null>;
  };
  orderRequest: {
    list: (status?: OrderRequestStatus, paymentRange?: PaymentDateRange) => Promise<OrderRequestListItem[]>;
    get: (id: string) => Promise<OrderRequestDetail>;
    previewDeliveryNote: (id: string) => Promise<OrderDeliveryNotePreview>;
    customerBalance: (customerId: string, orderRequestId?: string | null) => Promise<{ owesCents: number; credit?: CustomerCreditStanding }>;
    create: (input: OrderRequestContent & { id: string; approveNow?: boolean | undefined }) => Promise<OrderRequestDetail>;
    update: (id: string, input: OrderRequestContent) => Promise<OrderRequestDetail>;
    approve: (id: string) => Promise<OrderRequestDetail>;
    reject: (id: string, reason: string) => Promise<OrderRequestDetail>;
    cancel: (id: string, reason: string) => Promise<OrderRequestDetail>;
    markRefunded: (id: string, reference: string) => Promise<OrderRequestDetail>;
    release: (id: string, input: OrderReleaseInput) => Promise<OrderRequestDetail>;
    deliver: (id: string) => Promise<OrderRequestDetail>;
    complete: (id: string) => Promise<OrderRequestDetail>;
    addProof: (id: string, image: string) => Promise<OrderRequestDetail>;
    removeProof: (id: string, proofId: string) => Promise<OrderRequestDetail>;
    proofImage: (id: string, proofId: string) => Promise<string>;
    dashboard: (today: string) => Promise<ApprovedSalesDashboard>;
    teamDashboard: () => Promise<TeamDashboard>;
    recentDecisions: () => Promise<CloudApprovalDecision[]>;
    comments: (id: string) => Promise<OrderComment[]>;
    addComment: (id: string, body: string, mentionedIds: string[]) => Promise<OrderComment[]>;
    colleagues: () => Promise<Colleague[]>;
    exportExcel: (request: ExcelExportRequest) => Promise<string | null>;
  };
  report: {
    salesFinancialOverview: (range: DateRangeInput) => Promise<SalesFinancialOverview>;
    salesTransactions: (range: DateRangeInput) => Promise<SalesTransactionRow[]>;
    cancelledPurchases: (range: DateRangeInput) => Promise<CancelledPurchasesReport>;
    paymentTransactions: (range: DateRangeInput) => Promise<PaymentTransactionRow[]>;
    mySales: (range: DateRangeInput) => Promise<MySaleEntry[]>;
    salesTrendWindow: (input: SalesTrendWindowInput) => Promise<SalesTrendWindowResult>;
    salesByStorefront: (range: DateRangeInput) => Promise<SalesByStorefrontRow[]>;
    financialsByStorefront: (range: DateRangeInput) => Promise<IpcInvokeMap["report:financials-by-storefront"]["result"]>;
    salesByEmployee: (range: DateRangeInput) => Promise<SalesByEmployeeRow[]>;
    salesByPaymentMethod: (range: DateRangeInput) => Promise<SalesByPaymentMethodRow[]>;
    inventoryData: (input: LocationScopeInput) => Promise<InventoryReportData>;
    stockAsOfDate: (input: StockAsOfDateInput) => Promise<StockAsOfDateData>;
    productsPerformance: (
      range: DateRangeInput & { slowMovingLimit?: number }
    ) => Promise<ProductsPerformanceReport>;
    productSalesHistory: (input: { productId: string }) => Promise<ProductSalesHistoryEntry[]>;
    topCustomers: (range: DateRangeInput) => Promise<TopCustomerRow[]>;
    customerPurchaseHistory: (input: { customerId: string }) => Promise<CustomerPurchaseHistoryEntry[]>;
    outstandingInvoices: (input: LocationScopeInput) => Promise<OutstandingInvoicesSummary>;
    outstandingPurchases: (input: LocationScopeInput) => Promise<OutstandingPurchasesSummary>;
    supplierPurchaseHistory: (input: { supplierId: string }) => Promise<SupplierPurchaseHistoryEntry[]>;
    supplierSpendBreakdown: (input: DateRangeInput) => Promise<SupplierSpendRow[]>;
    taxBreakdown: (range: DateRangeInput) => Promise<TaxReport>;
    localSourcing: (range: DateRangeInput) => Promise<LocalSourcingReport>;
  };
};
