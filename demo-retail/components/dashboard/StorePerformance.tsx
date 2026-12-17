"use client";

import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, Store } from "lucide-react";
import { STORES } from "@/lib/data";

function formatCurrency(n: number) {
  return `$${(n / 1000).toFixed(0)}k`;
}

export function StorePerformance() {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-slate-900/5 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-6"
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Stores
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Top performers
          </h3>
        </div>
        <button className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900">
          All 42 stores →
        </button>
      </div>

      <div className="flex flex-col gap-2.5">
        {STORES.map((store, i) => {
          const positive = store.delta >= 0;
          return (
            <motion.div
              key={store.id}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.4, delay: 0.6 + i * 0.06 }}
              className="group flex items-center gap-3 rounded-xl border border-transparent p-2 transition hover:border-slate-900/5 hover:bg-slate-25"
            >
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 group-hover:bg-emerald-50 group-hover:text-emerald-700">
                <Store size={16} strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold text-slate-900">
                  {store.name}
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${store.share}%` }}
                    transition={{ duration: 0.9, delay: 0.7 + i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                    className={
                      positive
                        ? "h-full rounded-full bg-emerald-700"
                        : "h-full rounded-full bg-gold-600"
                    }
                  />
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="tabular-nums font-serif text-[14px] font-semibold text-slate-900">
                  {formatCurrency(store.revenue)}
                </div>
                <div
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
                  {Math.abs(store.delta).toFixed(1)}%
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </motion.section>
  );
}
