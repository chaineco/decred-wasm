// scripts/copy-wasm.js
import { cpSync, mkdirSync, existsSync } from "fs";
import { resolve } from "path";

const srcDir = resolve(process.cwd(), "src", "wasm");
const destDir = resolve(process.cwd(), "dist", "wasm");

if (!existsSync(srcDir)) {
  console.error(`scripts/copy-wasm.js: source dir not found: ${srcDir}`);
  process.exit(1);
}

mkdirSync(destDir, { recursive: true });

// copy everything in src/wasm to dist/wasm
// Node 16+ supports cpSync with recursive
try {
  cpSync(srcDir, destDir, { recursive: true });
  console.log(`Copied ${srcDir} -> ${destDir}`);
} catch (err) {
  console.error("Copy failed:", err);
  process.exit(2);
}
