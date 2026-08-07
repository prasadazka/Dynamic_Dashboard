"use client";

import { motion } from "framer-motion";
import clsx from "clsx";
import type { StoreOps } from "@/lib/storesData";

type Props = { today: StoreOps["today"] };

export function TodayKpis({ today }: Props) {
  const items = [
    {
      label: "Sales today",
      value: currency(today.salesActual),
      progress: today.salesActual / today.salesPlan,
      target: `Plan ${currency(today.salesPlan)}`,
      goodDir: 1 as const,
    },
    {
      label: "Transactions",
      value: today.transactions.toLocaleString(),
      progress: today.transactions / today.transactionsPlan,
      target: `Plan ${today.transactionsPlan.toLocaleString()}`,
      goodDir: 1 as const,
    },
    {
      label: "Avg basket",
      value: `$${today.basketAvg.toFixed(2)}`,
      progress: today.basketAvg / today.basketPrior,
      target: `Prior wk $${today.basketPrior.toFixed(2)}`,
      goodDir: 1 as const,
    },
    {
      label: "Labor % of sales",
      value: `${today.laborPctSales.toFixed(1)}%`,
      progress: today.laborTarget / today.laborPctSales,
      target: `Target ${today.laborTarget.toFixed(1)}%`,
      goodDir: -1 as const, // lower is better
    },
    {
      label: "Shrink (rolling)",
      value: `${today.shrinkPct.toFixed(2)}%`,
      progress: today.shrinkTarget / today.shrinkPct,
      target: `Target ≤ ${today.shrinkTarget.toFixed(2)}%`,
      goodDir: -1 as const,
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 md:gap-4">
      {items.map((k, i) => {
        const beatingTarget = k.progress >= 1;
        return (
          <motion.div
            key={k.label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: i * 0.05 }}
            className="min-w-0 rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:p-4"
          >
            <div className="truncate text-[9px] font-bold uppercase tracking-widest text-slate-500 sm:text-[10px]">
              {k.label}
            </div>
            <div className="mt-1 font-serif text-lg font-semibold leading-none tracking-tight text-slate-900 sm:text-2xl">
              {k.value}
            </div>
            <div className="mt-2">
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(k.progress * 100, 100).toFixed(0)}%` }}
                  transition={{ duration: 0.8, delay: 0.2 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                  className={clsx(
                    "h-full rounded-full",
                    beatingTarget ? "bg-emerald-700" : "bg-gold-600"
                  )}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[10px]">
                <span className="text-slate-500">{k.target}</span>
                <span
                  className={clsx(
                    "font-bold",
                    beatingTarget ? "text-emerald-700" : "text-gold-700"
                  )}
                >
                  {beatingTarget ? "On plan" : "Below plan"}
                </span>
              </div>
            </div>
          </motion.div>
        );
      })}
    </section>
  );
}

function currency(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}
