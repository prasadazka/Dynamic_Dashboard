"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import clsx from "clsx";
import {
  ArrowDownUp,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { Topbar } from "@/components/dashboard/Topbar";
import { MobileTabBar } from "@/components/dashboard/MobileTabBar";
import { ChatWidget } from "@/components/ChatWidget";
import { CategoryCard } from "@/components/dashboard/categories/CategoryCard";
import { CATEGORY_CARDS } from "@/lib/categoriesData";

const SORTS = [
  { key: "revenue", label: "Revenue" },
  { key: "delta", label: "Growth" },
  { key: "margin", label: "Margin" },
  { key: "health", label: "Health" },
] as const;

type SortKey = (typeof SORTS)[number]["key"];

const HEALTH_FILTERS = ["All", "Strong", "Watch", "Action"] as const;
type HealthFilter = (typeof HEALTH_FILTERS)[number];

export default function CategoriesPage() {
  const [sort, setSort] = useState<SortKey>("revenue");
  const [health, setHealth] = useState<HealthFilter>("All");

  const cards = useMemo(() => {
    const filtered =
      health === "All"
        ? CATEGORY_CARDS
        : CATEGORY_CARDS.filter((c) => c.health === health.toLowerCase());

    return [...filtered].sort((a, b) => {
      switch (sort) {
        case "revenue":
          return b.revenue - a.revenue;
        case "delta":
          return b.delta - a.delta;
        case "margin":
          return b.margin - a.margin;
        case "health": {
          const rank = { action: 0, watch: 1, strong: 2 };
          return rank[a.health] - rank[b.health];
        }
      }
    });
  }, [sort, health]);

  const counts = useMemo(
    () => ({
      strong: CATEGORY_CARDS.filter((c) => c.health === "strong").length,
      watch: CATEGORY_CARDS.filter((c) => c.health === "watch").length,
      action: CATEGORY_CARDS.filter((c) => c.health === "action").length,
    }),
    []
  );

  const growing = CATEGORY_CARDS.filter((c) => c.delta > 0).length;
  const declining = CATEGORY_CARDS.length - growing;

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar title="Categories" breadcrumb={["Merchandising", "All categories"]} />
        <main className="flex-1 px-4 pb-32 pt-6 md:px-8 md:pb-24 md:pt-8">
          <div className="mx-auto flex max-w-7xl flex-col gap-5">
            {/* Summary strip */}
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4"
            >
              <SummaryTile
                label="Categories"
                value={CATEGORY_CARDS.length.toString()}
                sub="Under active management"
                accent="slate"
              />
              <SummaryTile
                label="Growing"
                value={`${growing}`}
                sub={`${declining} declining`}
                accent="emerald"
                icon={<TrendingUp size={13} strokeWidth={2.25} />}
              />
              <SummaryTile
                label="Needs action"
                value={`${counts.action}`}
                sub={`${counts.watch} on watch · ${counts.strong} strong`}
                accent={counts.action > 0 ? "red" : "emerald"}
                icon={<TrendingDown size={13} strokeWidth={2.25} />}
              />
              <SummaryTile
                label="Focus this week"
                value={CATEGORY_CARDS.find((c) => c.health === "action")?.name ?? "—"}
                sub={
                  CATEGORY_CARDS.find((c) => c.health === "action")?.headline ??
                  "All categories on track."
                }
                accent="gold"
                icon={<Sparkles size={13} strokeWidth={2.25} />}
              />
            </motion.section>

            {/* Filter/sort bar */}
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.1 }}
              className="flex flex-col gap-3 rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:flex-row md:items-center md:gap-4 md:p-4"
            >
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  Health
                </span>
                <div className="flex items-center gap-0.5 rounded-lg border border-slate-900/10 bg-slate-25 p-0.5">
                  {HEALTH_FILTERS.map((h) => (
                    <button
                      key={h}
                      onClick={() => setHealth(h)}
                      className={clsx(
                        "min-h-8 rounded-md px-2.5 text-[11px] font-semibold transition md:min-h-9 md:text-[12px]",
                        h === health
                          ? "bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hidden h-8 w-px bg-slate-900/8 md:block" />

              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  <ArrowDownUp size={11} strokeWidth={2.25} />
                  Sort
                </span>
                <div className="flex items-center gap-0.5 rounded-lg border border-slate-900/10 bg-slate-25 p-0.5">
                  {SORTS.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => setSort(s.key)}
                      className={clsx(
                        "min-h-8 rounded-md px-2.5 text-[11px] font-semibold transition md:min-h-9 md:text-[12px]",
                        s.key === sort
                          ? "bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ml-auto text-[11px] font-semibold text-slate-500">
                Showing {cards.length} of {CATEGORY_CARDS.length}
              </div>
            </motion.section>

            {/* Cards grid */}
            <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {cards.map((c, i) => (
                <CategoryCard key={c.name} data={c} index={i} />
              ))}
              {cards.length === 0 && (
                <div className="col-span-full rounded-2xl border border-dashed border-slate-900/10 p-10 text-center text-sm text-slate-500">
                  No categories match this filter.
                </div>
              )}
            </section>
          </div>
        </main>
        <MobileTabBar />
      </div>
      <ChatWidget />
    </div>
  );
}

function SummaryTile({
  label,
  value,
  sub,
  accent,
  icon,
}: {
  label: string;
  value: string;
  sub: string;
  accent: "slate" | "emerald" | "gold" | "red";
  icon?: React.ReactNode;
}) {
  const accentMap = {
    slate: { text: "text-slate-700", bg: "bg-slate-100" },
    emerald: { text: "text-emerald-700", bg: "bg-emerald-100" },
    gold: { text: "text-gold-700", bg: "bg-gold-500/10" },
    red: { text: "text-red-700", bg: "bg-red-50" },
  }[accent];

  return (
    <div className="min-w-0 rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:p-4">
      <div className="mb-1 flex items-center gap-1.5">
        {icon && (
          <span className={clsx("inline-flex h-5 w-5 items-center justify-center rounded-md", accentMap.bg, accentMap.text)}>
            {icon}
          </span>
        )}
        <span className="truncate text-[9px] font-bold uppercase tracking-widest text-slate-500 sm:text-[10px]">
          {label}
        </span>
      </div>
      <div className="truncate font-serif text-lg font-semibold leading-none tracking-tight text-slate-900 sm:text-2xl">
        {value}
      </div>
      <div className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-500">{sub}</div>
    </div>
  );
}
