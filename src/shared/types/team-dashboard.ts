/** The dashboard for a custom role (SERVER team-dashboard-service.ts): only cards the role's own
 * permissions open, never business money figures. A card the role can't see is null. */
export type TeamDashboard = {
  roleName: string;
  afterSales: { received: number; repairing: number; repaired: number; returned: number } | null;
  orders: { toApprove: number; toRelease: number; toDeliver: number; toComplete: number; latestPendingAt: string | null } | null;
  stock: {
    lowStockCount: number;
    outOfStockCount: number;
    lowStockProducts: { productId: string; productName: string; quantity: number; reorderLevel: number }[];
    outOfStockProducts: { productId: string; productName: string }[];
  } | null;
  stockRequestsPending: number | null;
  requisitions: { pending: number; approved: number; rejected: number } | null;
  expenses: { pending: number; rejected: number } | null;
};
