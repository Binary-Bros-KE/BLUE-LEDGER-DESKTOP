import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight,
  BarChart3,
  Banknote,
  Bike,
  Boxes,
  Building2,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Globe,
  Handshake,
  House,
  LayoutDashboard,
  Mail,
  Package,
  PackageCheck,
  PackagePlus,
  Palette,
  Receipt,
  ReceiptText,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Tag,
  Timer,
  Truck,
  Tv,
  Users,
  UserCog,
  Wallet,
  WalletMinimal,
  Warehouse
} from "lucide-react";
import type { PermissionModuleKey } from "@shared/types/role";

export type NavItem = {
  key: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Which permission module governs visibility/access for this item. */
  permissionModule: PermissionModuleKey;
  /** A second module whose "view" also opens this item — for a screen that hosts two modules' work
   * (Purchases also carries purchase requisitions, so a requisition-only Cashier still gets it). */
  alsoVisibleWith?: PermissionModuleKey[];
  badge?: string;
};

/** Screens a business running Customer Order Requests (custom profile "orderApprovals") doesn't
 * have: every sale is an order request (main's order-approvals-guard.ts refuses checkout anyway),
 * and it doesn't bill customers on subscriptions or borrow/lend stock. */
export const HIDDEN_WITH_ORDER_APPROVALS = new Set([
  "checkout",
  "receipts",
  "subscriptions",
  "borrows"
]);

/** With custom profile feature "expenseApprovals" every expense goes through the one Expenses tab
 * (and its approval), so Daily Expenses isn't shown. */
export const HIDDEN_WITH_EXPENSE_APPROVALS = new Set(["local-purchases"]);

/** Screens only a business with custom profile feature "shiftTracking" has (everyone sees their own shifts). */
export const SHIFTS_ONLY = new Set(["shifts"]);

/** The one visibility rule for a nav item — shared by Sidebar and App's route guard. */
export function canViewNavItem(
  item: NavItem,
  can: (module: PermissionModuleKey, action: "view") => boolean,
  orderApprovals = false
): boolean {
  return (
    item.key === "after-sales" ||
    item.key === "shifts" ||
    // Customer Order Requests live on the Invoices screen: anyone who places or fulfils orders.
    (orderApprovals && item.key === "invoices" && (can("order_requests", "view") || can("order_fulfilment", "view"))) ||
    can(item.permissionModule, "view") ||
    (item.alsoVisibleWith?.some((module) => can(module, "view")) ?? false)
  );
}

export type NavGroup = {
  title: string;
  items: NavItem[];
};

export const navGroups: NavGroup[] = [
  {
    title: "Overview",
    items: [
      {
        key: "dashboard",
        label: "Dashboard",
        description: "Live snapshot & KPIs",
        icon: LayoutDashboard,
        permissionModule: "dashboard"
      }
    ]
  },
  {
    title: "Sales",
    items: [
      {
        key: "checkout",
        label: "Checkout",
        description: "New sale & payments",
        icon: ShoppingCart,
        permissionModule: "sales"
      },
      {
        key: "receipts",
        label: "Receipts",
        description: "Transaction history",
        icon: ReceiptText,
        permissionModule: "sales"
      },
      {
        key: "invoices",
        label: "Invoices",
        description: "Wholesale billing & payments",
        icon: FileText,
        permissionModule: "sales"
      },
      {
        key: "after-sales",
        label: "After Sales",
        description: "Customer repairs and warranty services",
        icon: PackageCheck,
        permissionModule: "sales"
      },
      {
        key: "quotations",
        label: "Quotations",
        description: "Price offers & conversions",
        icon: ClipboardList,
        permissionModule: "quotations"
      },
      {
        key: "customers",
        label: "Customers",
        description: "Customer directory",
        icon: Users,
        permissionModule: "customers"
      },
      {
        key: "subscriptions",
        label: "Subscriptions",
        description: "DStv, GOtv & renewal reminders",
        icon: Tv,
        permissionModule: "subscriptions"
      },
      {
        key: "riders",
        label: "Riders",
        description: "Delivery couriers",
        icon: Bike,
        permissionModule: "riders"
      },
      {
        key: "payment-methods",
        label: "Payment Methods",
        description: "How customers can pay",
        icon: CreditCard,
        permissionModule: "payment_methods"
      },
      {
        key: "approvals",
        label: "Approvals",
        description: "Returns & voids awaiting sign-off",
        icon: ClipboardCheck,
        permissionModule: "approvals"
      },
      {
        key: "transactions",
        label: "Transactions",
        description: "Every payment, in one place",
        icon: ArrowLeftRight,
        permissionModule: "sales"
      }
    ]
  },
  {
    title: "Inventory",
    items: [
      {
        key: "categories",
        label: "Categories",
        description: "Organize your catalog",
        icon: FolderTree,
        permissionModule: "categories"
      },
      {
        key: "products",
        label: "Products",
        description: "Catalog & pricing",
        icon: Package,
        permissionModule: "products"
      },
      {
        key: "main-store",
        label: "Main Store",
        description: "Central stock & distribution",
        icon: Boxes,
        permissionModule: "main_store"
      },
      {
        key: "stock",
        label: "Stock Ledger",
        description: "Every stock movement, in one feed",
        icon: Warehouse,
        permissionModule: "inventory"
      },
      {
        key: "stock-requests",
        label: "Stock Requests",
        description: "Request stock from Main Store",
        icon: PackagePlus,
        permissionModule: "stock_requests"
      },
      {
        key: "goods-received",
        label: "Goods Received",
        description: "Bulk-receive many products in one batch",
        icon: PackageCheck,
        permissionModule: "inventory"
      },
      // One Suppliers and one Purchases tab (local and international together, client request
      // 2026-11-30). Permissions decide what's in them: without International Suppliers the services
      // only return local suppliers and their purchases.
      {
        key: "suppliers",
        label: "Suppliers",
        description: "Vendors & purchase orders",
        icon: Truck,
        permissionModule: "suppliers"
      },
      {
        // Requisitions live here too (client request: one document, Requisition → Received).
        key: "purchases",
        label: "Purchases",
        description: "Requisitions, purchase orders & receiving",
        icon: ShoppingBag,
        permissionModule: "purchases",
        alsoVisibleWith: ["purchase_requisitions", "local_credit_purchases"]
      },
      {
        key: "local-purchases",
        label: "Daily Expenses",
        description: "Small day-to-day buys — tape, pens, delivery bags",
        icon: Banknote,
        permissionModule: "local_purchases"
      },
      {
        key: "borrows",
        label: "Borrow & Lend",
        description: "Stock borrowed from or lent to other shops",
        icon: Handshake,
        permissionModule: "borrows"
      }
    ]
  },
  {
    // Everything about the shop's website in one place. Shown only when the tenant has the online
    // store (Sidebar); "Home Page" + "Newsletter Subscribers" only for templates that have them.
    title: "Website Manager",
    items: [
      {
        key: "online-orders",
        label: "Online Orders",
        description: "Orders placed on your website",
        icon: ShoppingBag,
        permissionModule: "online_store"
      },
      {
        key: "website-payments",
        label: "Online Payments",
        description: "Every website payment, and refunds owed",
        icon: CreditCard,
        permissionModule: "online_store"
      },
      {
        key: "online-store",
        label: "Website Products",
        description: "Publish products, photos & online prices",
        icon: Globe,
        permissionModule: "online_store"
      },
      {
        key: "website-home",
        label: "Home Page",
        description: "Every section of your home page",
        icon: House,
        permissionModule: "online_store"
      },
      {
        key: "website-look",
        label: "Look & Branding",
        description: "Logo, contact details & category images",
        icon: Palette,
        permissionModule: "online_store"
      },
      {
        key: "website-delivery",
        label: "Delivery & Payments",
        description: "Delivery fees & how customers pay",
        icon: Truck,
        permissionModule: "online_store"
      },
      {
        key: "website-subscribers",
        label: "Subscribers",
        description: "Emails signed up on your website",
        icon: Mail,
        permissionModule: "online_store"
      }
    ]
  },
  {
    title: "Finance",
    items: [
      {
        key: "expenses",
        label: "Expenses",
        description: "Operational costs & spending",
        icon: Wallet,
        permissionModule: "expenses"
      }
    ]
  },
  {
    title: "Insights",
    items: [
      {
        key: "reports-sales",
        label: "Sales Report",
        description: "Daily summary, trends & breakdowns",
        icon: BarChart3,
        permissionModule: "reports"
      },
      {
        key: "reports-inventory",
        label: "Inventory Report",
        description: "Stock levels & movement",
        icon: Boxes,
        permissionModule: "reports"
      },
      {
        key: "reports-products",
        label: "Products Report",
        description: "Performance by product",
        icon: Package,
        permissionModule: "reports"
      },
      {
        key: "reports-customers",
        label: "Customers Report",
        description: "Buying behavior & balances",
        icon: Users,
        permissionModule: "reports"
      },
      {
        key: "reports-suppliers",
        label: "Suppliers Report",
        description: "Purchasing & spend by supplier",
        icon: Truck,
        permissionModule: "reports"
      },
      {
        key: "reports-dropship-prices",
        label: "Supplier Prices",
        description: "Price changes from dropship suppliers",
        icon: Tag,
        permissionModule: "reports"
      },
      {
        key: "reports-tax",
        label: "Tax Report",
        description: "Tax collected by category, plus top products",
        icon: Receipt,
        permissionModule: "reports"
      }
    ]
  },
  {
    title: "Team",
    items: [
      {
        key: "employees",
        label: "Employees",
        description: "Staff accounts & access",
        icon: UserCog,
        permissionModule: "employees"
      },
      {
        key: "roles",
        label: "Roles & Permissions",
        description: "Permission groups",
        icon: ShieldCheck,
        permissionModule: "roles"
      },
      {
        key: "salaries",
        label: "Employee Salaries",
        description: "Process payroll & payslips",
        icon: WalletMinimal,
        permissionModule: "salaries"
      },
      {
        key: "shifts",
        label: "Shifts",
        description: "Start and end of work, hours",
        icon: Timer,
        permissionModule: "dashboard"
      }
    ]
  },
  {
    title: "Business",
    items: [
      {
        key: "business-profile",
        label: "Business Profile",
        description: "Business & license info",
        icon: Building2,
        permissionModule: "business_profile"
      },
      {
        key: "storefronts",
        label: "Storefronts",
        description: "Branches & warehouses",
        icon: Store,
        permissionModule: "locations"
      },
      {
        key: "data-import",
        label: "Data Import",
        description: "Bulk import products, customers & suppliers",
        icon: FileSpreadsheet,
        permissionModule: "data_import"
      }
    ]
  },

  {
    title: "System",
    items: [
      {
        key: "sync",
        label: "Cloud Sync",
        description: "Sync status & queue",
        icon: RefreshCw,
        permissionModule: "cloud_sync"
      },
      {
        key: "settings",
        label: "Settings",
        description: "Preferences & theme",
        icon: Settings,
        permissionModule: "settings"
      },
      {
        key: "payments",
        label: "Payments",
        description: "Subscription invoices & payment history",
        icon: Receipt,
        // Same gating as when this lived inside Business Profile — preserves the exact same
        // effective access for every existing role, no role/permission data needs to change.
        permissionModule: "business_profile"
      }
    ]
  }
];

export const navItemsByKey: Record<string, NavItem> = Object.fromEntries(
  navGroups.flatMap((group) => group.items.map((item) => [item.key, item]))
);
