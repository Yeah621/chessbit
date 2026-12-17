#!/usr/bin/env node
// ChessLens engine bridge — run:  node bridge/bridge.mjs [--config path\to\engines.json]
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createBridge, loadConfig } from "./bridge-core.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const flag = process.argv.indexOf("--config");
const configPath = path.resolve(flag > 0 ? (process.argv[flag + 1] ?? "") : path.join(here, "engines.json"));

if (!existsSync(configPath)) {
  console.error(`Belum ada file pengaturan: ${configPath}`);
  console.error("Salin bridge/engines.example.json menjadi bridge/engines.json, lalu isi path engine kamu.");
  process.exit(1);
}

let config;
try {
  config = loadConfig(JSON.parse(readFileSync(configPath, "utf8")));
} catch (err) {
  console.error(`engines.json bermasalah: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}

const bridge = createBridge(config, { log: (line) => console.log(line) });
console.log("Memeriksa engine…");
try {
  const { port } = await bridge.start();
  for (const info of bridge.infos) {
    if (info.ok) {
      const elo = info.hasElo ? `UCI_Elo ${info.eloMin ?? "?"}–${info.eloMax ?? "?"}` : "tanpa UCI_Elo (hanya level Maksimum untuk Main)";
      console.log(`  ✓ ${info.id}: ${info.engineName ?? info.name} — ${elo}${info.hasMultiPv ? "" : ", tanpa MultiPV"}`);
    } else {
      console.log(`  ✗ ${info.id}: ${info.error}`);
    }
  }
  console.log(`\nJembatan siap di ws://127.0.0.1:${port}`);
  console.log(`Alamat aplikasi yang diizinkan: ${[...config.allowedOrigins].join(", ")}`);
  console.log("Tekan Ctrl+C untuk berhenti.");
} catch (err) {
  console.error(`Gagal menyalakan jembatan: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
process.on("SIGINT", async () => {
  await bridge.stop();
  process.exit(0);
});
