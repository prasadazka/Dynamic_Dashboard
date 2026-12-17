"use client";

import { motion } from "framer-motion";
import { ArrowRight, MapPin, ShieldAlert } from "lucide-react";
import { SHRINK_HOTSPOTS } from "@/lib/inventoryData";

export function ShrinkHotspots() {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-start justify-between gap-3 p-4 md:p-6">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <ShieldAlert size={12} strokeWidth={2.25} />
            Shrink hotspots
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Category × store watchlist
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Elevated shrink · 30-day rolling
          </p>
        </div>
      </div>

      <ul className="flex flex-1 flex-col divide-y divide-slate-900/5 border-t border-slate-900/5">
        {SHRINK_HOTSPOTS.map((h) => {
          const over = h.shrinkPct30d - h.shrinkTarget;
          const maxSpread = 2;
          const barPct = Math.min((h.shrinkPct30d / (h.shrinkTarget + maxSpread)) * 100, 100);
          return (
            <li key={`${h.storeId}-${h.category}`} className="p-4 transition hover:bg-slate-25 md:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[13px] font-semibold text-slate-900">
                      {h.category}
                    </span>
                    <span className="text-[11px] text-slate-500">· {h.categoryDescription}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                    <MapPin size={11} strokeWidth={2} />
                    {h.storeName}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-serif text-lg font-semibold tabular-nums text-slate-900">
                    {h.shrinkPct30d.toFixed(1)}%
                  </div>
                  <div className="text-[10px] font-bold text-gold-700">
                    +{over.toFixed(1)}pt over target
                  </div>
                </div>
              </div>

              {/* Bar with target marker */}
              <div className="mt-2.5 relative h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-gold-500 to-red-500"
                  style={{ width: `${barPct}%` }}
                />
                <div
                  className="absolute inset-y-[-2px] w-px bg-emerald-700"
                  style={{
                    left: `${Math.min((h.shrinkTarget / (h.shrinkTarget + 2)) * 100, 100)}%`,
                  }}
                  aria-label="Target"
                />
              </div>
              <div className="mt-1 flex justify-between text-[9px] text-slate-400">
                <span>0%</span>
                <span>Target {h.shrinkTarget}%</span>
                <span>{(h.shrinkTarget + 2).toFixed(1)}%+</span>
              </div>

              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-slate-900/5 bg-slate-25 p-2.5">
                <div className="min-w-0 flex-1 text-[12px] leading-snug text-slate-700">
                  {h.primaryDriver}
                </div>
                <button className="shrink-0 inline-flex items-center gap-1 rounded-md border border-slate-900/10 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700">
                  Investigate
                  <ArrowRight size={10} strokeWidth={2.5} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </motion.section>
  );
}
