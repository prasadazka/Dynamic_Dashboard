"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  LayoutDashboard,
  Package,
  ShoppingBasket,
  Store,
} from "lucide-react";
import clsx from "clsx";

const TABS = [
  { label: "Overview", icon: LayoutDashboard, href: "/dashboard" },
  { label: "Sales", icon: BarChart3, href: "/dashboard/sales" },
  { label: "Categories", icon: ShoppingBasket, href: "/dashboard/categories" },
  { label: "Stores", icon: Store, href: "/dashboard/stores" },
  { label: "SKUs", icon: Package, href: "/dashboard/skus" },
] as const;

export function MobileTabBar() {
  const pathname = usePathname();

  return (
    <nav className="sticky bottom-0 z-30 border-t border-slate-900/5 bg-slate-100/95 backdrop-blur-md md:hidden">
      <div className="flex items-stretch justify-around">
        {TABS.map((tab) => {
          const active =
            tab.href === "/dashboard"
              ? pathname === "/dashboard"
              : tab.href !== "#" && pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.label}
              href={tab.href}
              className={clsx(
                "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition",
                active ? "text-emerald-700" : "text-slate-500"
              )}
            >
              <tab.icon size={18} strokeWidth={active ? 2.5 : 2} />
              {tab.label}
              {active && <span className="mt-0.5 h-0.5 w-6 rounded-full bg-emerald-700" />}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
