"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  BarChart3,
  Boxes,
  LayoutDashboard,
  MessageSquare,
  Package,
  Settings,
  ShoppingBasket,
  Store,
  Sparkles,
} from "lucide-react";
import clsx from "clsx";
import { Logo } from "@/components/Logo";

const NAV = [
  { label: "Overview", icon: LayoutDashboard, href: "/dashboard" },
  { label: "Sales", icon: BarChart3, href: "/dashboard/sales" },
  { label: "Categories", icon: ShoppingBasket, href: "/dashboard/categories" },
  { label: "Stores", icon: Store, href: "/dashboard/stores" },
  { label: "SKUs", icon: Package, href: "/dashboard/skus" },
  { label: "Inventory", icon: Boxes, href: "/dashboard/inventory" },
] as const;

const BOTTOM = [
  { label: "Ask", icon: MessageSquare, href: "#" },
  { label: "Settings", icon: Settings, href: "#" },
] as const;

export function Sidebar() {
  const [expanded, setExpanded] = useState(false);
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href) && href !== "#";

  return (
    <aside
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      className={clsx(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-900/5 bg-slate-100/60 backdrop-blur-md transition-[width] duration-300 ease-out md:flex",
        expanded ? "w-56" : "w-[72px]"
      )}
    >
      <div className="flex items-center px-4 py-4">
        <Link href="/" aria-label="Home">
          {expanded ? <Logo /> : (
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft">
              <Sparkles size={15} strokeWidth={2.25} />
            </span>
          )}
        </Link>
      </div>

      <nav className="flex flex-1 flex-col gap-0.5 px-3 py-2">
        {NAV.map((item) => (
          <NavItem key={item.label} {...item} active={isActive(item.href)} expanded={expanded} />
        ))}
      </nav>

      <div className="flex flex-col gap-0.5 px-3 pb-4">
        {BOTTOM.map((item) => (
          <NavItem key={item.label} {...item} active={isActive(item.href)} expanded={expanded} />
        ))}
      </div>
    </aside>
  );
}

type NavItemProps = {
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  href: string;
  active?: boolean;
  expanded: boolean;
};

function NavItem({ label, icon: Icon, href, active, expanded }: NavItemProps) {
  return (
    <Link
      href={href}
      className={clsx(
        "relative flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition",
        active
          ? "bg-white text-slate-900 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_10px_24px_-14px_rgba(4,120,87,0.25)]"
          : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
      )}
      aria-current={active ? "page" : undefined}
    >
      <span
        className={clsx(
          "flex h-6 w-6 shrink-0 items-center justify-center",
          active && "text-emerald-700"
        )}
      >
        <Icon size={18} strokeWidth={2} />
      </span>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.span
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            transition={{ duration: 0.18 }}
            className="whitespace-nowrap"
          >
            {label}
          </motion.span>
        )}
      </AnimatePresence>
      {active && !expanded && (
        <span className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-emerald-700" />
      )}
    </Link>
  );
}
