import { summarizeImageInput, summarizeImageResponse, type ScalarDiagnostic } from "./pdf-original-error-diagnostics";
import {
  imageReadErrorHint,
  readImageMemorySnapshot,
  type ImageReadStep,
  type ImageReadErrorHint,
  type ImageMemorySnapshot,
  type ImageCacheSummary,
} from "./pdf-image-resource-diagnostics";

type PageImageInfo = {
  pageNumber: number;
  width: number;
  height: number;
  imageRegionCount: number;
};

// Providers are evaluated only after an active read failure. They must return
// scalar summaries, never PDF contents; re-allowlist even these internal inputs.
export type ImageCacheSnapshotProvider = () => unknown;

type ImageFailureContext = Partial<ImageCacheSummary> & ImageMemorySnapshot & {
  step: ImageReadStep;
  error_hint: ImageReadErrorHint;
  page_number: number;
  width: number;
  height: number;
  image_region_count: number;
  source_kind: "data" | "blob" | "other";
  source_length: number;
  source_empty: boolean;
  image_format: "jpeg" | "png" | "other";
  blob_bytes?: number;
  elapsed_ms?: number;
  step_elapsed_ms?: number;
  visibility?: DocumentVisibilityState;
  document_focused?: boolean;
  online?: boolean;
  cache_snapshot_status: "captured" | "unavailable";
};

const CACHE_NUMBERS = [
  "total_pages", "cached_pages", "cached_original_chars", "cached_display_chars",
  "cached_variant_chars", "cached_variant_count", "cached_blob_bytes", "cached_data_url_chars",
] as const;

function clockNow(): number | undefined {
  try {
    const value = performance.now();
    if (Number.isFinite(value) && value >= 0) return value;
  } catch { /* Optional diagnostics must not affect image decoding. */ }
}

function cacheSnapshot(provider?: ImageCacheSnapshotProvider): Partial<ImageCacheSummary> & {
  cache_snapshot_status: "captured" | "unavailable";
} {
  const result: Partial<ImageCacheSummary> & { cache_snapshot_status: "captured" | "unavailable" } = {
    cache_snapshot_status: "unavailable",
  };
  try {
    const value = provider?.();
    if (!value || typeof value !== "object" || Array.isArray(value)) return result;
    const source = value as Record<string, unknown>;
    for (const key of CACHE_NUMBERS) {
      const n = source[key];
      if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) {
        result[key] = n;
        result.cache_snapshot_status = "captured";
      }
    }
    if (source.cache_incomplete === true) result.cache_incomplete = true;
  } catch { result.cache_incomplete = true; /* Keep partial counters explicitly marked. */ }
  return result;
}

export type PdfReaderStep =
  | "load_pdfjs"
  | "read_file"
  | "parse_pdf"
  | "first_page"
  | "get_page"
  | "render_page"
  | "encode_page"
  | "darkify_page"
  | "commit_page";

export type PdfInvertStep =
  | "load_pdfjs"
  | "read_file"
  | "parse_pdf"
  | "get_page"
  | "render_page"
  | "recolor_page"
  | "encode_page"
  | "darkify_page"
  | "build_pdf"
  | "release_resources"
  | "create_blob"
  | "download";

export type PdfFailureDiagnostic = {
  readerStep?: PdfReaderStep;
  invertStep?: PdfInvertStep;
  pageNumber?: number;
  pageWidth?: number;
  pageHeight?: number;
  totalPages?: number;
  inputBytes?: number;
  baseWidth?: number;
  baseHeight?: number;
  renderScale?: number;
  renderScaleLimited?: boolean;
  imageRegionCount?: number;
  getCacheSnapshot?: ImageCacheSnapshotProvider;
};

// Associate safe metadata with the original exception without replacing its
// stack, adding file contents to the error, or keeping document data alive.
const failures = new WeakMap<object, ImageFailureContext>();
const imageReads = new WeakMap<object, ScalarDiagnostic>();
// Page-local sequence for one image-read attempt, not a document/session ID.
let imageReadAttempt = 0;

export async function loadPageBitmap(
  source: string | Blob,
  page: PageImageInfo,
  checkCancelled: () => void,
  getCacheSnapshot?: ImageCacheSnapshotProvider,
): Promise<ImageBitmap> {
  const started = clockNow();
  let stepStarted = started;
  let step: ImageReadStep = "fetch_image_data";
  let blobBytes: number | undefined;
  let bitmap: ImageBitmap | undefined;
  let response: Response | undefined;
  let responseReceived = false;
  let phase = "blob_input";
  imageReadAttempt = imageReadAttempt < Number.MAX_SAFE_INTEGER ? imageReadAttempt + 1 : 1;
  const attemptId = imageReadAttempt;

  try {
    checkCancelled();
    let blob: Blob;
    if (typeof source === "string") {
      phase = "fetch_call_threw";
      const pendingResponse = fetch(source);
      phase = "fetch_promise_rejected";
      response = await pendingResponse;
      responseReceived = true;
      phase = "response_received";
      checkCancelled();
      step = "read_image_blob";
      stepStarted = clockNow();
      phase = "blob_call_threw";
      const pendingBlob = response.blob();
      phase = "blob_promise_rejected";
      blob = await pendingBlob;
    } else {
      blob = source;
    }
    phase = "blob_metadata_read_threw";
    blobBytes = blob.size;
    checkCancelled();
    step = "decode_image_bitmap";
    stepStarted = clockNow();
    phase = "bitmap_call_threw";
    const pendingBitmap = createImageBitmap(blob);
    phase = "bitmap_promise_rejected";
    bitmap = await pendingBitmap;
    phase = "bitmap_received";
    checkCancelled();
    return bitmap;
  } catch (error) {
    // A navigation can cancel after decoding has already allocated a bitmap.
    try { bitmap?.close(); } catch { /* Best-effort cleanup preserves cancellation/error semantics. */ }
    // Navigation may interrupt fetch/blob decoding with a TypeError rather
    // than AbortError. Prefer the caller's explicit cancellation state.
    checkCancelled();
    if (error instanceof DOMException && error.name === "AbortError") throw error;

    try {
      const ended = clockNow();
      const context: ImageFailureContext = {
        ...readImageMemorySnapshot(),
        ...cacheSnapshot(getCacheSnapshot),
        step,
        error_hint: imageReadErrorHint(error, step),
        page_number: page.pageNumber,
        width: page.width,
        height: page.height,
        image_region_count: page.imageRegionCount,
        source_kind: typeof source !== "string" ? "blob" : source.startsWith("data:") ? "data" : source.startsWith("blob:") ? "blob" : "other",
        source_length: typeof source === "string" ? source.length : source.size,
        source_empty: typeof source === "string" ? source.length === 0 || source === "data:," : source.size === 0,
        image_format: typeof source === "string"
          ? source.startsWith("data:image/jpeg;") ? "jpeg" : source.startsWith("data:image/png;") ? "png" : "other"
          : source.type === "image/jpeg" ? "jpeg" : source.type === "image/png" ? "png" : "other",
        blob_bytes: blobBytes,
        ...(ended !== undefined && started !== undefined && ended >= started ? { elapsed_ms: Math.round(ended - started) } : {}),
        ...(ended !== undefined && stepStarted !== undefined && ended >= stepStarted ? { step_elapsed_ms: Math.round(ended - stepStarted) } : {}),
      };
      try {
        const visibility = document.visibilityState;
        if (visibility === "visible" || visibility === "hidden") context.visibility = visibility;
      } catch { /* unavailable DOM signal */ }
      try {
        const focused = document.hasFocus();
        if (typeof focused === "boolean") context.document_focused = focused;
      } catch { /* unavailable DOM signal */ }
      try {
        const online = navigator.onLine;
        if (typeof online === "boolean") context.online = online;
      } catch { /* unavailable network signal */ }
      if (typeof error === "object" && error !== null) {
        failures.set(error, context);
        try {
          imageReads.set(error, {
            attempt_id: attemptId,
            task_state: "active_at_failure",
            failure_phase: phase,
            ...summarizeImageResponse(response, responseReceived),
            ...summarizeImageInput(source),
          });
        } catch { /* Keep the original image diagnostic if a new probe fails. */ }
      }
      // Never log the source URL, file name, PDF text, or image bytes.
      try { console.error("[pdf-dark] image processing diagnostic", context); } catch { /* unavailable console */ }
    } catch { /* Diagnostics must never replace a PDF failure with a probe failure. */ }
    throw error;
  }
}

/** Local-only: failures are logged to the console and never reported anywhere. */
export function capturePdfProcessingException(error: unknown, stage: string, context: { tool: string }, _diagnostic: PdfFailureDiagnostic = {}) {
  console.error(`[pdfdark] ${context.tool}/${stage} failed`, error);
}
