/**
 * A business's own delivery-note form (custom profile feature "formDeliveryNote"), on screen — the
 * same layout as SERVER document-html.ts buildFormDeliveryNoteHtml prints: No. and Date, Customer
 * Details, a No. / Product / Qty table with the total units shipped, Logistic Details (entered when
 * the goods are dispatched), small rider cards, the delivery confirmation and two signature lines.
 * Anything not on record is a blank line to fill by hand. Identical copies: SHARE, APP, DESKTOP.
 */
export type DeliveryLogistics = {
  mode?: string | null;
  vehicleNo?: string | null;
  driverName?: string | null;
  /** YYYY-MM-DD */
  deliveryDate?: string | null;
  /** HH:MM, 24-hour */
  deliveryTime?: string | null;
  /** The customer's contact numbers (secondary optional). */
  customerPhone?: string | null;
  customerPhone2?: string | null;
  /** Who to call about the transport (secondary optional). */
  contactPhone?: string | null;
  contactPhone2?: string | null;
};

export type FormDeliveryNoteData = {
  deliveryNoteNumber: string;
  dateLabel: string;
  recipientName: string;
  customerName?: string | null;
  deliveryAddress: string;
  town: string | null;
  country: string | null;
  deliveryNotes: string | null;
  riderName: string | null;
  riderPhone?: string | null;
  riderVehicleDescription: string | null;
  otherRiderDetails?: Array<{ name: string; phone?: string | null; vehicleDescription: string | null }>;
  goods?: Array<{ name: string; detail: string | null; quantity: string }>;
  logistics?: DeliveryLogistics | null;
  plannedDeliveryDate?: string | null;
  isDelivered: boolean;
};

const BLUE = "#0b3d91";

export function formDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const day = value.slice(0, 10).split("-");
  return day.length === 3 ? `${day[2]}/${day[1]}/${day[0]}` : null;
}

/** "14:30" → "2:30 PM". */
export function formTime(value: string | null | undefined): string | null {
  const match = value?.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  return `${hours % 12 || 12}:${match[2]} ${hours < 12 ? "AM" : "PM"}`;
}

/** The units shipped: every line's quantity added up ("2.5 kg" counts 2.5). */
export function totalUnits(goods: Array<{ quantity: string }>): string {
  const total = goods.reduce((sum, good) => sum + (Number.parseFloat(good.quantity) || 0), 0);
  return String(Math.round(total * 1000) / 1000);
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

/** Label above, value below: for values too long to share a line. */
function Stacked({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="py-1">
      <span className="block text-[11px] text-black/60">{label}</span>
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
    ? [{ name: note.riderName, phone: note.riderPhone ?? null, vehicleDescription: note.riderVehicleDescription }, ...(note.otherRiderDetails ?? [])]
    : [];
  const goods = note.goods ?? [];
  const logistics = note.logistics ?? {};
  const deliveryDate = formDate(logistics.deliveryDate) ?? formDate(note.plannedDeliveryDate);
  const time = formTime(logistics.deliveryTime);

  return (
    <div className="bg-white font-sans text-[13px] text-black" data-no-relabel>
      <div className="mx-auto w-4/5 rounded-lg py-2 text-center text-xl font-extrabold tracking-wide text-white" style={{ background: BLUE }}>
        DELIVERY NOTE
      </div>

      <div className="mt-3 space-y-1.5">
        <div className="flex items-end gap-2">
          <span className="w-32 flex-none">Delivery Note No.:</span>
          <Line value={note.deliveryNoteNumber} />
        </div>
        <div className="flex items-end gap-2">
          <span className="w-32 flex-none">Date:</span>
          <Line value={formDate(note.dateLabel)} />
        </div>
      </div>

      <Section title="Customer Details">
        <Stacked label="Customer Name" value={note.customerName ?? note.recipientName} />
        <Stacked label="Customer Location" value={[note.deliveryAddress, note.town, note.country].filter(Boolean).join(", ")} />
        <Stacked label="Contact" value={logistics.customerPhone} />
        {logistics.customerPhone2 && <Stacked label="Secondary Contact" value={logistics.customerPhone2} />}
        {note.customerName && note.recipientName && note.recipientName !== note.customerName && <Stacked label="Received By" value={note.recipientName} />}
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
            <tr className="border-t-[1.5px] font-extrabold" style={{ borderColor: BLUE }}>
              <td className="border-r" style={{ borderColor: BLUE }} />
              <td className="border-r px-2 py-1.5 text-right" style={{ borderColor: BLUE }}>
                Total
              </td>
              <td className="px-2 py-1.5 text-center">{totalUnits(goods)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <Section title="Logistic Details">
        <Row label="Delivery Mode" value={logistics.mode} />
        <Row label="Vehicle No." value={logistics.vehicleNo} />
        <Row label="Driver Name" value={logistics.driverName} />
        <Row label="Contact" value={logistics.contactPhone} />
        {logistics.contactPhone2 && <Row label="Secondary Contact" value={logistics.contactPhone2} />}
        <Row label="Delivery Date" value={deliveryDate} />
        <div className="flex items-end gap-2 py-1">
          <span className="w-28 flex-none">Time of Delivery</span>
          <span>:</span>
          {time ? <Line value={time} /> : (
            <>
              <span className="block min-h-[1.25rem] w-24 border-b border-black/70" />
              <span>AM / PM</span>
            </>
          )}
        </div>
        {note.deliveryNotes && <Row label="Notes" value={note.deliveryNotes} />}
        {note.isDelivered && <p className="pt-1 text-right text-[11px] font-extrabold text-green-700">DELIVERED</p>}
      </Section>

      {riders.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          {riders.map((rider, index) => (
            <div key={index} className="rounded-md border border-black/15 px-2 py-1.5 text-[11px] leading-snug text-black/70">
              <span className="block text-[10px] font-bold tracking-wide text-black/45 uppercase">{riders.length > 1 ? `Rider ${index + 1}` : "Rider"}</span>
              <span className="block font-bold text-black">{rider.name}</span>
              {rider.phone && <span className="block">{rider.phone}</span>}
              {rider.vehicleDescription && <span className="block">{rider.vehicleDescription}</span>}
            </div>
          ))}
        </div>
      )}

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
