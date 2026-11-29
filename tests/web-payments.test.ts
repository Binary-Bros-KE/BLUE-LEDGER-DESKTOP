import { test } from "node:test";
import assert from "node:assert/strict";
import { readWebPaymentOptions, webMarkUp } from "../src/shared/types/online-store.ts";

test("website markup: a cheap item never rounds down to free (same as SERVER lib/web-pricing.ts)", () => {
  const rule = { markupPercent: 20, roundTo: 50 };
  assert.equal(webMarkUp(800, rule), 1000); // KES 8 -> 9.60 -> KES 10, not 0
  assert.equal(webMarkUp(2100, rule), 5000);
  assert.equal(webMarkUp(100000, rule), 120000);
  assert.equal(webMarkUp(0, rule), 0);
});

test("website payment options: pay later on unless switched off, M-Pesa only when switched on", () => {
  assert.deepEqual(readWebPaymentOptions({}), { mpesaOnline: false, payOnDelivery: true, pesapal: false });
  assert.deepEqual(readWebPaymentOptions(null), { mpesaOnline: false, payOnDelivery: true, pesapal: false });
  assert.deepEqual(readWebPaymentOptions({ mpesaOnline: true, payOnDelivery: false }), { mpesaOnline: true, payOnDelivery: false, pesapal: false });
});
