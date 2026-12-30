import { useEffect, useState } from "react";
import { Globe, Loader2, Search } from "lucide-react";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents } from "@renderer/shared/lib/money";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { displayPriceCents } from "@shared/lib/product-units";
import type { CatalogueProduct } from "@shared/types/catalogue";

/**
 * Create Product's "Search the catalogue": products other businesses already set up (SERVER
 * lib/product-catalogue.ts, through main's catalogue-service.ts). Picking one only fills the form;
 * nothing is added until it's saved. Needs the internet.
 */
export function CatalogueSearch({
  onPick
}: {
  onPick: (product: CatalogueProduct) => void;
}): React.JSX.Element {
  const currency = useAppStore((state) => state.context?.tenant.currency ?? "KES");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogueProduct[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      setError(null);
      window.blueLedger.catalogue
        .search(term)
        .then((found) => {
          if (!cancelled) setResults(found);
        })
        .catch((err) => {
          if (!cancelled)
            setError(
              getErrorMessage(err, "No internet: the catalogue can't be searched right now.")
            );
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const showResults = query.trim().length >= 2;

  return (
    <div className="rounded-lg border border-accent/25 bg-accent/5 p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-accent">
        <Globe className="size-3.5" aria-hidden="true" />
        Search the catalogue
      </p>
      <div className="relative mt-2">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
          placeholder="Products other shops already set up, e.g. Panadol, Coca Cola 500ml"
          className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-9 text-sm font-semibold text-ink outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15"
        />
        {searching && (
          <Loader2
            className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted"
            aria-hidden="true"
          />
        )}
      </div>
      {showResults && error && <p className="mt-2 text-xs font-bold text-danger">{error}</p>}
      {showResults && !error && results !== null && (
        <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
          {results.length === 0 && !searching && (
            <p className="py-2 text-center text-xs font-semibold text-muted">
              Nothing found. Type it in below.
            </p>
          )}
          {results.map((product) => (
            <button
              key={product.id}
              type="button"
              onClick={() => {
                onPick(product);
                setQuery("");
                setResults(null);
              }}
              className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-line bg-white p-2 text-left transition hover:border-accent"
            >
              {product.image ? (
                <img
                  src={product.image.thumbUrl ?? product.image.url}
                  alt=""
                  className="size-10 flex-none rounded object-cover"
                />
              ) : (
                <span className="grid size-10 flex-none place-items-center rounded bg-soft text-xs font-extrabold text-muted">
                  {product.name.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-ink">{product.name}</span>
                <span className="block truncate text-[11px] font-semibold text-muted">
                  {[
                    product.brand,
                    product.categoryName,
                    product.unitConfig?.priceUnit ?? product.unitOfMeasure,
                    `${product.shopCount} shop${product.shopCount === 1 ? "" : "s"}`
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {product.alreadyYours && (
                  <span className="text-[10px] font-extrabold text-warning">
                    Already in your products
                  </span>
                )}
              </span>
              <span className="flex-none text-right text-xs font-extrabold text-ink">
                {currency}{" "}
                {formatCents(displayPriceCents(product.sellingPriceCents, product.unitConfig))}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
