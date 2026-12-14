// Local-only shim. The upstream project reported analytics and errors to remote
// services here; this fork keeps the same API so call sites are unchanged, but
// nothing leaves the device. Failures are logged to the console only.
import { classifyPdfLoadError } from "./pdf-load-error";
import { capturePdfProcessingException, type PdfFailureDiagnostic } from "./pdf-image-diagnostics";

export type PdfTool = "reader" | "invert";
export type PdfStage = "prepare" | "read" | "preview" | "export" | "sample";
export type PdfInput = "file" | "sample";

export function recordPdfFailure(tool: PdfTool, stage: PdfStage, error: unknown, _data: Record<string, unknown> = {}, diagnostic: PdfFailureDiagnostic = {}) {
  if ((error as { name?: string } | null)?.name === "AbortError") return;
  if (classifyPdfLoadError(error) === "other") capturePdfProcessingException(error, stage, { tool }, diagnostic);
}

export function beginPdfOperation(tool: PdfTool, stage: PdfStage, options: { bytes?: number; pages?: number; input?: PdfInput; signal?: AbortSignal } = {}) {
  let finished = false;
  return {
    success(_pages?: number) { finished = true; },
    failure(error: unknown, diagnostic: PdfFailureDiagnostic = {}) {
      if (finished) return;
      finished = true;
      recordPdfFailure(tool, stage, error, {}, diagnostic);
    },
    cancel() { finished = true; },
    progress(_step: string, _page?: number, _totalPages?: number) {},
  };
}

export function trackPdfDownload(_tool: PdfTool, _pages: number, _bytes: number, _input: PdfInput = "file") {}
