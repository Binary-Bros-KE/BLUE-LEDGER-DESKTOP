/**
 * Types for the "Online Store" tab — the tenant-facing e-commerce management surface.
 * See ECOMMERCE-ARCHITECTURE.md. The store's technical setup (provisioning, custom domain, DNS)
 * is done by Blue Ledger staff in the admin dashboard; everything here is what the shop owner
 * controls themselves from their POS.
 */

import type { ProductOnlineContent } from "./product";

export type OnlineStoreDomainStatus = "NONE" | "PENDING_DNS" | "VERIFYING_TLS" | "LIVE";
export type OnlineStoreStatus = "DRAFT" | "LIVE" | "SUSPENDED";

/** Mirror of the SERVER `StoreOwnerView` (services/shop-owner-service.ts) — what
 * POST /shop-admin/store returns. `store` is null until staff have provisioned the tenant's
 * web_stores row. */
export type StoreOwnerView = {
  store: {
    subdomain: string;
    customDomain: string | null;
    domainStatus: OnlineStoreDomainStatus;
    status: OnlineStoreStatus;
    currency: string;
    fulfilmentLocationId: string | null;
    /** Which storefront template renders the store (admin-set, read-only here) — the look editor
     * only shows the sections that template uses. Absent on older servers → "classic". */
    templateId?: string;
    /** Free-form config blobs owned by the storefront look/delivery/payment editors. */
    themeJson: Record<string, unknown>;
    deliveryJson: Record<string, unknown>;
    paymentOptionsJson: Record<string, unknown>;
    /** Website price markup — absent on older servers (= none). */
    pricing?: WebPricing;
  } | null;
  /** Always-works subdomain URL (preview + fallback); null if no store row yet. */
  previewUrl: string | null;
  /** The real custom domain, only once DNS is verified LIVE. */
  liveUrl: string | null;
  /** Whether product photos can be uploaded yet (server-side R2 credentials present). */
  imageUploadsEnabled: boolean;
  publishedCount: number;
  activeProductCount: number;
};

/** Website price markup (SERVER lib/web-pricing.ts): shelf price + markupPercent, rounded to the
 * nearest roundTo whole units. A product's own online price is never marked up. */
export type WebPricing = { markupPercent: number; roundTo: number };

export const WEB_ROUND_TO_OPTIONS = [1, 5, 10, 50, 100] as const;

export const NO_WEB_MARKUP: WebPricing = { markupPercent: 0, roundTo: 1 };

/** Same formula as the server — for showing website prices in the POS. */
export function webMarkUp(cents: number, pricing: WebPricing): number {
  if (!pricing.markupPercent) return cents;
  const step = pricing.roundTo * 100;
  const marked = cents * (1 + pricing.markupPercent / 100);
  const rounded = Math.round(marked / step) * step;
  // A cheap item never rounds down to free: below one step it rounds up to the whole unit.
  return rounded === 0 && cents > 0 ? Math.ceil(marked / 100) * 100 : rounded;
}

/** How shoppers pay on the website (SERVER lib/web-payments.ts — keep in sync). */
export type WebPaymentOptions = { mpesaOnline: boolean; payOnDelivery: boolean; pesapal: boolean };

export function readWebPaymentOptions(json: Record<string, unknown> | null | undefined): WebPaymentOptions {
  const o = json ?? {};
  return { mpesaOnline: o.mpesaOnline === true, payOnDelivery: o.payOnDelivery !== false, pesapal: o.pesapal === true };
}

/** The store's own Pesapal account for website card / Airtel Money payments (SERVER
 * services/online-pesapal-service.ts). The secret is write-only — only whether one is saved comes back. */
export type PesapalSettingsView = {
  configured: boolean;
  environment: "sandbox" | "production";
  consumerKey: string;
  hasSecret: boolean;
};

/** `consumerSecret` blank = keep the saved one. */
export type PesapalSettingsInput = {
  environment: "sandbox" | "production";
  consumerKey: string;
  consumerSecret?: string;
};

/** Patch for POST /shop-admin/store/update — only the keys present are written. */
export type StoreConfigPatch = {
  pricingJson?: WebPricing;
  themeJson?: Record<string, unknown>;
  deliveryJson?: Record<string, unknown>;
  paymentOptionsJson?: Record<string, unknown>;
};

/** Patch for the per-product online overrides. Publish state + price/description are plain synced
 * Product columns written locally; this never hits the network. */
export type ProductOnlinePatch = {
  publishedOnline?: boolean;
  onlineDescription?: string | null;
  onlinePriceCents?: number | null;
  /** online "was" price; null clears it */
  onlineCompareAtPriceCents?: number | null;
  onlineCategoryIds?: string[];
  onlineContent?: ProductOnlineContent;
};

// --- Trylist theme (storefront look) ------------------------------------------------------------
// Mirror of SERVER lib/trylist-theme.ts + NEXT/storefront lib/theme.ts. Keep the three in sync.

export type ThemeCta = { label?: string | undefined; href?: string | undefined };

export type ThemeStoryRow = {
  imageUrl?: string | undefined;
  title?: string | undefined;
  body?: string | undefined;
  ctaLabel?: string | undefined;
  ctaHref?: string | undefined;
};

export type ThemeProductSectionRow = {
  title?: string | undefined;
  categoryId?: string | undefined;
  ctaLabel?: string | undefined;
};

/** Hero right-rail tile 1 (red). "Deal of the week" is a static label, not part of this config —
 * only the fields below are editable. priceCents/offerPriceCents drive an auto-calculated discount
 * badge storefront-side; the percentage itself is never stored (see NEXT/storefront DealTile.tsx). */
export type ThemeDealTile = {
  title?: string | undefined;
  priceCents?: number | undefined;
  offerPriceCents?: number | undefined;
  ctaLabel?: string | undefined;
  ctaHref?: string | undefined;
  imageUrl?: string | undefined;
};

/** Hero right-rail tile 2 (cream). A single featured category highlight — categoryLabel is free
 * text (like every other theme copy field), not a live category id/filter. */
export type ThemeTradeTile = {
  categoryLabel?: string | undefined;
  title?: string | undefined;
  description?: string | undefined;
  ctaLabel?: string | undefined;
  ctaHref?: string | undefined;
  imageUrl?: string | undefined;
};

export type ThemeBrand = { logoImageUrl: string; nameLine1: string; nameLine2: string };
export type ThemeTopBar = { announcement: string };
export type ThemeContact = {
  whatsappSalesLabel: string;
  whatsappSalesNumber: string;
  whatsappSupportLabel: string;
  whatsappSupportNumber: string;
  email: string;
  instagram: string;
  facebook: string;
};

/** Trust-bar icon keys — must match SERVER schemas/shop.ts TRUST_ICONS (the storefront maps them). */
export const TRUST_ICON_OPTIONS = [
  { value: "truck", label: "Delivery truck" },
  { value: "shield", label: "Shield (genuine)" },
  { value: "phone", label: "Phone (M-Pesa)" },
  { value: "returns", label: "Returns" },
  { value: "card", label: "Card / payment" },
  { value: "clock", label: "Clock (fast)" },
  { value: "support", label: "Headset (support)" },
  { value: "tag", label: "Price tag" },
  { value: "zap", label: "Lightning" },
  { value: "star", label: "Star" }
] as const;
export type TrustIconKey = (typeof TRUST_ICON_OPTIONS)[number]["value"];

/** "Top brands" strip entry (Adia). No link → the storefront links to a search for the name. */
export type ThemeBrandLogoRow = { name: string; logoUrl?: string | undefined; href?: string | undefined };
/** One trust-bar cell. */
export type ThemeTrustItemRow = { icon: TrustIconKey; title: string; subtitle?: string | undefined };

/** Fully-resolved theme (every field present) — what the editor works with. */
export type TrylistThemeConfig = {
  brand: ThemeBrand;
  topBar: ThemeTopBar;
  contact: ThemeContact;
  hero: {
    headline: string;
    sub: string;
    primaryCta: ThemeCta;
    secondaryCta: ThemeCta;
    shotImageUrl: string;
    backgroundImageUrl: string;
  };
  story: ThemeStoryRow[];
  categoryImages: Record<string, string>;
  /** Fallback background for the /products header band + any category / product header without one. */
  headerImageUrl: string;
  /** Classic footer description under the logo (blank = none). */
  footerTagline: string;
  productSections: ThemeProductSectionRow[];
  dealTile: ThemeDealTile;
  tradeTile: ThemeTradeTile;
  brands: ThemeBrandLogoRow[];
  trustBar: ThemeTrustItemRow[];
};

/** Partial patch sent to POST /shop-admin/theme/update. `null` clears a field; `story` /
 * `productSections` replace the whole array; `categoryImages` merges by key (a `null` value
 * deletes that key). */
/** A website newsletter sign-up (Adia home "Get the Latest Deals"). */
export type NewsletterSubscriber = { email: string; createdAt: string };

export type ThemeUpdatePatch = {
  name?: "trylist";
  /** Adia template's own home-page content (themeJson.adia) — validated by SERVER adiaThemeSchema;
   * each key replaces/merges that one section (see AdiaHomePanel). */
  adia?: Record<string, unknown>;
  brand?: { logoImageUrl?: string | null; nameLine1?: string | null; nameLine2?: string | null };
  topBar?: { announcement?: string | null };
  contact?: {
    whatsappSalesLabel?: string | null;
    whatsappSalesNumber?: string | null;
    whatsappSupportLabel?: string | null;
    whatsappSupportNumber?: string | null;
    email?: string | null;
    instagram?: string | null;
    facebook?: string | null;
  };
  hero?: {
    headline?: string | null;
    sub?: string | null;
    primaryCta?: ThemeCta | null;
    secondaryCta?: ThemeCta | null;
    shotImageUrl?: string | null;
    backgroundImageUrl?: string | null;
  };
  story?: ThemeStoryRow[];
  categoryImages?: Record<string, string | null>;
  headerImageUrl?: string | null;
  footerTagline?: string | null;
  productSections?: ThemeProductSectionRow[];
  dealTile?: {
    title?: string | null;
    priceCents?: number | null;
    offerPriceCents?: number | null;
    ctaLabel?: string | null;
    ctaHref?: string | null;
    imageUrl?: string | null;
  };
  tradeTile?: {
    categoryLabel?: string | null;
    title?: string | null;
    description?: string | null;
    ctaLabel?: string | null;
    ctaHref?: string | null;
    imageUrl?: string | null;
  };
  /** replaces the whole list; [] = back to the template's defaults */
  brands?: ThemeBrandLogoRow[];
  trustBar?: ThemeTrustItemRow[];
};

// --- Delivery methods (storefront checkout options) -------------------------------------------

export type WebDeliveryMethod = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  sortOrder: number;
  active: boolean;
};

export type DeliveryMethodInput = {
  name: string;
  description?: string | null;
  priceCents: number;
  active?: boolean;
};

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function cta(v: unknown): ThemeCta {
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  return { label: str(o.label) || undefined, href: str(o.href) || undefined };
}

/** Coerces the raw themeJson blob into a fully-populated TrylistThemeConfig for the editor. */
export function parseThemeConfig(raw: Record<string, unknown> | null | undefined): TrylistThemeConfig {
  const o = raw && typeof raw === "object" ? raw : {};
  const heroRaw = (o.hero && typeof o.hero === "object" ? o.hero : {}) as Record<string, unknown>;
  const storyRaw = Array.isArray(o.story) ? o.story : [];
  const sectionsRaw = Array.isArray(o.productSections) ? o.productSections : [];
  const catRaw = (o.categoryImages && typeof o.categoryImages === "object" ? o.categoryImages : {}) as Record<
    string,
    unknown
  >;
  const dealTileRaw = (o.dealTile && typeof o.dealTile === "object" ? o.dealTile : {}) as Record<string, unknown>;
  const tradeTileRaw = (o.tradeTile && typeof o.tradeTile === "object" ? o.tradeTile : {}) as Record<string, unknown>;
  const brandRaw = (o.brand && typeof o.brand === "object" ? o.brand : {}) as Record<string, unknown>;
  const topBarRaw = (o.topBar && typeof o.topBar === "object" ? o.topBar : {}) as Record<string, unknown>;
  const contactRaw = (o.contact && typeof o.contact === "object" ? o.contact : {}) as Record<string, unknown>;
  return {
    brand: {
      logoImageUrl: str(brandRaw.logoImageUrl),
      nameLine1: str(brandRaw.nameLine1),
      nameLine2: str(brandRaw.nameLine2)
    },
    topBar: { announcement: str(topBarRaw.announcement) },
    contact: {
      whatsappSalesLabel: str(contactRaw.whatsappSalesLabel),
      whatsappSalesNumber: str(contactRaw.whatsappSalesNumber),
      whatsappSupportLabel: str(contactRaw.whatsappSupportLabel),
      whatsappSupportNumber: str(contactRaw.whatsappSupportNumber),
      email: str(contactRaw.email),
      instagram: str(contactRaw.instagram),
      facebook: str(contactRaw.facebook)
    },
    hero: {
      headline: str(heroRaw.headline),
      sub: str(heroRaw.sub),
      primaryCta: cta(heroRaw.primaryCta),
      secondaryCta: cta(heroRaw.secondaryCta),
      shotImageUrl: str(heroRaw.shotImageUrl),
      backgroundImageUrl: str(heroRaw.backgroundImageUrl)
    },
    story: storyRaw.slice(0, 3).map((r) => {
      const rr = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
      return {
        imageUrl: str(rr.imageUrl) || undefined,
        title: str(rr.title) || undefined,
        body: str(rr.body) || undefined,
        ctaLabel: str(rr.ctaLabel) || undefined,
        ctaHref: str(rr.ctaHref) || undefined
      };
    }),
    categoryImages: Object.fromEntries(
      Object.entries(catRaw).flatMap(([k, v]) => (str(v) ? [[k, str(v)] as const] : []))
    ),
    headerImageUrl: str(o.headerImageUrl),
    footerTagline: str(o.footerTagline),
    productSections: sectionsRaw.slice(0, 6).map((s) => {
      const ss = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
      return {
        title: str(ss.title) || undefined,
        categoryId: str(ss.categoryId) || undefined,
        ctaLabel: str(ss.ctaLabel) || undefined
      };
    }),
    dealTile: {
      title: str(dealTileRaw.title) || undefined,
      priceCents: num(dealTileRaw.priceCents),
      offerPriceCents: num(dealTileRaw.offerPriceCents),
      ctaLabel: str(dealTileRaw.ctaLabel) || undefined,
      ctaHref: str(dealTileRaw.ctaHref) || undefined,
      imageUrl: str(dealTileRaw.imageUrl) || undefined
    },
    tradeTile: {
      categoryLabel: str(tradeTileRaw.categoryLabel) || undefined,
      title: str(tradeTileRaw.title) || undefined,
      description: str(tradeTileRaw.description) || undefined,
      ctaLabel: str(tradeTileRaw.ctaLabel) || undefined,
      ctaHref: str(tradeTileRaw.ctaHref) || undefined,
      imageUrl: str(tradeTileRaw.imageUrl) || undefined
    },
    brands: (Array.isArray(o.brands) ? o.brands : []).slice(0, 24).flatMap((b) => {
      const bb = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
      const name = str(bb.name);
      return name ? [{ name, logoUrl: str(bb.logoUrl) || undefined, href: str(bb.href) || undefined }] : [];
    }),
    trustBar: (Array.isArray(o.trustBar) ? o.trustBar : []).slice(0, 4).flatMap((t) => {
      const tt = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
      const title = str(tt.title);
      if (!title) return [];
      const icon = TRUST_ICON_OPTIONS.some((x) => x.value === tt.icon) ? (tt.icon as TrustIconKey) : "star";
      return [{ icon, title, subtitle: str(tt.subtitle) || undefined }];
    })
  };
}

// --- Online orders (storefront checkout → this POS's "Online Orders" inbox) ----------------------
// Mirrors SERVER services/shop-order-service.ts OnlineOrderView. Cloud-only: read + updated through
// /shop-admin/orders/* while online (not a synced entity, not a Sale until it's completed).

/** NEW is shown as "Pending". The order walks its route's steps one at a time (ONLINE_ORDER_FLOWS),
 * then COMPLETED converts it to a normal sale. */
export const ONLINE_ORDER_STATUSES = [
  "NEW",
  "CONFIRMED",
  "READY",
  "PICKED_UP",
  "SHIPPED",
  "DELIVERED",
  "COMPLETED",
  "CANCELLED"
] as const;
export type OnlineOrderStatus = (typeof ONLINE_ORDER_STATUSES)[number];

export type OnlineOrderDeliveryType = "pickup" | "delivery";

/** Same step order the SERVER enforces (ORDER_FLOWS). The last step is the hand-over; after it the
 * only way forward is completing the order as a sale. */
export const ONLINE_ORDER_FLOWS: Record<OnlineOrderDeliveryType, readonly OnlineOrderStatus[]> = {
  pickup: ["NEW", "CONFIRMED", "READY", "PICKED_UP"],
  delivery: ["NEW", "CONFIRMED", "SHIPPED", "DELIVERED"]
};

export type OnlineOrderItem = {
  productId: string;
  /** shared-stock variant the shopper chose (docs/VARIANTS.md) — absent on older orders */
  variantKey?: string | null;
  variantLabel?: string | null;
  /** "Travel Mug — Red" for a variant line */
  name: string;
  unitPriceCents: number;
  qty: number;
  lineTotalCents: number;
  /** Filled in on this computer from the local product (not stored on the order): its first online
   * photo's thumbnail, else its POS picture, plus its SKU. Absent when the product isn't here. */
  imageUrl?: string | null;
  imagePath?: string | null;
  sku?: string | null;
};

/** Same shape as SalePayment — carried onto the sale unchanged when the order is completed. */
export type OnlineOrderPayment = {
  id: string;
  paymentMethodId: string;
  paymentMethodName: string;
  amountCents: number;
  reference: string | null;
  receivedBy: string;
  receivedByName: string;
  receivedAt: string;
  notes: string | null;
};

/** Recording money given back to a website customer (SERVER /shop-admin/orders/refund). With
 * paymentId the recorded payment is refunded; without, `amountCents` of money owed outside the
 * order's payments. */
export type RefundOnlineOrderInput = {
  orderId: string;
  paymentId?: string;
  amountCents?: number;
  /** how it went back: "M-Pesa", "Cash", … */
  method: string;
  reference?: string | null;
};

/** SERVER services/online-payments-report-service.ts */
export type OnlinePaymentRow = {
  at: string;
  channel: "mpesa" | "pesapal";
  orderId: string;
  orderNumber: string | null;
  customerName: string | null;
  amountCents: number;
  status: string;
  reference: string | null;
  detail: string | null;
  credited: boolean;
};

export type OnlinePaymentsReport = {
  rows: OnlinePaymentRow[];
  totals: { receivedCents: number; creditedCents: number; pendingCount: number; failedCount: number; successCount: number };
  refundsDue: { orderId: string; orderNumber: string; customerName: string; status: string; refundDueCents: number }[];
};

export type OnlineOrderHistoryEntry = {
  at: string;
  /** refund_due: money the customer paid online that the shop owes back; refund: money given back
   * (fromPayment: a recorded payment was refunded and taken off the order) */
  kind: "status" | "payment" | "payment_removed" | "fulfilment" | "items" | "refund_due" | "refund";
  fromPayment?: boolean;
  /** the new status (kind "status") or "pickup"/"delivery" (kind "fulfilment") */
  status?: string;
  amountCents?: number;
  /** payment method name, the delivery option chosen, or (kind "items") what changed */
  method?: string;
  by?: string | null;
  rider?: string | null;
  receipt?: string;
};

export type OnlineOrder = {
  id: string;
  /** e.g. WEB-0012 */
  orderNumber: string;
  status: OnlineOrderStatus;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  deliveryMethodName: string | null;
  deliveryFeeCents: number;
  /** "to_be_arranged" — payment is agreed between the shop and the customer after the order
   * arrives (orders placed before 2026-09-30 say "pay_on_delivery"). */
  paymentMethod: string;
  /** "pickup" (collects from the shop) | "delivery". Absent on orders from before it existed. */
  deliveryType?: OnlineOrderDeliveryType;
  items: OnlineOrderItem[];
  subtotalCents: number;
  totalCents: number;
  currency: string;
  /** the store's fulfilment branch when the order came in (default branch for the sale) */
  fulfilmentLocationId: string | null;
  /** a POS device has listed it (drives the "new" badge) */
  seen: boolean;
  createdAt: string;
  statusChangedAt: string | null;
  /** set once the order was completed as a sale on a POS */
  linkedSaleId: string | null;
  linkedReceiptNumber: string | null;
  payments: OnlineOrderPayment[];
  paidCents: number;
  balanceCents: number;
  /** what the shop still owes the customer back (absent on an older server = 0) */
  refundDueCents?: number;
  history: OnlineOrderHistoryEntry[];
  /** rider it was shipped with (delivery orders) */
  riderId: string | null;
  riderName: string | null;
  /** stock held out of a branch since the order was confirmed (online_hold movements) — the till
   * can't sell it again; given back on cancel / un-confirm, released into the sale on completion */
  stockHold: OnlineOrderStockHold | null;
};

export type OnlineOrderStockHold = {
  locationId: string;
  items: { productId: string; qty: number }[];
  heldAt: string;
};

/** Move an order one step (forward / back), cancel or reopen it. */
export type OnlineOrderStatusChange = {
  id: string;
  status: OnlineOrderStatus;
  /** SHIPPED only — a local rider; its name is looked up here */
  riderId?: string | null;
  /** branch to hold the stock at, for a session with no branch of its own (e.g. Super Admin) when
   * the store has no fulfilment branch either — see requireActiveSession */
  storefrontId?: string | null;
};

export type RecordOnlineOrderPaymentInput = {
  orderId: string;
  paymentMethodId: string;
  amountCents: number;
  reference: string | null;
  notes: string | null;
};

/** New quantities for an order's existing lines; a line left out is removed. Only while
 * pending/confirmed with no payment recorded. */
export type EditOnlineOrderItemsInput = {
  orderId: string;
  items: { productId: string; variantKey: string | null; qty: number }[];
};

export type OnlineOrderFulfilmentInput = {
  orderId: string;
  deliveryType: OnlineOrderDeliveryType;
  deliveryAddress: string | null;
  /** one of the store's active delivery options (sets the fee); null = fee to be arranged (0) */
  deliveryMethodId: string | null;
};

/** "Complete" — turns a handed-over web order into a completed POS sale. */
export type ConvertOnlineOrderInput = {
  orderId: string;
  /** only for a branch-less session (e.g. Super Admin) — see requireActiveSession */
  storefrontId: string | null;
  /** whatever is still owed, paid now — recorded on the order first, then carried to the sale with
   * the others. Null when the order is already fully paid. */
  finalPayment: { paymentMethodId: string; amountCents: number; reference: string | null } | null;
};

export type ConvertOnlineOrderResult = {
  saleId: string;
  receiptNumber: string | null;
  grandTotalCents: number;
  /** who the sale was recorded for */
  customerLabel: string;
  /** set for a delivery order — the delivery note created on the sale */
  deliveryNoteNumber: string | null;
  /** the sale is recorded, but the cloud order couldn't be marked (offline?) — tell the user */
  linkWarning: string | null;
};

export type OnlineOrderListQuery = {
  statuses: OnlineOrderStatus[] | "ALL";
  page: number;
  /** order number, customer name, phone or email */
  search: string | null;
  /** placed on/after (ISO instant) */
  from: string | null;
  /** placed before (ISO instant) */
  to: string | null;
};

export type OnlineOrderList = {
  orders: OnlineOrder[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<OnlineOrderStatus, number>;
  unseen: number;
};

export type OnlineOrderSummary = {
  /** orders still waiting for the shop (status NEW) */
  newCount: number;
  /** orders no POS has looked at yet */
  unseen: number;
  latestUnseen: OnlineOrder[];
};
