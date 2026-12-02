/** SERVER customer-balance-history-service.ts: + carry-over balances, orders, invoices and refunds;
 * − payments and credit notes; oldest first, each with the balance after it. */
export type BalanceHistoryEntry = {
  kind: "carry_over" | "order" | "invoice" | "payment" | "credit_note" | "refund";
  at: string;
  title: string;
  detail: string | null;
  amountCents: number;
  balanceAfterCents: number;
  saleId: string | null;
  orderRequestId: string | null;
  byName: string | null;
};

export type CustomerBalanceHistory = {
  customerId: string;
  customerName: string;
  currency: string;
  /** What they owed before the first line shown (SERVER sends the latest 150 lines). */
  openingBalanceCents: number;
  olderCount: number;
  entries: BalanceHistoryEntry[];
  balanceCents: number;
};
