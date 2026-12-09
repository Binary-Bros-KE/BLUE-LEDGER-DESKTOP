import { randomUUID } from "node:crypto";
import { getDatabase } from "@main/database/connection";
import { displayLine } from "@shared/lib/product-units";
import type { DeliveryGoodsLine, DeliveryLogistics, DeliveryRiderDetails, SaleDelivery } from "@shared/types/sale";

export type DeliveryNoteRow = {
  id: string;
  tenant_id: string;
  delivery_note_number: string;
  sale_id: string | null;
  quotation_id: string | null;
  rider_id: string | null;
  rider_name: string | null;
  rider_phone: string | null;
  rider_company: string | null;
  rider_vehicle_description: string | null;
  /** JSON array of rider ids going out with the main one (migration 120). */
  other_rider_ids: string;
  /** Migration 124: the Logistic Details as JSON, or null. */
  logistics_json: string | null;
  recipient_name: string;
  country: string | null;
  town: string | null;
  physical_address: string;
  notes: string | null;
  fee_cents: number;
  cost_cents: number;
  is_delivered: number;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
  sync_status: string;
  last_synced_at: string | null;
};

const SELECT_WITH_RIDER = `
  SELECT dn.*, r.name AS rider_name, r.phone AS rider_phone, r.company AS rider_company,
    r.vehicle_description AS rider_vehicle_description
  FROM delivery_notes dn
  LEFT JOIN riders r ON r.id = dn.rider_id
`;

export function findDeliveryNoteRowById(id: string): DeliveryNoteRow | undefined {
  return getDatabase().prepare(`${SELECT_WITH_RIDER} WHERE dn.id = ?`).get(id) as DeliveryNoteRow | undefined;
}

export function findDeliveryNoteRowBySaleId(saleId: string): DeliveryNoteRow | undefined {
  return getDatabase().prepare(`${SELECT_WITH_RIDER} WHERE dn.sale_id = ?`).get(saleId) as
    | DeliveryNoteRow
    | undefined;
}

export function findDeliveryNoteRowByQuotationId(quotationId: string): DeliveryNoteRow | undefined {
  return getDatabase().prepare(`${SELECT_WITH_RIDER} WHERE dn.quotation_id = ?`).get(quotationId) as
    | DeliveryNoteRow
    | undefined;
}

// Returns every matching number, not just the max — see document-number-service.ts's own comment.
export function findMaxDeliveryNoteNumberRow(tenantId: string): string[] {
  return (
    getDatabase()
      .prepare("SELECT delivery_note_number FROM delivery_notes WHERE tenant_id = ? AND delivery_note_number LIKE 'DN-%'")
      .all(tenantId) as Array<{ delivery_note_number: string }>
  ).map((row) => row.delivery_note_number);
}

export function insertDeliveryNoteRow(input: {
  tenantId: string;
  deliveryNoteNumber: string;
  saleId: string | null;
  quotationId: string | null;
  riderId: string | null;
  recipientName: string;
  country: string | null;
  town: string | null;
  physicalAddress: string;
  notes: string | null;
  feeCents: number;
  costCents: number;
}): DeliveryNoteRow {
  const id = `dn_${randomUUID()}`;
  const now = new Date().toISOString();

  getDatabase()
    .prepare(
      `
      INSERT INTO delivery_notes (
        id, tenant_id, delivery_note_number, sale_id, quotation_id, rider_id, recipient_name,
        country, town, physical_address, notes, fee_cents, cost_cents, is_delivered, delivered_at,
        created_at, updated_at, sync_status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, 'pending')
    `
    )
    .run(
      id,
      input.tenantId,
      input.deliveryNoteNumber,
      input.saleId,
      input.quotationId,
      input.riderId,
      input.recipientName,
      input.country,
      input.town,
      input.physicalAddress,
      input.notes,
      input.feeCents,
      input.costCents,
      now,
      now
    );

  const row = findDeliveryNoteRowById(id);
  if (!row) {
    throw new Error("Failed to create delivery note record");
  }
  return row;
}

/** Part of the FK-cleanup required before deleting a held sale — this app has no ON DELETE CASCADE. */
export function deleteDeliveryNoteForSaleRow(saleId: string): void {
  getDatabase().prepare("DELETE FROM delivery_notes WHERE sale_id = ?").run(saleId);
}

/** Part of the FK-cleanup required before deleting a draft quotation — this app has no ON DELETE CASCADE. */
export function deleteDeliveryNoteForQuotationRow(quotationId: string): void {
  getDatabase().prepare("DELETE FROM delivery_notes WHERE quotation_id = ?").run(quotationId);
}

export function setDeliveryNoteDeliveredRow(id: string, delivered: boolean): DeliveryNoteRow {
  const now = new Date().toISOString();
  const db = getDatabase();

  const parent = db.prepare("SELECT sale_id, quotation_id FROM delivery_notes WHERE id = ?").get(id) as
    | { sale_id: string | null; quotation_id: string | null }
    | undefined;
  if (!parent) {
    throw new Error("Delivery note not found");
  }

  db
    .prepare("UPDATE delivery_notes SET is_delivered = ?, delivered_at = ?, updated_at = ? WHERE id = ?")
    .run(delivered ? 1 : 0, delivered ? now : null, now, id);

  // Delivery status lives inside the parent sale/quotation's own nested sync payload (see
  // sync-engine.ts's PAYLOAD_BUILDERS), not as an independent sync unit — migrate.ts's
  // trg_delivery_notes_reenqueue_sale_au/_quotation_au triggers already re-queue the parent for
  // push when is_delivered changes, but queuing alone isn't enough: every device's own pull-side
  // guard for sales/quotations (applySalePulledRow / upsertDocumentHeader) only applies an incoming
  // payload when its updated_at is strictly newer than what's already stored locally. Since this
  // update only ever touched delivery_notes.updated_at, the parent's own updated_at never changed,
  // so a receiving device saw "already same-or-newer" and silently skipped the fresh payload forever
  // — exactly why "mark delivered" never propagated while "mark invoice as paid" (which writes
  // straight to the sale row) always did. Bumping the parent's updated_at here, the same way any
  // other real edit to it would, is what makes the already-correct trigger + payload machinery
  // actually take effect on the receiving end.
  if (parent.sale_id) {
    db.prepare("UPDATE sales SET updated_at = ? WHERE id = ?").run(now, parent.sale_id);
  } else if (parent.quotation_id) {
    db.prepare("UPDATE quotations SET updated_at = ? WHERE id = ?").run(now, parent.quotation_id);
  }

  const row = findDeliveryNoteRowById(id);
  if (!row) {
    throw new Error("Delivery note not found after status update");
  }
  return row;
}

/** The other riders' ids, in the order they were picked (unknown ids dropped). */
export function parseOtherRiderIds(value: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
  } catch {
    return [];
  }
}

/** Each other rider still on this device, in full, in the order they were picked. */
function otherRiderDetails(value: string | null | undefined): DeliveryRiderDetails[] {
  const ids = parseOtherRiderIds(value);
  if (ids.length === 0) return [];
  const rows = getDatabase()
    .prepare(`SELECT id, name, phone, company, vehicle_description FROM riders WHERE id IN (${ids.map(() => "?").join(", ")})`)
    .all(...ids) as Array<{ id: string; name: string; phone: string | null; company: string | null; vehicle_description: string | null }>;
  return ids
    .map((id) => rows.find((rider) => rider.id === id))
    .filter((rider) => rider !== undefined)
    .map((rider) => ({ name: rider.name, phone: rider.phone, company: rider.company, vehicleDescription: rider.vehicle_description }));
}

/** The goods a delivery note carries: its sale's or quotation's lines, with each product's brand and
 * category, in the order they were entered. No prices — the note travels with the goods. */
function deliveryGoods(row: DeliveryNoteRow): DeliveryGoodsLine[] {
  const [table, key, id] = row.sale_id
    ? ["sale_items", "sale_id", row.sale_id]
    : row.quotation_id
      ? ["quotation_items", "quotation_id", row.quotation_id]
      : [null, null, null];
  if (!table || !id) return [];
  const lines = getDatabase()
    .prepare(
      `SELECT i.quantity, i.unit_code, i.unit_factor, i.variant_label, p.name AS product_name, p.brand, c.name AS category_name
       FROM ${table} i
       LEFT JOIN products p ON p.id = i.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE i.${key} = ?
       ORDER BY i.rowid`
    )
    .all(id) as Array<{
    quantity: number;
    unit_code: string | null;
    unit_factor: number | null;
    variant_label: string | null;
    product_name: string | null;
    brand: string | null;
    category_name: string | null;
  }>;
  return lines.map((line) => {
    const shown = displayLine({ quantity: line.quantity, unitPriceCents: 0, unitCode: line.unit_code, unitFactor: line.unit_factor });
    const name = line.product_name ?? "Unknown product";
    return {
      name: line.variant_label ? `${name} — ${line.variant_label}` : name,
      // No brand / category line any more (client 2026-12-10: shorter delivery notes).
      detail: null,
      quantity: `${shown.quantity}${shown.unitSuffix ? ` ${shown.unitSuffix}` : ""}`
    };
  });
}

/** The customer on the note's sale or quotation, when it has one. */
function deliveryCustomerName(row: DeliveryNoteRow): string | null {
  const parent: [string, string] | null = row.sale_id ? ["sales", row.sale_id] : row.quotation_id ? ["quotations", row.quotation_id] : null;
  if (!parent) return null;
  const found = getDatabase()
    .prepare(`SELECT c.name FROM ${parent[0]} p JOIN customers c ON c.id = p.customer_id WHERE p.id = ?`)
    .get(parent[1]) as { name: string } | undefined;
  return found?.name ?? null;
}

/** The Logistic Details stored with a note (migration 124), or null. */
export function parseLogistics(value: string | null | undefined): DeliveryLogistics | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" ? (parsed as DeliveryLogistics) : null;
  } catch {
    return null;
  }
}

export function mapDeliveryNoteRow(row: DeliveryNoteRow): SaleDelivery {
  return {
    id: row.id,
    deliveryNoteNumber: row.delivery_note_number,
    riderId: row.rider_id,
    riderName: row.rider_name,
    riderPhone: row.rider_phone,
    riderCompany: row.rider_company,
    riderVehicleDescription: row.rider_vehicle_description,
    otherRiderDetails: otherRiderDetails(row.other_rider_ids),
    goods: deliveryGoods(row),
    customerName: deliveryCustomerName(row),
    createdAt: row.created_at,
    logistics: parseLogistics(row.logistics_json),
    recipientName: row.recipient_name,
    country: row.country,
    town: row.town,
    physicalAddress: row.physical_address,
    notes: row.notes,
    feeCents: row.fee_cents,
    costCents: row.cost_cents,
    isDelivered: row.is_delivered === 1,
    deliveredAt: row.delivered_at
  };
}
