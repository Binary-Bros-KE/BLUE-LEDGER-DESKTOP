import { test } from "node:test";
import assert from "node:assert/strict";
import { redactDocumentStorefront, hidesDocumentStorefront } from "../src/shared/lib/document-privacy.ts";

test("only Skylight documents suppress storefront identity, including the requested profile code", () => {
  for (const code of ["skylight-custom-001", "skylight-factory-001"]) {
    assert.equal(hidesDocumentStorefront([code]), true);
    const source = {businessName:"Seller",physicalAddress:"Seller address",primaryPhone:"Seller phone",receiptFooter:"Seller footer",invoiceHeader:"Seller header",branchName:"Seller branch",kraPin:"Seller tax",logoDataUrl:"Seller logo",includeBusinessInfo:true,customerName:"Customer",customerPhone:"Customer phone",grandTotalCents:12345};
    const output = redactDocumentStorefront(source,[code]);
    assert.doesNotMatch(JSON.stringify(output),/Seller/);
    assert.equal(output.customerPhone,"Customer phone");
    assert.equal(output.grandTotalCents,12345);
    assert.equal(output.includeBusinessInfo,false);
    assert.equal(source.businessName,"Seller");
    assert.strictEqual(redactDocumentStorefront(source,["some-other-custom"]),source);
  }
  assert.equal(hidesDocumentStorefront(undefined),false);
});
