import { useMayExport } from "@renderer/shared/hooks/use-may-export";
import { presentDocumentPrices } from "@shared/lib/document-prices";
import { Fragment, useEffect, useState } from "react";
import { displayLine } from "@shared/lib/product-units";
import { Eye, Loader2, Printer, Share2 } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { CheckboxField } from "@renderer/shared/components/form-fields";
import { ShareModal } from "@renderer/shared/components/ShareModal";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { formatCents } from "@renderer/shared/lib/money";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { formatDocumentDate } from "@shared/lib/date";
import { groupItemsBySections } from "@shared/lib/document-sections";
import { computeAddedTaxCents, withTaxableServiceCharges } from "@shared/lib/tax-calculation";
import type { Sale } from "@shared/types/sale";
import type { TenantContext } from "@shared/types/tenant";
import { hasProfileFeature } from "@shared/lib/custom-profiles";

function formatDate(value: string | null): string {
  if (!value) return "—";
  try {
    return formatDocumentDate(value);
  } catch {
    return value;
  }
}

/**
 * A read-only invoice summary + Print/Preview/Share actions, all wired to the invoice-specific IPC
 * channels (previewInvoicePdf/printInvoiceDocument) — the compact counterpart to ReceiptPreview, for
 * contexts (like Approvals' cancellation-request view) that need to show an invoice without pulling
 * in InvoicesRoute's full editable detail modal (payments, cancel/void actions, etc.).
 */
export function InvoicePreview({ sale, tenant }: { sale: Sale; tenant: TenantContext }): React.JSX.Element {
  // Custom profile "superAdminExports": only a Super Admin shares a document.
  const mayExport = useMayExport();
  const [printing, setPrinting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Toggleable even after the invoice already exists — see ReceiptPreview's own identical field.
  const [includeTaxBreakdown, setIncludeTaxBreakdown] = useState(sale.includeTaxBreakdown);
  const [togglingTax, setTogglingTax] = useState(false);
  // Custom profile feature "plainOrderDocuments": no tax breakdown or storefront details, never offered.
  const plainDocs = hasProfileFeature(tenant.customProfiles, "plainOrderDocuments");
  const [includeBusinessInfo, setIncludeBusinessInfo] = useState(sale.includeBusinessInfo);
  const [togglingBusinessInfo, setTogglingBusinessInfo] = useState(false);

  useEffect(() => {
    setIncludeTaxBreakdown(sale.includeTaxBreakdown);
    setIncludeBusinessInfo(sale.includeBusinessInfo);
  }, [sale.id, sale.includeTaxBreakdown, sale.includeBusinessInfo]);

  async function handleToggleTaxBreakdown(next: boolean): Promise<void> {
    setTogglingTax(true);
    try {
      await window.blueLedger.sale.setIncludeTaxBreakdown(sale.id, next);
      setIncludeTaxBreakdown(next);
      showSuccessToast(next ? "Tax breakdown will now show on this invoice" : "Tax breakdown hidden on this invoice");
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to update the tax breakdown setting"));
    } finally {
      setTogglingTax(false);
    }
  }

  async function handleToggleBusinessInfo(next: boolean): Promise<void> {
    setTogglingBusinessInfo(true);
    try {
      await window.blueLedger.sale.setIncludeBusinessInfo(sale.id, next);
      setIncludeBusinessInfo(next);
      showSuccessToast(next ? "Storefront information will now show on this invoice" : "Storefront information hidden on this invoice");
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Failed to update the storefront information setting"));
    } finally {
      setTogglingBusinessInfo(false);
    }
  }

  const displayedSale = presentDocumentPrices({ ...sale, includeTaxBreakdown });
  const money = (cents: number | null): string => `${tenant.currency} ${formatCents(cents)}`;

  async function handlePrint(): Promise<void> {
    setPrinting(true);
    setError(null);
    try {
      const result = await window.blueLedger.printer.printInvoiceDocument(sale.id);
      if (result.success) {
        showSuccessToast(result.message);
      } else {
        setError(result.message);
        showErrorToast(result.message);
      }
    } catch (err) {
      const message = getErrorMessage(err, "Failed to print invoice");
      setError(message);
      showErrorToast(message);
    } finally {
      setPrinting(false);
    }
  }

  async function handlePreview(): Promise<void> {
    setPreviewing(true);
    setError(null);
    try {
      await window.blueLedger.printer.previewInvoicePdf(sale.id);
    } catch (err) {
      const message = getErrorMessage(err, "Failed to open preview");
      setError(message);
      showErrorToast(message);
    } finally {
      setPreviewing(false);
    }
  }

  return (
    <div>
      {error && (
        <div className="mb-3 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">
          {error}
        </div>
      )}

      <div className="rounded-lg border-2 border-ink bg-white p-3.5 text-xs text-ink">
        <div className="flex items-start justify-between gap-3">
          <div>
            {includeBusinessInfo && <p className="text-sm font-extrabold">{sale.locationName}</p>}
            {sale.customerName && <p className="mt-0.5 text-[11px] font-semibold text-muted">Bill to: {sale.customerName}</p>}
          </div>
          <p className="flex-none text-sm font-extrabold uppercase tracking-wide">Invoice</p>
        </div>

        <div className="my-2 border-t border-dashed border-line" />
        <p className="text-[10px] leading-relaxed text-muted">
          Invoice: {sale.invoiceNumber ?? "-"}
          <br />
          Date: {formatDate(sale.invoiceDate)} · Due: {formatDate(sale.dueDate)}
          {includeBusinessInfo && (
            <>
              <br />
              Issued by: {sale.employeeName}
            </>
          )}
        </p>

        <table className="mt-2 w-full border-collapse text-[10px]">
          <thead>
            <tr>
              <th className="border border-ink bg-soft px-1.5 py-1 text-left font-extrabold uppercase">Item</th>
              <th className="border border-ink bg-soft px-1.5 py-1 text-center font-extrabold uppercase">Qty</th>
              <th className="border border-ink bg-soft px-1.5 py-1 text-right font-extrabold uppercase">Price</th>
              <th className="border border-ink bg-soft px-1.5 py-1 text-right font-extrabold uppercase">Total</th>
            </tr>
          </thead>
          <tbody>
            {groupItemsBySections(displayedSale.items).map((group) => (
              <Fragment key={group.label ?? "__ungrouped"}>
                {group.label && (
                  <tr>
                    <td colSpan={4} className="border border-ink bg-soft px-1.5 py-1 font-extrabold uppercase">
                      {group.label}
                    </td>
                  </tr>
                )}
                {group.items.map((item) => (
                  <tr key={item.id}>
                    <td className="border border-ink px-1.5 py-1 font-bold">{item.productName}{item.discountAmountCents > 0 && <div className="text-muted">Discount: -{money(item.discountAmountCents)}</div>}</td>
                    <td className="border border-ink px-1.5 py-1 text-center">{displayLine(item).quantity}{item.unitCode ? ` ${item.unitCode}` : ""}</td>
                    <td className="border border-ink px-1.5 py-1 text-right">{money(displayLine(item).unitPriceCents)}</td>
                    <td className="border border-ink px-1.5 py-1 text-right font-bold">{money(item.lineTotalCents)}</td>
                  </tr>
                ))}
                {group.label && (
                  <tr>
                    <td colSpan={3} className="border border-ink px-1.5 py-1 text-right font-bold">
                      {group.label} Subtotal
                    </td>
                    <td className="border border-ink px-1.5 py-1 text-right font-bold">{money(group.subtotalCents)}</td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>

        <table className="mt-2 w-full border-collapse text-[11px]">
          <tbody>
            <tr>
              <td className="border border-ink bg-soft px-1.5 py-1 font-bold">Subtotal</td>
              <td className="border border-ink px-1.5 py-1 text-right">{money(displayedSale.subtotalCents)}</td>
            </tr>
            {sale.discountAmountCents > 0 && (
              <tr>
                <td className="border border-ink bg-soft px-1.5 py-1 font-bold">Discount</td>
                <td className="border border-ink px-1.5 py-1 text-right">-{money(displayedSale.discountAmountCents)}</td>
              </tr>
            )}
            {includeTaxBreakdown && computeAddedTaxCents(withTaxableServiceCharges(sale.items, sale.serviceCharges)) > 0 && (
              <tr>
                <td className="border border-ink bg-soft px-1.5 py-1 font-bold">Total Tax</td>
                <td className="border border-ink px-1.5 py-1 text-right">
                  {money(computeAddedTaxCents(withTaxableServiceCharges(sale.items, sale.serviceCharges)))}
                </td>
              </tr>
            )}
            <tr>
              <td className="border border-ink bg-soft px-1.5 py-1 text-sm font-extrabold">Total</td>
              <td className="border border-ink px-1.5 py-1 text-right text-sm font-extrabold">{money(sale.grandTotalCents)}</td>
            </tr>
            {sale.creditedCents > 0 && (
              <tr>
                <td className="border border-ink px-1.5 py-1 font-bold">Credit Notes</td>
                <td className="border border-ink px-1.5 py-1 text-right">-{money(sale.creditedCents)}</td>
              </tr>
            )}
            <tr>
              <td className="border border-ink px-1.5 py-1 font-bold">Amount Paid</td>
              <td className="border border-ink px-1.5 py-1 text-right">{money(sale.amountPaidCents)}</td>
            </tr>
            <tr>
              <td className="border border-ink bg-danger-soft px-1.5 py-1 font-extrabold text-danger">Balance Due</td>
              <td className="border border-ink bg-danger-soft px-1.5 py-1 text-right font-extrabold text-danger">
                {money(sale.balanceDueCents)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Custom profile feature "plainOrderDocuments": always off, never offered. */}
      {!plainDocs && (
<>
      <div className={cn("mt-3 rounded-lg border border-line bg-soft/60 px-3 py-2.5", togglingTax && "pointer-events-none opacity-60")}>
        <CheckboxField
          label="Include tax information"
          description="Shows the Tax Breakdown section on this invoice's print, download, and share"
          checked={includeTaxBreakdown}
          onChange={(checked) => void handleToggleTaxBreakdown(checked)}
        />
      </div>

      <div className={cn("mt-3 rounded-lg border border-line bg-soft/60 px-3 py-2.5", togglingBusinessInfo && "pointer-events-none opacity-60")}>
        <CheckboxField
          label="Include storefront information"
          description="Shows the shop name, logo, address, contacts and header/footer text on this invoice. Turn off for a fully anonymous invoice."
          checked={includeBusinessInfo}
          onChange={(checked) => void handleToggleBusinessInfo(checked)}
        />
      </div>
</>
)}

      <div className="mt-4 grid grid-cols-3 gap-2">
        <Button
          type="button"
          onClick={() => void handlePrint()}
          disabled={printing}
          className="h-9 border border-line bg-white text-[11px] text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
        >
          {printing ? (
            <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
          )}
          Print
        </Button>
        <Button
          type="button"
          onClick={() => void handlePreview()}
          disabled={previewing}
          className="h-9 border border-line bg-white text-[11px] text-ink shadow-none hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
        >
          {previewing ? (
            <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
          )}
          Preview
        </Button>
        {mayExport && (
        <Button
          type="button"
          onClick={() => setSharing(true)}
          className="h-9 border border-line bg-white text-[11px] text-ink shadow-none hover:bg-soft"
        >
          <Share2 className="mr-1.5 size-3.5" aria-hidden="true" />
          Share
        </Button>
        )}
      </div>

      <ShareModal
        open={sharing}
        onClose={() => setSharing(false)}
        entity="sale"
        entityId={sale.id}
        documentLabel={`Invoice ${sale.invoiceNumber ?? ""}`.trim()}
        customerId={sale.customerId}
        hasDeliveryNote={sale.delivery !== null}
      />
    </div>
  );
}
