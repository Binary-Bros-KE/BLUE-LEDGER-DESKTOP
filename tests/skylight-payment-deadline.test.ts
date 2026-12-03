import { test } from "node:test";
import assert from "node:assert/strict";
import { skylightPaymentDeadline } from "../src/shared/lib/skylight-payment-deadline.ts";
import { skylightPaymentDeadline as mobile } from "../../wt-app-gr/src/lib/skylight-payment-deadline.ts";
for (const deadline of [skylightPaymentDeadline,mobile]) {
 test("Skylight alone counts calendar days for outstanding invoices",()=>{
  const now=new Date(2026,11,3,12);
  for(const code of ["skylight-custom-001","skylight-factory-001"]){
   assert.equal(deadline([code],"unpaid","2026-12-10",100,now)?.label,"Due in 7 days");
   assert.equal(deadline([code],"partially_paid","2026-12-02",100,now)?.label,"1 day overdue");
   assert.equal(deadline([code],"overdue","2026-12-03",100,now)?.label,"Due today");
   for(const status of ["paid","cancelled","draft"])assert.equal(deadline([code],status,"2026-12-02",100,now),null);
   assert.equal(deadline([code],"unpaid","2026-12-02",0,now),null);
   assert.equal(deadline([code],"unpaid",null,100,now),null);
  }
  assert.equal(deadline([],"unpaid","2026-12-02",100,now),null);
  assert.equal(deadline(["other-custom-001"],"overdue","2026-12-02",100,now),null);
 });
}

test("Kenya midnight is consistent on a UTC server and local devices",()=>{
 const now=new Date("2026-12-02T22:00:00Z");
 assert.equal(skylightPaymentDeadline(["skylight-custom-001"],"unpaid","2026-12-03",100,now)?.label,"Due today");
 assert.equal(skylightPaymentDeadline(["skylight-custom-001"],"unpaid","2026-12-02T21:00:00Z",100,now)?.label,"Due today");
});
