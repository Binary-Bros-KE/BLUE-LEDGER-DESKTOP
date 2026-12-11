// Prices keep up to 4 decimals (KES 0.2213 a gram); totals, payments and fees stay whole cents.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCents, fromCents, toCents, toPriceCents } from "../src/renderer/shared/lib/money.ts";
import { formatReceiptCents } from "../src/shared/lib/receipt.ts";
import { displayLine, displayPriceCents } from "../src/shared/lib/product-units.ts";

test("a typed price keeps 4 decimals, a typed amount stays whole cents", () => {
  assert.equal(toPriceCents("0.2213"), 22.13);
  assert.equal(toPriceCents("0.105"), 10.5);
  assert.equal(toPriceCents("128.13"), 12_813);
  assert.equal(toPriceCents("0.22134"), 22.13, "a 5th decimal rounds");
  assert.equal(toCents("0.2213"), 22);
});

test("a price goes back into its field as typed", () => {
  assert.equal(fromCents(22.13), "0.2213");
  assert.equal(fromCents(10.5), "0.105");
  assert.equal(fromCents(25_050), "250.50");
  assert.equal(fromCents(100), "1.00");
  assert.equal(toPriceCents(fromCents(22.13)), 22.13);
});

test("shown with its extra decimals only when it has them", () => {
  const plain = (text: string) => text.replace(/,/g, "");
  assert.equal(plain(formatCents(22.13)), "0.2213");
  assert.equal(plain(formatCents(25_050)), "250.50");
  assert.equal(plain(formatReceiptCents(10.5)), "0.105");
  assert.equal(plain(formatReceiptCents(123_456)), "1234.56");
});

test("a price shown per kg keeps its precision", () => {
  const config = { units: [{ code: "kg", factor: 1000, priceCents: null }], priceUnit: "kg", defaultSaleUnit: "kg" };
  assert.equal(displayPriceCents(22.1345, config as never), 22_134.5);
  assert.equal(displayLine({ quantity: 1500, unitPriceCents: 10.5, unitCode: "kg", unitFactor: 1000 }).unitPriceCents, 10_500);
  assert.equal(displayPriceCents(22.13, null), 22.13);
});
