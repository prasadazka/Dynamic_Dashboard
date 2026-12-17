"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { CATEGORIES } from "@/lib/data";

function formatCurrency(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  return `$${(n / 1000).toFixed(0)}k`;
}

export function CategoryBars() {
  const [hover, setHover] = useState<string | null>(null);
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-slate-900/5 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-6"
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Categories
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Revenue by category
          </h3>
        </div>
        <span className="text-[11px] font-semibold text-slate-500">Last 30 days</span>
      </div>

      <div className="flex flex-col gap-3">
        {CATEGORIES.map((cat, i) => {
          const positive = cat.delta >= 0;
          return (
            <div
              key={cat.name}
              onMouseEnter={() => setHover(cat.name)}
              onMouseLeave={() => setHover(null)}
              className="group relative grid grid-cols-[130px_1fr_84px] items-center gap-3 rounded-lg px-1 py-0.5 transition hover:bg-slate-25 md:grid-cols-[180px_1fr_100px]"
            >
              <div className="min-w-0">
                <div className="truncate text-[12px] font-semibold text-slate-800 md:text-[13px]">
                  {cat.name}
                </div>
                <div className="truncate text-[10px] text-slate-500">
                  {cat.description}
                </div>
              </div>
              <div className="relative h-2.5 overflow-visible">
                <div className="h-full overflow-hidden rounded-full bg-slate-100">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${cat.share}%` }}
                    transition={{ duration: 0.9, delay: 0.6 + i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                    className={
                      positive
                        ? "h-full rounded-full bg-gradient-to-r from-emerald-700 to-emerald-500"
                        : "h-full rounded-full bg-gradient-to-r from-gold-700 to-gold-500"
                    }
                  />
                </div>
                {hover === cat.name && (
                  <div
                    className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 shadow-lg"
                    style={{ left: `${cat.share}%`, top: -6 }}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      {cat.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                      <span className="font-serif font-semibold tabular-nums text-slate-900">
                        {formatCurrency(cat.revenue)}
                      </span>
                      <span className={positive ? "font-bold text-emerald-700" : "font-bold text-gold-700"}>
                        {positive ? "+" : ""}
                        {cat.delta.toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500">{cat.share}% of leader</div>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-end gap-2">
                <span className="tabular-nums font-serif text-[13px] font-semibold text-slate-900">
                  {formatCurrency(cat.revenue)}
                </span>
                <span
                  className={
                    positive
                      ? "inline-flex items-center rounded text-[10px] font-bold text-emerald-700"
                      : "inline-flex items-center rounded text-[10px] font-bold text-gold-700"
                  }
                >
                  {positive ? (
                    <ArrowUpRight size={11} strokeWidth={2.5} />
                  ) : (
                    <ArrowDownRight size={11} strokeWidth={2.5} />
                  )}
                  {Math.abs(cat.delta).toFixed(1)}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </motion.section>
  );
}
