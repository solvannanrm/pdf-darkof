// Copies the PDF.js runtime data files (CJK CMaps, standard fonts, WASM decoders, ICC
// profiles) into public/pdfjs/ so they are served from our own origin and can be
// precached for offline use. Runs before every build; output is git-ignored.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "pdfjs-dist");
const dest = join(root, "public", "pdfjs");
const FOLDERS = ["cmaps", "standard_fonts", "wasm", "iccs"];

if (!existsSync(src)) {
  console.error("pdfjs-dist is not installed. Run `npm ci` first.");
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const folder of FOLDERS) {
  const from = join(src, folder);
  if (!existsSync(from)) {
    console.error(`Missing pdfjs-dist/${folder}. The PDF.js version may have changed its layout.`);
    process.exit(1);
  }
  cpSync(from, join(dest, folder), { recursive: true });
}
console.log(`Copied PDF.js assets (${FOLDERS.join(", ")}) to public/pdfjs/`);
