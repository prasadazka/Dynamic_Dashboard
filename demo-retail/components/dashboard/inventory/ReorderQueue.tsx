"use client";

import { motion, AnimatePresence } from "framer-motion";
import { AlertOctagon, ArrowRight, Package, PackageMinus, Truck } from "lucide-react";
import clsx from "clsx";
import { REORDER_QUEUE } from "@/lib/inventoryData";
import type { SkuDetail } from "@/lib/skusData";

type Props = {
  orderedSkus: Set<string>;
  onCreatePo: (sku: SkuDetail) => void;
};

export function ReorderQueue({ orderedSkus, onCreatePo }: Props) {
  const remaining = REORDER_QUEUE.filter((s) => !orderedSkus.has(s.sku));
  const total = remaining.length;
  const critical = remaining.filter((s) => s.status === "reorder").length;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-start justify-between gap-3 p-4 md:p-6">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <AlertOctagon size={12} strokeWidth={2.25} />
            Reorder queue
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            {total} SKUs need action
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {critical} critical · {total - critical} low
          </p>
        </div>
        <button className="hidden shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 px-3 py-2 text-[11px] font-bold text-white shadow-emerald-soft md:inline-flex">
          Batch approve all
          <ArrowRight size={12} strokeWidth={2.5} />
        </button>
      </div>

      {total === 0 ? (
        <div className="flex flex-1 items-center justify-center p-10 text-center text-sm text-slate-500">
          All reorder-eligible SKUs have a PO on the way. Nothing to do.
        </div>
      ) : (
        <ul className="flex flex-1 flex-col divide-y divide-slate-900/5 border-t border-slate-900/5">
          <AnimatePresence initial={false}>
          {remaining.map((s) => {
            const suggestedOrder = Math.max(s.reorderPoint * 2 - s.onHand, s.reorderPoint);
            const isCritical = s.status === "reorder";
            return (
              <motion.li
                key={s.sku}
                layout
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, height: 0, marginTop: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="flex items-start gap-3 p-4 transition hover:bg-slate-25 md:p-5"
              >
                <span
                  className={clsx(
                    "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                    isCritical ? "bg-red-50 text-red-700" : "bg-gold-500/12 text-gold-700"
                  )}
                >
                  {isCritical ? (
                    <AlertOctagon size={16} strokeWidth={2} />
                  ) : (
                    <PackageMinus size={16} strokeWidth={2} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="truncate text-[13px] font-semibold text-slate-900">
                      {s.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{s.sku}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                    <span>
                      On hand{" "}
                      <strong className={isCritical ? "text-red-700" : "text-gold-700"}>
                        {s.onHand}
                      </strong>{" "}
                      · Reorder pt {s.reorderPoint}
                    </span>
                    <span className="hidden md:inline">·</span>
                    <span>{s.daysOfSupply.toFixed(1)}d of supply</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Truck size={11} strokeWidth={2} />
                    {s.vendor} · lead {s.leadTimeDays}d
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    Suggest
                  </div>
                  <div className="mt-0.5 font-serif text-lg font-semibold tabular-nums text-slate-900">
                    +{suggestedOrder}
                  </div>
                  <button
                    onClick={() => onCreatePo(s)}
                    className={clsx(
                      "mt-1.5 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold transition hover:-translate-y-0.5",
                      isCritical
                        ? "bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft"
                        : "border border-slate-900/10 bg-white text-slate-700 hover:bg-slate-25"
                    )}
                  >
                    <Package size={11} strokeWidth={2.5} />
                    Create PO
                  </button>
                </div>
              </motion.li>
            );
          })}
          </AnimatePresence>
        </ul>
      )}
    </motion.section>
  );
}
