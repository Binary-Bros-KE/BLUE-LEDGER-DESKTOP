// Withholding VAT (shared/lib/withholding-vat.ts) through the real invoice service, on a database built
// by every real migration. An invoice of 116,000 (100,000 + 16,000 VAT) to a customer who withholds:
// they keep 2,000 for KRA and pay 114,000.
import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { getDatabase } from "../src/main/database/connection.ts";
import { migrateDatabase } from "../src/main/database/migrate.ts";
import { setTestSession } from "../src/main/services/auth-service.ts";
import { WITHHOLDING_VAT_METHOD_ID, withholdingVatCents } from "../src/shared/lib/withholding-vat.ts";

const ALL = ["view", "create", "edit", "delete", "approve", "export"];

function insertRow(table: string, values: Record<string, string | number | null>): void {
  const db = getDatabase();
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; notnull: number; dflt_value: unknown; type: string }>;
  const row: Record<string, string | number | null> = { ...values };
  for (const column of columns) {
    if (column.name in row || !column.notnull || column.dflt_value !== null) continue;
    row[column.name] = /INT|REAL/i.test(column.type) ? 0 : `${table}-${column.name}-${String(values.id ?? "")}`;
  }
  const names = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...Object.values(row));
}

type Entry = { paymentMethodId: string; amountCents: number; reference: string | null };
function sale(id: string): { balance_due_cents: number; payment_status: string; amount_paid_cents: number; payments: Entry[] } {
  const row = getDatabase().prepare("SELECT balance_due_cents, payment_status, amount_paid_cents, payments FROM sales WHERE id = ?").get(id) as {
    balance_due_cents: number;
    payment_status: string;
    amount_paid_cents: number;
    payments: string;
  };
  return { ...row, payments: JSON.parse(row.payments) as Entry[] };
}

let counter = 0;
function makeInvoice(customerId: string): string {
  counter += 1;
  const saleId = `sale-${counter}`;
  const now = new Date().toISOString();
  insertRow("sales", {
    id: saleId,
    tenant_id: "tenant-1",
    location_id: "loc-a",
    employee_id: "emp-1",
    customer_id: customerId,
    sale_status: "completed",
    invoice_number: `INV-${counter}`,
    transaction_type: "invoice",
    grand_total_cents: 11_600_000,
    subtotal_cents: 10_000_000,
    tax_amount_cents: 1_600_000,
    amount_paid_cents: 0,
    balance_due_cents: 11_600_000,
    payment_status: "unpaid",
    payments: "[]",
    due_date: null,
    completed_at: now,
    created_at: now,
    updated_at: now
  });
  return saleId;
}

before(() => {
  assert.deepEqual(migrateDatabase(), [], "every migration applies cleanly");
  insertRow("tenant", { id: "tenant-1", business_name: "Test Shop", client_id: "client-1" });
  insertRow("locations", { id: "loc-a", tenant_id: "tenant-1", location_name: "Branch A", phone: "0700000000" });
  insertRow("employees", { id: "emp-1", tenant_id: "tenant-1", first_name: "Jane", last_name: "Manager" });
  insertRow("customers", { id: "cust-agent", tenant_id: "tenant-1", name: "Ministry", phone: "0711000000", status: "active", withholds_vat: 1 });
  insertRow("customers", { id: "cust-plain", tenant_id: "tenant-1", name: "Mary", phone: "0722000000", status: "active" });
  insertRow("payment_methods", { id: "pm-cash", tenant_id: "tenant-1", name: "Cash", code: "CASH", requires_reference: 0, is_active: 1 });
});

beforeEach(() => {
  setTestSession({ employeeId: "emp-1", branchId: null, permissions: { sales: ALL, approvals: ["approve"] } });
});

test("2% of the value before VAT: 16,000 VAT at 16% keeps 2,000", () => {
  assert.equal(withholdingVatCents(1_600_000, 16, 11_600_000), 200_000);
  assert.equal(withholdingVatCents(0, 16, 11_600_000), 0, "an exempt invoice has nothing to withhold");
  assert.equal(withholdingVatCents(1_600_000, 16, 50_000), 50_000, "never more than what is still owed");
});

test("a withholding customer's payment of 114,000 settles the 116,000 invoice", async () => {
  const { invoiceSuggestedWithholding, recordInvoicePayment } = await import("../src/main/services/invoice-service.ts");
  const saleId = makeInvoice("cust-agent");
  assert.equal(invoiceSuggestedWithholding(saleId), 200_000);
  recordInvoicePayment(saleId, { paymentMethodId: "pm-cash", amountCents: 11_400_000, withheldVatCents: 200_000, withholdingCertificate: "KRA-1" });
  const after = sale(saleId);
  assert.equal(after.balance_due_cents, 0);
  assert.equal(after.payment_status, "paid");
  const withheld = after.payments.filter((p) => p.paymentMethodId === WITHHOLDING_VAT_METHOD_ID);
  assert.deepEqual(withheld.map((p) => [p.amountCents, p.reference]), [[200_000, "KRA-1"]]);
  assert.equal(invoiceSuggestedWithholding(saleId), 0, "taken once only");
});

test("Mark as Paid takes the 2% on its own; a certificate can be added later", async () => {
  const { markInvoicePaid, setWithholdingCertificate } = await import("../src/main/services/invoice-service.ts");
  const saleId = makeInvoice("cust-agent");
  markInvoicePaid(saleId, { paymentMethodId: "pm-cash" });
  const after = sale(saleId);
  assert.equal(after.balance_due_cents, 0);
  assert.deepEqual(after.payments.map((p) => [p.paymentMethodId, p.amountCents]), [[WITHHOLDING_VAT_METHOD_ID, 200_000], ["pm-cash", 11_400_000]]);
  setWithholdingCertificate(saleId, "KRA-2");
  assert.equal(sale(saleId).payments[0]?.reference, "KRA-2");
});

test("part payments: the 2% goes with the first one only; 0 means none", async () => {
  const { invoiceSuggestedWithholding, recordInvoicePayment } = await import("../src/main/services/invoice-service.ts");
  const saleId = makeInvoice("cust-agent");
  recordInvoicePayment(saleId, { paymentMethodId: "pm-cash", amountCents: 5_000_000 });
  assert.equal(sale(saleId).balance_due_cents, 6_400_000, "first payment + the 2% it carried");
  recordInvoicePayment(saleId, { paymentMethodId: "pm-cash", amountCents: 6_400_000 });
  assert.equal(sale(saleId).payment_status, "paid");

  const skipped = makeInvoice("cust-agent");
  recordInvoicePayment(skipped, { paymentMethodId: "pm-cash", amountCents: 1_000_000, withheldVatCents: 0 });
  assert.equal(sale(skipped).balance_due_cents, 10_600_000, "staff set it to 0: nothing withheld");
  assert.equal(invoiceSuggestedWithholding(skipped), 200_000, "still offered next time");
});

test("a customer who doesn't withhold: nothing changes, and it can't be forced", async () => {
  const { invoiceSuggestedWithholding, recordInvoicePayment } = await import("../src/main/services/invoice-service.ts");
  const saleId = makeInvoice("cust-plain");
  assert.equal(invoiceSuggestedWithholding(saleId), 0);
  assert.throws(() => recordInvoicePayment(saleId, { paymentMethodId: "pm-cash", amountCents: 1_000, withheldVatCents: 200_000 }), /isn't set to withhold/);
  recordInvoicePayment(saleId, { paymentMethodId: "pm-cash", amountCents: 11_600_000 });
  assert.equal(sale(saleId).payments.length, 1);
  assert.equal(sale(saleId).payment_status, "paid");
});
