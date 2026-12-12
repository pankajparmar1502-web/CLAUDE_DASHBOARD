"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  LayoutDashboard, FolderTree, Store, Link2, Package, Boxes, Wallet,
  CalendarClock, ClipboardList, Settings, Users, LogOut, Menu, X, DatabaseBackup, Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";

type Item = { href: string; label: string; icon: typeof LayoutDashboard; badge?: number };
type Group = { title: string; items: Item[]; adminOnly?: boolean };

export function Sidebar({ email, isAdmin, reviewCount }: { email: string; isAdmin: boolean; reviewCount: number }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const groups: Group[] = [
    { title: "Orders", items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, badge: reviewCount || undefined },
      { href: "/reports", label: "Order Details & Reporting", icon: FolderTree },
      { href: "/ask", label: "Ask AI", icon: Sparkles },
    ]},
    { title: "Catalog", items: [
      { href: "/flipkart-catalog", label: "Flipkart Catalog", icon: Store },
      { href: "/meesho-catalog", label: "Meesho Catalog", icon: Store },
      { href: "/skus", label: "SKUs", icon: Link2 },
      { href: "/packaging", label: "Packaging", icon: Package },
      { href: "/inventory", label: "Inventory", icon: Boxes },
    ]},
    { title: "Accounts", items: [{ href: "/finance", label: "Finance", icon: Wallet }] },
    { title: "Team", items: [
      { href: "/team-breakdown", label: "Team Breakdown", icon: ClipboardList },
      { href: "/attendance", label: "Attendance & Salary", icon: CalendarClock },
    ]},
    { title: "Admin", adminOnly: true, items: [
      { href: "/settings", label: "Settings", icon: Settings },
      { href: "/users", label: "Users", icon: Users },
      { href: "/import", label: "Import data", icon: DatabaseBackup },
    ]},
  ];

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="px-5 pb-6 pt-7">
        <div className="flex items-center gap-2.5">
          {/* The mark itself, on the cream it was drawn against — its leaves
              are too dark to read directly on the forest-green rail. */}
          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-[#f0e6d6] ring-1 ring-gold/30">
            <Image src="/gardenium-mark.png" alt="" width={36} height={36} className="h-full w-full object-cover" priority />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold leading-none tracking-[0.16em] text-white">GARDENIUM</span>
            <span className="mt-1.5 block text-[9.5px] font-medium uppercase leading-none tracking-[0.2em] text-brand-300/80">
              Dispatch Desk
            </span>
          </span>
        </div>
      </div>

      <div className="scrollbar-dark flex-1 overflow-y-auto px-3 pb-4">
        {groups.filter((g) => !g.adminOnly || isAdmin).map((group) => (
          <div key={group.title} className="mb-6">
            <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-brand-300/60">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(item.href + "/");
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13px]",
                      "transition-[background-color,color] duration-150",
                      active
                        ? "bg-white/[0.11] font-medium text-white"
                        : "text-brand-100/70 hover:bg-white/[0.06] hover:text-white",
                    )}
                  >
                    {/* The current page is marked in gold on the rail, not by tinting the row. */}
                    {active ? (
                      <span aria-hidden className="absolute inset-y-1.5 -left-3 w-[3px] rounded-r-full bg-gold" />
                    ) : null}
                    <Icon
                      className={cn("h-[17px] w-[17px] shrink-0 transition-colors",
                        active ? "text-gold" : "text-brand-200/60 group-hover:text-brand-100")}
                      strokeWidth={1.75}
                    />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge ? (
                      <span className="tabular rounded-full bg-gold px-1.5 py-0.5 text-[10px] font-semibold text-brand-950">
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-white/[0.08] px-5 py-4">
        <div className="truncate text-[11px] text-brand-200/60" title={email}>{email}</div>
        <button
          onClick={async () => { await createClient().auth.signOut(); window.location.href = "/login"; }}
          className="mt-2 flex items-center gap-2 rounded-[8px] text-[13px] text-brand-100/75 transition-colors hover:text-white"
        >
          <LogOut className="h-4 w-4" strokeWidth={1.75} /> Sign out
        </button>
      </div>
    </nav>
  );

  return (
    <>
      {/* On a phone the rail becomes a drawer, so the top bar carries the
          wordmark and the way back to it. Fixed rather than floating, so no
          button sits on top of the page's own content. */}
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 border-b border-brand-800 bg-brand-900 px-3 lg:hidden">
        <button
          onClick={() => setOpen(true)}
          className="-m-1 flex h-10 w-10 items-center justify-center rounded-input text-brand-100 transition-colors hover:bg-brand-800 hover:text-white"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" strokeWidth={2} />
        </button>
        <Link href="/dashboard" className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-[#f0e6d6] ring-1 ring-gold/30">
            <Image src="/gardenium-mark.png" alt="" width={32} height={32} className="h-full w-full object-cover" />
          </span>
          <span className="truncate text-[13px] font-semibold tracking-[0.14em] text-white">GARDENIUM</span>
        </Link>
        {reviewCount ? (
          <Link
            href="/dashboard"
            className="ml-auto shrink-0 rounded-full bg-gold/20 px-2.5 py-1 text-[11px] font-semibold text-gold ring-1 ring-gold/30"
          >
            {reviewCount.toLocaleString("en-IN")} to review
          </Link>
        ) : null}
      </header>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 bg-brand-900 lg:block">{nav}</aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-brand-950/60 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[17rem] max-w-[85vw] bg-brand-900 shadow-pop">
            <button onClick={() => setOpen(false)} className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-input text-brand-200 hover:bg-brand-800 hover:text-white" aria-label="Close menu">
              <X className="h-5 w-5" strokeWidth={2} />
            </button>
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}
