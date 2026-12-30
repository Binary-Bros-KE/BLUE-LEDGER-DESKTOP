import { getDatabase } from "@main/database/connection";
import { WITHHOLDING_VAT_METHOD_ID } from "@shared/lib/withholding-vat";
import type { ShiftItem, ShiftMethodLine } from "@shared/types/shift";

/** This PC's own shift records (migration 134, services/shift-service.ts). */
export type ShiftRow = {
  id: string;
  tenant_id: string;
  employee_id: string;
  shift_date: string;
  started_at: string;
  ended_at: string | null;
  closed_late_at: string | null;
  reopened_at: string | null;
  reopened_by_name: string | null;
  start_device: string | null;
  end_device: string | null;
  cloud_id: string | null;
  reported: number;
  created_at: string;
  updated_at: string;
};

type ShiftRowWithName = ShiftRow & { employee_name: string | null };

const SELECT_WITH_NAME = `
  SELECT s.*, TRIM(COALESCE(e.first_name, '') || ' ' || COALESCE(e.last_name, '')) AS employee_name
  FROM employee_shifts s LEFT JOIN employees e ON e.id = s.employee_id`;

export function mapShiftRow(row: ShiftRowWithName, now: Date = new Date()): ShiftItem {
  const end = row.ended_at ? Date.parse(row.ended_at) : now.getTime();
  return {
    id: row.id,
    employeeId: row.employee_id,
    employeeName: row.employee_name || "Unknown",
    shiftDate: row.shift_date,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    startDevice: row.start_device,
    endDevice: row.end_device,
    closedLateAt: row.closed_late_at,
    reopenedAt: row.reopened_at,
    reopenedByName: row.reopened_by_name,
    minutes: Math.max(0, Math.floor((end - Date.parse(row.started_at)) / 60_000)),
    pendingUpload: row.reported === 0
  };
}

export function findShiftRow(id: string): ShiftRowWithName | undefined {
  return getDatabase().prepare(`${SELECT_WITH_NAME} WHERE s.id = ? OR s.cloud_id = ?`).get(id, id) as ShiftRowWithName | undefined;
}

export function findShiftRowByDay(tenantId: string, employeeId: string, shiftDate: string): ShiftRowWithName | undefined {
  return getDatabase()
    .prepare(`${SELECT_WITH_NAME} WHERE s.tenant_id = ? AND s.employee_id = ? AND s.shift_date = ?`)
    .get(tenantId, employeeId, shiftDate) as ShiftRowWithName | undefined;
}

/** The oldest shift from before `today` that was never ended. */
export function findUnclosedShiftRow(tenantId: string, employeeId: string, today: string): ShiftRowWithName | undefined {
  return getDatabase()
    .prepare(`${SELECT_WITH_NAME} WHERE s.tenant_id = ? AND s.employee_id = ? AND s.shift_date < ? AND s.ended_at IS NULL ORDER BY s.shift_date LIMIT 1`)
    .get(tenantId, employeeId, today) as ShiftRowWithName | undefined;
}

export function findShiftRowsBetween(tenantId: string, from: string, to: string, employeeId: string | null): ShiftRowWithName[] {
  return getDatabase()
    .prepare(
      `${SELECT_WITH_NAME} WHERE s.tenant_id = ? AND s.shift_date >= ? AND s.shift_date <= ? AND (? IS NULL OR s.employee_id = ?)
       ORDER BY s.shift_date DESC, s.started_at DESC`
    )
    .all(tenantId, from, to, employeeId, employeeId) as ShiftRowWithName[];
}

export function findUnreportedShiftRows(tenantId: string): ShiftRow[] {
  return getDatabase().prepare("SELECT * FROM employee_shifts WHERE tenant_id = ? AND reported = 0 LIMIT 50").all(tenantId) as ShiftRow[];
}

export function insertShiftRow(row: Omit<ShiftRow, "created_at" | "updated_at">): void {
  const now = new Date().toISOString();
  getDatabase()
    .prepare(
      `INSERT INTO employee_shifts (id, tenant_id, employee_id, shift_date, started_at, ended_at, closed_late_at, reopened_at,
         reopened_by_name, start_device, end_device, cloud_id, reported, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      row.id,
      row.tenant_id,
      row.employee_id,
      row.shift_date,
      row.started_at,
      row.ended_at,
      row.closed_late_at,
      row.reopened_at,
      row.reopened_by_name,
      row.start_device,
      row.end_device,
      row.cloud_id,
      row.reported,
      now,
      now
    );
}

/** Ends an open shift; false when it had already ended. */
export function endShiftRow(id: string, endedAt: string, closedLateAt: string | null): boolean {
  const result = getDatabase()
    .prepare(
      "UPDATE employee_shifts SET ended_at = ?, closed_late_at = ?, end_device = 'This PC', reported = 0, updated_at = ? WHERE id = ? AND ended_at IS NULL"
    )
    .run(endedAt, closedLateAt, new Date().toISOString(), id);
  return Number(result.changes) > 0;
}

/** The cloud's version of a shift, written over this PC's. `onlyIfUpdatedAt` = skip when the row
 * changed here after the report that brought this answer was sent (that change is reported next). */
export function applyCloudShift(
  id: string,
  cloud: { cloudId: string; startedAt: string; endedAt: string | null; closedLateAt: string | null; reopenedAt: string | null; reopenedByName: string | null; startDevice: string | null; endDevice: string | null },
  onlyIfUpdatedAt?: string
): void {
  getDatabase()
    .prepare(
      `UPDATE employee_shifts SET cloud_id = ?, started_at = ?, ended_at = ?, closed_late_at = ?, reopened_at = ?, reopened_by_name = ?,
         start_device = ?, end_device = ?, reported = 1
       WHERE id = ? AND (? IS NULL OR updated_at = ?)`
    )
    .run(
      cloud.cloudId,
      cloud.startedAt,
      cloud.endedAt,
      cloud.closedLateAt,
      cloud.reopenedAt,
      cloud.reopenedByName,
      cloud.startDevice,
      cloud.endDevice,
      id,
      onlyIfUpdatedAt ?? null,
      onlyIfUpdatedAt ?? null
    );
}

/** What the employee did between `from` and `to` on this PC's records: the same rules as SERVER's
 * Close Till for one employee (counter sales by completion, invoice payments they received, approved
 * returns of their sales), plus invoices issued and expenses recorded. */
export function summariseShiftWindow(
  tenantId: string,
  employeeId: string,
  from: string,
  to: string
): Omit<import("@shared/types/shift").ShiftSummary, "from" | "to" | "minutes" | "currency"> {
  const db = getDatabase();
  const methods = db.prepare("SELECT id, name, code FROM payment_methods WHERE tenant_id = ?").all(tenantId) as Array<{ id: string; name: string; code: string }>;
  const methodById = new Map(methods.map((m) => [m.id, m]));
  const voided = new Set(
    (db.prepare("SELECT sale_id FROM sale_voids WHERE tenant_id = ? AND status = 'approved'").all(tenantId) as Array<{ sale_id: string }>).map((r) => r.sale_id)
  );
  const lines = new Map<string, ShiftMethodLine>();
  const credit = (methodId: string | null | undefined, fallbackName: string | undefined, cents: number): void => {
    const method = methodId ? methodById.get(methodId) : undefined;
    const name = method?.name ?? fallbackName ?? "Other";
    const key = name.trim().toLowerCase();
    const line = lines.get(key) ?? { paymentMethodId: methodId ?? "other", name, isCash: false, amountCents: 0, count: 0 };
    line.isCash = line.isCash || method?.code === "CASH";
    line.amountCents += cents;
    line.count += 1;
    lines.set(key, line);
  };
  type Payment = { paymentMethodId?: string; paymentMethodName?: string; amountCents?: number; receivedAt?: string; receivedBy?: string };
  const payments = (raw: string | null): Payment[] => {
    try {
      const parsed = JSON.parse(raw ?? "[]") as unknown;
      return Array.isArray(parsed) ? (parsed as Payment[]) : [];
    } catch {
      return [];
    }
  };

  let salesCount = 0;
  let voidedCount = 0;
  const counterSales = db
    .prepare(
      `SELECT id, grand_total_cents, payment_method_id, payments FROM sales
       WHERE tenant_id = ? AND employee_id = ? AND sale_status = 'completed' AND invoice_number IS NULL AND completed_at >= ? AND completed_at <= ?`
    )
    .all(tenantId, employeeId, from, to) as Array<{ id: string; grand_total_cents: number; payment_method_id: string | null; payments: string | null }>;
  for (const sale of counterSales) {
    if (voided.has(sale.id)) {
      voidedCount += 1;
      continue;
    }
    salesCount += 1;
    const split = payments(sale.payments);
    if (split.length > 0) split.forEach((p) => credit(p.paymentMethodId, p.paymentMethodName, p.amountCents ?? 0));
    else credit(sale.payment_method_id, undefined, sale.grand_total_cents);
  }

  // Any invoice that took a payment since the shift began was last changed after it began.
  const invoices = db
    .prepare(
      `SELECT id, payments FROM sales WHERE tenant_id = ? AND sale_status = 'completed' AND invoice_number IS NOT NULL
         AND payment_status != 'cancelled' AND amount_paid_cents > 0 AND updated_at >= ?`
    )
    .all(tenantId, from) as Array<{ id: string; payments: string | null }>;
  for (const invoice of invoices) {
    if (voided.has(invoice.id)) continue;
    let counted = false;
    for (const p of payments(invoice.payments)) {
      // Withholding VAT is never money in the till (shared/lib/withholding-vat.ts).
      if (p.paymentMethodId === WITHHOLDING_VAT_METHOD_ID) continue;
      if (!p.receivedAt || p.receivedAt < from || p.receivedAt > to || p.receivedBy !== employeeId) continue;
      credit(p.paymentMethodId, p.paymentMethodName, p.amountCents ?? 0);
      if (!counted) salesCount += 1;
      counted = true;
    }
  }

  const refunds = db
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(sr.refund_cents, (SELECT SUM(sri.line_total_cents) FROM sale_return_items sri WHERE sri.sale_return_id = sr.id), 0)), 0) AS cents
       FROM sale_returns sr JOIN sales s ON s.id = sr.sale_id
       WHERE sr.tenant_id = ? AND sr.status = 'approved' AND sr.approved_at >= ? AND sr.approved_at <= ? AND s.employee_id = ?`
    )
    .get(tenantId, from, to, employeeId) as { cents: number };
  const issued = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(grand_total_cents), 0) AS cents FROM sales
       WHERE tenant_id = ? AND employee_id = ? AND invoice_number IS NOT NULL AND sale_status = 'completed'
         AND payment_status != 'cancelled' AND is_balance_forward = 0 AND created_at >= ? AND created_at <= ?`
    )
    .get(tenantId, employeeId, from, to) as { n: number; cents: number };
  const expenses = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS cents FROM expenses
       WHERE tenant_id = ? AND created_by = ? AND status = 'active' AND created_at >= ? AND created_at <= ?`
    )
    .get(tenantId, employeeId, from, to) as { n: number; cents: number };

  const byMethod = [...lines.values()].sort((a, b) => Number(b.isCash) - Number(a.isCash) || b.amountCents - a.amountCents);
  return {
    salesCount,
    voidedCount,
    totalCollectedCents: byMethod.reduce((sum, l) => sum + l.amountCents, 0),
    byMethod,
    refundsCents: refunds.cents,
    invoicesCount: issued.n,
    invoicesValueCents: issued.cents,
    expensesCount: expenses.n,
    expensesCents: expenses.cents
  };
}
