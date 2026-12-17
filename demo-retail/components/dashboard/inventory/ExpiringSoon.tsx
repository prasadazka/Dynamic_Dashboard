"use client";

import { motion } from "framer-motion";
import { AlertTriangle, ArrowRight, Clock, MapPin, Percent } from "lucide-react";
import clsx from "clsx";
import { EXPIRING } from "@/lib/inventoryData";

function formatHours(h: number) {
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  const rem = h - d * 24;
  return rem === 0 ? `${d}d` : `${d}d ${rem}h`;
}

export function ExpiringSoon() {
  const totalUnits = EXPIRING.reduce((a, e) => a + e.units, 0);
  const totalValue = EXPIRING.reduce((a, e) => a + e.units * e.unitPrice, 0);
  const projectedRecovery = EXPIRING.reduce(
    (a, e) => a + e.units * e.unitPrice * (1 - e.suggestedMarkdown),
    0
  );

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-start justify-between gap-3 p-4 md:p-6">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <Clock size={12} strokeWidth={2.25} />
            Expiring soon
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            {totalUnits} units at risk
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            <strong className="text-gold-700">${totalValue.toFixed(0)}</strong> exposed · recover
            <strong className="text-emerald-700"> ~${projectedRecovery.toFixed(0)}</strong> if
            markdowns applied
          </p>
        </div>
      </div>

      <ul className="flex flex-1 flex-col divide-y divide-slate-900/5 border-t border-slate-900/5">
        {EXPIRING.map((e) => {
          const critical = e.hoursToExpiry < 24;
          const exposedValue = e.units * e.unitPrice;
          return (
            <li key={`${e.sku}-${e.storeId}`} className="p-4 transition hover:bg-slate-25 md:p-5">
              <div className="flex items-start gap-3">
                <span
                  className={clsx(
                    "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                    critical ? "bg-red-50 text-red-700" : "bg-gold-500/12 text-gold-700"
                  )}
                >
                  {critical ? (
                    <AlertTriangle size={16} strokeWidth={2} />
                  ) : (
                    <Clock size={16} strokeWidth={2} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="truncate text-[13px] font-semibold text-slate-900">
                      {e.name}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      {e.category}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{e.sku}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={10} strokeWidth={2} />
                      {e.storeName}
                    </span>
                    <span>· {e.units} units</span>
                    <span>· ${exposedValue.toFixed(0)} exposed</span>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div
                    className={clsx(
                      "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                      critical ? "bg-red-50 text-red-700" : "bg-gold-500/12 text-gold-700"
                    )}
                  >
                    <Clock size={10} strokeWidth={2.5} />
                    {formatHours(e.hoursToExpiry)}
                  </div>
                </div>
              </div>

              <div className="mt-2.5 flex flex-col gap-2.5 rounded-lg border border-emerald-100 bg-emerald-50 p-2.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 text-[12px] leading-snug text-slate-800">
                  {e.recommendedAction}
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                    <Percent size={10} strokeWidth={2.5} />
                    {(e.suggestedMarkdown * 100).toFixed(0)}% off
                  </span>
                  <button className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 px-2.5 py-1 text-[10px] font-bold text-white shadow-emerald-soft">
                    Apply
                    <ArrowRight size={10} strokeWidth={2.5} />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </motion.section>
  );
}
