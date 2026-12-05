/** One decided approval from SERVER's history (mobile-sale-adjustments-service.ts listRecentDecisions):
 * voids, returns, invoice cancellations, expenses and goods received notes. */
export type CloudApprovalDecision = {
  kind: "void" | "return" | "invoice_cancellation" | "expense" | "goods_received";
  id: string;
  saleId: string | null;
  documentNumber: string | null;
  locationName: string | null;
  reason: string;
  status: "approved" | "rejected";
  decidedByName: string | null;
  decidedAt: string | null;
  creditNoteNumber: string | null;
  requestedByName: string | null;
  amountCents: number | null;
  currency: string;
  /** The phone or desktop the decision was made on, when known. */
  device: string | null;
};
