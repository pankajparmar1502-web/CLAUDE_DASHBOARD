"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  LayoutDashboard, FolderTree, Store, Link2, Package, Boxes, Wallet,
  ListTodo, CalendarClock, Settings, Users, LogOut, Menu, X, DatabaseBackup, Images, Sparkles,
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
      { href: "/listing-kit", label: "Listing Kit", icon: Images },
      { href: "/packaging", label: "Packaging", icon: Package },
      { href: "/inventory", label: "Inventory", icon: Boxes },
    ]},
    { title: "Accounts", items: [{ href: "/finance", label: "Finance", icon: Wallet }] },
    { title: "Team", items: [
      { href: "/tasks", label: "Tasks", icon: ListTodo },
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
      <div className="px-5 pb-5 pt-6">
        <div className="text-[17px] font-semibold tracking-[0.18em] text-white">GARDENIUM</div>
        <div className="mt-1 text-[10px] font-medium uppercase tracking-[0.22em] text-brand-300">Dispatch Desk</div>
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-4">
        {groups.filter((g) => !g.adminOnly || isAdmin).map((group) => (
          <div key={group.title} className="mb-5">
            <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-brand-300/70">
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
                      "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors",
                      active ? "bg-white/12 font-medium text-white" : "text-brand-100/80 hover:bg-white/7 hover:text-white",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge ? (
                      <span className="tabular rounded-full bg-amber-400/90 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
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

      <div className="border-t border-white/10 px-4 py-3">
        <div className="truncate text-[11px] text-brand-200/70" title={email}>{email}</div>
        <button
          onClick={async () => { await createClient().auth.signOut(); window.location.href = "/login"; }}
          className="mt-1.5 flex items-center gap-2 text-[13px] text-brand-100/80 transition-colors hover:text-white"
        >
          <LogOut className="h-4 w-4" strokeWidth={1.75} /> Sign out
        </button>
      </div>
    </nav>
  );

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed left-3 top-3 z-40 rounded-md border border-ink-200 bg-white p-2 shadow-sm lg:hidden"
        aria-label="Open menu"
      >
        <Menu className="h-4 w-4" />
      </button>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 bg-brand-950 lg:block">{nav}</aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-brand-950">
            <button onClick={() => setOpen(false)} className="absolute right-2 top-2 p-2 text-brand-200" aria-label="Close menu">
              <X className="h-4 w-4" />
            </button>
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}
