import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentDateRange, localDateKey, matchesPaymentDate, recordedPaymentTimes } from "../src/shared/lib/payment-date-filter.ts";

process.env.TZ = "Africa/Nairobi";

test("25 November means that local calendar day, including payments from the previous UTC evening", () => {
  const range = paymentDateRange({ mode: "custom", date: "2026-11-25" });
  assert.deepEqual(range, { paymentFrom: "2026-11-24T21:00:00.000Z", paymentTo: "2026-11-25T21:00:00.000Z" });
  assert(matchesPaymentDate(["2026-11-24T21:00:00.000Z"], range));
  assert(matchesPaymentDate(["2026-11-25T20:59:59.999Z"], range));
  assert(!matchesPaymentDate(["2026-11-24T20:59:59.999Z"], range));
  assert(!matchesPaymentDate(["2026-11-25T21:00:00.000Z"], range));
});

test("Today uses the local date and clearing the filter includes invoices without payments", () => {
  const now = new Date("2026-12-01T22:00:00Z");
  assert.equal(localDateKey(now), "2026-12-02");
  assert.deepEqual(paymentDateRange({ mode: "today", date: "2020-01-01" }, now), { paymentFrom: "2026-12-01T21:00:00.000Z", paymentTo: "2026-12-02T21:00:00.000Z" });
  assert(matchesPaymentDate([], paymentDateRange({ mode: "all", date: "2026-12-02" })));
});

test("any matching payment counts, regardless of invoice age or later payments", () => {
  const times = recordedPaymentTimes(JSON.stringify([{ amountCents: 100, receivedAt: "2026-11-25T10:00:00Z" }, { amountCents: 200, receivedAt: "2026-12-02T10:00:00Z" }]));
  const range = paymentDateRange({ mode: "custom", date: "2026-11-25" });
  assert(matchesPaymentDate(times, range));
  assert.deepEqual([{ id: "old-invoice", times }].filter((invoice) => matchesPaymentDate(invoice.times, range)).map((i) => i.id), ["old-invoice"]);
});

test("refunds, zero values and malformed history do not become payment receipts", () => {
  assert.deepEqual(recordedPaymentTimes("invalid"), []);
  assert.deepEqual(recordedPaymentTimes([{ amountCents: -1, receivedAt: "2026-11-25" }, { amountCents: 0, receivedAt: "2026-11-25" }, { amountCents: 100, receivedAt: "invalid" }]), []);
  assert(!matchesPaymentDate(undefined, paymentDateRange({ mode: "custom", date: "2026-11-25" })));
  assert.equal(paymentDateRange({ mode: "custom", date: "2026-02-31" }), undefined);
});
