import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Boxes, Loader2 } from "lucide-react";
import { ReportExportMenu } from "@renderer/shared/components/ReportExportMenu";
import { ReportStorefrontFilter } from "@renderer/shared/components/ReportStorefrontFilter";
import { usePermissions } from "@renderer/shared/hooks/use-permissions";
import { useSellingValueOnly } from "@renderer/shared/hooks/use-selling-value-only";
import { useReportLocationFilter } from "@renderer/shared/hooks/use-report-location-filter";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents } from "@renderer/shared/lib/money";
import { showErrorToast } from "@renderer/shared/lib/toast";
import type { InventoryReportData, LocationInventorySection as LocationInventorySectionData, LocationProductRow } from "@shared/types/inventory-report";
import type { ReportExportRequest, ReportExportSection } from "@shared/types/report-export";
import { OverviewCard } from "./reports/FinancialOverviewCards";
import { InventoryStockValueSection } from "./reports/InventoryStockValueSection";
import { StockValueByLocationSection } from "./reports/StockValueByLocationSection";
import { LocationInventorySection } from "./reports/LocationInventorySection";
import { ProductDetailModal } from "./reports/ProductDetailModal";
import { StockAsOfDateSection } from "./reports/StockAsOfDateSection";
import { cn } from "@renderer/shared/lib/cn";

function money(cents: number): string {
  return formatCents(cents);
}

function percentOf(cents: number, totalCents: number): string {
  return `${(totalCents > 0 ? (cents / totalCents) * 100 : 0).toFixed(1)}%`;
}

function productRowTone(row: LocationProductRow, isMainStore: boolean): "danger" | "warning" | undefined {
  if (isMainStore) {
    if (row.storefrontIsOutOfStock) return "danger";
    if (row.storefrontIsLow || row.isLow || row.isOutOfStock) return "warning";
    return undefined;
  }
  if (row.isOutOfStock) return "danger";
  if (row.isLow) return "warning";
  return undefined;
}

/** One location's own tiles + product table, as export sections — reused both for the full,
 * every-location report and for a single storefront's own scoped export button. sellingOnly (custom
 * profile feature "sellingValueOnly"): selling price and value only, no cost or margin. */
function buildLocationExportSections(section: LocationInventorySectionData, sellingOnly: boolean): ReportExportSection[] {
  const showMainStoreReference = !section.isMainStore && section.products.some((p) => p.mainStoreQuantity !== null);

  const columns = [
    { key: "product", header: "Product" },
    { key: "category", header: "Category" },
    ...(showMainStoreReference
      ? [
          { key: "mainStoreQty", header: "Qty in Main Store", align: "right" as const },
          { key: "allocated", header: "Allocated to This Shop", align: "right" as const }
        ]
      : []),
    { key: "qty", header: section.isMainStore ? "Qty in Store" : "Qty Available Here", align: "right" as const },
    ...(section.isMainStore ? [{ key: "storefrontQty", header: "Qty in Storefronts", align: "right" as const }] : []),
    ...(sellingOnly
      ? [{ key: "unitPrice", header: "Unit Price", align: "right" as const }]
      : [
          { key: "unitCost", header: "Unit Cost", align: "right" as const },
          { key: "value", header: "Value (Buying)", align: "right" as const }
        ]),
    { key: "retail", header: "Value (Selling)", align: "right" as const },
    ...(sellingOnly ? [] : [{ key: "margin", header: "Margin", align: "right" as const }]),
    { key: "percent", header: "%", align: "right" as const }
  ];

  const rawLocationSections: Array<ReportExportSection | false> = [
    {
      type: "tiles",
      title: `${section.locationName}${section.isMainStore ? " (Main Store)" : ""}`,
      tiles: [
        { label: "Products", value: String(section.productCount) },
        { label: "Low Stock", value: String(section.lowStockCount) },
        { label: "Out of Stock", value: String(section.outOfStockCount) },
        ...(sellingOnly ? [] : [{ label: "Stock Value (Buying)", value: money(section.stockValueCents) }]),
        { label: "Stock Value (Selling)", value: money(section.retailValueCents) }
      ]
    },
    section.products.length > 0 && {
      type: "table",
      title: `${section.locationName} — Products`,
      columns,
      rows: section.products.map((row) => {
        const tone = productRowTone(row, section.isMainStore);
        return {
          product: row.productName,
          category: row.categoryName ?? "—",
          mainStoreQty: row.mainStoreQuantity !== null ? String(row.mainStoreQuantity) : "—",
          allocated: row.allocatedToThisStorefront !== null ? String(row.allocatedToThisStorefront) : "—",
          qty: String(row.quantity),
          storefrontQty: row.storefrontTotalQuantity !== null ? String(row.storefrontTotalQuantity) : "—",
          unitCost: money(row.buyingPriceCents),
          unitPrice: money(row.sellingPriceCents),
          // This location's own stock only, so the table adds up to its Stock Value tiles above.
          value: money(row.ownValueCents),
          retail: money(row.ownRetailValueCents),
          margin: money(row.ownRetailValueCents - row.ownValueCents),
          percent: sellingOnly
            ? percentOf(row.ownRetailValueCents, section.retailValueCents)
            : percentOf(row.ownValueCents, section.stockValueCents),
          ...(tone ? { _tone: tone } : {})
        };
      })
    }
  ];
  return rawLocationSections.filter((entry): entry is ReportExportSection => Boolean(entry));
}

type InventoryReportTab = "live" | "as-of-date";

export function InventoryReportRoute(): React.JSX.Element {
  const { can } = usePermissions();
  const canExport = can("reports", "export");
  const locationFilter = useReportLocationFilter();
  const sellingOnly = useSellingValueOnly();
  const [activeTab, setActiveTab] = useState<InventoryReportTab>("live");
  const [data, setData] = useState<InventoryReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab !== "live") return undefined;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await window.blueLedger.report.inventoryData({ locationId: locationFilter.locationId });
        if (!cancelled) setData(result);
      } catch (err) {
        if (!cancelled) {
          const message = getErrorMessage(err, "Failed to load the inventory report");
          setError(message);
          showErrorToast(message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTab, locationFilter.locationId]);

  // One export request per location, scoped to just that section — powers the "Export" button on
  // each storefront's own card, distinct from the "export everything" button in the page header.
  const locationExportRequests = useMemo<Map<string, ReportExportRequest>>(() => {
    if (!data) return new Map();
    const map = new Map<string, ReportExportRequest>();
    const dateSuffix = new Date().toISOString().slice(0, 10);
    for (const section of data.sections) {
      map.set(section.locationId, {
        module: "reports",
        title: `Inventory Report — ${section.locationName}`,
        sections: buildLocationExportSections(section, sellingOnly),
        orientation: "portrait",
        fileBaseName: `InventoryReport_${section.locationName.replace(/[^a-z0-9]+/gi, "_")}_${dateSuffix}`
      });
    }
    return map;
  }, [data, sellingOnly]);

  const reportExportRequest = useMemo<ReportExportRequest | null>(() => {
    if (!data) return null;

    const locationSections: ReportExportSection[] = data.sections.flatMap((section) => buildLocationExportSections(section, sellingOnly));
    const retailByLocation = data.locationValueBreakdown.reduce((sum, entry) => sum + entry.retailValueCents, 0);
    const retailByCategory = data.categoryValueBreakdown.reduce((sum, entry) => sum + entry.retailValueCents, 0);

    const rawSections: Array<ReportExportSection | false> = [
      {
        type: "cards",
        title: "Inventory Overview",
        cards: [
          {
            tone: "primary",
            label: "Total Products",
            value: String(data.overview.distinctProductCount),
            caption: "Distinct products, across Main Store and every storefront"
          },
          { tone: "teal", label: "Total Units On Hand", value: String(data.overview.totalUnits), caption: "Every unit, everywhere it's held" },
          {
            tone: "warning",
            label: "Low Stock",
            value: String(data.overview.lowStockProductCount),
            caption: "Distinct products low anywhere — store or storefront"
          },
          {
            tone: "danger",
            label: "Out of Stock",
            value: String(data.overview.outOfStockProductCount),
            caption: "Distinct products at zero anywhere — store or storefront"
          },
          ...(sellingOnly
            ? []
            : [{ tone: "success" as const, label: "Stock Value (Buying)", value: money(data.overview.totalStockValueCents), caption: "Every unit, at buying price" }]),
          {
            tone: "teal",
            label: "Stock Value (Selling)",
            value: money(data.overview.totalRetailValueCents),
            caption: sellingOnly ? "Every unit, at selling price" : "The same units, at selling price"
          }
        ]
      },
      data.locationValueBreakdown.length > 0 && {
        type: "table",
        title: "Stock Value by Location",
        columns: [
          { key: "location", header: "Location" },
          { key: "units", header: "Units", align: "right" },
          ...(sellingOnly ? [] : [{ key: "value", header: "Value (Buying)", align: "right" as const }]),
          { key: "retail", header: "Value (Selling)", align: "right" },
          { key: "percent", header: "% of Total", align: "right" }
        ],
        rows: data.locationValueBreakdown.map((entry) => ({
          location: entry.isMainStore ? `${entry.locationName} (Main Store)` : entry.locationName,
          units: String(entry.totalUnits),
          value: money(entry.valueCents),
          retail: money(entry.retailValueCents),
          percent: sellingOnly ? percentOf(entry.retailValueCents, retailByLocation) : `${entry.percentOfTotal.toFixed(1)}%`
        }))
      },
      data.categoryValueBreakdown.length > 0 && {
        type: "table",
        title: "Stock Value by Category",
        columns: [
          { key: "category", header: "Category" },
          { key: "units", header: "Units", align: "right" },
          ...(sellingOnly ? [] : [{ key: "value", header: "Value (Buying)", align: "right" as const }]),
          { key: "retail", header: "Value (Selling)", align: "right" },
          { key: "percent", header: "% of Total", align: "right" }
        ],
        rows: data.categoryValueBreakdown.map((entry) => ({
          category: entry.name,
          units: String(entry.quantity),
          value: money(entry.valueCents),
          retail: money(entry.retailValueCents),
          percent: sellingOnly ? percentOf(entry.retailValueCents, retailByCategory) : `${entry.percentOfTotal.toFixed(1)}%`
        }))
      },
      ...locationSections
    ];
    const sections = rawSections.filter((section): section is ReportExportSection => Boolean(section));

    return {
      module: "reports",
      title: "Inventory Report",
      sections,
      orientation: "portrait",
      fileBaseName: `InventoryReport_${new Date().toISOString().slice(0, 10)}`
    };
  }, [data, sellingOnly]);

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="mt-6 space-y-5 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal">Insights</p>
          <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold">
            <Boxes className="size-5 text-primary" aria-hidden="true" />
            Inventory Report
          </h2>
          <p className="mt-1 text-xs font-semibold text-muted">
            Stock on hand, low and out-of-stock alerts, stock value, and movement history — Main Store first, then each
            storefront, however your stock is organized.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <ReportStorefrontFilter filter={locationFilter} />
          {activeTab === "live" && canExport && reportExportRequest && <ReportExportMenu request={reportExportRequest} />}
        </div>
      </div>

      <div className="flex gap-2 border-b border-line">
        {(
          [
            { key: "live", label: "Live" },
            { key: "as-of-date", label: "As Of Date" }
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              "border-b-2 px-1 pb-2.5 text-sm font-extrabold transition cursor-pointer",
              activeTab === tab.key ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "as-of-date" ? (
        <StockAsOfDateSection locationId={locationFilter.locationId} canExport={canExport} />
      ) : (
        <>
          {error && (
            <div className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-bold text-danger">{error}</div>
          )}

          {loading && !data && (
            <div className="flex min-h-[240px] items-center justify-center text-muted">
              <Loader2 className="size-6 animate-spin" aria-hidden="true" />
            </div>
          )}

          {data && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {!sellingOnly && (
                  <OverviewCard
                    tone="success"
                    label="Stock Value (Buying)"
                    displayValue={money(data.overview.totalStockValueCents)}
                    formula="Every unit, every location, at buying price"
                  />
                )}
                <OverviewCard
                  tone="teal"
                  label="Stock Value (Selling)"
                  displayValue={money(data.overview.totalRetailValueCents)}
                  formula={
                    sellingOnly
                      ? "Every unit, every location, at selling price"
                      : `The same units at selling price · ${money(data.overview.totalRetailValueCents - data.overview.totalStockValueCents)} potential margin`
                  }
                />
                <OverviewCard
                  tone="primary"
                  label="Total Products"
                  displayValue={String(data.overview.distinctProductCount)}
                  formula="Distinct products, across Main Store and every storefront"
                />
                <OverviewCard
                  tone="teal"
                  label="Total Units On Hand"
                  displayValue={String(data.overview.totalUnits)}
                  formula="Every unit, everywhere it's held"
                />
                <OverviewCard
                  tone="warning"
                  label="Low Stock"
                  displayValue={String(data.overview.lowStockProductCount)}
                  formula="Distinct products low anywhere — store or storefront"
                />
                <OverviewCard
                  tone="danger"
                  label="Out of Stock"
                  displayValue={String(data.overview.outOfStockProductCount)}
                  formula="Distinct products at zero anywhere — store or storefront"
                />
              </div>

              <StockValueByLocationSection entries={data.locationValueBreakdown} totalCents={data.overview.totalStockValueCents} />

              <InventoryStockValueSection entries={data.categoryValueBreakdown} />

              <div className="space-y-4">
                {data.sections.map((section) => (
                  <LocationInventorySection
                    key={section.locationId}
                    section={section}
                    onSelectProduct={setSelectedProductId}
                    exportRequest={canExport ? (locationExportRequests.get(section.locationId) ?? null) : null}
                  />
                ))}
              </div>

              <ProductDetailModal productId={selectedProductId} sections={data.sections} onClose={() => setSelectedProductId(null)} />
            </>
          )}
        </>
      )}
    </motion.div>
  );
}
