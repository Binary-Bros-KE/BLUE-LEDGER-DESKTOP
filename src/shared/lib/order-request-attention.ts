/** Only the next fulfilment step counts as attention. Optional document actions do not. */
export function orderNeedsAttention(order: {
  status: string;
  invoiceCancelled: boolean;
  actions: { approve: boolean; release: boolean; deliver: boolean; complete: boolean };
}): boolean {
  if (order.invoiceCancelled) return false;
  switch (order.status) {
    case "pending":
      return order.actions.approve;
    case "approved":
      return order.actions.release;
    case "released":
      return order.actions.deliver;
    case "delivered":
      return order.actions.complete;
    default:
      return false;
  }
}
