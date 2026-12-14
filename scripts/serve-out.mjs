// Serves out/ the way GitHub Pages would: under a base path, directories resolve to
// index.html, and unknown URLs get out/404.html with a 404. Used to test the PWA locally.
//   NEXT_PUBLIC_BASE_PATH=/pdfdark npm run build
//   node scripts/serve-out.mjs 4173 /pdfdark
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "out");
const port = Number(process.argv[2] ?? 4173);
const base = (process.argv[3] ?? "").replace(/\/$/, "");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm", ".bcmap": "application/octet-stream", ".pfb": "application/octet-stream",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".pdf": "application/pdf",
};

function resolveFile(pathname) {
  const target = normalize(join(out, pathname));
  if (!target.startsWith(out)) return null;
  if (existsSync(target) && statSync(target).isFile()) return target;
  const index = join(target, "index.html");
  if (existsSync(index)) return index;
  return null;
}

createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  let file = null;
  if (pathname === base) {
    res.writeHead(301, { Location: `${base}/` }).end();
    return;
  }
  if (pathname.startsWith(`${base}/`)) file = resolveFile(decodeURIComponent(pathname.slice(base.length)));
  const status = file ? 200 : 404;
  file ??= join(out, "404.html");
  res.writeHead(status, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
}).listen(port, () => console.log(`Serving out/ at http://localhost:${port}${base}/`));
