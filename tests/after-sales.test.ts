import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { getDatabase, resetTestDatabase } from "./stubs/connection.ts";
import { setTestSession } from "./stubs/auth-service.ts";
import { migrateDatabase } from "../src/main/database/migrate.ts";
import {
  saveAfterSales,
  listAfterSales,
  advanceAfterSales
} from "../src/main/services/after-sales-service.ts";
import { afterSalesInputSchema } from "../src/shared/schemas/after-sales.ts";
function insert(table: string, values: Record<string, string | number | null>) {
  const db = getDatabase();
  const row = { ...values };
  const cols = db.prepare("PRAGMA table_info(" + table + ")").all() as {
    name: string;
    notnull: number;
    dflt_value: unknown;
    type: string;
  }[];
  for (const c of cols)
    if (!(c.name in row) && c.notnull && c.dflt_value === null)
      row[c.name] = /INT|REAL/i.test(c.type) ? 0 : table + "-" + c.name + "-" + values.id;
  const keys = Object.keys(row);
  db.prepare(
    "INSERT INTO " +
      table +
      " (" +
      keys.join(",") +
      ") VALUES (" +
      keys.map(() => "?").join(",") +
      ")"
  ).run(...Object.values(row));
}
const content = {
  dateReceived: "2026-11-20",
  customerId: "c1",
  purchaseReceiptDate: "2026-01-01",
  warrantyStatus: "valid",
  productId: "p1",
  productIssue: "Does not switch on",
  howToRepair: "",
  costCoveredBy: "company",
  dateRepaired: null,
  returnToCustomerDate: null,
  remarks: "Handle with care"
};
const create = () => saveAfterSales({ id: "after_sales_case1", input: content }, true);
beforeEach(() => {
  resetTestDatabase();
  assert.deepEqual(migrateDatabase(), []);
  insert("tenant", { id: "t1", business_name: "Test", client_id: "client" });
  insert("customers", {
    id: "c1",
    tenant_id: "t1",
    name: "Customer One",
    phone: "0712345678"
  });
  insert("products", {
    id: "p1",
    tenant_id: "t1",
    name: "Television",
    sku: "TV1",
    status: "active"
  });
  insert("employees", {
    id: "emp",
    tenant_id: "t1",
    employee_code: "E1",
    first_name: "Test",
    last_name: "Employee",
    status: "active",
    after_sales_crud: 1
  });
  setTestSession({
    employeeId: "emp",
    branchId: null,
    permissions: { after_sales: ["view", "create", "edit"] }
  });
});
test("offline create persists linked details and queues a sync upsert without financial or stock changes", () => {
  const c = create();
  assert.equal(c.customerName, "Customer One");
  assert.equal(c.productName, "Television");
  assert.equal(c.status, "received");
  assert.equal(c.history.length, 1);
  assert.equal(listAfterSales().length, 1);
  assert.equal(c.syncStatus, "pending");
  const outbox = getDatabase()
    .prepare("SELECT entity_id FROM sync_outbox WHERE entity='after_sales'")
    .all();
  assert.equal(outbox.length, 1);
  for (const table of ["stock_movements", "sales", "inventory"])
    assert.equal(
      (
        getDatabase()
          .prepare("SELECT COUNT(*) AS n FROM " + table)
          .get() as { n: number }
      ).n,
      0
    );
  assert.equal(create().id, c.id);
  assert.equal(listAfterSales().length, 1);
});
test("repair lifecycle requires real repair/return details and preserves audit history", () => {
  let c = create();
  const advance = (status: string) => {
    c = advanceAfterSales({ id: c.id, expectedUpdatedAt: c.updatedAt, status });
  };
  assert.throws(() => advance("completed"), /next stage/);
  advance("repairing");
  assert.throws(() => advance("repaired"), /repair date/);
  c = saveAfterSales(
    {
      id: c.id,
      expectedUpdatedAt: c.updatedAt,
      input: {
        ...c,
        howToRepair: "Replaced power board",
        dateRepaired: "2026-11-21"
      }
    },
    false
  );
  advance("repaired");
  assert.throws(() => advance("returned"), /returned/);
  c = saveAfterSales(
    {
      id: c.id,
      expectedUpdatedAt: c.updatedAt,
      input: { ...c, returnToCustomerDate: "2026-11-22" }
    },
    false
  );
  advance("returned");
  advance("completed");
  assert.deepEqual(
    c.history.filter((e) => e.action !== "edited").map((e) => e.status),
    ["received", "repairing", "repaired", "returned", "completed"]
  );
  assert.throws(() => advance("received"), /next stage/);
});
test("stale edits and status changes cannot overwrite newer local work", () => {
  const original = create();
  const updated = saveAfterSales(
    {
      id: original.id,
      expectedUpdatedAt: original.updatedAt,
      input: { ...original, remarks: "Updated" }
    },
    false
  );
  assert.notEqual(updated.updatedAt, original.updatedAt);
  assert.throws(
    () =>
      saveAfterSales(
        {
          id: original.id,
          expectedUpdatedAt: original.updatedAt,
          input: original
        },
        false
      ),
    /changed/
  );
  assert.throws(
    () =>
      advanceAfterSales({
        id: original.id,
        expectedUpdatedAt: original.updatedAt,
        status: "repairing"
      }),
    /changed/
  );
  assert.equal(listAfterSales()[0]?.remarks, "Updated");
});
test("permission, tenant, and reference boundaries are enforced", () => {
  const c = create();
  getDatabase().prepare("UPDATE employees SET after_sales_crud=0 WHERE id='emp'").run();
  setTestSession({
    employeeId: "emp",
    branchId: null,
    permissions: { after_sales: ["view", "create", "edit"] }
  });
  assert.throws(create, /permission/);
  assert.throws(
    () =>
      advanceAfterSales({
        id: c.id,
        expectedUpdatedAt: c.updatedAt,
        status: "repairing"
      }),
    /permission/
  );
  setTestSession({
    employeeId: "emp",
    branchId: null,
    permissions: { after_sales: ["view", "create", "edit"] }
  });
  getDatabase().prepare("UPDATE employees SET after_sales_crud=1 WHERE id='emp'").run();
  assert.throws(
    () => saveAfterSales({ id: "missing-ref", input: { ...content, customerId: "missing" } }, true),
    /existing customer/
  );
  insert("tenant", { id: "t2", business_name: "Other", client_id: "other" });
  insert("customers", {
    id: "c2",
    tenant_id: "t2",
    name: "Other",
    phone: "0799999999"
  });
  assert.throws(
    () => saveAfterSales({ id: "foreign-ref", input: { ...content, customerId: "c2" } }, true),
    /existing customer/
  );
  assert.equal(listAfterSales().length, 1);
});
test("date validation rejects impossible and out-of-order dates", () => {
  for (const change of [
    { dateReceived: "2026-02-30" },
    { purchaseReceiptDate: "2027-01-01" },
    { dateRepaired: "2026-01-01" },
    { returnToCustomerDate: "2026-11-21" },
    { dateRepaired: "2026-11-22", returnToCustomerDate: "2026-11-21" }
  ])
    assert.equal(afterSalesInputSchema.safeParse({ ...content, ...change }).success, false);
});
test("sync bookkeeping does not enqueue another change", () => {
  const c = create();
  const db = getDatabase();
  const count = () =>
    (
      db.prepare("SELECT COUNT(*) n FROM sync_outbox WHERE entity='after_sales'").get() as {
        n: number;
      }
    ).n;
  assert.equal(count(), 1);
  db.prepare("UPDATE after_sales SET sync_status='synced',last_synced_at=? WHERE id=?").run(
    new Date().toISOString(),
    c.id
  );
  assert.equal(count(), 1);
});

test("real sync engine pulls phone-created repairs and pushes desktop edits with a baseline", async () => {
  const { build } = await import("esbuild");
  const { readFileSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const { createRequire } = await import("node:module");
  (globalThis as unknown as { afterSalesTestDb: unknown }).afterSalesTestDb = getDatabase();
  const source =
    readFileSync("src/main/services/sync-engine.ts", "utf8") +
    "\nexport {PAYLOAD_BUILDERS as testPayloads,applyPulledRow as testApply};";
  const bundle = await build({
    stdin: {
      contents: source,
      resolveDir: resolve("src/main/services"),
      loader: "ts"
    },
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    external: ["zod"],
    alias: { "@main": resolve("src/main"), "@shared": resolve("src/shared") },
    logLevel: "silent",
    plugins: [
      {
        name: "test-boundaries",
        setup(b) {
          b.onResolve({ filter: /^electron$/ }, () => ({
            path: "electron",
            namespace: "test"
          }));
          b.onResolve({ filter: /^@main\/database\/connection$/ }, () => ({
            path: "connection",
            namespace: "test"
          }));
          b.onResolve({ filter: /^@main\/services\/license-service$/ }, () => ({
            path: "license",
            namespace: "test"
          }));
          b.onLoad({ filter: /.*/, namespace: "test" }, (args) => ({
            contents:
              args.path === "electron"
                ? 'export default {app:{getVersion:()=>"test",getPath:()=>"test"}}'
                : args.path === "license"
                  ? 'export const API_BASE_URL="https://test.invalid";'
                  : 'export function getDatabase(){return globalThis.afterSalesTestDb} export function runInTransaction(fn){const db=getDatabase();db.exec("BEGIN IMMEDIATE");try{const result=fn();db.exec("COMMIT");return result}catch(e){db.exec("ROLLBACK");throw e}}',
            loader: "js"
          }));
        }
      }
    ]
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", bundle.outputFiles[0]!.text)(
    createRequire(import.meta.url),
    mod,
    mod.exports
  );
  const engine = mod.exports as {
    testPayloads: Record<string, (id: string) => Record<string, unknown>>;
    testApply: (entity: string, row: Record<string, unknown>, force?: boolean) => void;
  };
  const now = "2026-12-02T10:00:00.000Z";
  const phone = {
    ...content,
    id: "phone-case",
    serviceNumber: "AS-PHONE",
    customerName: "Customer One",
    customerPhone: "0712345678",
    productName: "Television",
    productSku: "TV1",
    status: "received",
    history: [
      {
        at: now,
        by: "emp",
        byName: "Phone user",
        status: "received",
        action: "created"
      }
    ],
    localCreatedAt: now,
    localUpdatedAt: now
  };
  engine.testApply("after_sales", phone);
  let c = listAfterSales().find((r) => r.id === "phone-case")!;
  assert.equal(c.syncStatus, "synced");
  assert.equal(c.history[0]?.byName, "Phone user");
  c = saveAfterSales(
    {
      id: c.id,
      expectedUpdatedAt: c.updatedAt,
      input: { ...c, remarks: "Edited offline on PC" }
    },
    false
  );
  const employeePayload = engine.testPayloads.employees!("emp");
  assert.equal(employeePayload.afterSalesCrud, true);
  engine.testApply(
    "employees",
    {
      ...employeePayload,
      afterSalesCrud: false,
      localUpdatedAt: "2099-01-01T00:00:00.000Z"
    },
    true
  );
  assert.equal(
    getDatabase().prepare("SELECT after_sales_crud AS allowed FROM employees WHERE id='emp'").get()
      .allowed,
    0
  );
  engine.testApply(
    "employees",
    {
      ...employeePayload,
      afterSalesCrud: true,
      localUpdatedAt: "2099-01-02T00:00:00.000Z"
    },
    true
  );
  assert.equal(engine.testPayloads.employees!("emp").afterSalesCrud, true);
  const outgoing = engine.testPayloads.after_sales!(c.id);
  assert.equal(outgoing.remarks, "Edited offline on PC");
  assert.equal(outgoing.baseUpdatedAt, now);
  // A newer remote row cannot silently destroy this pending local edit on the pull-before-push cycle.
  engine.testApply("after_sales", {
    ...phone,
    remarks: "Concurrent phone edit",
    localUpdatedAt: "2099-01-01T00:00:00.000Z"
  });
  assert.equal(listAfterSales().find((r) => r.id === c.id)?.remarks, "Edited offline on PC");
  // Choosing the remote copy explicitly is still supported by the existing Cloud Sync conflict UI.
  engine.testApply(
    "after_sales",
    {
      ...phone,
      remarks: "Concurrent phone edit",
      localUpdatedAt: "2099-01-01T00:00:00.000Z"
    },
    true
  );
  assert.equal(listAfterSales().find((r) => r.id === c.id)?.remarks, "Concurrent phone edit");
});

test("stage actions capture independent dates atomically without a separate edit", () => {
  let c = create();
  c = advanceAfterSales({
    id: c.id,
    expectedUpdatedAt: c.updatedAt,
    status: "repairing"
  });
  const count = c.history.length;
  assert.throws(() =>
    advanceAfterSales({
      id: c.id,
      expectedUpdatedAt: c.updatedAt,
      status: "repaired",
      dateRepaired: "2026-11-19",
      howToRepair: "Fixed board"
    })
  );
  let stored = listAfterSales()[0]!;
  assert.equal(stored.status, "repairing");
  assert.equal(stored.dateRepaired, null);
  assert.equal(stored.history.length, count);
  c = advanceAfterSales({
    id: c.id,
    expectedUpdatedAt: c.updatedAt,
    status: "repaired",
    dateRepaired: "2026-11-21",
    howToRepair: "Fixed board"
  });
  assert.equal(c.dateRepaired, "2026-11-21");
  assert.equal(c.howToRepair, "Fixed board");
  assert.equal(c.returnToCustomerDate, null);
  assert.throws(() =>
    advanceAfterSales({
      id: c.id,
      expectedUpdatedAt: c.updatedAt,
      status: "returned",
      returnToCustomerDate: "2026-11-20"
    })
  );
  assert.equal(listAfterSales()[0]!.status, "repaired");
  c = advanceAfterSales({
    id: c.id,
    expectedUpdatedAt: c.updatedAt,
    status: "returned",
    returnToCustomerDate: "2026-11-24"
  });
  assert.equal(c.dateRepaired, "2026-11-21");
  assert.equal(c.returnToCustomerDate, "2026-11-24");
  assert.deepEqual(
    c.history.map((e) => e.action),
    ["created", "status", "status", "status"]
  );
});

test("employee grants work without role permissions; viewers and Super Admins remain supported", () => {
  setTestSession({ employeeId: "emp", branchId: null, permissions: {} });
  const c = create();
  getDatabase().prepare("UPDATE employees SET after_sales_crud=0 WHERE id='emp'").run();
  assert.equal(listAfterSales().length, 1);
  assert.throws(
    () =>
      saveAfterSales(
        {
          id: c.id,
          expectedUpdatedAt: c.updatedAt,
          input: { ...content, remarks: "Denied" }
        },
        false
      ),
    /permission/
  );
  setTestSession({
    employeeId: "emp",
    branchId: null,
    permissions: {},
    isSuperAdmin: true
  });
  assert.equal(
    advanceAfterSales({
      id: c.id,
      expectedUpdatedAt: c.updatedAt,
      status: "repairing"
    }).status,
    "repairing"
  );
  setTestSession(null);
  assert.throws(listAfterSales, /signed in/);
});
