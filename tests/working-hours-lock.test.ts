import { test } from "node:test";
import assert from "node:assert/strict";
import { combinedStorefrontLockStatus, type WorkingHoursConfig } from "../src/shared/lib/working-hours-lock.ts";

// Every day 08:00-18:00 Nairobi (UTC+3).
const days = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((day) => [String(day), { isOpen: true, openTime: "08:00", closeTime: "18:00" }]));
const storefront = (overrides: Partial<WorkingHoursConfig> = {}): WorkingHoursConfig =>
  ({ lockEnabled: true, lockMode: "auto", manuallyLocked: false, timezoneOffsetMinutes: -180, schedule: days, ...overrides }) as WorkingHoursConfig;
const noon = new Date("2026-12-03T09:00:00Z"); // 12:00 Nairobi
const night = new Date("2026-12-03T19:00:00Z"); // 22:00 Nairobi

test("the Main Store follows the storefronts' hours", () => {
  assert.deepEqual(combinedStorefrontLockStatus([storefront()], noon), { locked: false });
  assert.deepEqual(combinedStorefrontLockStatus([storefront()], night), { locked: true, reason: "outside_hours" });
});

test("locked only when every storefront is locked", () => {
  assert.deepEqual(combinedStorefrontLockStatus([storefront(), storefront({ lockEnabled: false })], night), { locked: false });
  assert.deepEqual(combinedStorefrontLockStatus([storefront({ lockMode: "manual", manuallyLocked: true })], noon), { locked: true, reason: "manual" });
});

test("never locked when no storefront has working hours", () => {
  assert.deepEqual(combinedStorefrontLockStatus([], night), { locked: false });
});
