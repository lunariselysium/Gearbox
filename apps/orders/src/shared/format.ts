// SPDX-License-Identifier: AGPL-3.0-only
/** The team's currency (its Orders setting), set once /me has loaded (shared/auth.tsx). */
let teamCurrency = "USD";
export function setTeamCurrency(currency: string) {
  teamCurrency = currency;
}
export const currentCurrency = () => teamCurrency;

/** "$12.50" from 1250 cents (in the team's currency unless told); "—" when unknown. */
export function formatCents(cents: number | null | undefined, currency = teamCurrency): string {
  if (cents === null || cents === undefined) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

/** Cents from a dollars or yuan string ("12.5" or "¥38.50" → 1250 / 3850); null when empty, NaN when invalid. */
export function parseDollars(value: string): number | null {
  const trimmed = value.replace(/[¥￥$,\s]/g, "");
  if (!trimmed) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(trimmed)) return Number.NaN;
  return Math.round(Number(trimmed) * 100);
}

/** A moment's date, where the viewer is. */
export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * A calendar day (a need-by date, an expiry), as dateInputToMs stores it. Read in UTC, so it's the
 * same day wherever the team is.
 */
export function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const DAY_MS = 86_400_000;

/**
 * A date input's "YYYY-MM-DD" as a calendar day: 16:00 UTC that day (how they've always been
 * stored), read back in UTC so it's the same day in every time zone.
 */
export function dateInputToMs(value: string): number | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 16) : null;
}

/** The reverse, for prefilling a date input. */
export function msToDateInput(ms: number | null): string {
  if (ms === null) return "";
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: "UTC" });
}

/** Today (where the viewer is) as a calendar day's start, to compare with stored days. */
export function startOfToday(): number {
  const today = new Date().toLocaleDateString("en-CA");
  return (dateInputToMs(today) as number) - 16 * 3_600_000;
}

/**
 * When an order must be placed to arrive by `needBy`: need-by minus the vendor's lead time and
 * shipping days. Null without a need-by date.
 */
export function placeBy(
  needBy: number | null,
  vendor: { leadTimeDays: number | null; shippingDays: number | null } | undefined,
): number | null {
  if (needBy === null) return null;
  return needBy - ((vendor?.leadTimeDays ?? 0) + (vendor?.shippingDays ?? 0)) * DAY_MS;
}
