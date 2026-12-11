import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "@renderer/shared/components/Modal";
import { FormDeliveryNote, formDate } from "@renderer/shared/components/FormDeliveryNote";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { useAppStore } from "@renderer/shared/stores/app-store";
import { hasProfileFeature } from "@shared/lib/custom-profiles";
import type { OrderDeliveryNotePreview as PreviewNote } from "@shared/types/order-request";

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="flex justify-between gap-4 border-b border-dotted border-line py-1 text-sm">
      <span className="font-semibold text-muted">{label}</span>
      <span className="text-right font-bold text-ink" data-no-relabel>
        {value}
      </span>
    </div>
  );
}

/** The delivery note of an order still waiting for approval (SERVER previews it from the order: nothing
 * is issued until it's approved and dispatched), so the approver sees what will go out. */
export function OrderDeliveryNotePreview({ orderId, onClose }: { orderId: string; onClose: () => void }): React.JSX.Element {
  const formNote = useAppStore((state) => hasProfileFeature(state.context?.tenant.customProfiles, "formDeliveryNote"));
  const [note, setNote] = useState<PreviewNote | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.blueLedger.orderRequest
      .previewDeliveryNote(orderId)
      .then((result) => {
        if (!cancelled) setNote(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err, "Could not load the delivery note"));
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  return (
    <Modal open onClose={onClose} title="Delivery note" description="Preview: it is issued when the order is approved." widthClassName="max-w-2xl">
      {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{error}</p>}
      {!note && !error && (
        <p className="flex items-center justify-center gap-2 py-8 text-sm font-semibold text-muted">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading…
        </p>
      )}
      {note &&
        (formNote ? (
          <div className="rounded-lg border border-line bg-white p-5">
            <FormDeliveryNote note={note} />
          </div>
        ) : (
          <div className="rounded-lg border border-line bg-white p-5">
            <p className="text-lg font-extrabold text-ink">{note.businessName}</p>
            <Row label="Delivery note" value={note.deliveryNoteNumber} />
            <Row label={note.sourceDocumentLabel} value={note.sourceDocumentNumber} />
            <Row label="Customer" value={note.customerName} />
            <Row label="Recipient" value={note.recipientName} />
            <Row label="Address" value={[note.deliveryAddress, note.town, note.country].filter(Boolean).join(", ")} />
            <Row label="Delivery date" value={formDate(note.plannedDeliveryDate)} />
            <Row label="Notes" value={note.deliveryNotes} />
            <Row label="Rider" value={note.riderName} />
            {(note.goods ?? []).length > 0 && (
              <div className="mt-3">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Goods</p>
                {(note.goods ?? []).map((good, index) => (
                  <div key={index} className="flex justify-between gap-4 border-b border-dotted border-line py-1 text-sm" data-no-relabel>
                    <span className="font-bold text-ink">{good.name}</span>
                    <span className="font-bold text-primary">{good.quantity}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
    </Modal>
  );
}
