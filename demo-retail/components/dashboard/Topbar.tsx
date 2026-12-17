"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell, ChevronDown, LogOut, Search } from "lucide-react";

const RANGES = ["7d", "30d", "90d", "YTD"] as const;

type Props = {
  title?: string;
  breadcrumb?: string[];
};

export function Topbar({
  title = "Sales performance",
  breadcrumb = ["Overview", "All stores"],
}: Props) {
  const [range, setRange] = useState<(typeof RANGES)[number]>("30d");

  return (
    <header className="sticky top-0 z-30 border-b border-slate-900/5 bg-slate-100/80 backdrop-blur-md">
      <div className="flex items-center gap-3 px-4 py-3 md:px-8 md:py-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
            {breadcrumb.map((crumb, i) => (
              <span key={crumb + i} className="flex items-center gap-2">
                {i > 0 && <span className="text-slate-300">/</span>}
                <span>{crumb}</span>
              </span>
            ))}
          </div>
          <h1 className="mt-0.5 truncate font-serif text-lg font-semibold tracking-tight text-slate-900 md:text-xl">
            {title}
          </h1>
        </div>

        {/* Search — desktop */}
        <div className="hidden md:block">
          <label className="relative flex h-10 w-64 items-center rounded-xl border border-slate-900/10 bg-white px-3">
            <Search size={15} strokeWidth={2} className="text-slate-400" />
            <input
              type="search"
              placeholder="Search SKUs, stores, categories…"
              className="ml-2 h-full flex-1 bg-transparent text-[13px] text-slate-900 outline-none placeholder:text-slate-400"
            />
            <span className="ml-2 hidden shrink-0 rounded-md border border-slate-900/10 bg-slate-25 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 lg:inline">
              ⌘K
            </span>
          </label>
        </div>

        {/* Date range chips */}
        <div className="hidden items-center gap-1 rounded-xl border border-slate-900/10 bg-white p-1 md:flex">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={
                r === range
                  ? "rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 px-3 py-1.5 text-[12px] font-bold text-white shadow-emerald-soft"
                  : "rounded-lg px-3 py-1.5 text-[12px] font-semibold text-slate-600 transition hover:text-slate-900"
              }
            >
              {r}
            </button>
          ))}
        </div>

        {/* Notifications */}
        <button
          aria-label="Notifications"
          className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-white text-slate-700 transition hover:bg-slate-25"
        >
          <Bell size={16} strokeWidth={2} />
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-gold-600 ring-2 ring-white" />
        </button>

        {/* User */}
        <div className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-900/10 bg-white p-1.5 md:pr-3">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 text-[11px] font-bold text-white">
            BZ
          </span>
          <div className="hidden text-left lg:block">
            <div className="text-[12px] font-semibold leading-tight text-slate-900">biz-ops</div>
            <div className="text-[10px] leading-tight text-slate-500">azkashine.com</div>
          </div>
          <ChevronDown size={14} strokeWidth={2} className="hidden text-slate-400 lg:block" />
          <Link
            href="/login"
            aria-label="Log out"
            className="hidden text-slate-400 transition hover:text-slate-900 md:inline-flex"
          >
            <LogOut size={15} strokeWidth={2} />
          </Link>
        </div>
      </div>

      {/* Mobile range row */}
      <div className="flex items-center gap-1 border-t border-slate-900/5 px-4 py-2 md:hidden">
        {RANGES.map((r) => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={
              r === range
                ? "rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 px-3 py-1.5 text-[11px] font-bold text-white"
                : "rounded-lg px-3 py-1.5 text-[11px] font-semibold text-slate-600"
            }
          >
            {r}
          </button>
        ))}
      </div>
    </header>
  );
}
