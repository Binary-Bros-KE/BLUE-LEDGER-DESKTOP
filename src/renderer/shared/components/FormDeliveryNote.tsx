/**
 * A business's own delivery-note form (custom profile feature "formDeliveryNote"), on screen — the
 * same layout as SERVER document-html.ts buildFormDeliveryNoteHtml prints: Customer Details, a
 * No. / Product / Qty table, Logistic Details, the delivery confirmation and two signature lines.
 * Anything not on record is a blank line to fill by hand. Identical copies: SHARE and APP.
 */
export type FormDeliveryNoteData = {
  businessName: string;
  primaryPhone: string | null;
  deliveryNoteNumber: string;
  dateLabel: string;
  recipientName: string;
  customerName?: string | null;
  deliveryAddress: string;
  town: string | null;
  country: string | null;
  deliveryNotes: string | null;
  riderName: string | null;
  riderCompany: string | null;
  riderVehicleDescription: string | null;
  otherRiderDetails?: Array<{ name: string; company: string | null; vehicleDescription: string | null }>;
  goods?: Array<{ name: string; detail: string | null; quantity: string }>;
  plannedDeliveryDate?: string | null;
  isDelivered: boolean;
  deliveredAt: string | null;
};

const BLUE = "#0b3d91";

function formDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const day = value.slice(0, 10).split("-");
  return day.length === 3 ? `${day[2]}/${day[1]}/${day[0]}` : null;
}

function join(values: Array<string | null | undefined>): string {
  return [...new Set(values.filter((v): v is string => Boolean(v && v.trim())))].join(", ");
}

function Line({ value }: { value: string | null | undefined }) {
  return <span className="block min-h-[1.25rem] flex-1 border-b border-black/70 px-1 font-bold break-words">{value || " "}</span>;
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex items-end gap-2 py-1">
      <span className="w-28 flex-none">{label}</span>
      <span>:</span>
      <Line value={value} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <span className="inline-block rounded-t-md px-3 py-1 text-xs font-extrabold text-white" style={{ background: BLUE }}>
        {title}
      </span>
      <div className="rounded-tr-md rounded-b-md border-[1.5px] px-3 py-2" style={{ borderColor: BLUE }}>
        {children}
      </div>
    </div>
  );
}

export function FormDeliveryNote({ note }: { note: FormDeliveryNoteData }) {
  const riders = note.riderName
    ? [{ name: note.riderName, company: note.riderCompany, vehicleDescription: note.riderVehicleDescription }, ...(note.otherRiderDetails ?? [])]
    : [];
  const goods = note.goods ?? [];
  const emptyRows = Math.max(0, 3 - goods.length);
  const deliveryDate = note.isDelivered ? formDate(note.deliveredAt) : formDate(note.plannedDeliveryDate);

  return (
    <div className="bg-white font-sans text-[13px] text-black" data-no-relabel>
      <div className="mx-auto w-4/5 rounded-lg py-2 text-center text-xl font-extrabold tracking-wide text-white" style={{ background: BLUE }}>
        DELIVERY NOTE
      </div>
      <p className="mt-1 text-center text-[11px] text-black/60">
        {note.businessName}
        {note.primaryPhone ? ` · ${note.primaryPhone}` : ""}
      </p>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="flex items-end gap-1">
          <span className="flex-none">Delivery Note No.:</span>
          <Line value={note.deliveryNoteNumber} />
        </div>
        <div className="flex items-end gap-1">
          <span className="flex-none">Date:</span>
          <Line value={formDate(note.dateLabel)} />
        </div>
      </div>

      <Section title="Customer Details">
        <Row label="Customer Name" value={note.customerName ?? note.recipientName} />
        <Row label="Customer Location" value={join([note.deliveryAddress, note.town, note.country])} />
        {note.customerName && note.recipientName && note.recipientName !== note.customerName && <Row label="Received By" value={note.recipientName} />}
      </Section>

      <div className="mt-3 overflow-hidden rounded-md border-[1.5px]" style={{ borderColor: BLUE }}>
        <table className="w-full border-collapse">
          <thead>
            <tr className="text-left text-white" style={{ background: BLUE }}>
              <th className="w-10 px-2 py-1.5 text-center">No.</th>
              <th className="px-2 py-1.5">Product</th>
              <th className="w-16 px-2 py-1.5 text-center">Qty</th>
            </tr>
          </thead>
          <tbody>
            {goods.map((good, index) => (
              <tr key={index} className="border-t align-top" style={{ borderColor: BLUE }}>
                <td className="border-r px-2 py-1.5 text-center" style={{ borderColor: BLUE }}>
                  {index + 1}
                </td>
                <td className="border-r px-2 py-1.5" style={{ borderColor: BLUE }}>
                  {good.name}
                  {good.detail && <span className="block text-[11px] text-black/55">{good.detail}</span>}
                </td>
                <td className="px-2 py-1.5 text-center font-bold">{good.quantity}</td>
              </tr>
            ))}
            {Array.from({ length: emptyRows }, (_, index) => (
              <tr key={`blank-${index}`} className="border-t" style={{ borderColor: BLUE }}>
                <td className="h-7 border-r" style={{ borderColor: BLUE }} />
                <td className="border-r" style={{ borderColor: BLUE }} />
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Section title="Logistic Details">
        <Row label="Delivery Mode" value={riders.length ? join(riders.map((r) => r.company)) || "Rider" : null} />
        <Row label="Vehicle No." value={join(riders.map((r) => r.vehicleDescription))} />
        <Row label="Driver Name" value={join(riders.map((r) => r.name))} />
        <Row label="Delivery Date" value={deliveryDate} />
        <div className="flex items-end gap-2 py-1">
          <span className="w-28 flex-none">Time of Delivery</span>
          <span>:</span>
          <span className="block min-h-[1.25rem] w-24 border-b border-black/70" />
          <span>AM / PM</span>
        </div>
        {note.deliveryNotes && <Row label="Notes" value={note.deliveryNotes} />}
        {note.isDelivered && <p className="pt-1 text-right text-[11px] font-extrabold text-green-700">DELIVERED</p>}
      </Section>

      <p className="mt-4 text-center text-[12px]">We hereby confirm that the above items have been delivered to the customer at the stated location.</p>
      <div className="mt-8 grid grid-cols-2 gap-6 text-center text-[12px] font-bold">
        <span className="border-t border-black/70 pt-1">Driver&apos;s Signature</span>
        <span className="border-t border-black/70 pt-1">Customer&apos;s Signature</span>
      </div>
      <div className="mt-4 rounded-lg py-1.5 text-center font-serif text-sm font-bold text-white italic" style={{ background: BLUE }}>
        Thank you for your business!
      </div>
    </div>
  );
}
