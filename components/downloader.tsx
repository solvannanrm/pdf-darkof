"use client";

import { readPdfFile } from "@/lib/pdf-file-read-diagnostics";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { loadPageBitmap, type PdfFailureDiagnostic, type PdfInvertStep, type ImageCacheSnapshotProvider } from "@/lib/pdf-image-diagnostics";
import { summarizeImageCache } from "@/lib/pdf-image-resource-diagnostics";
import { restoreDarkWorkerError } from "@/lib/dark-worker-diagnostics";
import { THEMES, THEME_IDS, type ThemeId } from "@/lib/themes";
import type { DarkifyRequest, DarkifyResponse } from "@/lib/dark-worker";
import { getPageImageRects, type ImageRect } from "@/lib/image-regions";
import { canvasToJpegBlob, yieldToMain } from "@/lib/main-thread";
import { getPdfRenderScale } from "@/lib/pdf-render-limits";
import {
  buildDarkPdf,
  prepareDarkPdf,
  imageTreatment,
  RENDER_SCALE,
  type ImageMode,
  type DarkPdfDraft,
  type PageRender,
} from "@/lib/build-dark-pdf";
import {
  effectiveThemeBg,
  imageDimAlpha,
  type InvertDirection,
} from "@/lib/dark-color";
import { pdfOpenErrorText } from "@/lib/pdf-load-error";
import { T, type Locale } from "@/lib/i18n";
import { PDFJS_ASSET_OPTIONS } from "@/lib/pdfjs-assets";
import { DropZone } from "./drop-zone";
import { beginPdfOperation, trackPdfDownload } from "@/lib/pdf-monitoring";

/** effectiveThemeBg result → CSS color. */
const bgCss = (c: { r: number; g: number; b: number }) =>
  `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;

const SUPPORT_EMAIL = "hello@pdfdark.org";

/** How long a finished download's Blob URL stays alive; Safari may read it after click() returns. */
const DOWNLOAD_URL_TTL_MS = 60_000;

async function copySupportEmail(): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      return true;
    } catch {
      // Fall back to selection-based copying below.
    }
  }

  const previousFocus = document.activeElement;
  const input = document.createElement("textarea");
  input.value = SUPPORT_EMAIL;
  input.readOnly = true;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  try {
    input.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    input.remove();
    if (previousFocus instanceof HTMLElement) previousFocus.focus();
  }
}

type Status =
  | { kind: "config" }
  | { kind: "processing"; phase: "render" | "build"; done: number; total: number }
  | { kind: "done"; filename: string }
  | { kind: "error"; message?: string };

function cancelledError() {
  return new DOMException("PDF conversion was cancelled", "AbortError");
}

function throwIfCancelled(cancelled: () => boolean) {
  if (cancelled()) throw cancelledError();
}

/**
 * The converter-page flow: pick theme/image/darkness/warmth up front, then
 * drop a PDF and the darkened file is built and downloaded straight away —
 * no in-browser reading step (that's the reader on the homepage).
 */
export function Downloader({ locale = "en" }: { locale?: Locale }) {
  const t = T[locale];
  const [direction, setDirection] = useState<InvertDirection>("dark");
  const [theme, setTheme] = useState<ThemeId>("midnight");
  const [darkImageMode, setDarkImageMode] = useState<ImageMode>("smart");
  const imageMode: ImageMode = direction === "light" ? "smart" : darkImageMode;
  const [darkness, setDarkness] = useState(100);
  const [warmth, setWarmth] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: "config" });
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");

  const cancelledRef = useRef(false);
  const operationRef = useRef<ReturnType<typeof beginPdfOperation> | null>(null);
  // The last download's Blob URL, released after its TTL or when the next conversion starts.
  const downloadUrlRef = useRef<string | null>(null);

  /** Revoke the given Blob URL, or the current one, and forget it if it is the current one. */
  const releaseDownloadUrl = useCallback((url?: string) => {
    const target = url ?? downloadUrlRef.current;
    if (!target) return;
    URL.revokeObjectURL(target);
    if (downloadUrlRef.current === target) downloadUrlRef.current = null;
  }, []);

  useEffect(() => () => releaseDownloadUrl(), [releaseDownloadUrl]);

  // Worker setup — same darkify worker the reader uses.
  const workerRef = useRef<Worker | null>(null);
  const msgIdRef = useRef(0);
  const pendingRef = useRef(
    new Map<number, { resolve: (blob: Blob) => void; reject: (err: Error) => void }>(),
  );

  useEffect(() => {
    const pending = pendingRef.current;
    let disposed = false;
    const w = new Worker(new URL("../lib/dark-worker.ts", import.meta.url), {
      type: "module",
    });
    w.onerror = (event) => {
      // Only this effect's intentionally terminated worker is cancellation.
      // Active worker failures must still reach the global error monitor.
      if (disposed) {
        try { event.preventDefault(); } catch { /* Preserve reporting for non-standard events. */ }
      }
    };
    w.onmessage = (e: MessageEvent<DarkifyResponse>) => {
      const { id } = e.data;
      const cb = pending.get(id);
      if (!cb) return;
      pending.delete(id);
      if ("error" in e.data) cb.reject(restoreDarkWorkerError(e.data));
      else cb.resolve(e.data.blob);
    };
    workerRef.current = w;
    return () => {
      disposed = true;
      cancelledRef.current = true;
      operationRef.current?.cancel();
      for (const { reject } of pending.values()) reject(cancelledError());
      pending.clear();
      w.terminate();
      workerRef.current = null;
    };
  }, []);

  /** Darken one rendered page bitmap through the worker. */
  const darkify = useCallback(
    async (
      originalBlob: Blob,
      width: number,
      height: number,
      imageRects: ImageRect[],
      cancelled: () => boolean,
      pageNumber: number,
      getCacheSnapshot?: ImageCacheSnapshotProvider,
    ): Promise<Blob> => {
      throwIfCancelled(cancelled);
      const w = workerRef.current;
      if (!w) throw new Error("worker not ready");
      const bitmap = await loadPageBitmap(originalBlob, {
        pageNumber,
        width,
        height,
        imageRegionCount: imageRects.length,
      }, () => throwIfCancelled(cancelled), getCacheSnapshot);

      const rects = imageRects.filter(
        (r) => imageTreatment(imageMode, r, direction) !== "invert",
      );
      const id = ++msgIdRef.current;
      try {
        const outBlob = await new Promise<Blob>((resolve, reject) => {
          pendingRef.current.set(id, { resolve, reject });
          const req: DarkifyRequest = {
            id,
            bitmap,
            width,
            height,
            theme,
            direction,
            pageNumber,
            sourceBytes: originalBlob.size,
            imageMode,
            darkness: darkness / 100,
            warmth: warmth / 100,
            imageRects: rects,
            imageDims: rects.map((r) =>
              direction === "light"
                ? 0
                : imageTreatment(imageMode, r) === "dim"
                  ? imageDimAlpha(r.brightness)
                  : 0,
            ),
            releaseResources: true,
          };
          try {
            w.postMessage(req, [bitmap]);
          } catch (error) {
            pendingRef.current.delete(id);
            reject(error);
          }
        });
        throwIfCancelled(cancelled);
        return outBlob;
      } finally {
        // Transferred bitmaps are detached here; close also covers a failed send.
        bitmap.close();
      }
    },
    [theme, direction, imageMode, darkness, warmth],
  );

  /** Full pipeline: render every page, darken it, build the PDF, download. */
  const processFile = useCallback(
    async (file: File) => {
      cancelledRef.current = false;
      // A new export must not stack on the previous output still held for Safari.
      releaseDownloadUrl();
      let invertStep: PdfInvertStep = "load_pdfjs";
      let pageNumber = 0;
      let failureGeometry: PdfFailureDiagnostic = { inputBytes: file.size };
      operationRef.current?.cancel();
      const operation = beginPdfOperation("invert", "export", { bytes: file.size });
      let pdf: PDFDocumentProxy | undefined;
      let loadingTask: PDFDocumentLoadingTask | undefined;
      let scratch: HTMLCanvasElement | undefined;
      const pages: PageRender[] = [];
      // Mirrors the step so an unfinished export (closed or killed tab) still reports where it stopped.
      const markStep = (next: PdfInvertStep) => {
        invertStep = next;
        operation.progress(next, pageNumber || undefined, pdf?.numPages);
      };
      markStep("load_pdfjs");
      operationRef.current = operation;
      setCopyStatus("idle");
      setStatus({ kind: "processing", phase: "render", done: 0, total: 0 });
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();

        markStep("read_file");
        let srcBytes: ArrayBuffer | undefined = await readPdfFile(file);
        markStep("parse_pdf");
        loadingTask = pdfjs.getDocument({ data: srcBytes.slice(0), ...PDFJS_ASSET_OPTIONS });
        pdf = await loadingTask.promise;
        if (cancelledRef.current) return;
        setStatus({
          kind: "processing",
          phase: "render",
          done: 0,
          total: pdf.numPages,
        });

        // Recolor vector pages during the render loop instead of retaining a
        // raster JPEG for every page until assembly (see prepareDarkPdf).
        let draft: DarkPdfDraft | undefined = await prepareDarkPdf(srcBytes, pdf.numPages, theme, imageMode, darkness / 100, warmth / 100, direction);
        if (cancelledRef.current) return;

        // Small scratch canvas for per-image brightness sampling.
        scratch = document.createElement("canvas");
        scratch.width = 32;
        scratch.height = 32;
        const scratchCtx = scratch.getContext("2d", { willReadFrequently: true });

        for (let i = 1; i <= pdf.numPages; i++) {
          if (cancelledRef.current) return;
          pageNumber = i;
          failureGeometry = { inputBytes: file.size, totalPages: pdf.numPages };
          markStep("get_page");
          const page = await pdf.getPage(i);
          const baseViewport = page.getViewport({ scale: 1 });
          const renderScale = getPdfRenderScale(
            baseViewport.width,
            baseViewport.height,
            RENDER_SCALE,
          );
          const viewport = page.getViewport({ scale: renderScale });
          failureGeometry = {
            ...failureGeometry, pageWidth: Math.max(1, Math.floor(viewport.width)),
            pageHeight: Math.max(1, Math.floor(viewport.height)), baseWidth: baseViewport.width,
            baseHeight: baseViewport.height, renderScale, renderScaleLimited: renderScale < RENDER_SCALE,
          };

          // Locate raster images before page.render() — see pdf-viewer.tsx.
          let imageRects: ImageRect[] = [];
          let scannedPage = false;
          try {
            const scan = await getPageImageRects(page, viewport);
            imageRects = scan.rects;
            scannedPage = scan.scanned;
          } catch (err) {
            console.warn("[pdf-dark] image-region scan failed", err);
          }
          failureGeometry.imageRegionCount = imageRects.length;
          await yieldToMain();

          markStep("render_page");
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          try {
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("2D canvas not supported");
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;
            throwIfCancelled(() => cancelledRef.current);
            await yieldToMain();

            let alreadyLight = false;
            if (scratchCtx) {
              if (direction === "light") {
                try {
                  scratchCtx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, 32, 32);
                  const pd = scratchCtx.getImageData(0, 0, 32, 32).data;
                  let pageLumSum = 0;
                  const borderLums: number[] = [];
                  for (let py = 0; py < 32; py++) {
                    for (let px = 0; px < 32; px++) {
                      const idx = (py * 32 + px) * 4;
                      const lum = 0.299 * pd[idx] + 0.587 * pd[idx + 1] + 0.114 * pd[idx + 2];
                      pageLumSum += lum;
                      if (px === 0 || px === 31 || py === 0 || py === 31) borderLums.push(lum);
                    }
                  }
                  borderLums.sort((a, b) => a - b);
                  const borderMedian = borderLums[borderLums.length >> 1] ?? 0;
                  const pageMean = pageLumSum / 1024;
                  alreadyLight = pageMean >= 150 && borderMedian >= 180;
                } catch {
                  alreadyLight = false;
                }
              }
              for (const r of imageRects) {
                try {
                  scratchCtx.drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, 32, 32);
                  const d = scratchCtx.getImageData(0, 0, 32, 32).data;
                  let lumSum = 0;
                  let satSum = 0;
                  for (let j = 0; j < d.length; j += 4) {
                    lumSum += 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
                    const mx = Math.max(d[j], d[j + 1], d[j + 2]);
                    const mn = Math.min(d[j], d[j + 1], d[j + 2]);
                    satSum += (mx - mn) / 255;
                  }
                  const n = d.length / 4;
                  r.brightness = lumSum / n;
                  r.saturation = satSum / n;
                } catch {
                  // leave features undefined → classifier falls back to a mild veil
                }
              }
            }

            await yieldToMain();
            markStep("recolor_page");
            const vector = await draft.recolorPage(i - 1, {
              scannedPage,
              imageRects,
              alreadyLight,
            });
            throwIfCancelled(() => cancelledRef.current);
            let displayBlob: Blob | undefined;
            if (!vector) {
              markStep("encode_page");
              const originalBlob = await canvasToJpegBlob(canvas, 0.88);
              // "Original" mode keeps scanned pages as-is; already-light pages
              // in Dark → Light mode also stay white instead of flipping black.
              markStep("darkify_page");
              displayBlob =
                (imageMode === "original" && scannedPage) ||
                (direction === "light" && alreadyLight)
                  ? originalBlob
                  : await darkify(
                      originalBlob,
                      canvas.width,
                      canvas.height,
                      imageRects,
                      () => cancelledRef.current,
                      i,
                      () => summarizeImageCache(pages, pdf?.numPages),
                    );
            }
            if (cancelledRef.current) return;

            pages.push({
              ...(displayBlob ? { displayBlob } : {}),
              width: canvas.width,
              height: canvas.height,
              imageRects,
              scannedPage,
              alreadyLight,
              ...(renderScale < RENDER_SCALE ? {
                rasterPageSize: {
                  width: baseViewport.width / page.userUnit,
                  height: baseViewport.height / page.userUnit,
                  userUnit: page.userUnit,
                },
              } : {}),
            });
            setStatus({
              kind: "processing",
              phase: "render",
              done: i,
              total: pdf.numPages,
            });
          } finally {
            canvas.width = 0;
            canvas.height = 0;
            // PDF.js keeps a rendered page's operator list and decoded images
            // until asked to drop them; without this a long export holds every
            // page's render data at once. Assembly re-fetches pages it needs.
            page.cleanup();
          }
        }

        failureGeometry = { inputBytes: file.size, totalPages: pdf.numPages };
        setStatus({
          kind: "processing",
          phase: "build",
          done: pdf.numPages,
          total: pdf.numPages,
        });
        markStep("build_pdf");
        let outBytes: Uint8Array | undefined;
        let objectPages = 0;
        let rasterPages = 0;
        ({ bytes: outBytes, objectPages, rasterPages } = await buildDarkPdf(
          srcBytes,
          pages,
          theme,
          imageMode,
          pdf,
          darkness / 100,
          warmth / 100,
          draft,
          direction,
        ));
        if (cancelledRef.current) return;
        console.info(
          `[pdf-dark] download built: ${objectPages} vector page(s), ${rasterPages} raster page(s)`,
        );

        // The output is complete. Release the source copies, retained page
        // images and the PDF.js worker before allocating the download Blob:
        // this is the export's memory peak, where iOS was killing the tab.
        markStep("release_resources");
        const totalPages = pdf.numPages;
        const outputSize = outBytes.byteLength;
        pages.length = 0;
        srcBytes = undefined;
        draft = undefined;
        const finishedTask = loadingTask;
        loadingTask = undefined;
        try {
          await finishedTask?.destroy();
        } catch {
          console.warn("[pdf-dark] PDF cleanup failed");
        }
        if (cancelledRef.current) return;

        markStep("create_blob");
        // pdf-lib's save() returns a fresh, non-shared buffer; passing it
        // directly avoids holding a second full copy of the output.
        const blob = new Blob([outBytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
        outBytes = undefined;

        markStep("download");
        const url = URL.createObjectURL(blob);
        downloadUrlRef.current = url;
        const suffix = direction === "light" ? "light" : theme;
        const filename = file.name.replace(/\.pdf$/i, "") + `-${suffix}.pdf`;
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        // Safari can start the download after click() returns. Keep the Blob
        // URL alive until then, and attach the anchor for its download path.
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => releaseDownloadUrl(url), DOWNLOAD_URL_TTL_MS);
        operation.success(totalPages);
        trackPdfDownload("invert", totalPages, outputSize);
        setStatus({ kind: "done", filename });
      } catch (e) {
        if (!cancelledRef.current) console.error("[pdf-dark] convert failed", e);
        // Encrypted / empty / corrupt uploads are user input, not bugs —
        // keep them out of Sentry error alerts.
        if (!cancelledRef.current) operation.failure(e, { ...failureGeometry, invertStep, pageNumber, getCacheSnapshot: () => summarizeImageCache(pages, pdf?.numPages) });
        if (!cancelledRef.current) {
          setStatus({
            kind: "error",
            message: pdfOpenErrorText(e, locale) ?? undefined,
          });
        }
      } finally {
        operation.cancel();
        pages.length = 0;
        if (scratch) {
          scratch.width = 0;
          scratch.height = 0;
        }
        // Keep PDF.js resources through assembly: overlays and text still use them.
        try {
          await loadingTask?.destroy();
        } catch {
          console.warn("[pdf-dark] PDF cleanup failed");
        }
      }
    },
    [theme, direction, imageMode, darkness, warmth, darkify, locale, releaseDownloadUrl],
  );

  // Slider tracks painted with the actual background colors each end of the
  // range produces — same trick as the reader toolbar.
  const darknessTrack = `linear-gradient(to right, ${bgCss(
    effectiveThemeBg(theme, 0.5, warmth / 100),
  )}, ${bgCss(effectiveThemeBg(theme, 1, warmth / 100))})`;
  const warmthTrack = `linear-gradient(to right, ${bgCss(
    effectiveThemeBg(theme, darkness / 100, 0),
  )}, ${bgCss(effectiveThemeBg(theme, darkness / 100, 1))})`;

  const processing = status.kind === "processing";

  return (
    <div className="w-full max-w-xl mx-auto">
      {/* Step 1 — settings, chosen before the file is picked */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/50 p-5 text-left space-y-4">
        {/* Conversion direction switcher */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-neutral-800 bg-neutral-950/70 p-1">
          {(
            [
              ["dark", "🌙", t.downloader.modeDark],
              ["light", "🖨️", t.downloader.modeLight],
            ] as [InvertDirection, string, string][]
          ).map(([dir, icon, label]) => {
            const active = direction === dir;
            return (
              <button
                key={dir}
                type="button"
                onClick={() => setDirection(dir)}
                disabled={processing}
                aria-pressed={active}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors disabled:opacity-50 ${
                  active
                    ? "bg-amber-400 text-neutral-950 font-semibold shadow-sm"
                    : "text-neutral-300 hover:text-neutral-100"
                }`}
              >
                <span aria-hidden>{icon}</span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="text-xs uppercase tracking-widest text-neutral-500">
          {direction === "light" ? t.downloader.step1Light : t.downloader.step1}
        </div>

        {direction === "dark" ? (
          <>
            {/* Theme cards — live preview follows the sliders */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {THEME_IDS.map((id) => {
                const active = theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTheme(id)}
                    disabled={processing}
                    className={`rounded-lg border overflow-hidden text-left transition-all disabled:opacity-50 ${
                      active
                        ? "border-amber-400 ring-1 ring-amber-400"
                        : "border-neutral-800 hover:border-neutral-600"
                    }`}
                    aria-pressed={active}
                  >
                    <div
                      className="p-3 space-y-1.5"
                      style={{
                        background: bgCss(
                          effectiveThemeBg(id, darkness / 100, warmth / 100),
                        ),
                      }}
                    >
                      <div className="h-1.5 rounded-full bg-white/80 w-3/4" />
                      <div className="h-1.5 rounded-full bg-white/50 w-full" />
                      <div className="h-1.5 rounded-full bg-white/50 w-2/3" />
                    </div>
                    <div
                      className={`text-center text-xs py-1.5 bg-neutral-900 ${
                        active ? "text-amber-400 font-semibold" : "text-neutral-400"
                      }`}
                    >
                      {THEMES[id].label}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Image handling */}
            <div
              className="flex flex-wrap items-center gap-1 rounded-full border border-neutral-800 p-1 w-fit"
              title={t.imageMode.imagesTitleAttr}
            >
              <span className="pl-2 pr-1 text-[11px] uppercase tracking-wide text-neutral-500">
                {t.imageMode.label}
              </span>
              {(
                [
                  ["original", t.imageMode.original, t.imageMode.originalTip],
                  ["smart", t.imageMode.auto, t.imageMode.autoTip],
                  ["invert", t.imageMode.invert, t.imageMode.invertTip],
                ] as [ImageMode, string, string][]
              ).map(([m, label, tip]) => {
                const active = darkImageMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDarkImageMode(m)}
                    disabled={processing}
                    className={`px-3 py-1 rounded-full text-xs transition-colors disabled:opacity-50 ${
                      active
                        ? "bg-amber-400 text-neutral-950 font-semibold"
                        : "text-neutral-400 hover:text-neutral-100"
                    }`}
                    aria-pressed={active}
                    title={tip}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Darkness + warmth */}
            <div className="flex flex-wrap gap-3">
              <div
                className="flex items-center gap-2 rounded-full border border-neutral-800 px-3 py-1.5"
                title={t.sliders.darknessTitle}
              >
                <span className="text-[11px] uppercase tracking-wide text-neutral-500">
                  {t.sliders.darkness}
                </span>
                <input
                  type="range"
                  min={50}
                  max={100}
                  step={5}
                  value={darkness}
                  onChange={(e) => setDarkness(Number(e.target.value))}
                  disabled={processing}
                  className="slider-preview w-24 disabled:opacity-50"
                  style={{ background: darknessTrack }}
                  aria-label={t.sliders.darkness}
                />
                <span className="w-9 text-right text-xs tabular-nums text-neutral-300">
                  {darkness}%
                </span>
              </div>
              <div
                className="flex items-center gap-2 rounded-full border border-neutral-800 px-3 py-1.5"
                title={t.sliders.warmthTitle}
              >
                <span className="text-[11px] uppercase tracking-wide text-neutral-500">
                  {t.sliders.warmth}
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={warmth}
                  onChange={(e) => setWarmth(Number(e.target.value))}
                  disabled={processing}
                  className="slider-preview w-24 disabled:opacity-50"
                  style={{ background: warmthTrack }}
                  aria-label={t.sliders.warmth}
                />
                <span className="w-9 text-right text-xs tabular-nums text-neutral-300">
                  {warmth}%
                </span>
              </div>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-950/60 p-3">
            <div
              aria-hidden
              className="flex items-center gap-2 shrink-0"
            >
              <div className="w-12 rounded border border-neutral-700 bg-[#0f2042] p-2 space-y-1">
                <div className="h-1.5 rounded-full bg-yellow-300 w-3/4" />
                <div className="h-1.5 rounded-full bg-white/90 w-full" />
                <div className="h-1.5 rounded-full bg-cyan-300 w-2/3" />
              </div>
              <span className="text-xs text-amber-400 font-semibold">→</span>
              <div className="w-12 rounded border border-neutral-300 bg-white p-2 space-y-1">
                <div className="h-1.5 rounded-full bg-[#847707] w-3/4" />
                <div className="h-1.5 rounded-full bg-neutral-900 w-full" />
                <div className="h-1.5 rounded-full bg-[#087d91] w-2/3" />
              </div>
            </div>
            <p className="text-xs leading-relaxed text-neutral-300 m-0">
              {t.downloader.lightNote}
            </p>
          </div>
        )}
      </div>

      {/* Step 2 — the file. Drop → convert → the download starts itself. */}
      <div className="mt-4">
        <div className="text-xs uppercase tracking-widest text-neutral-500 text-left mb-3">
          {direction === "light" ? t.downloader.step2Light : t.downloader.step2}
        </div>

        {status.kind === "config" && (
          <DropZone onFile={processFile} locale={locale} />
        )}

        {status.kind === "processing" && (
          <div className="rounded-2xl border-2 border-neutral-800 bg-neutral-900/90 p-10 text-center">
            <div className="text-lg text-neutral-200">
              {status.phase === "render"
                ? t.downloader.convertingPage(status.done, status.total || "?")
                : direction === "light"
                  ? t.downloader.buildingLight
                  : t.downloader.building}
            </div>
            <div className="mt-4 w-64 mx-auto h-1 bg-neutral-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-[width]"
                style={{
                  width:
                    status.phase === "build"
                      ? "100%"
                      : status.total
                        ? `${(status.done / status.total) * 100}%`
                        : "0%",
                }}
              />
            </div>
            <div className="mt-3 text-xs text-neutral-500">
              {t.downloader.runsLocally}
            </div>
            <div className="mt-1 text-xs text-amber-400/80">
              {t.downloader.stayActive}
            </div>
          </div>
        )}

        {status.kind === "done" && (
          <div className="rounded-2xl border-2 border-neutral-800 bg-neutral-900/90 p-10 text-center">
            <div className="text-3xl mb-3">✅</div>
            <div className="text-lg font-semibold text-neutral-50">
              {t.downloader.saved(status.filename)}
            </div>
            <div className="mt-1 text-sm text-neutral-400">
              {direction === "light"
                ? t.downloader.checkDownloadsLight
                : t.downloader.checkDownloads}
            </div>
            <button
              onClick={() => setStatus({ kind: "config" })}
              className="mt-5 px-4 py-1.5 rounded-full text-sm font-semibold bg-amber-400 text-neutral-950 hover:bg-amber-300 transition-colors"
            >
              {t.downloader.convertAnother}
            </button>
          </div>
        )}

        {status.kind === "error" && (
          <div className="rounded-2xl border-2 border-neutral-800 bg-neutral-900/90 p-10 text-center">
            <div className="text-lg text-red-400">
              {status.message ?? t.downloader.genericError}
            </div>
            {!status.message && (
              <p className="mt-4 text-sm leading-relaxed text-neutral-400">
                {t.downloader.errorHelp}
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {!status.message && (
                <button
                  type="button"
                  onClick={async () => {
                    const copied = await copySupportEmail();
                    setCopyStatus(copied ? "copied" : "failed");
                  }}
                  className="px-4 py-1.5 rounded-full text-sm font-medium bg-amber-400 text-neutral-950 hover:bg-amber-300 transition-colors"
                >
                  <span aria-live="polite">
                    {copyStatus === "copied" ? t.downloader.emailCopied : t.downloader.copyEmail}
                  </span>
                </button>
              )}
              <button
                onClick={() => setStatus({ kind: "config" })}
                className="px-4 py-1.5 rounded-full text-sm text-neutral-300 border border-neutral-800 hover:text-neutral-100 transition-colors"
              >
                {t.downloader.back}
              </button>
            </div>
            {!status.message && (
              <>
                {copyStatus === "failed" && (
                  <p role="status" className="mt-3 text-xs text-amber-400">
                    {t.downloader.emailCopyFailed}
                  </p>
                )}
                <p className="mt-3 text-xs leading-relaxed text-neutral-500">
                  {t.downloader.emailAddressLabel}{" "}
                  <span className="select-all font-medium text-neutral-300">
                    {SUPPORT_EMAIL}
                  </span>
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
