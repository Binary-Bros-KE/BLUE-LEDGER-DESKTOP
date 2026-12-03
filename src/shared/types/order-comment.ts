/** A comment on a Customer Order Request (SERVER order-request-comment-service.ts). Ids are the cloud's. */
export type OrderComment = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  mentioned: Array<{ id: string; name: string }>;
  createdAt: string;
};

export type Colleague = { id: string; name: string; roleName: string | null };

/** Which Excel file SERVER builds (customer-export-service.ts). */
export type ExcelExportRequest =
  | { kind: "invoices"; from?: string | undefined; to?: string | undefined }
  | { kind: "debtors"; date?: string | undefined }
  | { kind: "statement"; customerId: string };
