import type { OrderDeliveryNotePreview } from "@shared/types/order-request";
import type { CustomerBalanceHistory } from "@shared/types/customer-balance-history";
import type { TeamDashboard } from "@shared/types/team-dashboard";
import type { CloudApprovalDecision } from "@shared/types/approval-history";
import type { Colleague, ExcelExportRequest, OrderComment } from "@shared/types/order-comment";
import { writeFile } from "node:fs/promises";
import electron from "electron";
import type { GoodsReceiptRequest } from "@shared/types/goods-receipt-request";
import { stockReceiptCreateSchema } from "@shared/schemas/stock-receipt";
import type { PaymentDateRange } from "@shared/lib/payment-date-filter";
import { randomUUID } from "node:crypto";
import { getCurrentEmployeeId } from "@main/services/auth-service";
import { API_BASE_URL } from "@main/services/license-service";
import { getCloudIdentity, pullDeltas, resolveCloudRef, resolveLocalRef } from "@main/services/sync-engine";
import type {
  ApprovedSalesDashboard,
  CustomerCreditStanding,
  OrderReleaseInput,
  OrderRequestContent,
  OrderRequestDetail,
  OrderRequestListItem,
  OrderRequestStatus
} from "@shared/types/order-request";

/**
 * Customer Order Requests (custom profile "orderApprovals") on this PC. They live only on the cloud
 * (SERVER services/order-request-service.ts): every step is one atomic decision there, so two PCs or
 * a PC and a phone can never both approve or dispatch the same order. That makes these steps need the
 * internet; the invoice an approval creates reaches this PC through the normal sync pull (started
 * right away below). SERVER checks every permission itself from the signed-in employee's live role.
 *
 * Ids: this PC's own ids for the few records sync may have merged under another id (employees,
 * storefronts, payment methods) are translated to the cloud's on the way out and back on the way in.
 */

async function call<T>(path: string, body: Record<string, unknown> = {}): Promise<T> {
  const identity = getCloudIdentity();
  if (!identity) throw new Error("This PC hasn't finished activating yet, so it can't reach order requests.");
  const employeeId = getCurrentEmployeeId();
  if (!employeeId) throw new Error("Sign in first");
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/order-requests${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, ...identity, employeeId: resolveCloudRef("employees", employeeId) }),
      signal: AbortSignal.timeout(30_000)
    });
  } catch {
    throw new Error("Order requests need the internet: check this PC's connection and try again.");
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string; fieldErrors?: Record<string, string[]> };
  if (!response.ok) {
    // A validation failure names the field that's wrong ("Give a reason for rejecting it").
    const fieldMessage = Object.values(data.fieldErrors ?? {}).flat()[0];
    throw new Error(fieldMessage ?? data.error ?? "The server refused this order request action");
  }
  return data;
}

function localItem<T extends OrderRequestListItem>(item: T): T {
  return {
    ...item,
    locationId: resolveLocalRef("locations", item.locationId) as string,
    requestedById: resolveLocalRef("employees", item.requestedById) as string,
    stockLocationId: (resolveLocalRef("locations", item.stockLocationId) as string | null) ?? null
  };
}

function localDetail(detail: OrderRequestDetail): OrderRequestDetail {
  const terms = detail.payload.paymentTerms;
  return {
    ...localItem(detail),
    payload: {
      ...detail.payload,
      locationId: resolveLocalRef("locations", detail.payload.locationId) as string | undefined,
      paymentTerms:
        terms.kind === "cash_before_delivery"
          ? { ...terms, paymentMethodId: resolveLocalRef("payment_methods", terms.paymentMethodId) as string }
          : terms
    }
  };
}

function cloudContent(content: OrderRequestContent): OrderRequestContent {
  const terms = content.paymentTerms;
  return {
    ...content,
    locationId: content.locationId ? (resolveCloudRef("locations", content.locationId) as string) : undefined,
    paymentTerms:
      terms.kind === "cash_before_delivery"
        ? { ...terms, paymentMethodId: resolveCloudRef("payment_methods", terms.paymentMethodId) as string }
        : terms
  };
}

/** After a step that writes an invoice or delivery note on the cloud: bring it here now. */
function pullSoon(): void {
  void pullDeltas().catch(() => undefined);
}

export async function listOrderRequests(status?: OrderRequestStatus, paymentRange?: PaymentDateRange): Promise<OrderRequestListItem[]> {
  const list = await call<OrderRequestListItem[]>("/list", { input: { ...(status ? { status } : {}), ...paymentRange } });
  return list.map(localItem);
}

/** What a customer owes on unpaid invoices right now ("B/C before delivery"), for the order form. */
export async function getOrderCustomerBalance(
  customerId: string,
  orderRequestId?: string | null
): Promise<{ owesCents: number; credit?: CustomerCreditStanding }> {
  // credit: custom profile "creditLimitEnforced"; orderRequestId = the order being edited (left out of what is used).
  return call<{ owesCents: number; credit?: CustomerCreditStanding }>("/customer-balance", {
    input: { customerId, ...(orderRequestId ? { orderRequestId } : {}) }
  });
}

export async function getOrderRequest(id: string): Promise<OrderRequestDetail> {
  return localDetail(await call<OrderRequestDetail>("/get", { id }));
}

/** What a pending order's delivery note will look like (nothing is issued until approval). */
export async function previewOrderDeliveryNote(id: string): Promise<OrderDeliveryNotePreview> {
  return call<OrderDeliveryNotePreview>("/delivery-note-preview", { id });
}

export async function createOrderRequest(input: OrderRequestContent & { id: string; approveNow?: boolean }): Promise<OrderRequestDetail> {
  const { id, approveNow, ...content } = input;
  const detail = localDetail(await call<OrderRequestDetail>("/create", { input: { ...cloudContent(content), id, approveNow: approveNow ?? false } }));
  if (detail.saleId) pullSoon();
  return detail;
}

export async function updateOrderRequest(id: string, input: OrderRequestContent): Promise<OrderRequestDetail> {
  return localDetail(await call<OrderRequestDetail>("/update", { id, input: cloudContent(input) }));
}

export async function approveOrderRequest(id: string): Promise<OrderRequestDetail> {
  const detail = localDetail(await call<OrderRequestDetail>("/approve", { id }));
  pullSoon();
  return detail;
}

/** Cancel after approval (SERVER cancelOrderRequest): its invoice is cancelled or fully credited,
 * stock goes back and anything paid is refunded — all of which this PC pulls straight away. */
export async function cancelOrderRequest(id: string, reason: string): Promise<OrderRequestDetail> {
  const detail = localDetail(await call<OrderRequestDetail>("/cancel", { id, input: { reason } }));
  pullSoon();
  return detail;
}

/** Photos of the signed delivery note (SERVER addDeliveryProof): `image` is a JPEG data URL. */
export async function addOrderDeliveryProof(id: string, image: string): Promise<OrderRequestDetail> {
  return localDetail(await call<OrderRequestDetail>("/proofs/add", { id, input: { image } }));
}

export async function removeOrderDeliveryProof(id: string, proofId: string): Promise<OrderRequestDetail> {
  return localDetail(await call<OrderRequestDetail>("/proofs/remove", { id, input: { proofId } }));
}

/** The photo itself, as a data URL to show. */
export async function orderDeliveryProofImage(id: string, proofId: string): Promise<string> {
  return (await call<{ dataUrl: string }>("/proofs/image", { id, input: { proofId } })).dataUrl;
}

export async function markOrderRefunded(id: string, reference: string): Promise<OrderRequestDetail> {
  return localDetail(await call<OrderRequestDetail>("/refunded", { id, input: { reference } }));
}

export async function rejectOrderRequest(id: string, reason: string): Promise<OrderRequestDetail> {
  return localDetail(await call<OrderRequestDetail>("/reject", { id, input: { reason } }));
}

export async function releaseOrderRequest(id: string, input: OrderReleaseInput): Promise<OrderRequestDetail> {
  const detail = localDetail(await call<OrderRequestDetail>("/release", { id, input }));
  pullSoon();
  return detail;
}

/** Today's dashboard figures with salesOnApproval, the same as the phone's (SERVER
 * mobile-sales-report-service.ts). Online only: the dashboard falls back to this PC's own figures. */
export async function approvedSalesDashboard(today: string): Promise<ApprovedSalesDashboard> {
  const result = await call<ApprovedSalesDashboard>("/dashboard", {
    input: { mode: "daily", anchor: today, timezoneOffsetMinutes: new Date().getTimezoneOffset() }
  });
  return {
    ...result,
    byEmployee: result.byEmployee.map((row) => ({ ...row, employeeId: resolveLocalRef("employees", row.employeeId) as string }))
  };
}

/** Custom profile "receiptApprovals": a Goods Received note sent to SERVER for a Super Admin's approval
 * (goods-receipt-request-service.ts). No stock moves here; the approved note and its movements reach
 * this PC through the normal pull. Same body as a local note, with this PC's ids translated. */
export async function sendReceiptForApproval(input: unknown): Promise<GoodsReceiptRequest> {
  const parsed = stockReceiptCreateSchema.parse(input);
  const cloud = (id: string | null | undefined) => (id ? (resolveCloudRef("locations", id) as string) : null);
  return call<GoodsReceiptRequest>("/receipt-requests/create", {
    input: {
      id: randomUUID(),
      destination: parsed.destination,
      locationId: cloud(parsed.locationId),
      fromLocationId: cloud(parsed.fromLocationId),
      notes: parsed.notes ?? null,
      items: parsed.items.map((item) => ({ productId: resolveCloudRef("products", item.productId) as string, quantity: item.quantityReceived }))
    }
  });
}

export async function listReceiptRequests(): Promise<GoodsReceiptRequest[]> {
  return call<GoodsReceiptRequest[]>("/receipt-requests/list", { input: {} });
}

export async function approveReceiptRequest(id: string): Promise<GoodsReceiptRequest> {
  const result = await call<GoodsReceiptRequest>("/receipt-requests/approve", { id });
  pullSoon();
  return result;
}

export async function rejectReceiptRequest(id: string, reason: string): Promise<GoodsReceiptRequest> {
  return call<GoodsReceiptRequest>("/receipt-requests/reject", { id, input: { reason } });
}

/** Comments on an order (SERVER order-request-comment-service.ts). Online only. */
export async function listOrderComments(orderId: string): Promise<OrderComment[]> {
  return call<OrderComment[]>("/comments/list", { id: orderId });
}

export async function addOrderComment(orderId: string, body: string, mentionedIds: string[]): Promise<OrderComment[]> {
  return call<OrderComment[]>("/comments/add", { id: orderId, input: { id: randomUUID(), body, mentionedIds } });
}

/** Every active colleague, for tagging in a comment. */
export async function listColleagues(): Promise<Colleague[]> {
  return call<Colleague[]>("/colleagues");
}

/** An Excel file with full details, built by SERVER (customer-export-service.ts) so it matches the
 * phone's exactly, saved where the user chooses. Returns the saved path, or null when cancelled. */
export async function exportExcel(request: ExcelExportRequest): Promise<string | null> {
  const file =
    request.kind === "invoices"
      ? await call<{ fileName: string; base64: string }>("/exports/invoices", { input: { ...(request.from ? { from: request.from } : {}), ...(request.to ? { to: request.to } : {}) } })
      : request.kind === "debtors"
        ? await call<{ fileName: string; base64: string }>("/exports/debtors", { input: request.date ? { date: request.date } : {} })
        : await call<{ fileName: string; base64: string }>("/exports/statement", { id: resolveCloudRef("customers", request.customerId) as string });
  const result = await electron.dialog.showSaveDialog({
    title: "Export to Excel",
    defaultPath: file.fileName,
    filters: [{ name: "Excel Workbook", extensions: ["xlsx"] }]
  });
  if (result.canceled || !result.filePath) return null;
  await writeFile(result.filePath, Buffer.from(file.base64, "base64"));
  return result.filePath;
}

/** Approvals history from the cloud: expenses and goods received notes included, with the device
 * each was decided on (SERVER /order-requests/approvals/recent). Online only. */
export async function recentApprovalDecisions(): Promise<CloudApprovalDecision[]> {
  return call<CloudApprovalDecision[]>("/approvals/recent");
}

/** The dashboard for a custom role (SERVER team-dashboard-service.ts). Online only. */
export async function teamDashboard(): Promise<TeamDashboard> {
  return call<TeamDashboard>("/team-dashboard");
}

/** A customer's balance history (SERVER customer-balance-history-service.ts). Online only. */
export async function customerBalanceHistory(customerId: string): Promise<CustomerBalanceHistory> {
  return call<CustomerBalanceHistory>("/customer-history", { id: resolveCloudRef("customers", customerId) });
}

/** A customer's balance brought forward (SERVER balance-forward-service.ts; Customers → Edit): an
 * unpaid invoice that counts in what they owe, never as a sale. Online only, like order requests. */
export async function createBalanceForward(
  customerId: string,
  input: { id?: string; amountCents: number; asOfDate: string; notes: string }
): Promise<{ id: string; invoiceNumber: string }> {
  const result = await call<{ id: string; invoiceNumber: string }>("/balance-forward", {
    id: resolveCloudRef("customers", customerId),
    // The form's own id makes a repeated click the same adjustment.
    input: { ...input, id: input.id ?? randomUUID() }
  });
  pullSoon();
  return result;
}

export async function deliverOrderRequest(id: string): Promise<OrderRequestDetail> {
  const detail = localDetail(await call<OrderRequestDetail>("/deliver", { id }));
  pullSoon();
  return detail;
}

export async function completeOrderRequest(id: string): Promise<OrderRequestDetail> {
  return localDetail(await call<OrderRequestDetail>("/complete", { id }));
}
