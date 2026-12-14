import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { Downloader } from "@/components/downloader";
import { Footer } from "@/components/footer";

export const metadata: Metadata = {
  title: "Invert & download",
  description: "Invert PDF colors without turning photos into negatives, and save the result as a new PDF.",
};

export default function InvertPdfColorsPage() {
  return (
    <div className="flex flex-col flex-1 w-full">
      <AppHeader active="invert" />
      <main className="flex-1 w-full">
        <section className="max-w-4xl mx-auto px-6 pt-10 pb-14 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.1]">
            Invert PDF Colors
          </h1>
          <p className="mt-5 text-lg text-neutral-300 max-w-2xl mx-auto">
            Choose how to invert, then drop your file. White documents turn dark without photos
            becoming negatives, or switch to{" "}
            <strong className="text-neutral-100 font-medium">Dark → Light (Print)</strong> to flip
            dark slides into clean white pages. The new colors are saved into the PDF.
          </p>
          <div className="mt-8">
            <Downloader />
          </div>
          <p className="mt-6 text-sm text-neutral-500">
            Just reading tonight?{" "}
            <Link href="/" className="text-amber-400 hover:underline">
              Open the dark mode reader
            </Link>
            .
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
