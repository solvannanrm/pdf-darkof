import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-24">
      <div className="max-w-lg text-center">
        <div className="text-6xl" aria-hidden>
          🌙
        </div>
        <h1 className="mt-6 text-4xl font-bold tracking-tight">Page not found</h1>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href="/"
            className="rounded-lg bg-amber-400 px-5 py-2.5 font-medium text-neutral-950 hover:bg-amber-300"
          >
            Open PDF reader
          </Link>
          <Link
            href="/invert-pdf-colors"
            className="rounded-lg border border-neutral-700 px-5 py-2.5 font-medium text-neutral-200 hover:border-neutral-500"
          >
            Invert & download
          </Link>
        </div>
      </div>
    </main>
  );
}
