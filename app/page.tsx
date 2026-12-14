import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { Converter } from "@/components/converter";
import { Footer } from "@/components/footer";

export default function Home() {
  return (
    <div className="flex flex-col flex-1 w-full">
      <AppHeader active="reader" />
      <main className="flex-1 w-full">
        <section className="max-w-4xl mx-auto px-6 pt-10 pb-14 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.1]">
            Read PDFs in Dark Mode
          </h1>
          <p className="mt-5 text-lg text-neutral-300 max-w-2xl mx-auto">
            Drop a PDF and read it on a dark background. Pick a theme and tune darkness and
            warmth. Photos keep their colors. Everything runs on your device, with or without
            a connection.
          </p>
          <div className="mt-8">
            <Converter />
          </div>
          <p className="mt-6 text-sm text-neutral-500">
            Want to keep the dark version?{" "}
            <Link href="/invert-pdf-colors" className="text-amber-400 hover:underline">
              Invert the colors and download the file
            </Link>
            .
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
