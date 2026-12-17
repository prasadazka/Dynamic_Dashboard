"use client";

import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { TOP_SKUS } from "@/lib/data";

function formatCurrency(n: number) {
  return `$${(n / 1000).toFixed(1)}k`;
}

export function SkuTable() {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.6, ease: [0.22, 1, 0.36, 1] }}
      className="overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-start justify-between gap-4 p-4 md:p-6">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            SKUs
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Top movers this week
          </h3>
        </div>
        <button className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900">
          View all SKUs →
        </button>
      </div>

      {/* Desktop table */}
      <div className="hidden md:block">
        <table className="w-full">
          <thead>
            <tr className="border-t border-slate-900/5 bg-slate-25">
              <th className="px-6 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-500">
                SKU
              </th>
              <th className="px-6 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Product
              </th>
              <th className="px-6 py-2.5 text-left text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Category
              </th>
              <th className="px-6 py-2.5 text-right text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Revenue
              </th>
              <th className="px-6 py-2.5 text-right text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Δ
              </th>
            </tr>
          </thead>
          <tbody>
            {TOP_SKUS.map((sku, i) => {
              const positive = sku.delta >= 0;
              return (
                <tr
                  key={sku.sku}
                  className="border-t border-slate-900/5 transition hover:bg-slate-25"
                >
                  <td className="px-6 py-3 font-mono text-[11px] text-slate-500">{sku.sku}</td>
                  <td className="px-6 py-3 text-[13px] font-semibold text-slate-900">{sku.name}</td>
                  <td className="px-6 py-3">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {sku.category}
                    </span>
                  </td>
                  <td className="px-6 py-3 text-right font-serif text-[14px] font-semibold text-slate-900 tabular-nums">
                    {formatCurrency(sku.revenue)}
                  </td>
                  <td className="px-6 py-3 text-right">
                    <span
                      className={
                        positive
                          ? "inline-flex items-center gap-0.5 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700"
                          : "inline-flex items-center gap-0.5 rounded-md bg-gold-600/12 px-1.5 py-0.5 text-[11px] font-bold text-gold-700"
                      }
                    >
                      {positive ? (
                        <ArrowUpRight size={11} strokeWidth={2.5} />
                      ) : (
                        <ArrowDownRight size={11} strokeWidth={2.5} />
                      )}
                      {Math.abs(sku.delta).toFixed(1)}%
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked cards */}
      <div className="flex flex-col md:hidden">
        {TOP_SKUS.map((sku) => {
          const positive = sku.delta >= 0;
          return (
            <div
              key={sku.sku}
              className="flex items-start justify-between gap-3 border-t border-slate-900/5 px-4 py-3"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-slate-900">{sku.name}</div>
                <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                  <span className="font-mono">{sku.sku}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                    {sku.category}
                  </span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-serif text-[14px] font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(sku.revenue)}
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
                  {Math.abs(sku.delta).toFixed(1)}%
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </motion.section>
  );
}
