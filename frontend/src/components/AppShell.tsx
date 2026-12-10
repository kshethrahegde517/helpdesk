"use client";

import {
  BarChart3,
  Building2,
  FileClock,
  FolderTree,
  Gauge,
  Layers,
  LifeBuoy,
  LogOut,
  Menu,
  PlusCircle,
  ShieldCheck,
  Siren,
  Ticket,
  Timer,
  UserCircle,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { cn, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/format";
import type { Role } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Gauge;
}

const NAV: Record<Role, NavItem[]> = {
  super_admin: [
    { href: "/dashboard", label: "Dashboard", icon: Gauge },
    { href: "/companies", label: "Companies", icon: Building2 },
    { href: "/catalog", label: "Shared modules & categories", icon: FolderTree },
    { href: "/sla", label: "SLA defaults", icon: Timer },
    { href: "/reports", label: "Reports", icon: BarChart3 },
    { href: "/users", label: "Platform admins", icon: ShieldCheck },
    { href: "/audit", label: "Audit log", icon: FileClock },
  ],
  customer_admin: [
    { href: "/dashboard", label: "Dashboard", icon: Gauge },
    { href: "/tickets", label: "Tickets", icon: Ticket },
    { href: "/tickets/new", label: "New ticket", icon: PlusCircle },
    { href: "/escalations", label: "Escalations", icon: Siren },
    { href: "/users", label: "Users", icon: Users },
    { href: "/support-levels", label: "Support levels", icon: Layers },
    { href: "/catalog", label: "Modules & categories", icon: FolderTree },
    { href: "/sla", label: "SLA policies", icon: Timer },
    { href: "/reports", label: "Reports", icon: BarChart3 },
    { href: "/audit", label: "Audit log", icon: FileClock },
  ],
  support_agent: [
    { href: "/dashboard", label: "Dashboard", icon: Gauge },
    { href: "/tickets", label: "Tickets", icon: Ticket },
  ],
  customer_user: [
    { href: "/dashboard", label: "Dashboard", icon: Gauge },
    { href: "/tickets", label: "My tickets", icon: Ticket },
    { href: "/tickets/new", label: "New ticket", icon: PlusCircle },
  ],
};

function isActive(pathname: string, href: string, items: NavItem[]): boolean {
  if (pathname === href) return true;
  // Longest matching prefix wins (so /tickets/new doesn't also light up /tickets).
  const matches = items.filter((i) => pathname.startsWith(i.href + "/"));
  const best = matches.sort((a, b) => b.href.length - a.href.length)[0];
  return best?.href === href && !items.some((i) => i.href === pathname);
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (user.must_change_password) router.replace("/change-password");
  }, [user, loading, router]);

  if (loading || !user || user.must_change_password) return <Spinner />;
  const items = NAV[user.role];

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5 px-3 py-4" aria-label="Main">
      {items.map((item) => {
        const active = isActive(pathname, item.href, items);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setOpen(false)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium",
              active ? "bg-brand-50 text-brand-700" : "text-slate-700 hover:bg-slate-100",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const brand = (
    <div className="flex h-14 items-center gap-2 border-b border-slate-200 px-5">
      <span className="flex size-7 items-center justify-center rounded-md bg-brand-600 text-white">
        <LifeBuoy className="size-4" aria-hidden />
      </span>
      <span className="font-semibold text-slate-900">Helpdesk</span>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        {brand}
        {nav}
      </aside>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside className="relative flex h-full w-72 flex-col bg-white shadow-xl">
            <button className="absolute top-3.5 right-3 rounded p-1 text-slate-500" onClick={() => setOpen(false)} aria-label="Close menu">
              <X className="size-5" />
            </button>
            {brand}
            {nav}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:px-8">
        <button className="rounded p-1 text-slate-600 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="size-5" />
        </button>
        <div className="min-w-0 flex-1 truncate text-sm text-slate-600">
          {user.tenant_name ? (
            <>
              <span className="font-medium text-slate-900">{user.tenant_name}</span> workspace
            </>
          ) : (
            <span className="font-medium text-slate-900">Platform administration</span>
          )}
        </div>
        <Link href="/account" className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-slate-100">
          <UserCircle className="size-5 text-slate-500" aria-hidden />
          <span className="hidden text-right leading-tight sm:block">
            <span className="block font-medium text-slate-900">{user.full_name}</span>
            <span className="block text-xs text-slate-500">
              {ROLE_LABEL[user.role]}
              {user.support_level_name ? ` · ${user.support_level_name}` : ""}
            </span>
          </span>
        </Link>
        <button
          onClick={() => void logout()}
          className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
        >
          <LogOut className="size-4" aria-hidden />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8">{children}</main>
    </div>
  );
}

/** Render children only for the given roles; otherwise a clear "not permitted" message. */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) {
    return (
      <div className="rounded-lg bg-white p-8 text-center ring-1 ring-slate-200">
        <p className="font-medium text-slate-900">You don&apos;t have access to this page.</p>
        <Link href="/dashboard" className="mt-2 inline-block text-sm text-brand-700 hover:underline">
          Back to dashboard
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}
