// SPDX-License-Identifier: AGPL-3.0-only
import { siteConfig } from "@g3/site-config/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [siteConfig({ app: "skillTree" }), react(), tailwindcss()],
  server: {
    port: 5180,
    strictPort: true,
    allowedHosts: [".grayjn.com"],
  },
});
