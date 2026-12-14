# PDF Dark Offline

An installable, fully offline PWA for reading PDFs in dark mode. A fork of [PDF Dark](https://github.com/1436941541/pdf-dark) (MIT), kept to its two tools:

- **Reader** (`/`): open a PDF on a dark background, with theme, darkness and warmth controls.
- **Invert & download** (`/invert-pdf-colors/`): write the dark (or Dark → Light for print) colors into a new PDF.

The dark-mode algorithm is upstream's: saturated pixels (photos, charts) keep their colors, while text and backgrounds are themed. It is deliberately unchanged here.

## What this fork changes

- **Offline-first PWA.** A service worker precaches the whole app, including the PDF.js worker, CJK CMaps, standard fonts and WASM decoders. After the first visit, nothing needs a network.
- **Installable.** Web app manifest and icons; "Update ready" prompt instead of surprise reloads.
- **Open from the OS.** On Chromium desktop, the installed app registers as a PDF handler (`file_handlers`), so it appears in "Open with".
- **No tracking or monitoring.** Ads, analytics, error reporting and the Cloudflare Worker are removed. The only host the app talks to is its own.
- **Static export for GitHub Pages.** No server-side code.

## Develop

```bash
npm install
npm run dev          # service worker is disabled in dev
npm test
```

## Build and test the PWA locally

The service worker only runs in a production build. To mimic GitHub Pages' project-site path:

```bash
NEXT_PUBLIC_BASE_PATH=/pdfdark npm run build
node scripts/serve-out.mjs 4173 /pdfdark      # http://localhost:4173/pdfdark/
```

Load it once online, then stop the server and reload: the app should still open and read PDFs. Check Application → Service Workers in DevTools.

## Deploy to GitHub Pages

1. Settings → Pages → Source: **GitHub Actions**.
2. On a fresh fork, open the **Actions** tab and enable workflows (GitHub disables them on forks until you do).
3. Push to `main`. [`.github/workflows/pages.yml`](.github/workflows/pages.yml) builds with `NEXT_PUBLIC_BASE_PATH=/<repo>` and deploys `out/`.

For a custom domain or a `<user>.github.io` repo, set `NEXT_PUBLIC_BASE_PATH` to an empty string in the workflow.

## How the offline layer works

- `scripts/copy-pdfjs-assets.mjs` (prebuild) copies PDF.js data files into `public/pdfjs/`; `lib/pdfjs-assets.ts` points `getDocument` at them.
- `scripts/build-sw.mjs` (postbuild) lists every file in `out/`, hashes them, and writes `out/sw.js` from `scripts/sw-template.js`. A new build means a new cache; the old one is deleted on activation.
- Worker scripts are served as synthetic responses because Turbopack workers read their config from the URL `#fragment`, which a plain cached response would drop.

## Staying in sync with upstream

```bash
git remote add upstream https://github.com/1436941541/pdf-dark.git   # already set if cloned from it
git fetch upstream && git merge upstream/main
```

Files this fork deleted (blog, other tools, monitoring) will show as modify/delete conflicts when upstream edits them; resolve with `git rm`. The algorithm files (`lib/dark-color.ts`, `lib/pixel-dark.ts`, `lib/dark-worker.ts`, `lib/image-regions.ts`, `lib/content-recolor.ts`, `lib/build-dark-pdf.ts`) are untouched, so improvements there merge cleanly.

## License

MIT, see [LICENSE](LICENSE). Original work © PDF Dark.
