import type { CatalogueProduct } from "@shared/types/catalogue";
import { getCurrentEmployeeId } from "@main/services/auth-service";
import { downloadProductImage } from "@main/services/image-service";
import { API_BASE_URL } from "@main/services/license-service";
import { getCloudIdentity, resolveCloudRef } from "@main/services/sync-engine";

/** Create Product's "Search the catalogue": products other businesses already set up, from SERVER's
 * shared catalogue (lib/product-catalogue.ts). Needs the internet; a pick only fills the form. */
export async function searchCatalogue(query: string): Promise<CatalogueProduct[]> {
  const identity = getCloudIdentity();
  if (!identity) throw new Error("This PC hasn't finished activating yet, so it can't search the catalogue.");
  const employeeId = getCurrentEmployeeId();
  if (!employeeId) throw new Error("Sign in first");
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/order-requests/catalogue/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...identity, employeeId: resolveCloudRef("employees", employeeId), input: { query } }),
      signal: AbortSignal.timeout(15_000)
    });
  } catch {
    throw new Error("No internet: the catalogue can't be searched right now.");
  }
  const data = (await response.json().catch(() => null)) as CatalogueProduct[] | { error?: string } | null;
  if (!response.ok || !Array.isArray(data)) {
    throw new Error((data && !Array.isArray(data) && data.error) || "The catalogue couldn't be searched");
  }
  return data;
}

/** A picked catalogue product's photo, saved as this PC's own product image (a relative path, the
 * same kind "Upload Image" stores). Null when it can't be fetched: the product saves without it. */
export async function downloadCatalogueImage(url: string): Promise<string | null> {
  try {
    return await downloadProductImage(url);
  } catch {
    return null;
  }
}
