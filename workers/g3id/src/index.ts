// SPDX-License-Identifier: AGPL-3.0-only
import { corsOrigin } from "@g3/site-config";
import { withApiPrefix } from "@g3/site-config/worker";
import { Hono } from "hono";
import { cors } from "hono/cors";
import packageJson from "../package.json";
import { adminRouter } from "./routes/admin";
import { authRouter } from "./routes/auth";
import { dingtalkAuthRouter } from "./routes/auth/dingtalk";
import { discordAuthRouter } from "./routes/auth/discord";
import { emailAuthRouter } from "./routes/auth/email";
import { githubAuthRouter } from "./routes/auth/github";
import { googleAuthRouter } from "./routes/auth/google";
import { pinAuthRouter } from "./routes/auth/pin";
import { signupNameRouter } from "./routes/auth/signup-name";
import { slackAuthRouter } from "./routes/auth/slack";
import { steamAuthRouter } from "./routes/auth/steam";
import { demoAuthRouter, demoInternalRouter } from "./routes/demo";
import { internalRouter } from "./routes/internal";
import { kioskRouter } from "./routes/kiosk";
import { adminSignInRouter, teamChatRouter, teamSignInRouter } from "./routes/sign-in-methods";
import { slackRouter } from "./routes/slack";
import { teamUiRouter } from "./routes/team-ui";
import { teamsRouter } from "./routes/teams";
import { usersRouter } from "./routes/users";
import type { AppEnv } from "./types";

const base = new Hono<AppEnv>();

base.onError((err, c) => {
  console.error(err);
  return c.json({ error: "Internal server error." }, 500);
});

base.use(
  "*",
  cors({
    origin: corsOrigin,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "x-kiosk-token"],
    credentials: true,
  }),
);

const app = base
  .get("/health", (c) => c.json({ status: "ok", service: "g3id", version: packageJson.version }))
  .route("/auth", authRouter)
  .route("/auth", emailAuthRouter)
  .route("/auth", githubAuthRouter)
  .route("/auth", googleAuthRouter)
  .route("/auth", pinAuthRouter)
  .route("/auth", slackAuthRouter)
  .route("/auth", discordAuthRouter)
  .route("/auth", dingtalkAuthRouter)
  .route("/auth", steamAuthRouter)
  .route("/auth", demoAuthRouter)
  .route("/auth", signupNameRouter)
  .route("/admin/team/sign-in", adminSignInRouter)
  .route("/admin", adminRouter)
  .route("/team/sign-in", teamSignInRouter)
  .route("/team/chat", teamChatRouter)
  .route("/team/ui", teamUiRouter)
  .route("/users", usersRouter)
  .route("/teams", teamsRouter)
  .route("/internal", internalRouter)
  .route("/internal", demoInternalRouter)
  .route("/", kioskRouter)
  .route("/slack", slackRouter);

export { app };
export type G3IDApp = typeof app;
export default { fetch: withApiPrefix(app.fetch) };
