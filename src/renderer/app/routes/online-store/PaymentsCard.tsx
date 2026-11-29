import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, CreditCard, Loader2, Smartphone, TriangleAlert } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { showErrorToast, showSuccessToast } from "@renderer/shared/lib/toast";
import { readWebPaymentOptions, type PesapalSettingsView, type StoreOwnerView } from "@shared/types/online-store";
import { MpesaSettingsModal } from "../storefronts/MpesaSettingsModal";
import { PesapalSettingsModal } from "./PesapalSettingsModal";

/**
 * How shoppers pay on the website (web_stores.paymentOptionsJson, SERVER lib/web-payments.ts):
 *  - Pay now with M-Pesa — an STK push to this shop's own till, from the M-Pesa settings of the
 *    branch that fulfils website orders. Only offered once that till is set up.
 *  - Card / Airtel Money — Pesapal's hosted checkout on this shop's own Pesapal account
 *    (PesapalSettingsModal). Only offered once that account is connected.
 *  - Pay later — the order arrives unpaid and the shop arranges payment (the original flow).
 * The server always keeps pay later on when no online payment can be offered, so a store never ends
 * up with no way to order.
 */
export function PaymentsCard({
  store,
  canEdit,
  onSaved
}: {
  store: NonNullable<StoreOwnerView["store"]>;
  canEdit: boolean;
  onSaved: (view: StoreOwnerView) => void;
}): React.JSX.Element {
  const saved = readWebPaymentOptions(store.paymentOptionsJson);
  const [mpesaOnline, setMpesaOnline] = useState(saved.mpesaOnline);
  const [payOnDelivery, setPayOnDelivery] = useState(saved.payOnDelivery);
  const [pesapalOn, setPesapalOn] = useState(saved.pesapal);
  const [pesapal, setPesapal] = useState<PesapalSettingsView | null>(null);
  const [pesapalOpen, setPesapalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [till, setTill] = useState<{ locationName: string; configured: boolean } | null>(null);
  const [tillOpen, setTillOpen] = useState(false);

  useEffect(() => {
    setMpesaOnline(saved.mpesaOnline);
    setPayOnDelivery(saved.payOnDelivery);
    setPesapalOn(saved.pesapal);
  }, [saved.mpesaOnline, saved.payOnDelivery, saved.pesapal]);

  useEffect(() => {
    window.blueLedger.onlineStore
      .pesapalGet()
      .then(setPesapal)
      .catch(() => setPesapal(null)); // offline — shown as "checking"; the server re-checks anyway
  }, []);

  const locationId = store.fulfilmentLocationId;
  const checkTill = useCallback(async () => {
    if (!locationId) return;
    try {
      const [locations, { configured }] = await Promise.all([
        window.blueLedger.location.list(),
        window.blueLedger.mpesa.isConfigured(locationId)
      ]);
      const location = locations.find((l) => l.id === locationId);
      setTill({ locationName: location?.locationName ?? "your website branch", configured });
    } catch {
      setTill(null); // offline — the switches still save; the server re-checks the till anyway
    }
  }, [locationId]);

  useEffect(() => {
    void checkTill();
  }, [checkTill]);

  const tillReady = till?.configured ?? false;
  const pesapalReady = pesapal?.configured ?? false;
  const dirty = mpesaOnline !== saved.mpesaOnline || payOnDelivery !== saved.payOnDelivery || pesapalOn !== saved.pesapal;
  const noWay = !payOnDelivery && !(mpesaOnline && tillReady) && !(pesapalOn && pesapalReady);

  async function save(): Promise<void> {
    if (saving || noWay) return;
    setSaving(true);
    try {
      const view = await window.blueLedger.onlineStore.updateConfig({
        paymentOptionsJson: { ...store.paymentOptionsJson, mpesaOnline, payOnDelivery, pesapal: pesapalOn }
      });
      onSaved(view);
      const ways = [mpesaOnline && "M-Pesa", pesapalOn && "card / Airtel Money", payOnDelivery && "pay later"].filter(Boolean);
      showSuccessToast(`Website payments saved: ${ways.join(", ")}`);
    } catch (err) {
      showErrorToast(getErrorMessage(err, "Couldn't save website payments"));
    } finally {
      setSaving(false);
    }
  }

  const option = (
    on: boolean,
    set: (v: boolean) => void,
    icon: React.ReactNode,
    title: string,
    note: string,
    disabled = false
  ): React.JSX.Element => (
    <label
      className={cn(
        "flex items-start gap-3 rounded-lg border p-3",
        on && !disabled ? "border-primary bg-primary/5" : "border-line bg-white",
        canEdit && !disabled ? "cursor-pointer" : "opacity-70"
      )}
    >
      <input
        type="checkbox"
        checked={on && !disabled}
        disabled={!canEdit || disabled}
        onChange={(e) => set(e.target.checked)}
        className="mt-1 size-4 accent-primary"
      />
      <span className="flex-none text-primary">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-extrabold">{title}</span>
        <span className="block text-xs font-semibold text-muted">{note}</span>
      </span>
    </label>
  );

  return (
    <div className="rounded-lg border border-line bg-white p-4 shadow-soft">
      <p className="text-sm font-extrabold">Website payments</p>
      <p className="mt-0.5 text-xs font-semibold text-muted">How customers pay when they order on your website.</p>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {option(
          mpesaOnline,
          setMpesaOnline,
          <Smartphone className="size-5" aria-hidden="true" />,
          "Pay now with M-Pesa",
          "An M-Pesa request for the order total goes to the customer's phone; paid orders arrive marked PAID.",
          !tillReady
        )}
        {option(
          pesapalOn,
          setPesapalOn,
          <CreditCard className="size-5" aria-hidden="true" />,
          "Card / Airtel Money",
          "Customers pay on Pesapal's secure page — Visa, Mastercard or Airtel Money — into your Pesapal account.",
          !pesapalReady
        )}
        {option(
          payOnDelivery,
          setPayOnDelivery,
          <Clock className="size-5" aria-hidden="true" />,
          "Pay later",
          "The order arrives unpaid and you arrange payment with the customer."
        )}
      </div>

      {!locationId ? (
        <p className="mt-3 flex items-center gap-2 text-xs font-semibold text-warning">
          <TriangleAlert className="size-4 flex-none" aria-hidden="true" />
          No branch is set to fulfil website orders yet — ask Blue Ledger support to set it before taking M-Pesa payments.
        </p>
      ) : till === null ? (
        <p className="mt-3 text-xs font-semibold text-muted">Checking the M-Pesa till…</p>
      ) : tillReady ? (
        <p className="mt-3 flex items-center gap-2 text-xs font-semibold text-success">
          <CheckCircle2 className="size-4 flex-none" aria-hidden="true" />
          Payments go to the M-Pesa till set up for {till.locationName}.
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-warning">
            <TriangleAlert className="size-4 flex-none" aria-hidden="true" />
            Set up the M-Pesa till for {till.locationName} to offer Pay now.
          </p>
          {canEdit ? (
            <Button className="h-8 border border-line bg-white text-ink hover:bg-soft hover:text-ink" onClick={() => setTillOpen(true)}>
              Set up M-Pesa till
            </Button>
          ) : null}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3">
        {pesapal === null ? (
          <p className="text-xs font-semibold text-muted">Checking the Pesapal account…</p>
        ) : pesapalReady ? (
          <p className="flex items-center gap-2 text-xs font-semibold text-success">
            <CheckCircle2 className="size-4 flex-none" aria-hidden="true" />
            Card / Airtel Money payments go to your Pesapal account{pesapal.environment === "sandbox" ? " (sandbox — test payments only)" : ""}.
          </p>
        ) : (
          <p className="flex items-center gap-2 text-xs font-semibold text-warning">
            <TriangleAlert className="size-4 flex-none" aria-hidden="true" />
            Connect your Pesapal account to offer card / Airtel Money.
          </p>
        )}
        {canEdit && pesapal !== null ? (
          <Button className="h-8 border border-line bg-white text-ink hover:bg-soft hover:text-ink" onClick={() => setPesapalOpen(true)}>
            {pesapalReady ? "Change Pesapal account" : "Connect Pesapal"}
          </Button>
        ) : null}
      </div>

      {canEdit ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button className="h-10" disabled={!dirty || saving || noWay} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
            Save
          </Button>
          {noWay ? <span className="text-xs font-semibold text-danger">Keep at least one way for customers to pay.</span> : null}
        </div>
      ) : null}

      {pesapalOpen && pesapal ? (
        <PesapalSettingsModal
          current={pesapal}
          onClose={() => setPesapalOpen(false)}
          onSaved={(view) => {
            setPesapal(view);
            setPesapalOpen(false);
          }}
        />
      ) : null}

      {tillOpen && locationId ? (
        <MpesaSettingsModal
          open={tillOpen}
          onClose={() => {
            setTillOpen(false);
            void checkTill();
          }}
          locationId={locationId}
          locationName={till?.locationName ?? "your website branch"}
        />
      ) : null}
    </div>
  );
}
