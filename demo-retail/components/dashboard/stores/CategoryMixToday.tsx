"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { StoreOps } from "@/lib/storesData";

type Props = { mix: StoreOps["categoryMixToday"] };

export function CategoryMixToday({ mix }: Props) {
  const totalShare = mix.reduce((a, m) => a + m.share, 0);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-slate-900/5 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-6"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Today&apos;s mix
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Category share of sales
          </h3>
        </div>
        <span className="text-[11px] text-slate-500">Refreshed every 5 min</span>
      </div>

      {/* Stacked bar */}
      <div className="relative mb-4">
        <div className="flex h-3 w-full overflow-hidden rounded-full">
          {mix.map((m, i) => (
            <motion.div
              key={m.name}
              initial={{ width: 0 }}
              animate={{ width: `${(m.share / totalShare) * 100}%` }}
              transition={{ duration: 0.8, delay: 0.35 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className="h-full cursor-pointer transition-[filter] first:rounded-l-full last:rounded-r-full hover:brightness-110"
              style={{ background: STACK_COLORS[i % STACK_COLORS.length] }}
            />
          ))}
        </div>
        {hover !== null && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 shadow-lg"
            style={{
              left: `${(mix.slice(0, hover).reduce((a, m) => a + m.share, 0) + mix[hover].share / 2) / totalShare * 100}%`,
              top: -8,
            }}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              <span className="h-2 w-2 rounded-sm" style={{ background: STACK_COLORS[hover % STACK_COLORS.length] }} />
              {mix[hover].name}
            </div>
            <div className="mt-0.5 font-serif text-[13px] font-semibold tabular-nums text-slate-900">
              {mix[hover].share}% share
            </div>
            <div className="text-[10px] text-slate-500">{mix[hover].description}</div>
          </div>
        )}
      </div>

      <ul className="flex flex-col gap-2.5">
        {mix.map((m, i) => {
          const positive = m.delta >= 0;
          return (
            <li key={m.name} className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ background: STACK_COLORS[i % STACK_COLORS.length] }}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[13px] font-semibold text-slate-900">{m.name}</span>
                  <span className="text-[10px] text-slate-500">{m.description}</span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-right">
                <span className="tabular-nums font-serif text-[13px] font-semibold text-slate-900">
                  {m.share}%
                </span>
                <span
                  className={
                    positive
                      ? "inline-flex items-center text-[10px] font-bold text-emerald-700"
                      : "inline-flex items-center text-[10px] font-bold text-gold-700"
                  }
                >
                  {positive ? (
                    <ArrowUpRight size={11} strokeWidth={2.5} />
                  ) : (
                    <ArrowDownRight size={11} strokeWidth={2.5} />
                  )}
                  {Math.abs(m.delta).toFixed(1)}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </motion.section>
  );
}

// Emerald → gold ramp across the stacked bar.
const STACK_COLORS = [
  "#047857",
  "#059669",
  "#10B981",
  "#34D399",
  "#F5D479",
  "#D4AF37",
  "#B8860B",
  "#8A6408",
];
