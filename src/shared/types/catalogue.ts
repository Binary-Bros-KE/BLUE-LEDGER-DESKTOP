import type { ProductUnitConfig } from "@shared/lib/product-units";

/** One product from the shared catalogue (SERVER lib/product-catalogue.ts): what other businesses
 * sell, merged, with the typical (median) prices; never any stock or which shops sell it. */
export type CatalogueProduct = {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  categoryName: string | null;
  description: string | null;
  unitOfMeasure: string | null;
  unitConfig: ProductUnitConfig | null;
  taxType: string;
  pricesTaxInclusive: boolean | null;
  image: { url: string; thumbUrl: string | null } | null;
  sellingPriceCents: number;
  buyingPriceCents: number;
  shopCount: number;
  sameType: boolean;
  alreadyYours: boolean;
};
