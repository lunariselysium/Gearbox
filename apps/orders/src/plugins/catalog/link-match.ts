// SPDX-License-Identifier: AGPL-3.0-only
import { catalogKey, productKey, stripCnTrackingParams } from "@g3/worker-orders/product-key";
import type { CatalogItem } from "../../shared/types";

/** Whether the search box holds a link rather than words to search for. */
export const isLink = (text: string) => /^https?:\/\/\S+$/i.test(text.trim());

const URL_IN_TEXT = /https?:\/\/[^\s<>"'「」【】（）《》，。、；：！？]+/i;

const PLATFORM_TAGS = new Set([
  "淘宝",
  "淘宝网",
  "天猫",
  "天猫超市",
  "天猫国际",
  "1688",
  "阿里巴巴",
  "京东",
  "jd",
  "jd.com",
  "京东商城",
  "拼多多",
  "聚划算",
  "淘金币",
  "百亿补贴",
  "7天无理由退货",
  "官方旗舰店",
]);

export const CN_VENDORS = new Set(["Taobao", "Tmall", "1688", "JD"]);

export const isCnVendor = (vendor: string | undefined): boolean =>
  !!vendor && CN_VENDORS.has(vendor);

function inferCnVendor(url: URL, raw: string): string | undefined {
  const host = url.hostname.toLowerCase();
  if (/(^|\.)tmall\.(com|hk)$/.test(host)) return "Tmall";
  if (/(^|\.)(taobao\.com|tb\.cn)$/.test(host)) return "Taobao";
  if (/(^|\.)1688\.com$/.test(host)) return "1688";
  if (/(^|\.)jd\.(com|hk)$/.test(host)) return "JD";
  if (/【\s*天猫(?:超市|国际)?\s*】/.test(raw)) return "Tmall";
  if (/【\s*淘宝(?:网)?\s*】/.test(raw)) return "Taobao";
  if (/【\s*(?:1688|阿里巴巴)\s*】/.test(raw)) return "1688";
  if (/【\s*(?:京东|jd(?:\.com)?|京东商城)\s*】/i.test(raw)) return "JD";
  return undefined;
}

function extractShareTitle(raw: string): string | undefined {
  const corner = raw.match(/「([^」]+)」/)?.[1]?.trim();
  if (corner) return corner;
  for (const match of raw.matchAll(/【([^】]+)】/g)) {
    const candidate = match[1].trim();
    if (candidate.length >= 2 && !PLATFORM_TAGS.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return undefined;
}

function trimTrailingUrlPunctuation(candidate: string): string {
  let out = candidate.replace(/[.,;:!?]+$/, "");
  while (out.endsWith(")")) {
    const opens = (out.match(/\(/g) ?? []).length;
    const closes = (out.match(/\)/g) ?? []).length;
    if (closes > opens) out = out.slice(0, -1);
    else break;
  }
  return out;
}

export type ParsedPastedLink = { url: string; title?: string; vendor?: string };

/**
 * Extract a clean URL, optional embedded product title, and optional inferred CN vendor from
 * either a bare URL or a Chinese mobile share snippet (Taobao, Tmall, 1688, JD).
 */
export function parsePastedLink(raw: string): ParsedPastedLink | null {
  const match = raw.match(URL_IN_TEXT);
  if (!match) return null;
  const candidate = trimTrailingUrlPunctuation(match[0]);
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidate);
  } catch {
    return null;
  }
  const url = stripCnTrackingParams(parsedUrl.toString());
  const vendor = inferCnVendor(parsedUrl, raw);
  const title = extractShareTitle(raw);
  return {
    url,
    ...(title ? { title } : {}),
    ...(vendor ? { vendor } : {}),
  };
}

/**
 * Parse one or more pasted links/share snippets from free text, preserving surrounding snippet
 * title/vendor for single-URL pastes and per-line snippets when multiple distinct URLs are pasted.
 */
export function parsePastedLinks(raw: string): ParsedPastedLink[] {
  const globalUrls = new RegExp(URL_IN_TEXT.source, "gi");
  const matches = [...new Set(raw.match(globalUrls) ?? [])];
  if (matches.length === 0) return [];
  if (matches.length === 1) {
    const single = parsePastedLink(raw);
    return single ? [single] : [];
  }
  const lines = raw.split(/\r?\n/);
  const byUrl = new Map<string, ParsedPastedLink>();
  for (const matched of matches) {
    const candidateLines = lines.filter((line) => line.includes(matched));
    const singleUrlLine = candidateLines.find(
      (line) => (line.match(globalUrls) ?? []).length === 1,
    );
    const parsed = parsePastedLink(singleUrlLine ?? matched);
    if (!parsed) continue;
    const prev = byUrl.get(parsed.url);
    byUrl.set(parsed.url, {
      url: parsed.url,
      ...((prev?.title ?? parsed.title) ? { title: prev?.title ?? parsed.title } : {}),
      ...((prev?.vendor ?? parsed.vendor) ? { vendor: prev?.vendor ?? parsed.vendor } : {}),
    });
  }
  return [...byUrl.values()];
}

/**
 * The catalog part a pasted link is, matched the way the worker matches a requested link
 * (lib/product-key.ts): the same product and option, else the same product page when only one
 * part has it, else the same saved link (a search or homepage link). Null when it isn't in the
 * catalog.
 */
export function findByLink(items: CatalogItem[], raw: string): CatalogItem | null {
  const parsed = parsePastedLink(raw);
  const key = productKey(parsed?.url ?? raw.trim());
  if (!key) return null;
  const products = items.filter((i) => i.linkKind === "product");
  const exact = products.find((i) => catalogKey(i.url, i.storeVariantId) === key);
  if (exact) return exact;
  const base = key.replace(/\?(?:variant|sku)=.*$/, "");
  const samePage = products.filter((i) => productKey(i.url) === base);
  if (samePage.length === 1) return samePage[0];
  return items.find((i) => productKey(i.url) === key) ?? null;
}
