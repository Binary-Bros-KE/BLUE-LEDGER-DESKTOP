import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentDeadline } from "../src/shared/lib/payment-deadline.ts";
import { paymentDeadline as mobileDeadline } from "../../wt-app-gr/src/lib/payment-deadline.ts";

test("payment terms count down from the actual due date, then count overdue days upward",()=>{
 const due="2026-12-31";
 assert.deepEqual(paymentDeadline(due,new Date(2026,11,1)),{label:"Due in 30 days",overdue:false,days:30});
 assert.equal(paymentDeadline(due,new Date(2026,11,2))?.label,"Due in 29 days");
 assert.equal(paymentDeadline(due,new Date(2026,11,30,23,59))?.label,"Due in 1 day");
 assert.equal(paymentDeadline(due,new Date(2026,11,31,23,59))?.label,"Due today");
 assert.deepEqual(paymentDeadline(due,new Date(2027,0,1)),{label:"1 day overdue",overdue:true,days:-1});
 assert.equal(paymentDeadline(due,new Date(2027,0,2))?.label,"2 days overdue");
});
test("calendar boundaries, timestamps and invalid deadlines are handled consistently on phone and PC",()=>{
 for(const [due,now] of [["2028-03-01",new Date(2028,1,28,23,59)],["2026-12-31",new Date(2027,0,1)],[new Date(2026,11,3,23,59).toISOString(),new Date(2026,11,3,8)], ["bad-date",new Date()], [null,new Date()]] as const){assert.deepEqual(paymentDeadline(due,now),mobileDeadline(due,now));}
 assert.equal(paymentDeadline("2028-03-01",new Date(2028,1,28))?.days,2);
 assert.equal(paymentDeadline(null),null);
 assert.equal(paymentDeadline("bad-date"),null);
});
