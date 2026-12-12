import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-grey-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 text-xs text-grey-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex items-center gap-2">
          <span className="font-bold text-navy-900">CivicPulse AI</span>
          <span aria-hidden="true">•</span>
          <span>India-wide AI Civic Issue Reporting &amp; Resolution Architecture</span>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/api/health" className="hover:text-navy-900 transition-colors">
            System Health
          </Link>
          <span>Locale: en-IN (IST)</span>
        </div>
      </div>
    </footer>
  );
}
