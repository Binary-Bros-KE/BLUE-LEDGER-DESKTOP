/** Goods Received approvals (custom profile "receiptApprovals"; SERVER goods-receipt-request-service.ts):
 * a note sent for approval changes no stock until a Super Admin approves it. Ids are the cloud's. */
export type GoodsReceiptRequestStatus = "pending" | "approved" | "rejected";

export type GoodsReceiptRequest = {
  id: string;
  requestNumber: string;
  status: GoodsReceiptRequestStatus;
  destination: string;
  locationId: string;
  locationName: string;
  fromLocationId: string | null;
  fromLocationName: string | null;
  items: Array<{ productId: string; productName: string; sku: string; quantity: number }>;
  totalQuantity: number;
  notes: string | null;
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  rejectReason: string | null;
  receiptId: string | null;
  /** The buttons to show this viewer. */
  actions: { approve: boolean; reject: boolean };
};
