import { test } from "node:test";
import assert from "node:assert/strict";
import { computeBalanceReminder, paymentDueReminderDetail, paymentDueReminderText } from "../src/shared/lib/balance-reminder.ts";

const now = new Date("2026-11-26T10:00:00");
const due = "2026-12-01T00:00:00";
const base = { nextDueDate: due, walletBalanceCents: 50_000, pricePerPeriodCents: 150_000, licenseStatus: "active" as const };

test("a short balance is mentioned within a week of the due date", () => {
  assert.deepEqual(computeBalanceReminder(base, now), {
    dueDate: due,
    daysUntilDue: 5,
    balanceCents: 50_000,
    priceCents: 150_000,
    shortByCents: 100_000
  });
});

test("nothing when the balance covers it, or more than a week out", () => {
  assert.equal(computeBalanceReminder({ ...base, walletBalanceCents: 150_000 }, now), null);
  assert.equal(computeBalanceReminder(base, new Date("2026-11-20T10:00:00")), null);
});

test("a business with no balance is reminded of the whole payment", () => {
  const reminder = computeBalanceReminder({ ...base, walletBalanceCents: 0 }, now);
  assert.equal(reminder?.shortByCents, 150_000);
  assert.equal(computeBalanceReminder({ ...base, walletBalanceCents: null }, now)?.balanceCents, 0);
  assert.equal(
    paymentDueReminderDetail(reminder!, (cents) => `KES ${cents / 100}`),
    "Your Blue Ledger payment of KES 1500 is due in 5 days. Please pay to avoid any inconvenience."
  );
});

test("what staff see never carries an amount", () => {
  const reminder = computeBalanceReminder(base, now)!;
  assert.equal(paymentDueReminderText(reminder, false), "Your yearly maintenance fee is due in 5 days. Please pay to avoid any inconvenience.");
  assert.equal(paymentDueReminderText(reminder, true), "Your monthly subscription is due in 5 days. Please pay to avoid any inconvenience.");
});

test("nothing during a trial, once overdue, or without a recurring price", () => {
  assert.equal(computeBalanceReminder({ ...base, licenseStatus: "trial" }, now), null);
  assert.equal(computeBalanceReminder(base, new Date("2026-12-02T10:00:00")), null);
  assert.equal(computeBalanceReminder({ ...base, pricePerPeriodCents: null }, now), null);
});
