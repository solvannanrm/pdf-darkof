"use client";

import { useEffect, useState } from "react";
import { DropZone } from "./drop-zone";
import { PdfViewer } from "./pdf-viewer";
import { ThemePreview } from "./theme-preview";
import type { Locale } from "@/lib/i18n";

// Chromium's File Handling API: lets the installed app be chosen from the OS "Open with" menu.
type LaunchParams = { files?: { getFile(): Promise<File>; kind?: string }[] };
type LaunchQueueWindow = Window & {
  launchQueue?: { setConsumer(consumer: (params: LaunchParams) => void): void };
};

export function Converter({ locale = "en" }: { locale?: Locale }) {
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    const queue = (window as LaunchQueueWindow).launchQueue;
    if (!queue) return;
    queue.setConsumer(async (params) => {
      const handle = params.files?.[0];
      if (!handle) return;
      const opened = await handle.getFile();
      if (opened.type === "application/pdf" || /\.pdf$/i.test(opened.name)) setFile(opened);
    });
  }, []);

  if (!file) {
    return (
      <>
        <DropZone onFile={setFile} locale={locale} />
        <ThemePreview locale={locale} />
      </>
    );
  }
  return <PdfViewer file={file} onReset={() => setFile(null)} locale={locale} />;
}
