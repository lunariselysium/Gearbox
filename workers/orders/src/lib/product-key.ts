// SPDX-License-Identifier: AGPL-3.0-only
// How a product link is matched to the catalog. No imports: the Orders pages use it too, through
// @g3/worker-orders/product-key (the catalog page's omnibox matches a pasted link this way).

const CN_ECOMMERCE_HOST =
  /(^|\.)(taobao\.com|tmall\.com|tmall\.hk|1688\.com|jd\.com|jd\.hk|tb\.cn)$/i;

const CN_TRACKING_PARAMS = new Set([
  "spm",
  "scm",
  "utparam",
  "abbucket",
  "ns",
  "pisk",
  "xxc",
  "pvid",
  "ch_app",
  "ali_trackid",
  "bxsign",
  "mi_id",
  "priceTId",
  "cpp",
  "shareurl",
  "sourceType",
  "suid",
  "ut_sk",
  "un",
  "share_crt_v",
  "sp_tk",
  "bc_fl_src",
  "__pageId__",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
]);

/** Strip tracking query parameters from Mainland China e-commerce URLs while keeping item/short-link tokens. */
export function stripCnTrackingParams(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return raw;
    if (!CN_ECOMMERCE_HOST.test(url.hostname)) return raw;
    for (const key of [...url.searchParams.keys()]) {
      if (CN_TRACKING_PARAMS.has(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return raw;
  }
}

/** The part of a product URL that identifies it: host + path, an Amazon ASIN, or a CN marketplace item ID. */
export function productKey(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const asin = url.pathname.match(
      /\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?]|$)/i,
    )?.[1];
    if (asin && /(^|\.)amazon\./.test(host)) return `amazon:${asin.toUpperCase()}`;

    if (host === "item.taobao.com" || host === "h5.m.taobao.com") {
      const id = url.searchParams.get("id")?.trim();
      if (id && /^\d+$/.test(id)) {
        const skuId = (url.searchParams.get("skuId") ?? url.searchParams.get("sku_id"))?.trim();
        return skuId ? `taobao:${id}?sku=${skuId}` : `taobao:${id}`;
      }
    }

    if (
      host === "detail.tmall.com" ||
      host === "detail.m.tmall.com" ||
      host === "detail.tmall.hk"
    ) {
      const id = url.searchParams.get("id")?.trim();
      if (id && /^\d+$/.test(id)) {
        const skuId = (url.searchParams.get("skuId") ?? url.searchParams.get("sku_id"))?.trim();
        return skuId ? `tmall:${id}?sku=${skuId}` : `tmall:${id}`;
      }
    }

    if (host === "detail.1688.com" || host === "m.1688.com") {
      const offerId = url.pathname.match(/\/offer\/(\d+)\.html$/i)?.[1];
      if (offerId) return `1688:${offerId}`;
    }

    if (
      host === "item.jd.com" ||
      host === "item.m.jd.com" ||
      host === "npcitem.jd.hk" ||
      host === "item.jd.hk"
    ) {
      const jdId = url.pathname.match(/^\/(?:product\/)?(\d+)\.html$/i)?.[1];
      if (jdId) return `jd:${jdId}`;
    }

    const variant = url.searchParams.get("variant");
    return `${host}${url.pathname.replace(/\/+$/, "").toLowerCase()}${variant ? `?variant=${variant}` : ""}`;
  } catch {
    return null;
  }
}

/** The catalog's key for one buyable thing: the product link plus the chosen store option. */
export function catalogKey(url: string, storeVariantId: string | null): string | null {
  const key = productKey(url);
  const variant = storeVariantId?.trim() || null;
  if (
    !key ||
    !variant ||
    key.includes("?variant=") ||
    key.includes("?sku=") ||
    key.startsWith("amazon:") ||
    key.startsWith("jd:")
  ) {
    return key;
  }
  if (key.startsWith("taobao:") || key.startsWith("tmall:")) {
    return `${key}?sku=${variant}`;
  }
  return `${key}?variant=${variant}`;
}

/** Amazon's share-link hosts (a.co/d/..., amzn.to/...), which redirect to a product page. */
export const AMAZON_SHORT_HOSTS = ["a.co", "amzn.to", "amzn.eu", "amzn.asia", "amzn.com"];

export const isAmazonShortLink = (raw: string): boolean => {
  try {
    return AMAZON_SHORT_HOSTS.includes(new URL(raw).hostname.toLowerCase());
  } catch {
    return false;
  }
};

/**
 * An Amazon line's ASIN, what Amazon's carts take: from its product link, or a SKU that is one.
 * Null for a share link (a.co), which hides it, and for a maker's part number.
 */
export function amazonAsin(line: { url: string; sku: string | null }): string | null {
  let path = "";
  try {
    path = new URL(line.url).pathname;
  } catch {
    // Not a URL (some imported rows); fall back to the SKU.
  }
  const sku = line.sku?.trim() || null;
  return (
    path
      .match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]
      ?.toUpperCase() ?? (sku && /^[A-Z0-9]{10}$/i.test(sku) ? sku.toUpperCase() : null)
  );
}
