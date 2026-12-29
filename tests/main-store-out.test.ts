import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { getDatabase, resetTestDatabase } from "./stubs/connection.ts";
import { setTestSession } from "./stubs/auth-service.ts";
import { migrateDatabase } from "../src/main/database/migrate.ts";
import { recordStockTransfer } from "../src/main/services/inventory-service.ts";
import { distributeFromMainStore } from "../src/main/services/main-store-service.ts";

// Custom profile feature "mainStoreOutViaRequests": the Main Store sends stock to a storefront only
// through a stock request or Goods Received; every other transfer still works.

function insert(table: string, values: Record<string, string | number | null>): void {
  const db = getDatabase();
  const row = { ...values };
  const cols = db.prepare("PRAGMA table_info(" + table + ")").all() as { name: string; notnull: number; dflt_value: unknown; type: string }[];
  for (const c of cols) if (!(c.name in row) && c.notnull && c.dflt_value === null) row[c.name] = /INT|REAL/i.test(c.type) ? 0 : `${table}-${c.name}-${values.id}`;
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...Object.values(row));
}

function setProfiles(codes: string[]): void {
  getDatabase().prepare("UPDATE tenant SET custom_profiles = ?").run(JSON.stringify(codes));
}

const transfer = (fromLocationId: string, toLocationId: string) => recordStockTransfer({ productId: "p1", fromLocationId, toLocationId, quantity: 1, notes: null });

beforeEach(() => {
  resetTestDatabase();
  assert.deepEqual(migrateDatabase(), []);
  insert("tenant", { id: "t1", business_name: "Test", client_id: "client", custom_profiles: '["main-store-requests-001"]' });
  insert("locations", { id: "main", tenant_id: "t1", location_name: "Main Store", location_code: "MAIN", location_type: "distribution_center" });
  insert("locations", { id: "shopA", tenant_id: "t1", location_name: "Shop A", location_code: "A", location_type: "retail_store" });
  insert("locations", { id: "shopB", tenant_id: "t1", location_name: "Shop B", location_code: "B", location_type: "retail_store" });
  insert("products", { id: "p1", tenant_id: "t1", name: "Kettle", sku: "PROD-1", track_stock: 1 });
  for (const location of ["main", "shopA", "shopB"]) insert("inventory", { id: `inv-${location}`, tenant_id: "t1", product_id: "p1", location_id: location, quantity: 10 });
  setTestSession({ employeeId: "e1", branchId: null, permissions: { stock_transfers: ["create"] } });
});

test("no transfer or Distribute out of the Main Store; other transfers and returns still work", () => {
  assert.throws(() => transfer("main", "shopA"), /stock request or Goods Received/);
  assert.throws(() => distributeFromMainStore({ productId: "p1", storefrontId: "shopA", quantity: 1, notes: null }), /stock request or Goods Received/);
  assert.ok(transfer("shopA", "shopB").transferIn, "storefront to storefront");
  assert.ok(transfer("shopA", "main").transferIn, "back to the Main Store");
});

test("without the profile a transfer out of the Main Store works as before", () => {
  setProfiles([]);
  assert.ok(transfer("main", "shopA").transferIn);
});
