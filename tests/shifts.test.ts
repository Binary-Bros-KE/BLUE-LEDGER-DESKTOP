import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { getDatabase, resetTestDatabase } from "./stubs/connection.ts";
import { setTestSession } from "./stubs/auth-service.ts";
import { migrateDatabase } from "../src/main/database/migrate.ts";
import { endShift, getMyShiftState, getMyShiftSummary, startShift } from "../src/main/services/shift-service.ts";

// Shifts on a PC that can't reach the cloud (tests are never activated): everything is decided from
// this PC's own records, and every shift waits to be reported.

function insert(table: string, values: Record<string, string | number | null>): void {
  const db = getDatabase();
  const row = { ...values };
  const cols = db.prepare("PRAGMA table_info(" + table + ")").all() as { name: string; notnull: number; dflt_value: unknown; type: string }[];
  for (const c of cols) if (!(c.name in row) && c.notnull && c.dflt_value === null) row[c.name] = /INT|REAL/i.test(c.type) ? 0 : `${table}-${c.name}-${values.id}`;
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...Object.values(row));
}

function localDay(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

const cashier = { employeeId: "e1", branchId: null, permissions: {} };

beforeEach(() => {
  resetTestDatabase();
  assert.deepEqual(migrateDatabase(), []);
  insert("tenant", { id: "t1", business_name: "Test", client_id: "client", custom_profiles: '["shifts-001"]' });
  insert("locations", { id: "loc1", tenant_id: "t1", location_name: "Shop", location_code: "SHOP" });
  insert("employees", { id: "e1", tenant_id: "t1", employee_code: "E1", first_name: "Noah", last_name: "O" });
  insert("employees", { id: "e2", tenant_id: "t1", employee_code: "E2", first_name: "Jane", last_name: "W" });
  insert("payment_methods", { id: "cash", tenant_id: "t1", name: "Cash", code: "CASH" });
  insert("payment_methods", { id: "mpesa", tenant_id: "t1", name: "M-Pesa", code: "MPESA" });
  setTestSession(cashier);
});

test("nothing opens until the shift starts; one start a day; the end has a summary", async () => {
  let state = await getMyShiftState();
  assert.equal(state.required, true);
  assert.equal(state.offline, true);
  assert.equal(state.current, null);

  state = await startShift();
  const shift = state.current!;
  assert.ok(shift && !shift.endedAt && shift.pendingUpload);
  assert.equal(shift.shiftDate, localDay(new Date()));
  assert.equal((await startShift()).current!.id, shift.id, "a second start is the same shift");

  const soldAt = new Date(Date.now() + 1000).toISOString();
  insert("sales", {
    id: "s1",
    tenant_id: "t1",
    location_id: "loc1",
    employee_id: "e1",
    sale_status: "completed",
    grand_total_cents: 30000,
    completed_at: soldAt,
    created_at: soldAt,
    updated_at: soldAt,
    payments: JSON.stringify([
      { paymentMethodId: "cash", amountCents: 10000 },
      { paymentMethodId: "mpesa", amountCents: 20000 }
    ])
  });
  insert("sales", {
    id: "s2",
    tenant_id: "t1",
    location_id: "loc1",
    employee_id: "e2",
    sale_status: "completed",
    grand_total_cents: 5000,
    payment_method_id: "cash",
    completed_at: soldAt,
    created_at: soldAt,
    updated_at: soldAt
  });
  await new Promise((resolve) => setTimeout(resolve, 1100));

  const preview = getMyShiftSummary(shift.id);
  assert.equal(preview.summary.salesCount, 1, "only this employee's sales");
  const ended = await endShift({ shiftId: shift.id });
  assert.ok(ended.shift.endedAt);
  assert.equal(ended.summary.totalCollectedCents, 30000);
  assert.deepEqual(
    ended.summary.byMethod.map((m) => [m.name, m.amountCents]),
    [["Cash", 10000], ["M-Pesa", 20000]]
  );
  await assert.rejects(startShift(), /already ended today's shift/);
  await assert.rejects(endShift({ shiftId: shift.id }), /already ended/);
  const row = getDatabase().prepare("SELECT reported FROM employee_shifts WHERE id = ?").get(shift.id) as { reported: number };
  assert.equal(row.reported, 0, "still waiting to be reported");
});

test("yesterday's open shift must be ended first, with the time they left", async () => {
  const yesterday = new Date(Date.now() - 86_400_000);
  yesterday.setHours(8, 0, 0, 0);
  insert("employee_shifts", {
    id: "old",
    tenant_id: "t1",
    employee_id: "e1",
    shift_date: localDay(yesterday),
    started_at: yesterday.toISOString(),
    reported: 1,
    created_at: yesterday.toISOString(),
    updated_at: yesterday.toISOString()
  });
  const state = await getMyShiftState();
  assert.equal(state.unclosed?.id, "old");
  await assert.rejects(startShift(), /End your shift of/);
  await assert.rejects(endShift({ shiftId: "old" }), /what time you finished/);
  await assert.rejects(endShift({ shiftId: "old", finishedAt: new Date().toISOString() }), /Pick a time/);

  const left = new Date(yesterday);
  left.setHours(17, 30, 0, 0);
  const ended = await endShift({ shiftId: "old", finishedAt: left.toISOString() });
  assert.equal(ended.shift.endedAt, left.toISOString());
  assert.ok(ended.shift.closedLateAt);
  assert.equal(ended.shift.minutes, 9 * 60 + 30);
  assert.equal(ended.state.unclosed, null);
  assert.ok((await startShift()).current);
});

test("a Super Admin is never asked, and a business without the profile has no shifts", async () => {
  setTestSession({ ...cashier, isSuperAdmin: true });
  assert.equal((await getMyShiftState()).required, false);
  await assert.rejects(startShift(), /Super Admin doesn't need/);

  setTestSession(cashier);
  getDatabase().prepare("UPDATE tenant SET custom_profiles = '[]'").run();
  const state = await getMyShiftState();
  assert.equal(state.enabled, false);
  assert.equal(state.required, false);
});
