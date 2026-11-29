import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { Modal } from "@renderer/shared/components/Modal";
import { Field } from "@renderer/shared/components/form-fields";
import { cn } from "@renderer/shared/lib/cn";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import { showSuccessToast } from "@renderer/shared/lib/toast";
import type { PesapalSettingsView } from "@shared/types/online-store";

/**
 * The store's own Pesapal merchant account (pesapal.com → Dashboard → API keys), for website card /
 * Airtel Money payments. Saved only once Pesapal accepts it — the server logs in with it and
 * registers its payment notifications first. The secret is never shown again: leave it blank to keep
 * the saved one.
 */
export function PesapalSettingsModal({
  current,
  onClose,
  onSaved
}: {
  current: PesapalSettingsView;
  onClose: () => void;
  onSaved: (view: PesapalSettingsView) => void;
}): React.JSX.Element {
  const [environment, setEnvironment] = useState<"sandbox" | "production">(current.configured ? current.environment : "production");
  const [consumerKey, setConsumerKey] = useState(current.consumerKey);
  const [consumerSecret, setConsumerSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsSecret = !current.hasSecret || consumerKey.trim() !== current.consumerKey;
  const valid = consumerKey.trim().length >= 8 && (!needsSecret || consumerSecret.trim().length > 0);

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      const view = await window.blueLedger.onlineStore.pesapalSave({
        environment,
        consumerKey: consumerKey.trim(),
        ...(consumerSecret.trim() ? { consumerSecret: consumerSecret.trim() } : {})
      });
      showSuccessToast("Pesapal account connected");
      onSaved(view);
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't connect the Pesapal account"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Pesapal account"
      description="Card and Airtel Money payments on your website go straight to this Pesapal account."
    >
      <form onSubmit={(e) => void save(e)} className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {(["production", "sandbox"] as const).map((env) => (
            <button
              key={env}
              type="button"
              onClick={() => setEnvironment(env)}
              className={cn(
                "rounded-md border px-3 py-2 text-left text-sm font-extrabold",
                environment === env ? "border-primary bg-primary/5 text-ink" : "border-line bg-white text-muted"
              )}
            >
              {env === "production" ? "Live" : "Sandbox (testing)"}
              <span className="block text-[11px] font-semibold text-muted">
                {env === "production" ? "Real payments" : "Pesapal's test system"}
              </span>
            </button>
          ))}
        </div>
        <Field label="Consumer key" value={consumerKey} onChange={setConsumerKey} required />
        <Field
          label={needsSecret ? "Consumer secret" : "Consumer secret (leave blank to keep the saved one)"}
          type="password"
          value={consumerSecret}
          onChange={setConsumerSecret}
          required={needsSecret}
        />
        <p className="text-xs font-semibold text-muted">
          Find both on pesapal.com under your merchant dashboard&apos;s API keys. We check them with Pesapal before saving.
        </p>
        {error ? <p className="rounded-md bg-danger/10 px-3 py-2 text-xs font-bold text-danger">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button className="border border-line bg-white text-ink hover:bg-soft hover:text-ink" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!valid || saving}>
            {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
            {saving ? "Checking with Pesapal…" : "Save"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
