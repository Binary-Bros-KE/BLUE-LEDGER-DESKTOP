import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Modal } from "@renderer/shared/components/Modal";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { showErrorToast } from "@renderer/shared/lib/toast";
import type { OrderRequestDetail } from "@shared/types/order-request";

/** A photo shrunk before upload (at most 1600px, JPEG): SERVER re-encodes it again either way. */
async function shrinkPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8);
}

function ProofThumb({ orderId, proofId, onOpen, onRemove }: { orderId: string; proofId: string; onOpen: (url: string) => void; onRemove: (() => void) | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    window.blueLedger.orderRequest
      .proofImage(orderId, proofId)
      .then((dataUrl) => {
        if (!cancelled) setUrl(dataUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [orderId, proofId]);

  return (
    <div className="relative h-28 w-24 overflow-hidden rounded-lg border border-line bg-soft">
      {url ? (
        <button type="button" onClick={() => onOpen(url)} className="block size-full" aria-label="View photo">
          <img src={url} alt="Signed delivery note" className="size-full object-cover" />
        </button>
      ) : (
        <div className="grid size-full place-items-center">
          <Loader2 className="size-4 animate-spin text-muted" aria-hidden="true" />
        </div>
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label="Remove photo" className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-ink/70 text-white">
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/**
 * Photos of the signed delivery note (custom profile feature "deliveryProof"): the stock location
 * scans or photographs the signed note and attaches it. Until one is attached the order can't be
 * marked delivered or completed (SERVER enforces it too).
 */
export function DeliveryProofs({ order, onChanged }: { order: OrderRequestDetail; onChanged: (order: OrderRequestDetail) => void }): React.JSX.Element | null {
  const proofs = order.deliveryProofs ?? [];
  const canAttach = Boolean(order.actions.attachProof);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);

  if (!order.proofRequired || !["released", "delivered", "completed"].includes(order.status)) return null;
  // A completed order shows its photos, if any, never the prompt.
  if (order.status === "completed" && proofs.length === 0) return null;

  async function act(action: () => Promise<OrderRequestDetail>): Promise<void> {
    setBusy(true);
    try {
      onChanged(await action());
    } catch (err) {
      showErrorToast(getErrorMessage(err, "That didn't go through"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`rounded-lg border p-3 ${proofs.length === 0 ? "border-warning/40 bg-warning/10" : "border-line"}`}>
      <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Signed delivery note</p>
      {proofs.length === 0 && (
        <p className="mt-1 text-xs font-semibold text-ink">
          Please upload the signed delivery note to complete.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        {proofs.map((proof) => (
          <ProofThumb
            key={proof.id}
            orderId={order.id}
            proofId={proof.id}
            onOpen={setViewing}
            onRemove={canAttach && !busy ? () => void act(() => window.blueLedger.orderRequest.removeProof(order.id, proof.id)) : null}
          />
        ))}
        {canAttach && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void act(async () => window.blueLedger.orderRequest.addProof(order.id, await shrinkPhoto(file)));
              }}
            />
            <Button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft disabled:opacity-50"
            >
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : <Camera className="mr-1.5 size-4" aria-hidden="true" />}
              {proofs.length === 0 ? "Attach signed note photo" : "Add another photo"}
            </Button>
          </>
        )}
      </div>

      {viewing && (
        <Modal open onClose={() => setViewing(null)} title="Signed delivery note">
          <img src={viewing} alt="Signed delivery note" className="max-h-[75vh] w-full object-contain" />
        </Modal>
      )}
    </div>
  );
}
