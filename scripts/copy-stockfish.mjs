#!/usr/bin/env node
// scripts/copy-stockfish.mjs
//
// The `stockfish` npm package (nmrugg/Stockfish.js — the same build Chess.com
// uses) ships its compiled engine with a content hash baked into the
// filename, e.g. `stockfish-19-lite-single-a1b2c3d.js` alongside a matching
// `.wasm`. The `.js` file has that exact `.wasm` filename hardcoded inside it
// for loading the binary, so we must copy both AS-IS (never rename them) and
// instead tell the client which filename to open, via a small manifest.
//
// This means the app never hardcodes a Stockfish filename or version number
// anywhere — it keeps working across `npm install` upgrades untouched.
//
// Runs automatically via the "postinstall" script in package.json.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  copyFileSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
const pkgDir = join(repoRoot, "node_modules", "stockfish");
const outDir = join(repoRoot, "public", "engine");

/** Recursively list every file under `dir`. */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

/**
 * Pick the best-matching build for a given extension. We want the "lite,
 * single-threaded" flavor: it needs no cross-origin-isolation headers (unlike
 * the multi-threaded build, which requires SharedArrayBuffer + COOP/COEP) and
 * loads fast, which matches the brief's "start with lite single-threaded".
 */
function pickBest(candidates, ext) {
  const files = candidates.filter((f) => f.toLowerCase().endsWith(ext));
  const scored = files.map((f) => {
    const name = f.toLowerCase();
    let score = 0;
    if (name.includes("lite")) score += 2;
    if (name.includes("single")) score += 2;
    if (name.includes("asm")) score -= 5; // last-resort non-WASM fallback
    if (name.includes("part-")) score -= 5; // chunked multi-threaded wasm
    return { f, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.f ?? null;
}

if (!existsSync(pkgDir)) {
  console.warn(
    "[copy-stockfish] node_modules/stockfish was not found, so no engine " +
      "files were staged into public/engine. This is expected if `npm " +
      "install` ran without network access. Run `npm install` again with " +
      "network access, which re-triggers this script."
  );
  process.exit(0);
}

const allFiles = walk(pkgDir);
const bestJs = pickBest(allFiles, ".js");

if (!bestJs) {
  console.warn(
    "[copy-stockfish] Found node_modules/stockfish but no .js build inside " +
      "it — the package layout may have changed. Check node_modules/stockfish " +
      "manually and update this script's search if needed."
  );
  process.exit(0);
}

// The .js build has its .wasm filename hardcoded inside it, so the most
// reliable way to find its actual pair is to read that reference out of the
// source directly, rather than scoring .wasm candidates independently (which
// could in principle pick a same-scored file from a different build).
let bestWasm = null;
try {
  const jsSource = readFileSync(bestJs, "utf8");
  const wasmRef = jsSource.match(/[\w.-]+\.wasm/);
  if (wasmRef) {
    bestWasm = allFiles.find((f) => f.split(/[\\/]/).pop() === wasmRef[0]) ?? null;
  }
} catch {
  // Fall through to the independent-scoring fallback below.
}
if (!bestWasm) {
  bestWasm = pickBest(allFiles, ".wasm");
}

mkdirSync(outDir, { recursive: true });

const jsName = bestJs.split(/[\\/]/).pop();
copyFileSync(bestJs, join(outDir, jsName));
console.log(`[copy-stockfish] Copied ${jsName} -> public/engine/`);

let wasmName = null;
if (bestWasm) {
  wasmName = bestWasm.split(/[\\/]/).pop();
  copyFileSync(bestWasm, join(outDir, wasmName));
  console.log(`[copy-stockfish] Copied ${wasmName} -> public/engine/`);
} else {
  console.warn(
    "[copy-stockfish] No matching .wasm file found alongside the .js build " +
      "— the engine will not be able to start."
  );
}

writeFileSync(
  join(outDir, "manifest.json"),
  JSON.stringify({ worker: jsName, wasm: wasmName }, null, 2) + "\n"
);
console.log("[copy-stockfish] Wrote public/engine/manifest.json");
