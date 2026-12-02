#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { site } from "../packages/site-config/src/site.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, "..", ".dev-ports.json");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServers(config, timeout = 60000) {
  const startTime = Date.now();
  const allServers = [...Object.values(config.apps), ...Object.values(config.workers)];

  console.log("⏳ Waiting for servers to be ready...");

  while (Date.now() - startTime < timeout) {
    let readyCount = 0;

    for (const server of allServers) {
      try {
        await fetch(server.url, {
          method: "HEAD",
          timeout: 1000,
        });
        server.ready = true;
        readyCount++;
      } catch {
        server.ready = false;
      }
    }

    if (readyCount === allServers.length) {
      return true;
    }

    process.stdout.write(`\r✓ ${readyCount}/${allServers.length} servers ready`);
    await sleep(1000);
  }

  process.stdout.write("\n");
  return false;
}

function printServerInfo(config) {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`  ${site.team.name} Development Servers`);
  console.log(`${"=".repeat(60)}\n`);

  console.log("📱 Apps:");
  for (const [, server] of Object.entries(config.apps)) {
    console.log(`  • ${server.name.padEnd(30)} ${server.url}`);
  }

  console.log("\n⚙️  Workers:");
  for (const [, server] of Object.entries(config.workers)) {
    console.log(`  • ${server.name.padEnd(30)} ${server.url}`);
  }

  // Every team's addresses, through the gateway (roadmap 2.9): gearbox.localhost (DEV_DOMAIN in
  // @g3/site-config) stands for the platform's domain, and pages and /api come from the servers above.
  const gateway = config.workers.gateway?.url;
  if (gateway) {
    const at = (host) => gateway.replace("localhost", `${host}gearbox.localhost`);
    console.log("\n🌐 Through the gateway:");
    console.log(`  • ${"Platform (sign-up)".padEnd(30)} ${at("")}`);
    console.log(
      `  • ${`Team ${site.team.number} sign-in`.padEnd(30)} ${at(`id-${site.team.number}.`)}`,
    );
    console.log(`  • ${`Team ${site.team.number} home`.padEnd(30)} ${at(`${site.team.number}.`)}`);
    console.log(`  • ${"Any team's app".padEnd(30)} ${at("<app>-<number>.")}`);
  }

  console.log(`\n${"=".repeat(60)}`);
  console.log("  ✅ All servers are ready!");
  console.log(`${"=".repeat(60)}\n`);
}

async function main() {
  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));

    console.log(`🚀 Starting ${site.team.name} development servers...\n`);

    // Start the dev servers in background
    const devProcess = spawn("pnpm", ["-r", "--parallel", "--no-bail", "--if-present", "dev"], {
      cwd: path.join(__dirname, ".."),
      stdio: "inherit",
      shell: true,
    });

    // Wait for servers to be ready
    const allReady = await waitForServers(config);

    // Clear the loading line
    console.log("\n");

    // Print server info
    printServerInfo(config);

    if (!allReady) {
      console.log("⚠️  Timeout waiting for servers, but they may still be starting...\n");
    }

    // Keep the process alive
    devProcess.on("exit", (code) => {
      process.exit(code || 0);
    });
  } catch (error) {
    console.error("Error:", error);
    process.exit(1);
  }
}

main();
