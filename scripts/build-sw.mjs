// Post-build: lists every file in out/ and writes out/sw.js from scripts/sw-template.js
// with that list and a content hash baked in. A changed hash makes the browser install the
// new worker, which precaches the new files and then discards the old cache.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "out");

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

// Paths are relative to the deploy root and resolved against the worker's scope at runtime,
// so the same build works at "/" and at "/<repo>/".
function toUrlPath(file) {
  const rel = relative(out, file).split(sep).join("/");
  if (rel === "index.html") return "./";
  if (rel.endsWith("/index.html")) return rel.slice(0, -"index.html".length);
  return rel;
}

const files = walk(out).filter((f) => {
  const rel = relative(out, f).split(sep).join("/");
  return rel !== "sw.js" && rel !== ".nojekyll" && !rel.endsWith(".map");
});
const hash = createHash("sha256");
for (const f of files.sort()) {
  hash.update(relative(out, f));
  hash.update(readFileSync(f));
}
const template = readFileSync(join(root, "scripts", "sw-template.js"), "utf8");
hash.update(template); // a change to the worker logic alone must also bump the version
const version = hash.digest("hex").slice(0, 12);
const urls = [...new Set(files.map(toUrlPath))].sort();

const sw = template
  .replace("__SW_VERSION__", JSON.stringify(version))
  .replace("__PRECACHE_URLS__", JSON.stringify(urls));
writeFileSync(join(out, "sw.js"), sw);
writeFileSync(join(out, ".nojekyll"), "");
console.log(`Service worker ${version}: precaching ${urls.length} files`);
