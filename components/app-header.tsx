import Link from "next/link";

const TABS = [
  { id: "reader", href: "/", label: "Reader" },
  { id: "invert", href: "/invert-pdf-colors", label: "Invert & download" },
] as const;

export function AppHeader({ active }: { active: (typeof TABS)[number]["id"] }) {
  return (
    <header className="w-full border-b border-neutral-800">
      <div className="max-w-5xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
          <span className="text-2xl">🌙</span>
          <span className="text-lg font-semibold whitespace-nowrap">PDF Dark</span>
        </Link>
        <nav aria-label="Tools" className="flex gap-1 text-sm">
          {TABS.map((tab) => (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={tab.id === active ? "page" : undefined}
              className={`px-3 py-1.5 rounded-lg ${
                tab.id === active
                  ? "bg-neutral-800 text-neutral-100"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
