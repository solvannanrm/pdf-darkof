// One-off generator for the app icons (crescent moon on near-black). Re-run after editing
// the SVG below; the PNG outputs are committed.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// `inset` shrinks the moon toward the center. Maskable icons need it: platforms crop the
// outer ~20% into a circle or squircle.
function svg(size, inset) {
  const c = size / 2;
  const r = (size / 2) * (1 - inset) * 0.62;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="#0a0a0a"/>
  <defs><mask id="m"><rect width="${size}" height="${size}" fill="#fff"/><circle cx="${c + r * 0.45}" cy="${c - r * 0.3}" r="${r * 0.82}" fill="#000"/></mask></defs>
  <circle cx="${c - r * 0.1}" cy="${c + r * 0.05}" r="${r}" fill="#fbbf24" mask="url(#m)"/>
</svg>`);
}

const targets = [
  ["public/icons/icon-192.png", 192, 0.1],
  ["public/icons/icon-512.png", 512, 0.1],
  ["public/icons/icon-maskable-512.png", 512, 0.3],
  ["app/apple-icon.png", 180, 0.1],
  ["app/icon.png", 64, 0.05],
];
for (const [file, size, inset] of targets) {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  await sharp(svg(size, inset)).png().toFile(path);
  console.log("wrote", file);
}
