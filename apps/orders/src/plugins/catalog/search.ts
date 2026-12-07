// SPDX-License-Identifier: AGPL-3.0-only
import MiniSearch from "minisearch";
import type { CatalogFamily, CatalogItem } from "../../shared/types";

// Fuzzy search over the whole catalog, in the browser. Part names are full of sizes written many
// ways ('1/2"', '.5 in', '0.500"', '#10-32', '1x1', '13.75mm'), so names and queries both go
// through the same normalizing before matching: fractions become decimals, trailing zeros and
// quote marks go, units split from numbers. Typos are allowed in words, not in numbers.

const STOP_WORDS = new Set(["x", "in", "the", "for", "with", "and", "of", "a", "to"]);

type WordSegmenter = {
  segment(input: string): Iterable<{ segment: string; isWordLike?: boolean }>;
};
type IntlWithSegmenter = typeof Intl & {
  Segmenter?: new (locale: string, options: { granularity: "word" }) => WordSegmenter;
};

const HAS_CJK = /\p{Script=Han}/u;
const HAN_RUN = /\p{Script=Han}+/gu;
const SegmenterCtor =
  typeof Intl !== "undefined" ? (Intl as IntlWithSegmenter).Segmenter : undefined;
const zhSegmenter =
  typeof SegmenterCtor === "function" ? new SegmenterCtor("zh-CN", { granularity: "word" }) : null;

export const isCjk = (term: string) => HAS_CJK.test(term);

const decimal = (n: number) => String(Number(n.toFixed(4)));

/** Text in the form both names and queries are matched in. */
export function normalize(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[″”“]/g, '"')
      .replace(/[’‘]/g, "'")
      // Full-width Chinese punctuation and measurement/math symbols as token separators.
      .replace(/[，。、；：（）【】「」『』《》！？·～×℃℉°÷±—–]+/g, " ")
      // 1-1/2 and 1 1/2 → 1.5
      .replace(/\b(\d+)[- ](\d+)\/(\d+)\b/g, (m, w, n, d) =>
        Number(d) ? decimal(Number(w) + Number(n) / Number(d)) : m,
      )
      // 3/4 → 0.75
      .replace(/\b(\d+)\/(\d+)\b/g, (m, n, d) => (Number(d) ? decimal(Number(n) / Number(d)) : m))
      // .5 → 0.5
      .replace(/(^|[^\d.])\.(\d)/g, "$10.$2")
      // 1x1, 16T, 13.75mm → 1 x 1, 16 t, 13.75 mm
      .replace(/(\d)\s*x\s*(?=[\d.])/g, "$1 x ")
      .replace(/(\d)(mm|cm|in|ft|t|lb|lbs|oz|v|a|w|kg|g)\b/g, "$1 $2")
      // Split CJK Unified Ideographs from adjacent ASCII letters or digits (M4内六角 → m4 内六角).
      .replace(/(\p{Script=Han})([a-z0-9])/giu, "$1 $2")
      .replace(/([a-z0-9])(\p{Script=Han})/giu, "$1 $2")
      // 1 inch = 1"
      .replace(/\b(inch|inches)\b/g, '"')
      // "16 tooth" is how people say 16t
      .replace(/\b(tooth|teeth)\b/g, "t")
  );
}

function tokenizeHanRun(run: string, mode: "index" | "query"): string[] {
  const chars = [...run];
  if (chars.length === 0) return [];
  if (chars.length === 1) return [chars[0]];

  const out = new Set<string>();
  if (mode === "index") {
    if (zhSegmenter) {
      for (const seg of zhSegmenter.segment(run)) {
        if (seg.isWordLike) out.add(seg.segment);
      }
    }
    for (let i = 0; i < chars.length - 1; i++) {
      out.add(chars[i] + chars[i + 1]);
    }
    for (const ch of chars) {
      out.add(ch);
    }
    return [...out];
  }

  if (zhSegmenter) {
    const segs = [...zhSegmenter.segment(run)]
      .filter((seg) => seg.isWordLike)
      .map((seg) => seg.segment);
    let i = 0;
    while (i < segs.length) {
      const seg = segs[i];
      const segChars = [...seg];
      if (segChars.length === 1) {
        // Merge consecutive 1-char segments into overlapping bigrams; never emit bare unigrams
        // for multi-character CJK runs (fixes "角码" -> ["角", "码"], "螺钉" -> ["螺", "钉"]).
        let j = i;
        const singles: string[] = [];
        while (j < segs.length && [...segs[j]].length === 1) {
          singles.push(segs[j]);
          j++;
        }
        if (singles.length >= 2) {
          for (let k = 0; k < singles.length - 1; k++) {
            out.add(singles[k] + singles[k + 1]);
          }
        } else if (i > 0) {
          const prevChars = [...segs[i - 1]];
          out.add(prevChars[prevChars.length - 1] + singles[0]);
        } else if (j < segs.length) {
          const nextChars = [...segs[j]];
          out.add(singles[0] + nextChars[0]);
        }
        i = j;
      } else if (segChars.length === 2) {
        out.add(seg);
        i++;
      } else {
        // Break 3+ character dictionary words into overlapping bigrams so query matches do not
        // depend on identical word boundaries across different browser segmenter dictionaries.
        for (let k = 0; k < segChars.length - 1; k++) {
          out.add(segChars[k] + segChars[k + 1]);
        }
        i++;
      }
    }
  }
  if (out.size === 0) {
    for (let i = 0; i < chars.length - 1; i++) {
      out.add(chars[i] + chars[i + 1]);
    }
  }
  return [...out];
}

function pushAsciiToken(out: string[], token: string) {
  out.push(token);
  if (token.includes("-")) out.push(...token.split("-").filter(Boolean), token.replace(/-/g, ""));
}

function splitTokens(text: string, mode: "index" | "query"): string[] {
  const words = normalize(text)
    .split(/[\s,;:()[\]{}"'#|+/*，。、；：（）【】「」『』《》！？·～×℃℉°÷±—–]+/)
    .map((w) => w.replace(/^[-.]+|[-.]+$/g, ""))
    .filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    if (HAS_CJK.test(w)) {
      for (const match of w.matchAll(HAN_RUN)) {
        out.push(...tokenizeHanRun(match[0], mode));
      }
      const residual = w.replace(/(?:\p{Script=Han}|[^\p{L}\p{N}.-])+/gu, " ");
      for (const piece of residual
        .split(/\s+/)
        .map((p) => p.replace(/^[-.]+|[-.]+$/g, ""))
        .filter(Boolean)) {
        pushAsciiToken(out, piece);
      }
      continue;
    }
    pushAsciiToken(out, w);
  }
  return out;
}

/** Words of normalized text: hyphenated ones (10-32, wcp-2073) and CJK runs segmented with bigrams/unigrams. */
export function tokenize(text: string): string[] {
  return splitTokens(text, "index");
}

/** Query tokenizer: uses Intl.Segmenter word boundaries so multi-word Chinese queries match with AND. */
export function tokenizeQuery(text: string): string[] {
  return splitTokens(text, "query");
}

export const isNumber = (term: string) => /^\d*\.?\d+$/.test(term);

export function processTerm(term: string): string | null {
  if (STOP_WORDS.has(term)) return null;
  // 0.500 and 0.5 are the same size.
  return isNumber(term) ? decimal(Number(term)) : term;
}

/** Other words people use for what part names abbreviate. */
const ALIASES: [RegExp, string][] = [
  [/\bbhcs\b/i, "button head cap screw bolt"],
  [/\bshcs\b/i, "socket head cap screw bolt"],
  [/\bfhcs\b/i, "flat head countersunk screw bolt"],
  [/\bscrew\b/i, "bolt"],
  [/\bnut\b/i, "nyloc locknut"],
  [/\bstandoff\b/i, "spacer"],
  [/\bbearing\b/i, "bearings"],
];

const aliasesOf = (text: string) =>
  ALIASES.filter(([re]) => re.test(text))
    .map(([, words]) => words)
    .join(" ");

type Doc = {
  id: number;
  aliases: string;
  name: string;
  family: string;
  sku: string;
  vendor: string;
  category: string;
  options: string;
};

export type CatalogIndex = MiniSearch<Doc>;

export function buildIndex(items: CatalogItem[], families: Map<number, CatalogFamily>) {
  const index = new MiniSearch<Doc>({
    fields: ["name", "family", "sku", "vendor", "category", "options", "aliases"],
    tokenize,
    processTerm,
    searchOptions: {
      boost: { sku: 3, name: 2, family: 1.5, aliases: 0.7 },
      tokenize: tokenizeQuery,
      prefix: (term) => !isNumber(term) && !isCjk(term),
      // One typo in short words, two in long ones ("bearnig" swaps two letters); never fuzzy on numbers or CJK.
      fuzzy: (term) =>
        isNumber(term) || isCjk(term) || term.length < 4 ? false : term.length < 6 ? 0.25 : 0.34,
    },
  });
  index.addAll(
    items.map((i) => ({
      id: i.id,
      aliases: aliasesOf(
        `${i.name} ${(i.familyId !== null && families.get(i.familyId)?.name) || ""}`,
      ),
      name: i.name,
      family: (i.familyId !== null && families.get(i.familyId)?.name) || "",
      sku: i.sku ?? "",
      vendor: i.vendor,
      category: i.category,
      options: Object.entries(i.options)
        .map(([k, v]) => `${k} ${v}`)
        .join(" "),
    })),
  );
  return index;
}

/**
 * Item ids matching the query, best first: every word must match; when nothing does, the items
 * matching the most words.
 */
export function searchIds(index: CatalogIndex, query: string): number[] {
  const all = index.search(query, { combineWith: "AND" });
  const results = all.length > 0 ? all : index.search(query, { combineWith: "OR" });
  return results.map((r) => r.id as number);
}
