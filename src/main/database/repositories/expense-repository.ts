import { getDatabase } from "@main/database/connection";
import type { ExpenseInput } from "@shared/schemas/expense";
import type {
  Expense,
  ExpenseCategoryBreakdown,
  ExpenseApprovalStatus,
  ExpenseKind,
  ExpenseStatus,
  ExpenseSyncStatus,
  RecurrenceFrequency
} from "@shared/types/expense";

export type ExpenseRow = {
  id: string;
  tenant_id: string;
  kind: string;
  expense_number: string;
  expense_date: string;
  category_id: string;
  amount_cents: number;
  paid_by: string | null;
  payment_method_id: string;
  storefront_id: string | null;
  reference: string | null;
  description: string | null;
  /** Migration 127: who was paid. */
  service_provider: string | null;
  /** Migration 132 (custom profile feature "expenseAdvanceFields"). */
  borrowed_before_cents: number | null;
  amount_after_cents: number | null;
  payment_message: string | null;
  attachment_path: string | null;
  // Generic, nullable system-link back to whatever created this expense automatically (e.g. a
  // purchase's shipping cost) — see purchase-service.ts's createShippingCostExpenseIfNeeded. Never
  // set by the user-facing create/edit form; the free-text "reference" column above is for that.
  source_type: string | null;
  source_id: string | null;
  status: string;
  approval_status: string;
  approval_decided_by: string | null;
  approval_decided_at: string | null;
  approval_note: string | null;
  is_recurring: number;
  recurrence_frequency: string | null;
  next_due_date: string | null;
  last_reminder_sent: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  sync_status: string;
  last_synced_at: string | null;
  synced_updated_at: string | null;
};

export type ExpenseDetailRow = ExpenseRow & {
  category_name: string;
  payment_method_name: string;
  storefront_name: string | null;
  created_by_name: string | null;
};

/**
 * Every expense, newest first. Pass null for locationId to see every branch's expenses (e.g. a
 * super-admin with no assigned branch); otherwise general expenses with no storefront (head-office
 * costs) are always included alongside the caller's own branch, the same way storefront-less
 * products are visible everywhere.
 *
 * Pass null for kind to see every row regardless of kind (the Expenses tab's own view — a
 * manager/admin needs full financial visibility across both formal expenses AND local purchases);
 * pass a specific kind to filter to just that (Local Purchases' own view, which must never leak a
 * 'general' row to whoever's calling it).
 */
export function findAllExpenseDetailRows(
  tenantId: string,
  locationId: string | null,
  kind: ExpenseKind | null,
  /** Only expenses this employee recorded (custom profile feature "expenseApprovals", non-approvers). */
  createdBy: string | null = null
): ExpenseDetailRow[] {
  return getDatabase()
    .prepare(
      `
      SELECT
        e.*,
        ec.name AS category_name,
        pm.name AS payment_method_name,
        l.location_name AS storefront_name,
        (emp.first_name || ' ' || emp.last_name) AS created_by_name
      FROM expenses e
      JOIN expense_categories ec ON ec.id = e.category_id
      JOIN payment_methods pm ON pm.id = e.payment_method_id
      LEFT JOIN locations l ON l.id = e.storefront_id
      LEFT JOIN employees emp ON emp.id = e.created_by
      WHERE e.tenant_id = ? AND (? IS NULL OR e.storefront_id = ? OR e.storefront_id IS NULL)
        AND (? IS NULL OR e.kind = ?)
        AND (? IS NULL OR e.created_by = ?)
      ORDER BY e.created_at DESC
    `
    )
    .all(tenantId, locationId, locationId, kind, kind, createdBy, createdBy) as ExpenseDetailRow[];
}

export type ExpenseSummaryRow = {
  today_cents: number;
  this_month_cents: number;
  total_cents: number;
};

export function findExpenseSummaryRow(
  tenantId: string,
  locationId: string | null,
  kind: ExpenseKind | null,
  createdBy: string | null = null
): ExpenseSummaryRow {
  return getDatabase()
    .prepare(
      `
      SELECT
        COALESCE(SUM(CASE WHEN date(expense_date) = date('now') THEN amount_cents ELSE 0 END), 0) AS today_cents,
        COALESCE(SUM(CASE WHEN strftime('%Y-%m', expense_date) = strftime('%Y-%m', 'now') THEN amount_cents ELSE 0 END), 0) AS this_month_cents,
        COALESCE(SUM(amount_cents), 0) AS total_cents
      FROM expenses
      WHERE tenant_id = ? AND status = 'active' AND approval_status = 'approved' AND (? IS NULL OR storefront_id = ? OR storefront_id IS NULL)
        AND (? IS NULL OR kind = ?)
        AND (? IS NULL OR created_by = ?)
    `
    )
    .get(tenantId, locationId, locationId, kind, kind, createdBy, createdBy) as ExpenseSummaryRow;
}

export type ExpenseCategoryBreakdownRow = {
  category_id: string;
  category_name: string;
  total_cents: number;
};

export function findExpenseCategoryBreakdownRows(
  tenantId: string,
  locationId: string | null,
  kind: ExpenseKind | null,
  createdBy: string | null = null
): ExpenseCategoryBreakdownRow[] {
  return getDatabase()
    .prepare(
      `
      SELECT ec.id AS category_id, ec.name AS category_name, COALESCE(SUM(e.amount_cents), 0) AS total_cents
      FROM expenses e
      JOIN expense_categories ec ON ec.id = e.category_id
      WHERE e.tenant_id = ? AND e.status = 'active' AND e.approval_status = 'approved' AND (? IS NULL OR e.storefront_id = ? OR e.storefront_id IS NULL)
        AND (? IS NULL OR e.kind = ?)
        AND (? IS NULL OR e.created_by = ?)
      GROUP BY ec.id, ec.name
      ORDER BY total_cents DESC
    `
    )
    .all(tenantId, locationId, locationId, kind, kind, createdBy, createdBy) as ExpenseCategoryBreakdownRow[];
}

export function mapExpenseCategoryBreakdownRow(row: ExpenseCategoryBreakdownRow): ExpenseCategoryBreakdown {
  return {
    categoryId: row.category_id,
    categoryName: row.category_name,
    totalCents: row.total_cents
  };
}

// Returns every matching number, not just the max — see document-number-service.ts's own comment.
export function findMaxExpenseNumberRow(tenantId: string): string[] {
  return (
    getDatabase()
      .prepare("SELECT expense_number FROM expenses WHERE tenant_id = ? AND expense_number LIKE 'EXP-%'")
      .all(tenantId) as Array<{ expense_number: string }>
  ).map((row) => row.expense_number);
}

/** Local purchases share the same expense_number column but their own "LP-" prefix/namespace, so a
 * quick glance at the number alone already tells a formal expense apart from a local purchase. */
export function findMaxLocalPurchaseNumberRow(tenantId: string): string[] {
  return (
    getDatabase()
      .prepare("SELECT expense_number FROM expenses WHERE tenant_id = ? AND expense_number LIKE 'LP-%'")
      .all(tenantId) as Array<{ expense_number: string }>
  ).map((row) => row.expense_number);
}

export function findExpenseRowById(id: string): ExpenseRow | undefined {
  return getDatabase().prepare("SELECT * FROM expenses WHERE id = ?").get(id) as ExpenseRow | undefined;
}

/** Finds the one expense a system process (not the user-facing form) previously auto-created for a
 * given source record — e.g. a purchase's shipping cost — so it can be updated in place instead of
 * duplicated on a later edit. See source_type/source_id's own doc comment above. */
export function findExpenseRowBySource(tenantId: string, sourceType: string, sourceId: string): ExpenseRow | undefined {
  return getDatabase()
    .prepare("SELECT * FROM expenses WHERE tenant_id = ? AND source_type = ? AND source_id = ?")
    .get(tenantId, sourceType, sourceId) as ExpenseRow | undefined;
}

export function findExpenseDetailRowById(id: string): ExpenseDetailRow | undefined {
  return getDatabase()
    .prepare(
      `
      SELECT
        e.*,
        ec.name AS category_name,
        pm.name AS payment_method_name,
        l.location_name AS storefront_name,
        (emp.first_name || ' ' || emp.last_name) AS created_by_name
      FROM expenses e
      JOIN expense_categories ec ON ec.id = e.category_id
      JOIN payment_methods pm ON pm.id = e.payment_method_id
      LEFT JOIN locations l ON l.id = e.storefront_id
      LEFT JOIN employees emp ON emp.id = e.created_by
      WHERE e.id = ?
    `
    )
    .get(id) as ExpenseDetailRow | undefined;
}

export function insertExpenseRow(
  input: ExpenseInput & {
    id: string;
    tenantId: string;
    kind: ExpenseKind;
    expenseNumber: string;
    createdBy: string | null;
    sourceType?: string | null;
    sourceId?: string | null;
  }
): ExpenseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      INSERT INTO expenses (
        id, tenant_id, kind, expense_number, expense_date, category_id, amount_cents, paid_by,
        payment_method_id, storefront_id, reference, description, service_provider, attachment_path, source_type,
        source_id, status, created_by, created_at, updated_at, sync_status,
        borrowed_before_cents, amount_after_cents, payment_message
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 'pending', ?, ?, ?)
    `
    )
    .run(
      input.id,
      input.tenantId,
      input.kind,
      input.expenseNumber,
      input.expenseDate,
      input.categoryId,
      input.amountCents,
      input.paidBy,
      input.paymentMethodId,
      input.storefrontId,
      input.reference,
      input.description,
      input.serviceProvider ?? null,
      input.attachmentPath,
      input.sourceType ?? null,
      input.sourceId ?? null,
      input.createdBy,
      now,
      now,
      input.borrowedBeforeCents ?? null,
      input.amountAfterCents ?? null,
      input.paymentMessage ?? null
    );

  const row = findExpenseRowById(input.id);
  if (!row) {
    throw new Error("Failed to create expense record");
  }
  return row;
}

/** Updates just the amount (+ description/date, kept in sync with the source) of a system-created
 * expense — e.g. a purchase's shipping cost being re-edited while the PO is still in its editable
 * window. Deliberately narrower than updateExpenseRow (which is the full user-facing edit form) since
 * a system-created expense's category/payment method/storefront were never user choices to begin with. */
export function updateExpenseAmountRow(id: string, input: { amountCents: number; description: string | null; expenseDate: string }): ExpenseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      "UPDATE expenses SET amount_cents = ?, description = ?, expense_date = ?, sync_status = 'pending', updated_at = ? WHERE id = ?"
    )
    .run(input.amountCents, input.description, input.expenseDate, now, id);

  const row = findExpenseRowById(id);
  if (!row) {
    throw new Error("Expense not found after amount update");
  }
  return row;
}

export function updateExpenseRow(id: string, input: ExpenseInput): ExpenseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      UPDATE expenses SET
        expense_date = ?,
        category_id = ?,
        amount_cents = ?,
        paid_by = ?,
        payment_method_id = ?,
        storefront_id = ?,
        reference = ?,
        description = ?,
        service_provider = ?,
        attachment_path = ?,
        borrowed_before_cents = CASE WHEN ? = 1 THEN ? ELSE borrowed_before_cents END,
        amount_after_cents = CASE WHEN ? = 1 THEN ? ELSE amount_after_cents END,
        payment_message = CASE WHEN ? = 1 THEN ? ELSE payment_message END,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ?
    `
    )
    .run(
      input.expenseDate,
      input.categoryId,
      input.amountCents,
      input.paidBy,
      input.paymentMethodId,
      input.storefrontId,
      input.reference,
      input.description,
      input.serviceProvider ?? null,
      input.attachmentPath,
      // Absent = unchanged (expense-service drops the payment message for anyone who can't approve).
      input.borrowedBeforeCents === undefined ? 0 : 1,
      input.borrowedBeforeCents ?? null,
      input.amountAfterCents === undefined ? 0 : 1,
      input.amountAfterCents ?? null,
      input.paymentMessage === undefined ? 0 : 1,
      input.paymentMessage ?? null,
      now,
      id
    );

  const row = findExpenseRowById(id);
  if (!row) {
    throw new Error("Expense not found after update");
  }
  return row;
}

/** Sets an expense's approval (custom profile feature "expenseApprovals"). With `onlyIfPending`,
 * only an expense still waiting is changed — the number of rows changed says whether it was. */
export function setExpenseApprovalRow(
  id: string,
  approval: { status: "pending" | "approved" | "rejected"; decidedBy: string | null; decidedAt: string | null; note: string | null; paymentMessage?: string | null },
  onlyIfPending = false
): number {
  const now = new Date().toISOString();
  // A payment message attached when approving (custom profile feature "expenseAdvanceFields"); none keeps what's there.
  const message = approval.paymentMessage ?? null;
  return Number(
    getDatabase()
      .prepare(
        `UPDATE expenses SET approval_status = ?, approval_decided_by = ?, approval_decided_at = ?, approval_note = ?,
           payment_message = COALESCE(?, payment_message), sync_status = 'pending', updated_at = ?
         WHERE id = ?${onlyIfPending ? " AND approval_status = 'pending'" : ""}`
      )
      .run(approval.status, approval.decidedBy, approval.decidedAt, approval.note, message, now, id).changes
  );
}

export function setExpenseStatusRow(id: string, status: ExpenseStatus): ExpenseRow {
  const now = new Date().toISOString();

  getDatabase()
    .prepare("UPDATE expenses SET status = ?, sync_status = 'pending', updated_at = ? WHERE id = ?")
    .run(status, now, id);

  const row = findExpenseRowById(id);
  if (!row) {
    throw new Error("Expense not found after status update");
  }
  return row;
}

export function deleteExpenseRow(id: string): void {
  getDatabase().prepare("DELETE FROM expenses WHERE id = ?").run(id);
}



export function mapExpenseDetailRow(row: ExpenseDetailRow): Expense {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    kind: row.kind as ExpenseKind,
    expenseNumber: row.expense_number,
    expenseDate: row.expense_date,
    categoryId: row.category_id,
    categoryName: row.category_name,
    amountCents: row.amount_cents,
    paidBy: row.paid_by,
    paymentMethodId: row.payment_method_id,
    paymentMethodName: row.payment_method_name,
    // The column stays nullable at the SQL level, but every way to create an expense requires a
    // storefront (expense, recurring-bill and local-purchase schemas; delivery-cost expenses use the
    // sale's own location). A legacy row from before that rule is shown honestly rather than being
    // assigned a made-up storefront.
    storefrontId: row.storefront_id ?? "",
    storefrontName: row.storefront_name ?? "No storefront",
    reference: row.reference,
    description: row.description,
    serviceProvider: row.service_provider ?? null,
    borrowedBeforeCents: row.borrowed_before_cents ?? null,
    amountAfterCents: row.amount_after_cents ?? null,
    paymentMessage: row.payment_message ?? null,
    attachmentPath: row.attachment_path,
    status: row.status as ExpenseStatus,
    approvalStatus: (row.approval_status ?? "approved") as ExpenseApprovalStatus,
    approvalDecidedBy: row.approval_decided_by ?? null,
    approvalNote: row.approval_note ?? null,
    isRecurring: Boolean(row.is_recurring),
    recurrenceFrequency: row.recurrence_frequency as RecurrenceFrequency | null,
    nextDueDate: row.next_due_date,
    lastReminderSent: row.last_reminder_sent,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: row.sync_status as ExpenseSyncStatus,
    lastSyncedAt: row.last_synced_at
  };
}
