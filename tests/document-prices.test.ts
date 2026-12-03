import { test } from "node:test";
import assert from "node:assert/strict";
import { presentLinePrice, presentDocumentPrices } from "../src/shared/lib/document-prices.ts";
import { presentLinePrice as mobilePrice } from "../../wt-app-gr/src/lib/document-prices.ts";
import { displayLine } from "../src/shared/lib/product-units.ts";

test("tax-hidden lines show gross agreed prices, while tax-visible lines keep their frozen price", () => {
 for (const price of [presentLinePrice, mobilePrice]) {
  const original = { quantity: 1, unitPriceCents: 280000, discountAmountCents: 0, lineTotalCents: 324800 };
  assert.equal(price(original).unitPriceCents, 324800);
  assert.strictEqual(price(original, true), original);
  assert.equal(original.unitPriceCents, 280000);
  const override = { ...original, unitPriceCents: 300000, lineTotalCents: 348000 };
  assert.equal(price(override).unitPriceCents, 348000);
  assert.equal(price(override, true).unitPriceCents, 300000);
  assert.equal(price({ ...original, unitPriceCents: 324800 }).unitPriceCents, 324800);
 }
});
test("discounts, fractional selling units, free lines and rounding remain consistent", () => {
 const discounted = presentLinePrice({ quantity: 1, unitPriceCents: 280000, discountAmountCents: 10000, lineTotalCents: 313200 });
 assert.equal(discounted.unitPriceCents, 324800);
 assert.equal(discounted.discountAmountCents, 11600);
 assert.equal(discounted.quantity * discounted.unitPriceCents - discounted.discountAmountCents, discounted.lineTotalCents);
 const measured = presentLinePrice({ quantity: 1500, unitCode: "kg", unitFactor: 1000, unitPriceCents: 17.5, discountAmountCents: 0, lineTotalCents: 30450 });
 assert.deepEqual(displayLine(measured), {quantity: 1.5, unitPriceCents: 20300, unitSuffix: "kg"});
 const free = { quantity: 1, unitPriceCents: 100, discountAmountCents: 100, lineTotalCents: 0 };
 assert.strictEqual(presentLinePrice(free), free);
 assert.equal(presentLinePrice({ ...free, quantity: 0 }).unitPriceCents, 100);
 for (let quantity=1; quantity<50; quantity++) {
  const line=presentLinePrice({quantity, unitPriceCents: 1234, discountAmountCents: 33, lineTotalCents: Math.round((quantity*1234-33)*1.16)});
  assert.equal(Math.round(line.quantity*line.unitPriceCents)-line.discountAmountCents,line.lineTotalCents);
  assert.deepEqual(presentLinePrice(line),line);
 }
});
test("document copies reconcile fees and discounts without modifying stored amounts",()=>{
 const original={includeTaxBreakdown:false,items:[{quantity:1,unitPriceCents:280000,discountAmountCents:10000,lineTotalCents:313200}],subtotalCents:280000,discountAmountCents:10000,grandTotalCents:324800,serviceCharges:[{feeCents:10000,lineTotalCents:11600}]};
 const doc=presentDocumentPrices(original);
 assert.equal(doc.subtotalCents-doc.discountAmountCents,doc.grandTotalCents);
 assert.equal(doc.serviceCharges[0].feeCents,11600);
 assert.equal(original.items[0].unitPriceCents,280000);
 assert.equal(original.serviceCharges[0].feeCents,10000);
 assert.deepEqual(presentDocumentPrices(doc),doc);
});

import { effectiveUnitPriceCents } from "../../wt-app-gr/src/lib/cart-totals.ts";
import type { CheckoutCartLine } from "../../wt-app-gr/src/lib/types.ts";
test("explicit overrides beat retail and wholesale, including a zero override",()=>{
 const line={unitPriceCents:280000,wholesalePriceCents:250000,wholesaleMinQuantity:5,quantity:10,unitConfig:null,unitCode:null,priceOverride:"3000"} as CheckoutCartLine;
 assert.equal(effectiveUnitPriceCents(line),300000);
 assert.equal(effectiveUnitPriceCents({...line,priceOverride:""}),250000);
 assert.equal(effectiveUnitPriceCents({...line,priceOverride:"0"}),0);
});

import { buildReceiptViewModel } from "../src/shared/lib/receipt.ts";
import type { Sale } from "../src/shared/types/sale.ts";
test("receipt previews and thermal print models preserve agreed selling-unit prices",()=>{
 const sale={includeBusinessInfo:false,includeTaxBreakdown:false,createdAt:"2026-12-03",items:[{productName:"Rice",quantity:1500,unitCode:"kg",unitFactor:1000,unitPriceCents:17.5,discountAmountCents:0,taxType:"vat",taxAmountCents:4200,lineTotalCents:30450}],serviceCharges:[],payments:[],delivery:null,subtotalCents:26250,discountAmountCents:0,grandTotalCents:30450} as unknown as Sale;
 const vm=buildReceiptViewModel(sale,{businessName:"Store",physicalAddress:null,primaryPhone:null,receiptHeader:null,receiptFooter:null,currency:"KES",vatRatePercent:16});
 assert.equal(vm.items[0].quantity,1.5);assert.equal(vm.items[0].unitPriceCents,20300);assert.equal(vm.items[0].lineTotalCents,30450);
 assert.equal(sale.items[0].unitPriceCents,17.5);
});
