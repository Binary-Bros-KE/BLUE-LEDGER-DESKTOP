import { test } from "node:test";
import assert from "node:assert/strict";
import { relabeler, relabelHtml, softwareRelabeler } from "../src/shared/lib/custom-profiles.ts";
import { SOFTWARE_PHRASES } from "../src/shared/lib/relabel-phrases.generated.ts";

const skylight = softwareRelabeler(["skylight-factory-001"], SOFTWARE_PHRASES);

test("renames the software's own wording", () => {
  assert.equal(skylight("Invoices"), "Customer Order Requests");
  assert.equal(skylight("INVOICE"), "CUSTOMER ORDER REQUEST");
  assert.equal(skylight("Main Store"), "Factory");
  assert.equal(skylight("  Invoices "), "  Customer Order Requests ", "keeps the spacing around it");
});

test("renames the software's pieces around a value, never the value", () => {
  assert.equal(skylight("Invoice INV-D2-000058"), "Customer Order Request INV-D2-000058");
  assert.equal(
    skylight('"Main Store Sugar" is not available at Main Store'),
    '"Main Store Sugar" is not available at Factory',
  );
});

test("never touches data", () => {
  for (const name of ["Main Store Ltd", "Invoice book", "Invoice Main Store Ltd", "Monthly invoice notes", "MAIN STORE HARDWARE"]) {
    assert.equal(skylight(name), name);
  }
  assert.equal(
    relabelHtml("<h1>INVOICE</h1><td>Main Store Ltd</td><td>Invoice book</td>", skylight),
    "<h1>CUSTOMER ORDER REQUEST</h1><td>Main Store Ltd</td><td>Invoice book</td>",
  );
});

test("a business without the profile sees the standard wording", () => {
  assert.equal(softwareRelabeler([], SOFTWARE_PHRASES)("Invoices"), "Invoices");
  assert.equal(softwareRelabeler(["not-a-profile"], SOFTWARE_PHRASES)("Main Store"), "Main Store");
});


test("Skylight expenses use Expense Request wording only for software labels", () => {
  for (const text of ["Expenses", "Daily Expenses"]) assert.equal(skylight(text), "Expense Request");
  assert.equal(relabeler(["skylight-factory-001"])("EXPENSES"), "EXPENSE REQUEST");
  assert.equal(skylight("Expenses"), skylight(skylight("Expenses")), "the label settles after one rewrite");
  assert.equal(skylight("Expenses Supplies Ltd"), "Expenses Supplies Ltd");
  assert.equal(softwareRelabeler([], SOFTWARE_PHRASES)("Expenses"), "Expenses");
  assert.equal(softwareRelabeler([], SOFTWARE_PHRASES)("Daily Expenses"), "Daily Expenses");
});
