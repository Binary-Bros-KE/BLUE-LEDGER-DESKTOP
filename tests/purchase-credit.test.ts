// Purchase credit notes through the real purchase service, on a database built by every real
// migration: unreceived units first, received ones out of stock, the supplier owed less, never a refund.
import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { getDatabase } from "../src/main/database/connection.ts";
import { migrateDatabase } from "../src/main/database/migrate.ts";
import { setTestSession } from "../src/main/services/auth-service.ts";
import { createPurchase, creditPurchaseLine, receivePurchaseGoods, recordPurchasePayment } from "../src/main/services/purchase-service.ts";
import { planPurchaseLineCredit } from "../src/shared/lib/purchase-credit.ts";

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

const stock = (productId: string) =>
  (getDatabase().prepare("SELECT quantity FROM inventory WHERE product_id = ? AND location_id = 'loc-a'").get(productId) as { quantity: number } | undefined)?.quantity ?? 0;
const owed = () => (getDatabase().prepare("SELECT balance_cents FROM suppliers WHERE id = 'sup-1'").get() as { balance_cents: number }).balance_cents;

/** Two lines: 10 x prod-1 at 100.00 and 4 x prod-2 at 50.00, shipping fee 30.00. */
function order() {
  return createPurchase({
    supplierId: "sup-1",
    locationId: "loc-a",
    shippingCostCents: 3_000,
    items: [
      { productId: "prod-1", orderedQuantity: 10, unitCostCents: 10_000, discountAmountCents: 0, taxType: "exempted" },
      { productId: "prod-2", orderedQuantity: 4, unitCostCents: 5_000, discountAmountCents: 0, taxType: "exempted" }
    ],
    intent: "ordered"
  });
}
const line = (purchase: ReturnType<typeof order>, productId: string) => purchase.items.find((item) => item.productId === productId)!;

before(() => {
  assert.deepEqual(migrateDatabase(), [], "every migration applies cleanly");
  insertRow("tenant", { id: "tenant-1", business_name: "Test Shop", client_id: "client-1" });
  insertRow("locations", { id: "loc-a", tenant_id: "tenant-1", location_name: "Branch A", location_code: "A", phone: "0700000000" });
  insertRow("employees", { id: "emp-1", tenant_id: "tenant-1", first_name: "Ann", last_name: "Buyer" });
  insertRow("products", { id: "prod-1", tenant_id: "tenant-1", name: "Fridge", sku: "F-1", selling_price_cents: 20_000, track_stock: 1, status: "active" });
  insertRow("products", { id: "prod-2", tenant_id: "tenant-1", name: "Kettle", sku: "K-1", selling_price_cents: 9_000, track_stock: 1, status: "active" });
  insertRow("suppliers", { id: "sup-1", tenant_id: "tenant-1", supplier_code: "SUP-1", business_name: "Wholesaler", phone_1: "0711111111", supplier_type: "local", status: "active" });
  insertRow("payment_methods", { id: "pm-cash", tenant_id: "tenant-1", name: "Cash", is_active: 1, requires_reference: 0, sort_order: 0 });
});

beforeEach(() => {
  setTestSession({ employeeId: "emp-1", branchId: null, permissions: { purchases: ["view", "create", "edit"] } });
});

test("the plan takes unreceived units first and keeps the unit value", () => {
  const plan = planPurchaseLineCredit({ orderedQuantity: 10, receivedQuantity: 6, unitCostCents: 100, discountAmountCents: 50, taxAmountCents: 0, lineTotalCents: 950 }, 6);
  assert.equal(plan.unreceivedQuantity, 4);
  assert.equal(plan.receivedQuantity, 2);
  assert.equal(plan.receivedValueCents, 190);
  assert.deepEqual(plan.line, { orderedQuantity: 4, receivedQuantity: 4, unitCostCents: 100, discountAmountCents: 20, taxAmountCents: 0, lineTotalCents: 380 });
});

test("crediting units not received yet changes neither stock nor what's owed", () => {
  const purchase = order();
  const stockBefore = stock("prod-2");
  const owedBefore = owed();
  const after = creditPurchaseLine(purchase.id, { purchaseItemId: line(purchase, "prod-2").id, quantity: 4, reason: "Not ordered" });
  assert.equal(after.items.length, 1, "the whole line is gone");
  assert.equal(after.grandTotalCents, purchase.grandTotalCents - 20_000);
  assert.equal(stock("prod-2"), stockBefore);
  assert.equal(owed(), owedBefore);
  assert.equal(after.creditNotes.length, 1);
  assert.equal(after.creditNotes[0]!.number, `${purchase.purchaseNumber}-CN1`);
});

test("crediting received units takes them out of stock and lowers what's owed", () => {
  const purchase = order();
  receivePurchaseGoods(purchase.id, { items: [{ purchaseItemId: line(purchase, "prod-1").id, receivingQuantity: 10 }, { purchaseItemId: line(purchase, "prod-2").id, receivingQuantity: 4 }] });
  const stockBefore = stock("prod-2");
  const owedBefore = owed();
  const after = creditPurchaseLine(purchase.id, { purchaseItemId: line(purchase, "prod-2").id, quantity: 3, reason: "Wrong model" });
  assert.equal(stock("prod-2"), stockBefore - 3);
  assert.equal(owed(), owedBefore - 15_000);
  assert.equal(after.receivedValueCents, 100_000 + 5_000);
  assert.equal(line(after, "prod-2").orderedQuantity, 1);
  assert.equal(after.status, "received");
});

test("refused when the stock was already sold", () => {
  const purchase = order();
  receivePurchaseGoods(purchase.id, { items: [{ purchaseItemId: line(purchase, "prod-1").id, receivingQuantity: 10 }] });
  getDatabase().prepare("UPDATE inventory SET quantity = 2 WHERE product_id = 'prod-1' AND location_id = 'loc-a'").run();
  const owedBefore = owed();
  assert.throws(() => creditPurchaseLine(purchase.id, { purchaseItemId: line(purchase, "prod-1").id, quantity: 9, reason: "x" }), /Only 2 of "Fridge"/);
  assert.equal(owed(), owedBefore, "nothing changed");
});

test("allowed while the payments still fit, refused when it would need a refund", () => {
  getDatabase().prepare("UPDATE inventory SET quantity = 100 WHERE location_id = 'loc-a'").run();
  const purchase = order();
  receivePurchaseGoods(purchase.id, { items: [{ purchaseItemId: line(purchase, "prod-1").id, receivingQuantity: 10 }] });
  recordPurchasePayment(purchase.id, { paymentMethodId: "pm-cash", amountCents: 80_000, reference: null, notes: null });
  // Owed 100,000 + 3,000 fee, paid 80,000: crediting 2 fridges (20,000) leaves 83,000 owed: fine.
  creditPurchaseLine(purchase.id, { purchaseItemId: line(purchase, "prod-1").id, quantity: 2, reason: "Damaged" });
  // Another 1 would leave 73,000 owed against 80,000 paid: a refund.
  assert.throws(() => creditPurchaseLine(purchase.id, { purchaseItemId: line(purchase, "prod-1").id, quantity: 1, reason: "Damaged" }), /already been paid/);
});

test("crediting everything received drops the shipping fee too, and a purchase with nothing left is cancelled", () => {
  getDatabase().prepare("UPDATE inventory SET quantity = 100 WHERE location_id = 'loc-a'").run();
  const purchase = order();
  receivePurchaseGoods(purchase.id, { items: [{ purchaseItemId: line(purchase, "prod-2").id, receivingQuantity: 4 }] });
  const owedBefore = owed();
  creditPurchaseLine(purchase.id, { purchaseItemId: line(purchase, "prod-1").id, quantity: 10, reason: "x" });
  const after = creditPurchaseLine(purchase.id, { purchaseItemId: line(purchase, "prod-2").id, quantity: 4, reason: "x" });
  assert.equal(owed(), owedBefore - 20_000 - 3_000);
  assert.equal(after.receivedValueCents, 0);
  assert.equal(after.status, "cancelled");
  assert.equal(after.items.length, 0);
});

test("a role that can only view purchases can't make a credit note; drafts are edited instead", () => {
  const purchase = order();
  setTestSession({ employeeId: "emp-1", branchId: null, permissions: { purchases: ["view"] } });
  assert.throws(() => creditPurchaseLine(purchase.id, { purchaseItemId: line(purchase, "prod-1").id, quantity: 1, reason: "x" }), /permission/);
  setTestSession({ employeeId: "emp-1", branchId: null, permissions: { purchases: ["view", "create", "edit"] } });
  const draft = createPurchase({ supplierId: "sup-1", locationId: "loc-a", items: [{ productId: "prod-1", orderedQuantity: 1, unitCostCents: 100, discountAmountCents: 0, taxType: "exempted" }], intent: "draft" });
  assert.throws(() => creditPurchaseLine(draft.id, { purchaseItemId: draft.items[0]!.id, quantity: 1, reason: "x" }), /draft/);
});
