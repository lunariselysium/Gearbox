// SPDX-License-Identifier: AGPL-3.0-only
import { siteConfig } from "@g3/site-config/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    siteConfig({ app: "shop" }),

    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.ico", "favicon.svg", "apple-touch-icon.png"],
      manifest: {
        // One build serves every team, so the installed app is just "Shop".
        name: "Shop",
        short_name: "Shop",
        description: "Parts management and shop operations",
        theme_color: "#111827",
        background_color: "#030712",
        display: "standalone",
        // Its own installed app, apart from the team's other apps on the same address.
        id: "/shop/",
        scope: "/shop/",
        start_url: "/shop/",
        lang: "en",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "icon-512-maskable.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        // A link to the API (a drawing, a file download) is a page load too: it must reach the
        // worker, not get the app's page like every other address does.
        navigateFallbackDenylist: [/^\/shop\/api\//],
        runtimeCaching: [
          {
            // Shop's API, /shop/api/* (through Vite's proxy in dev).
            urlPattern: ({ url }) => url.pathname.startsWith("/shop/api/"),
            handler: "NetworkFirst",
            options: {
              // Every app on the team's address shares its caches: named for the app.
              cacheName: "shop-api-cache",
              networkTimeoutSeconds: 10,
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 7,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5174,
    strictPort: true,
    allowedHosts: [".grayjn.com"],
  },
});
