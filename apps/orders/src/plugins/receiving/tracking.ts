// SPDX-License-Identifier: AGPL-3.0-only
import { currentCurrency } from "../../shared/format";

const kuaidi100 = (t: string) => `https://www.kuaidi100.com/chaxun?nu=${encodeURIComponent(t)}`;

/**
 * The carrier's tracking page for a tracking number, guessed from its format.
 *
 * Precedence:
 * 1. Explicit letter prefixes first (UPS 1Z, SF Express SF, JD Logistics JD, YTO YT, EMS E*CN)
 *    so they never collide with numeric rules.
 * 2. USPS (92-95... or 82...).
 * 3. Length/prefix-specific numeric CN carriers before FedEx's broad 12/15/20-digit rule:
 *    - ZTO: 14 digits starting with 73/75/77/78 (never overlaps FedEx 12/15/20).
 *    - STO: 15 digits starting with 77.
 *    - Yunda: 15 digits starting with 43.
 * 4. FedEx (12, 15, or 20 digits).
 * 5. Fallback: Kuaidi100 when team currency is CNY, Google Search otherwise.
 */
export function trackingUrl(tracking: string): { label: string; href: string } {
  const t = tracking.replace(/\s+/g, "");
  if (/^1Z[0-9A-Z]{16}$/i.test(t))
    return { label: "UPS", href: `https://www.ups.com/track?tracknum=${t}` };
  if (/^SF\d{13,15}$/i.test(t)) return { label: "顺丰 SF", href: kuaidi100(t) };
  if (/^JD[A-Z0-9]{11,15}$/i.test(t)) return { label: "京东物流", href: kuaidi100(t) };
  if (/^YT\d{13}$/i.test(t)) return { label: "圆通 YTO", href: kuaidi100(t) };
  if (/^E[A-Z]\d{9}CN$/i.test(t)) return { label: "EMS", href: kuaidi100(t) };
  if (/^(9[2-5]\d{18,20}|82\d{8})$/.test(t)) {
    return { label: "USPS", href: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${t}` };
  }
  if (/^7[3578]\d{12}$/.test(t)) return { label: "中通 ZTO", href: kuaidi100(t) };
  if (/^77\d{13}$/.test(t)) return { label: "申通 STO", href: kuaidi100(t) };
  if (/^43\d{13}$/.test(t)) return { label: "韵达", href: kuaidi100(t) };
  if (/^(\d{12}|\d{15}|\d{20})$/.test(t))
    return { label: "FedEx", href: `https://www.fedex.com/fedextrack/?trknbr=${t}` };
  return {
    label: "Track",
    href:
      currentCurrency() === "CNY"
        ? kuaidi100(t)
        : `https://www.google.com/search?q=${encodeURIComponent(t)}`,
  };
}
