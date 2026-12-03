// SPDX-License-Identifier: AGPL-3.0-only
export type PageType = "signin" | "signout";

export const WINDOW_MS = 30_000;

export function currentWindow(): number {
  return Math.floor(Date.now() / WINDOW_MS);
}

export function msUntilNextWindow(): number {
  return WINDOW_MS - (Date.now() % WINDOW_MS);
}

/** URL encoded into the QR code — scanned by the member's phone. */
export function buildQrUrl(type: PageType): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}?action=${type}&w=${currentWindow()}`;
}
