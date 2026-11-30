import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { getDatabase, resetTestDatabase } from "./stubs/connection.ts";
import { migrateDatabase } from "../src/main/database/migrate.ts";
import { setTestSession } from "./stubs/auth-service.ts";
import { createProduct, updateProduct } from "../src/main/services/product-service.ts";

function insert(table: string, values: Record<string, string | number | null>): void {
  const db = getDatabase();
  const columns = db.prepare("PRAGMA table_info(" + table + ")").all() as Array<{ name: string; notnull: number; dflt_value: unknown; type: string }>;
  const row = { ...values };
  for (const col of columns)
    if (!(col.name in row) && col.notnull && col.dflt_value === null)
      row[col.name] = /INT|REAL/i.test(col.type) ? 0 : table + "-" + col.name + "-" + values.id;
  const names = Object.keys(row);
  db.prepare("INSERT INTO " + table + " (" + names.join(",") + ") VALUES (" + names.map(() => "?").join(",") + ")").run(...Object.values(row));
}

beforeEach(() => {
  resetTestDatabase();
  assert.deepEqual(migrateDatabase(), []);
  insert("tenant", { id: "tenant", business_name: "Test", client_id: "client" });
  setTestSession({ employeeId: null, branchId: null, permissions: { products: ["view", "create", "edit"] } });
});

const fields = (name: string, sku: string) => ({
  name,
  sku,
  sellingPriceCents: 1000,
  buyingPriceCents: 500,
  wholesaleMinQuantity: 0,
  taxRate: 16,
  reorderLevel: 0,
  trackStock: true,
  allowNegativeStock: false
});

test("a typed SKU is ignored: every new product gets the next automatic one", () => {
  const first = createProduct(fields("Milk", "MY-OWN-CODE"));
  const second = createProduct(fields("Bread", "MY-OWN-CODE"));
  assert.match(first.sku, /^PROD-D\w+-\d{6}$/);
  assert.match(second.sku, /^PROD-D\w+-\d{6}$/);
  assert.notEqual(first.sku, second.sku);
});

test("editing a product never changes its SKU", () => {
  const product = createProduct(fields("Milk", ""));
  const updated = updateProduct(product.id, fields("Milk 500ml", "SOMETHING-ELSE"));
  assert.equal(updated.sku, product.sku);
  assert.equal(updated.name, "Milk 500ml");
});
