// SPDX-License-Identifier: AGPL-3.0-only
import { teamAppUrlVia } from "@g3/site-config";
import type { AppEnv } from "../types";

/** The team's Orders page (https://orders-1648.frcgearbox.com), or through the dev gateway. */
export const ordersUrl = (env: AppEnv["Bindings"], teamId: string) =>
  teamAppUrlVia(env.LOCAL_GATEWAY_URL || undefined, teamId, "orders");
