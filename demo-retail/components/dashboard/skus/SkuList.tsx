"use client";

import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, Package } from "lucide-react";
import clsx from "clsx";
import type { SkuDetail, SkuStatus } from "@/lib/skusData";
import { StatusPill } from "./StatusPill";

type Props = {
  items: SkuDetail[];
  selected: string | null;
  onSelect: (sku: string) => void;
};

export function SkuList({ items, selected, onSelect }: Props) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="flex flex-col overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      {/* Desktop header */}
      <div className="hidden grid-cols-[minmax(0,2fr)_1fr_100px_100px_100px_110px] gap-4 border-b border-slate-900/5 bg-slate-25 px-4 py-2.5 text-[10px] font-bold uppercase tracking-widest text-slate-500 md:grid">
        <div>Product</div>
        <div>Vendor</div>
        <div className="text-right">Revenue</div>
        <div className="text-right">Units</div>
        <div className="text-right">Margin</div>
        <div className="text-right">Status</div>
      </div>

      <ul className="flex flex-col">
        {items.map((s) => {
          const isSelected = s.sku === selected;
          const positive = s.delta >= 0;
          return (
            <li key={s.sku}>
              <button
                onClick={() => onSelect(s.sku)}
                className={clsx(
                  "grid w-full items-center gap-3 border-t border-slate-900/5 px-4 py-3 text-left transition first:border-t-0 hover:bg-slate-25 md:grid-cols-[minmax(0,2fr)_1fr_100px_100px_100px_110px] md:gap-4",
                  isSelected && "bg-emerald-50/60"
                )}
              >
                {/* Product cell */}
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={clsx(
                      "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                      isSelected ? "bg-emerald-700 text-white" : "bg-slate-100 text-slate-500"
                    )}
                  >
                    <Package size={14} strokeWidth={2} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-slate-900">
                      {s.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-slate-500">
                      <span className="font-mono">{s.sku}</span>
                      <span>· {s.unit}</span>
                      <span>· {s.category}</span>
                    </div>
                  </div>
                </div>

                {/* Vendor (desktop only) */}
                <div className="hidden truncate text-[12px] text-slate-600 md:block">
                  {s.vendor}
                </div>

                {/* Revenue (desktop) */}
                <div className="hidden text-right font-serif text-[13px] font-semibold tabular-nums text-slate-900 md:block">
                  {currency(s.revenue)}
                </div>

                {/* Units (desktop) */}
                <div className="hidden text-right text-[12px] tabular-nums text-slate-700 md:block">
                  {s.unitsSold.toLocaleString()}
                </div>

                {/* Margin (desktop) */}
                <div className="hidden text-right text-[12px] tabular-nums text-slate-700 md:block">
                  {(s.margin * 100).toFixed(1)}%
                </div>

                {/* Status + delta */}
                <div className="flex flex-wrap items-center justify-between gap-2 md:flex-col md:items-end md:justify-center md:gap-1">
                  <StatusPill status={s.status} />
                  <span
                    className={
                      positive
                        ? "inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700"
                        : "inline-flex items-center gap-0.5 text-[10px] font-bold text-gold-700"
                    }
                  >
                    {positive ? (
                      <ArrowUpRight size={10} strokeWidth={2.5} />
                    ) : (
                      <ArrowDownRight size={10} strokeWidth={2.5} />
                    )}
                    {Math.abs(s.delta).toFixed(1)}%
                  </span>
                </div>

                {/* Mobile secondary meta row */}
                <div className="col-span-full flex items-center justify-between gap-3 text-[11px] text-slate-600 md:hidden">
                  <span>
                    <strong className="font-serif text-[13px] font-semibold text-slate-900">
                      {currency(s.revenue)}
                    </strong>{" "}
                    · {s.unitsSold.toLocaleString()} u · {(s.margin * 100).toFixed(0)}% margin
                  </span>
                  <span className="truncate text-slate-500">{s.vendor}</span>
                </div>
              </button>
            </li>
          );
        })}
        {items.length === 0 && (
          <li className="p-8 text-center text-sm italic text-slate-500">
            No SKUs match the current filters.
          </li>
        )}
      </ul>
    </motion.section>
  );
}

function currency(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n.toFixed(0)}`;
}
