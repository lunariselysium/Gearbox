// SPDX-License-Identifier: AGPL-3.0-only
import {
  Button,
  Card,
  ErrorBanner,
  Field,
  SuccessBanner,
  TextField,
  chatName,
  scrollPageToTop,
  useTeamChat,
} from "@g3/ui";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, getErrorMessage } from "../../shared/api";
import type { CatalogItem } from "../../shared/types";
import { useLoad } from "../../shared/use-load";
import { isCnVendor, parsePastedLinks } from "../catalog/link-match";
import {
  type Draft,
  DraftCard,
  blank,
  catalogDraft,
  draftFields,
  draftProblem,
  lookUpDraft,
  variantPatch,
} from "./draft";

/** Runs `fn` over items with at most `limit` in flight (lookups go out through the shop box). */
async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
    }),
  );
}

/**
 * Writing requests, on the Catalog page (/catalog, and /new for older links): product links and
 * catalog parts each become a row filled in by the lookup, named by the team template, with a
 * budget category guess and the product's purchase history. Rows can also be added by hand;
 * everything is submitted together. `?wishlist=1` saves them to the wishlist instead.
 *
 * The page adds rows (`lookUp`, `addCatalogItems`, `addBlank`) and shows `view` (the rows and
 * the submit card) under its search box.
 */
export function useRequestComposer({
  onDone,
  onCancel,
}: {
  /** One request at a time (the New Request page): called after it's saved, with what to say. */
  onDone?: (message: string) => void;
  /** Its row was removed: leave without saving. */
  onCancel?: () => void;
} = {}) {
  const chat = chatName(useTeamChat());
  const [params, setParams] = useSearchParams();
  const categories = useLoad(async () => {
    const res = await api.categories.$get({ query: {} });
    if (!res.ok) throw new Error(await getErrorMessage(res));
    return (await res.json()).filter((c) => !c.isArchived);
  }, []);
  const catalogCategories = useLoad(async () => {
    const res = await api.catalog.categories.$get();
    if (!res.ok) throw new Error(await getErrorMessage(res));
    return res.json();
  }, []);
  const settings = useLoad(async () => {
    const res = await api.settings.$get();
    if (!res.ok) throw new Error(await getErrorMessage(res));
    return res.json();
  }, []);
  const lists = useLoad(async () => {
    const res = await api.lists.$get();
    if (!res.ok) throw new Error(await getErrorMessage(res));
    return (await res.json()).filter((l) => !l.isArchived);
  }, []);
  // Arriving from a list (?list=…) puts everything submitted here on it.
  const [listId, setListId] = useState(() => params.get("list") ?? "");
  // /new?wishlist=1: the same form, saving parts to the wishlist instead of requesting them.
  const wishlist = params.get("wishlist") === "1";
  const listName = lists.data?.find((l) => String(l.id) === listId)?.name;

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [sharedReason, setSharedReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** The Submit button was clicked while something was missing: say what. */
  const [showWhy, setShowWhy] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const update = (key: number, patch: Partial<Draft>) =>
    setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  async function fill(draft: Draft) {
    update(draft.key, await lookUpDraft(draft.url));
  }

  async function suggestForManual(row: Draft) {
    try {
      const res = await api.suggest.$post({
        json: {
          url: row.url,
          vendor: row.vendor,
          sku: null,
          title: row.sourceTitle || row.name,
          variant: null,
        },
      });
      if (!res.ok) return;
      const s = await res.json();
      setDrafts((all) =>
        all.map((d) => {
          if (d.key !== row.key) return d;
          const hintSource =
            s.category?.source === "history"
              ? "same as last time"
              : s.category?.source === "vendor"
                ? "vendor's default"
                : "keyword";
          return {
            ...d,
            history: s.history ?? d.history,
            ...(!d.categoryId && s.category
              ? {
                  categoryId: String(s.category.id),
                  categoryHint: `${hintSource}${s.category.detail ? ` (${s.category.detail})` : ""}`,
                }
              : {}),
            ...(d.packQuantity === "1" && !d.packUnit && (s.packQuantity || s.packQuantityGuess)
              ? {
                  packQuantity: String(s.packQuantity ?? s.packQuantityGuess ?? 1),
                  packUnit: s.packUnit ?? s.packUnitGuess ?? "",
                  packGuessed: !s.packQuantity && !!s.packQuantityGuess,
                }
              : {}),
            ...(!d.catalogCategory && (s.catalogCategory || s.catalogCategoryGuess)
              ? {
                  catalogCategory: s.catalogCategory ?? s.catalogCategoryGuess ?? "",
                  catalogKnown: !!s.catalogCategory,
                  catalogCategoryGuessed: !s.catalogCategory && !!s.catalogCategoryGuess,
                }
              : {}),
          };
        }),
      );
    } catch {
      // Suggestions are a convenience; manual entry still works without them.
    }
  }

  /** Prefills a draft in manual entry mode (no scraping) for CN e-commerce links or share snippets. */
  async function prefillManual(items: { url: string; title?: string; vendor?: string }[]) {
    setError(null);
    setSubmitted(null);
    const fresh = items.map((item) => ({
      ...blank(item.url),
      vendor: item.vendor ?? "",
      name: item.title ?? "",
      sourceTitle: item.title ?? "",
      state: "ready" as const,
    }));
    setDrafts((all) => [...all.filter((d) => d.url || d.name), ...fresh]);
    await eachLimited(fresh, 3, suggestForManual);
  }

  async function lookUp(text: string) {
    const parsedItems = parsePastedLinks(text);
    if (parsedItems.length === 0) {
      return setError("Paste at least one link (starting with http).");
    }
    setError(null);
    setSubmitted(null);
    if (parsedItems.length === 1 && (isCnVendor(parsedItems[0].vendor) || parsedItems[0].title)) {
      await prefillManual(parsedItems);
      return;
    }
    const manualItems = parsedItems.filter((p) => isCnVendor(p.vendor) || !!p.title);
    const lookupItems = parsedItems.filter((p) => !isCnVendor(p.vendor) && !p.title);
    const manualRows = manualItems.map((item) => ({
      ...blank(item.url),
      vendor: item.vendor ?? "",
      name: item.title ?? "",
      sourceTitle: item.title ?? "",
      state: "ready" as const,
    }));
    const lookupRows = lookupItems.map((item) => ({
      ...blank(item.url),
      state: "loading" as const,
    }));
    setDrafts((all) => [...all.filter((d) => d.url || d.name), ...manualRows, ...lookupRows]);
    await Promise.all([
      eachLimited(manualRows, 3, suggestForManual),
      eachLimited(lookupRows, 3, fill),
    ]);
  }

  /** An empty row, for a part with no link. */
  function addBlank() {
    setSubmitted(null);
    setDrafts((all) => [...all, blank()]);
  }

  /** Rows for parts picked in the catalog (?catalog=1,2,3). */
  async function fromCatalog(ids: string) {
    setError(null);
    const res = await api.catalog.items.$get({ query: { ids } });
    if (!res.ok) return setError(await getErrorMessage(res));
    await addCatalogItems(await res.json());
  }

  /** Rows for catalog parts: filled from the catalog (looked up again if the price is old). */
  async function addCatalogItems(items: CatalogItem[]) {
    setSubmitted(null);
    const rows = items.map((item) => ({
      item,
      draft: { ...blank(item.url), name: item.name, state: "loading" as const },
    }));
    setDrafts((all) => [...all.filter((d) => d.url || d.name), ...rows.map((r) => r.draft)]);
    await eachLimited(rows, 3, async ({ item, draft }) =>
      update(draft.key, await catalogDraft(item)),
    );
  }

  // Links handed over in the address (?urls=…) or parts picked in the Catalog (?catalog=…) are
  // filled in right away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once on arrival
  useEffect(() => {
    const handed = params.get("urls");
    const handedTitle = params.get("title")?.trim() || undefined;
    const handedVendor = params.get("vendor")?.trim() || undefined;
    const picked = params.get("catalog");
    if (started.current) return;
    // One at a time: the first link, the picked part, or an empty row to fill in by hand.
    if (onDone && !handed && !picked) {
      started.current = true;
      return addBlank();
    }
    if (!handed && !picked) return;
    started.current = true;
    setParams(
      { ...(listId ? { list: listId } : {}), ...(wishlist ? { wishlist: "1" } : {}) },
      {
        replace: true,
      },
    );
    if (handed) {
      const parsedList = parsePastedLinks(handed);
      if (parsedList.length === 1) {
        const parsed = parsedList[0];
        const title = handedTitle ?? parsed.title;
        const vendor = handedVendor ?? parsed.vendor;
        if (isCnVendor(vendor) || title) {
          void prefillManual([{ url: parsed.url, title, vendor }]);
        } else {
          void lookUp(parsed.url);
        }
      } else {
        void lookUp(onDone ? (parsedList[0]?.url ?? handed) : handed);
      }
    }
    if (picked) void fromCatalog(picked);
  }, []);

  function pickVariant(d: Draft, id: string) {
    const patch = variantPatch(d, id, settings.data?.namingTemplate);
    if (patch) update(d.key, patch);
  }

  async function submitAll() {
    if (whyBlocked.length > 0) return setShowWhy(true);
    setShowWhy(false);
    const ready = drafts.filter((d) => d.state === "ready");
    if (ready.length === 0) return;
    setBusy(true);
    setError(null);
    let done = 0;
    const failed: Draft[] = [];
    for (const d of ready) {
      const problem = draftProblem(d);
      if (problem) {
        failed.push({ ...d, submitError: problem });
        continue;
      }
      const res = await api.requests.$post({
        json: wishlist
          ? { ...draftFields(d, sharedReason), wishlist: true }
          : { ...draftFields(d, sharedReason), listId: listId ? Number(listId) : null },
      });
      if (res.ok) done++;
      else failed.push({ ...d, submitError: await getErrorMessage(res) });
    }
    setBusy(false);
    setDrafts([...failed, ...drafts.filter((d) => d.state === "loading")]);
    if (done > 0 && onDone && failed.length === 0) {
      onDone(
        wishlist
          ? "Added to the wishlist."
          : `Your request was submitted for review${listName ? ` and added to ${listName}` : ""}.`,
      );
      return;
    }
    if (done > 0) {
      const left = failed.length ? ` ${failed.length} still need attention below.` : "";
      setSubmitted(
        wishlist
          ? `${done === 1 ? "1 part was" : `${done} parts were`} added to the wishlist.${left}`
          : `${done === 1 ? "Your request was" : `${done} requests were`} submitted for review${
              listName ? ` and added to ${listName}` : ""
            }.${left}`,
      );
      if (failed.length === 0) setSharedReason("");
      scrollPageToTop("smooth");
    }
  }

  const readyCount = drafts.filter((d) => d.state === "ready").length;
  /** What has to be fixed before sending, each part named when there are several. */
  const whyBlocked =
    readyCount === 0
      ? ["Wait for the lookup to finish."]
      : drafts.flatMap((d, i) => {
          const problem = d.state === "ready" ? draftProblem(d) : null;
          if (!problem) return [];
          return [drafts.length > 1 ? `${d.name.trim() || `Part ${i + 1}`}: ${problem}` : problem];
        });

  /** Back to where the page was opened for: the wishlist, or a list. */
  const back = wishlist ? (
    <Link to="/wishlist" className="text-sm text-secondary-500 hover:text-secondary-800">
      ← Back to the wishlist
    </Link>
  ) : listName ? (
    <Link to={`/lists/${listId}`} className="text-sm text-secondary-500 hover:text-secondary-800">
      ← Back to {listName}
    </Link>
  ) : null;

  const view = (
    <>
      {submitted && <SuccessBanner message={submitted} />}
      {error && <ErrorBanner message={error} />}
      {categories.data?.length === 0 && (
        <p className="text-sm text-secondary-500">
          No budget categories yet. A mentor needs to add one on the{" "}
          <Link to="/budget" className="underline">
            Budget
          </Link>{" "}
          page.
        </p>
      )}

      {drafts.map((d) => (
        <DraftCard
          key={d.key}
          draft={d}
          categories={categories.data ?? []}
          catalogCategories={catalogCategories.data ?? []}
          onCategoryAdded={catalogCategories.reload}
          onChange={(patch) => update(d.key, patch)}
          onVariant={(id) => pickVariant(d, id)}
          onRemove={() =>
            onCancel ? onCancel() : setDrafts((all) => all.filter((x) => x.key !== d.key))
          }
        />
      ))}

      {drafts.length > 0 && (
        <Card>
          <div className="space-y-3">
            {drafts.length > 1 && (
              <Field
                label="Why do we need these?"
                hint="Optional. Used for every item without its own reason"
              >
                <TextField
                  multiline
                  kind="reason"
                  className="min-h-16"
                  value={sharedReason}
                  onChange={(e) => setSharedReason(e.target.value)}
                  maxLength={1000}
                />
              </Field>
            )}
            {showWhy && whyBlocked.length > 0 && (
              <ul role="alert" className="space-y-1 text-sm text-red-700">
                {whyBlocked.map((why) => (
                  <li key={why}>{why}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-secondary-500">
                {wishlist
                  ? "Nothing is requested yet: anyone can promote it to a request later."
                  : `You'll get a ${chat} DM when a mentor approves each one.`}
              </p>
              <div className="flex min-w-0 max-w-full items-center gap-2">
                {!wishlist && (lists.data?.length ?? 0) > 0 && (
                  <select
                    className="min-w-0 max-w-full rounded-lg border border-secondary-300 bg-surface px-3 py-2 text-sm text-secondary-700 focus:outline-none focus:border-primary-500"
                    value={listId}
                    onChange={(e) => setListId(e.target.value)}
                    aria-label="List"
                  >
                    <option value="">No list</option>
                    {lists.data?.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
                <Button onClick={submitAll} disabled={busy} blocked={whyBlocked.length > 0}>
                  {busy
                    ? "Saving…"
                    : wishlist
                      ? readyCount > 1
                        ? `Add all ${readyCount} to the wishlist`
                        : "Add to wishlist"
                      : readyCount > 1
                        ? `Submit all ${readyCount}`
                        : "Submit request"}
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}
    </>
  );

  return { lookUp, addCatalogItems, addBlank, wishlist, drafts: drafts.length, back, view };
}
