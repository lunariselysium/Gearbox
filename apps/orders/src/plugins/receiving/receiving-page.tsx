// SPDX-License-Identifier: AGPL-3.0-only
import { Button, ErrorBanner, Loading, Page, SuccessBanner, TextField } from "@g3/ui";
import type { InferResponseType } from "hono/client";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api, getErrorMessage } from "../../shared/api";
import { ConfirmDialog } from "../../shared/ask";
import { useAuthUser } from "../../shared/auth";
import { formatDate } from "../../shared/format";
import { amountOf, packLabel } from "../../shared/pack";
import {
  type Intake,
  ReceiveDialog,
  type ReceiveLine,
  asksInventory,
  useIntake,
} from "../../shared/receive-dialog";
import { useLoad } from "../../shared/use-load";
import { trackingUrl } from "./tracking";

export { trackingUrl };

type Receiving = InferResponseType<typeof api.orders.receiving.$get, 200>;
type IncomingOrder = Receiving["open"][number];

/**
 * Packages on the way, by vendor order: anyone signed in marks items received as they arrive.
 */
export function ReceivingPage() {
  const { data, error, reload } = useLoad(async () => {
    const res = await api.orders.receiving.$get();
    if (!res.ok) throw new Error(await getErrorMessage(res));
    return res.json();
  }, []);
  const [done, setDone] = useState<string | null>(null);
  const [showRecent, setShowRecent] = useState(false);
  const intake = useIntake();

  return (
    <Page title="Deliveries">
      {error && <ErrorBanner message={error} />}
      {done && <SuccessBanner message={done} />}
      {!data ? (
        <Loading />
      ) : (
        <>
          {data.open.length === 0 ? (
            <p className="text-sm text-secondary-500">Nothing on the way right now.</p>
          ) : (
            data.open.map((o) => (
              <OrderCard
                key={o.id}
                order={o}
                intake={intake}
                onReceived={(message) => {
                  setDone(message);
                  reload();
                }}
              />
            ))
          )}
          {data.recent.length > 0 && (
            <div className="space-y-2">
              <button
                type="button"
                className="text-sm font-semibold text-secondary-600 hover:text-secondary-900"
                onClick={() => setShowRecent((s) => !s)}
              >
                {showRecent ? "▾" : "▸"} Received in the last two weeks ({data.recent.length})
              </button>
              {showRecent &&
                data.recent.map((o) => (
                  <OrderCard key={o.id} order={o} intake={intake} onReceived={reload} />
                ))}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

function OrderCard({
  order: o,
  intake,
  onReceived,
}: {
  order: IncomingOrder;
  /** Whether to ask where received parts go in Inventory (null until that's known). */
  intake: Intake | null;
  onReceived: (message: string) => void;
}) {
  const user = useAuthUser();
  const [busy, setBusy] = useState(false);
  const [receiving, setReceiving] = useState<ReceiveLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingTracking, setEditingTracking] = useState(false);
  const [tracking, setTracking] = useState(o.tracking ?? "");
  // The line a mentor is sending back to the cart, while a pop-up asks.
  const [sendingBack, setSendingBack] = useState<IncomingOrder["lines"][number] | null>(null);
  const canReceive = (line: IncomingOrder["lines"][number]) => line.status === "ordered";
  const receivable = o.lines.filter(canReceive);

  const receivedMessage = (count: number, toInventory: boolean) =>
    `Received ${count} item${count === 1 ? "" : "s"} from ${o.vendor} order #${o.id}${
      toInventory ? ", and added to Inventory" : ""
    }.`;

  async function receive(lines: ReceiveLine[]) {
    // With Inventory set up (or required), a pop-up asks where the parts go first.
    if (asksInventory(intake)) return setReceiving(lines);
    setBusy(true);
    setError(null);
    const res = await api.orders.receive.$post({ json: { ids: lines.map((l) => l.id) } });
    setBusy(false);
    if (!res.ok) return setError(await getErrorMessage(res));
    const { received } = await res.json();
    onReceived(receivedMessage(received.length, false));
  }

  /** Back to the vendor's cart on the Carts page, approved again and off this order. */
  async function sendBack(line: IncomingOrder["lines"][number]) {
    setSendingBack(null);
    setBusy(true);
    setError(null);
    const res = await api.orders["send-back"].$post({ json: { ids: [line.id] } });
    setBusy(false);
    if (!res.ok) return setError(await getErrorMessage(res));
    onReceived(`Sent “${line.title}” back to the ${o.vendor} cart.`);
  }

  async function saveTracking() {
    const res = await api.orders[":id"].tracking.$patch({
      param: { id: String(o.id) },
      json: { tracking: tracking.trim() || null },
    });
    if (!res.ok) return setError(await getErrorMessage(res));
    setEditingTracking(false);
    onReceived(`Saved tracking for ${o.vendor} order #${o.id}.`);
  }

  const track = o.tracking ? trackingUrl(o.tracking) : null;

  return (
    <section className="bg-surface border border-secondary-200 rounded-xl overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 bg-secondary-50 border-b border-secondary-200">
        <h2
          className="min-w-0 max-w-full truncate font-semibold text-secondary-900"
          title={o.vendor}
        >
          {o.vendor}
        </h2>
        <p className="text-sm text-secondary-600 whitespace-nowrap">
          Order #{o.id} · placed {formatDate(o.placedAt)} by {o.placedByName}
        </p>
        <div className="flex items-center gap-2 text-sm">
          {editingTracking ? (
            <>
              <TextField
                kind="tracking"
                className="!w-56 !py-1"
                value={tracking}
                onChange={(e) => setTracking(e.target.value)}
                placeholder="Tracking number"
                aria-label="Tracking number"
              />
              <Button className="!py-1" onClick={saveTracking}>
                Save
              </Button>
            </>
          ) : track && o.tracking ? (
            <a
              href={track.href}
              target="_blank"
              rel="noreferrer"
              className="text-primary-600 hover:underline"
            >
              📦 {track.label} {o.tracking} ↗
            </a>
          ) : (
            <span className="text-secondary-400">No tracking</span>
          )}
          {user.isMentor && !editingTracking && (
            <button
              type="button"
              className="text-xs underline text-secondary-500"
              onClick={() => setEditingTracking(true)}
            >
              {o.tracking ? "Edit" : "Add"}
            </button>
          )}
        </div>
        {receivable.length > 1 && (
          <Button className="ml-auto !py-1.5" disabled={busy} onClick={() => receive(receivable)}>
            Received all {receivable.length}
          </Button>
        )}
      </header>
      <ul className="divide-y divide-secondary-100">
        {o.lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
            <span className="w-10 shrink-0 text-right font-semibold tabular-nums">
              {l.quantity}×
            </span>
            <div className="min-w-0 flex-1">
              <Link
                to={`/requests/${l.id}`}
                title={l.title}
                className="line-clamp-2 break-words text-secondary-900 hover:text-primary-500 font-medium"
              >
                {l.title}
              </Link>
              <p className="truncate text-xs text-secondary-500">
                {[
                  packLabel(l.packQuantity, l.packUnit) &&
                    `${packLabel(l.packQuantity, l.packUnit)} (${amountOf(l.quantity * l.packQuantity, l.packUnit)})`,
                  l.variant,
                  l.sku,
                  `for ${l.requesterName}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {l.status === "received" ? (
              <span className="shrink-0 text-xs font-semibold text-emerald-700">
                ✓ Received{l.receivedAt ? ` ${formatDate(l.receivedAt)}` : ""}
                {l.receivedBy ? ` by ${l.receivedBy}` : ""}
              </span>
            ) : canReceive(l) ? (
              <div className="flex shrink-0 gap-2">
                {user.isMentor && (
                  <Button
                    variant="secondary"
                    className="!py-1"
                    disabled={busy}
                    onClick={() => setSendingBack(l)}
                  >
                    Send back to cart
                  </Button>
                )}
                <Button className="!py-1" disabled={busy} onClick={() => receive([l])}>
                  Received
                </Button>
              </div>
            ) : (
              <span className="shrink-0 text-xs text-secondary-400">On the way</span>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <div className="px-4 pb-3">
          <ErrorBanner message={error} />
        </div>
      )}
      {sendingBack && (
        <ConfirmDialog
          title="Send back to cart"
          centered
          confirmLabel="Send back to cart"
          keepLabel="Keep it on order"
          onConfirm={() => sendBack(sendingBack)}
          onClose={() => setSendingBack(null)}
        >
          Take “{sendingBack.title}” off {o.vendor} order #{o.id} and put it back in the cart? It
          won't count against the budget until it's marked placed again.
        </ConfirmDialog>
      )}
      {receiving && intake && (
        <ReceiveDialog
          lines={receiving}
          intake={intake}
          onClose={() => setReceiving(null)}
          onReceived={({ received, toInventory }) => {
            setReceiving(null);
            onReceived(receivedMessage(received, toInventory));
          }}
        />
      )}
    </section>
  );
}
