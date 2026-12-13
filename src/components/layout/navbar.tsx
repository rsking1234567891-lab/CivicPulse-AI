"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, ShieldCheck, X } from "lucide-react";
import { cn } from "@/utils";

export interface NavItem {
  label: string;
  href: string;
  badge?: string;
}

const DEFAULT_NAV_ITEMS: readonly NavItem[] = [
  { label: "Overview", href: "/" },
  { label: "Submit Complaint", href: "/complaints/new" },
  { label: "My Complaints", href: "/complaints" },
  { label: "Citizen Login", href: "/login" },
  { label: "Officer Login", href: "/login/officer" },
  { label: "Admin Login", href: "/login/admin" },
];

export interface NavbarProps {
  items?: readonly NavItem[];
}

export function Navbar({ items = DEFAULT_NAV_ITEMS }: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-navy-800/80 bg-navy-900 text-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-md"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 ring-1 ring-cyan-400/40 text-cyan-400">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col">
            <span className="text-base font-bold tracking-tight text-white">
              CivicPulse <span className="text-cyan-400">AI</span>
            </span>
            <span className="text-[11px] font-medium text-grey-300">
              National Civic Resolution Grid
            </span>
          </span>
        </Link>

        <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-1">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "rounded-lg px-3.5 py-2 text-sm font-medium text-grey-200 transition-colors",
                "hover:bg-navy-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-3">
          <Link
            href="/register"
            className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-navy-800 px-3.5 py-1.5 text-xs font-semibold text-cyan-400 hover:bg-navy-700 transition-colors"
          >
            Citizen Portal
          </Link>
        </div>

        <button
          type="button"
          aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="inline-flex items-center justify-center rounded-lg p-2 text-grey-200 hover:bg-navy-800 hover:text-white md:hidden"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileMenuOpen ? (
        <nav
          aria-label="Mobile Navigation"
          className="border-t border-navy-800 bg-navy-950 px-4 py-3 md:hidden"
        >
          <ul className="flex flex-col gap-1">
            {items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block rounded-lg px-3 py-2 text-sm font-medium text-grey-200 hover:bg-navy-800 hover:text-white"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
