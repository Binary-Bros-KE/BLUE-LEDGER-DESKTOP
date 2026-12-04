import { getDatabase } from "@main/database/connection";
import type { AfterSalesCase } from "@shared/types/after-sales";
export type AfterSalesRow = {
  id: string;
  tenant_id: string;
  created_at: string;
  updated_at: string;
  sync_status: string;
  synced_updated_at: string | null;
  service_number: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  individual_name: string;
  individual_phone: string;
  product_id: string;
  product_name: string;
  product_sku: string;
  date_received: string;
  purchase_receipt_date: string;
  warranty_status: string;
  product_issue: string;
  how_to_repair: string;
  cost_covered_by: string;
  date_repaired: string | null;
  return_to_customer_date: string | null;
  remarks: string;
  status: string;
  history: string;
};
export function findAfterSalesRow(id: string): AfterSalesRow | undefined {
  return getDatabase().prepare("SELECT * FROM after_sales WHERE id = ?").get(id) as
    AfterSalesRow | undefined;
}
export function mapAfterSalesRow(row: AfterSalesRow): AfterSalesCase {
  return {
    id: row.id,
    serviceNumber: row.service_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    individualName: row.individual_name,
    individualPhone: row.individual_phone,
    productId: row.product_id,
    productName: row.product_name,
    productSku: row.product_sku,
    dateReceived: row.date_received,
    purchaseReceiptDate: row.purchase_receipt_date,
    warrantyStatus: row.warranty_status as AfterSalesCase["warrantyStatus"],
    productIssue: row.product_issue,
    howToRepair: row.how_to_repair,
    costCoveredBy: row.cost_covered_by as AfterSalesCase["costCoveredBy"],
    dateRepaired: row.date_repaired,
    returnToCustomerDate: row.return_to_customer_date,
    remarks: row.remarks,
    status: row.status as AfterSalesCase["status"],
    history: JSON.parse(row.history),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: row.sync_status
  };
}
export function saveAfterSalesRow(tenantId: string, c: AfterSalesCase): AfterSalesCase {
  getDatabase()
    .prepare(
      `INSERT INTO after_sales(id,tenant_id,service_number,customer_id,customer_name,customer_phone,individual_name,individual_phone,product_id,product_name,product_sku,date_received,purchase_receipt_date,warranty_status,product_issue,how_to_repair,cost_covered_by,date_repaired,return_to_customer_date,remarks,status,history,created_at,updated_at,sync_status)
 VALUES(?, ?, ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, ?, ?, 'pending') ON CONFLICT(id) DO UPDATE SET service_number=excluded.service_number,customer_id=excluded.customer_id,customer_name=excluded.customer_name,customer_phone=excluded.customer_phone,individual_name=excluded.individual_name,individual_phone=excluded.individual_phone,product_id=excluded.product_id,product_name=excluded.product_name,product_sku=excluded.product_sku,date_received=excluded.date_received,purchase_receipt_date=excluded.purchase_receipt_date,warranty_status=excluded.warranty_status,product_issue=excluded.product_issue,how_to_repair=excluded.how_to_repair,cost_covered_by=excluded.cost_covered_by,date_repaired=excluded.date_repaired,return_to_customer_date=excluded.return_to_customer_date,remarks=excluded.remarks,status=excluded.status,history=excluded.history,updated_at=excluded.updated_at,sync_status='pending'`
    )
    .run(
      c.id,
      tenantId,
      c.serviceNumber,
      c.customerId,
      c.customerName,
      c.customerPhone,
      c.individualName ?? "",
      c.individualPhone ?? "",
      c.productId,
      c.productName,
      c.productSku,
      c.dateReceived,
      c.purchaseReceiptDate,
      c.warrantyStatus,
      c.productIssue,
      c.howToRepair,
      c.costCoveredBy,
      c.dateRepaired,
      c.returnToCustomerDate,
      c.remarks,
      c.status,
      JSON.stringify(c.history),
      c.createdAt,
      c.updatedAt
    );
  return mapAfterSalesRow(findAfterSalesRow(c.id)!);
}
