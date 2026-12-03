import { useEffect, useMemo, useState } from "react";
import { AtSign, Loader2, MessageSquare, Send, X } from "lucide-react";
import { Button } from "@renderer/shared/components/Button";
import { getErrorMessage } from "@renderer/shared/lib/errors";
import type { Colleague, OrderComment } from "@shared/types/order-comment";

function when(iso: string): string {
  return new Date(iso).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

/**
 * Comments on a Customer Order Request (SERVER order-request-comment-service.ts): anyone who can open
 * the order talks it through here; "Tag" picks any colleague, who is told and can then open this
 * order. Comments stay as written (no edit or delete). Online only, like the rest of the order.
 */
export function OrderComments({ orderId }: { orderId: string }): React.JSX.Element {
  const [comments, setComments] = useState<OrderComment[] | null>(null);
  const [colleagues, setColleagues] = useState<Colleague[] | null>(null);
  const [body, setBody] = useState("");
  const [tagged, setTagged] = useState<Colleague[]>([]);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.blueLedger.orderRequest
      .comments(orderId)
      .then(setComments)
      .catch(() => setComments([]));
  }, [orderId]);

  const choices = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (colleagues ?? []).filter((c) => !tagged.some((t) => t.id === c.id) && (!term || c.name.toLowerCase().includes(term)));
  }, [colleagues, tagged, search]);

  function openPicker(): void {
    setPicking(true);
    if (!colleagues) {
      window.blueLedger.orderRequest
        .colleagues()
        .then(setColleagues)
        .catch(() => setColleagues([]));
    }
  }

  async function send(): Promise<void> {
    if (!body.trim()) return;
    setSending(true);
    setError(null);
    try {
      setComments(await window.blueLedger.orderRequest.addComment(orderId, body.trim(), tagged.map((t) => t.id)));
      setBody("");
      setTagged([]);
      setPicking(false);
    } catch (err) {
      setError(getErrorMessage(err, "Could not send your comment"));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-line p-4">
      <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-muted">
        <MessageSquare className="size-3.5" aria-hidden="true" />
        Comments{comments && comments.length > 0 ? ` (${comments.length})` : ""}
      </p>
      {comments === null && <p className="text-xs font-semibold text-muted">Loading…</p>}
      {comments?.length === 0 && <p className="text-xs font-semibold text-muted">No comments yet. Ask a question or tag a colleague to help.</p>}
      {comments?.map((comment) => (
        <div key={comment.id} className="rounded-lg bg-soft px-3 py-2">
          <p className="text-[11px] font-bold text-ink">
            {comment.authorName} <span className="font-semibold text-muted">· {when(comment.createdAt)}</span>
          </p>
          <p className="whitespace-pre-wrap text-sm text-ink" data-no-relabel>
            {comment.body}
          </p>
          {comment.mentioned.length > 0 && <p className="mt-1 text-[11px] font-bold text-accent">{comment.mentioned.map((m) => `@${m.name}`).join(" ")}</p>}
        </div>
      ))}

      {tagged.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tagged.map((person) => (
            <span key={person.id} className="flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-bold text-accent">
              @{person.name}
              <button type="button" aria-label={`Remove ${person.name}`} onClick={() => setTagged((prev) => prev.filter((p) => p.id !== person.id))} className="cursor-pointer">
                <X className="size-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      {picking && (
        <div className="rounded-lg border border-line bg-white">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a colleague…"
            className="w-full border-b border-line px-3 py-2 text-sm text-ink outline-none"
          />
          <div className="max-h-40 overflow-y-auto">
            {colleagues === null && <p className="px-3 py-2 text-xs text-muted">Loading…</p>}
            {choices.map((person) => (
              <button
                key={person.id}
                type="button"
                onClick={() => {
                  setTagged((prev) => [...prev, person]);
                  setSearch("");
                }}
                className="block w-full cursor-pointer px-3 py-2 text-left text-sm text-ink hover:bg-soft"
              >
                {person.name} {person.roleName && <span className="text-xs text-muted">· {person.roleName}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <p className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</p>}
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={2}
        placeholder="Write a comment…"
        className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink outline-none focus:border-accent"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={() => (picking ? setPicking(false) : openPicker())} className="h-9 border border-line bg-white text-xs text-ink shadow-none hover:bg-soft">
          <AtSign className="mr-1.5 size-3.5" aria-hidden="true" />
          Tag
        </Button>
        <Button type="button" disabled={sending || !body.trim()} onClick={() => void send()} className="h-9 text-xs">
          {sending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" /> : <Send className="mr-1.5 size-3.5" aria-hidden="true" />}
          Send
        </Button>
      </div>
    </div>
  );
}
