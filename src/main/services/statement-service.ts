import { redactDocumentStorefront } from "@shared/lib/document-privacy";
import * as customerRepository from "@main/database/repositories/customer-repository";
import * as saleRepository from "@main/database/repositories/sale-repository";
import { requirePermission } from "@main/services/auth-service";
import { getCurrentTenant } from "@main/services/tenant-service";
import { statementFiltersSchema } from "@shared/schemas/statement";
import type { CustomerStatementViewModel, StatementPaymentEntry } from "@shared/types/statement";

/** SalePayment (sale.ts) names its "who/when" fields receivedBy/receivedAt — normalized here into
 * the one StatementPaymentEntry shape shared with the supplier side. Newest first, matching how the
 * invoice list itself sorts in a history view. */
function toStatementPayments(raw: string): StatementPaymentEntry[] {
  return saleRepository
    .parseSalePayments(raw)
    .map((payment) => ({
      id: payment.id,
      occurredAt: payment.receivedAt,
      amountCents: payment.amountCents,
      paymentMethodName: payment.paymentMethodName,
      reference: payment.reference,
      performedByName: payment.receivedByName
    }))
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
}

/** Ported from report-service.ts's own identical helper — ties a plain YYYY-MM-DD to THIS device's
 * local midnight (never UTC midnight, which would silently shift a boundary invoice into the wrong
 * side of the filter for any timezone ahead of UTC). */
function startOfDayIso(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1).toISOString();
}

function addDaysIso(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const date = new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
  date.setDate(date.getDate() + days);
  return date.toISOString();
}

/** Statement of Account — by default, every invoice this customer hasn't fully paid off yet, across
 * every storefront, with running totals. Client request: also needs to show paid/historical invoices
 * on demand (filters.status) and an optional date range — see statementFiltersSchema. Nothing new to
 * persist either way: this is a pure read/aggregate over the existing sales+customers rows, same
 * query the credit-limit check already uses (findCustomerOutstandingBalanceRow) when filters is left
 * at its "pending" default. */
export function getCustomerStatement(customerId: string, filtersInput: unknown = {}): CustomerStatementViewModel {
  requirePermission("sales", "view");
  const filters = statementFiltersSchema.parse(filtersInput);
  const tenant = getCurrentTenant();

  const customer = customerRepository.findCustomerRowById(customerId);
  if (!customer || customer.tenant_id !== tenant.tenantId) {
    throw new Error("Customer not found");
  }

  const dateFilters = {
    dateFromIso: filters.dateFrom ? startOfDayIso(filters.dateFrom) : null,
    dateToExclusiveIso: filters.dateTo ? addDaysIso(filters.dateTo, 1) : null
  };

  const rawInvoiceRows = saleRepository.findInvoiceRowsForCustomer(tenant.tenantId, customerId, {
    status: filters.status,
    ...dateFilters
  });
  const invoices = rawInvoiceRows.map(saleRepository.mapInvoiceListRow);
  const paymentsByInvoiceId = new Map(rawInvoiceRows.map((row) => [row.id, toStatementPayments(row.payments)]));

  // Header totals must stay a stable, filter-independent fact ("what is genuinely still owed"), not
  // a sum over whatever the "Show" dropdown happens to be displaying — see the identical fix (and its
  // reasoning) in supplier-statement-service.ts's getSupplierStatement.
  const outstandingInvoices =
    filters.status === "pending"
      ? invoices
      : saleRepository
          .findInvoiceRowsForCustomer(tenant.tenantId, customerId, { status: "pending", ...dateFilters })
          .map(saleRepository.mapInvoiceListRow);
  const totalInvoicedCents = outstandingInvoices.reduce((sum, invoice) => sum + invoice.grandTotalCents, 0);
  const totalPaidCents = outstandingInvoices.reduce((sum, invoice) => sum + invoice.amountPaidCents, 0);
  const totalOutstandingCents = outstandingInvoices.reduce((sum, invoice) => sum + invoice.balanceDueCents, 0);

  return redactDocumentStorefront({
    customProfiles: tenant.customProfiles,
    businessName: tenant.businessName,
    physicalAddress: tenant.physicalAddress,
    primaryPhone: tenant.primaryPhone,
    currency: tenant.currency,
    customerId: customer.id,
    customerName: customer.name,
    customerPhone: customer.phone,
    customerEmail: customer.email,
    creditLimitCents: customer.credit_limit_cents,
    generatedAt: new Date().toISOString(),
    filters: { status: filters.status, dateFrom: filters.dateFrom ?? null, dateTo: filters.dateTo ?? null },
    invoices: invoices.map((invoice) => ({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      grandTotalCents: invoice.grandTotalCents,
      amountPaidCents: invoice.amountPaidCents,
      balanceDueCents: invoice.balanceDueCents,
      paymentStatus: invoice.paymentStatus,
      payments: paymentsByInvoiceId.get(invoice.id) ?? []
    })),
    totalInvoicedCents,
    totalPaidCents,
    totalOutstandingCents
  }, tenant.customProfiles);
}
