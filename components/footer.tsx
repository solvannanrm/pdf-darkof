import { UPSTREAM_URL } from "@/lib/site";

export function Footer() {
  return (
    <footer className="w-full border-t border-neutral-800 mt-auto">
      <div className="max-w-5xl mx-auto px-6 py-6 text-sm text-neutral-500 flex flex-wrap items-center justify-between gap-2">
        <span>Works offline. Your PDFs never leave this device.</span>
        <span>
          Based on{" "}
          <a href={UPSTREAM_URL} className="text-neutral-400 hover:underline" rel="noopener noreferrer">
            PDF Dark
          </a>{" "}
          (MIT)
        </span>
      </div>
    </footer>
  );
}
