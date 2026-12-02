import { test } from "node:test";
import assert from "node:assert/strict";
import { orderNeedsAttention } from "../src/shared/lib/order-request-attention.ts";
const actions = {
  approve: false,
  release: false,
  deliver: false,
  complete: false,
  edit: true,
  reject: true,
  cancel: true,
  attachProof: true,
  markRefunded: true
};
function row(status: string, extra = {}) {
  return { status, invoiceCancelled: false, actions: { ...actions, ...extra } };
}
test("six active orders plus three completed documents counts six, not nine", () => {
  const orders = [
    row("pending", { approve: true }),
    row("pending", { approve: true }),
    row("approved", { release: true }),
    row("released", { deliver: true }),
    row("delivered", { complete: true }),
    row("delivered", { complete: true }),
    row("completed"),
    row("completed"),
    row("completed")
  ];
  assert.equal(orders.filter(orderNeedsAttention).length, 6);
});
test("document maintenance, refunds, and terminal states never count as open workflow steps", () => {
  for (const status of ["completed", "rejected", "cancelled"])
    assert.equal(
      orderNeedsAttention(
        row(status, { approve: true, release: true, deliver: true, complete: true })
      ),
      false
    );
  for (const status of ["pending", "approved", "released", "delivered"])
    assert.equal(orderNeedsAttention(row(status)), false);
});
test("only the permission for the current stage counts; cancelled invoices never count", () => {
  for (const [status, action] of [
    ["pending", "approve"],
    ["approved", "release"],
    ["released", "deliver"],
    ["delivered", "complete"]
  ]) {
    const order = row(status!, { [action!]: true });
    assert.equal(orderNeedsAttention(order), true);
    assert.equal(orderNeedsAttention({ ...order, invoiceCancelled: true }), false);
  }
  assert.equal(orderNeedsAttention(row("approved", { complete: true })), false);
});
