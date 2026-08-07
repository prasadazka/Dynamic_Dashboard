"use client";

import { motion } from "framer-motion";
import { AlertOctagon, Boxes, Clock, ShieldAlert, Truck } from "lucide-react";
import clsx from "clsx";
import { INVENTORY_KPIS } from "@/lib/inventoryData";

function currency(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n.toFixed(0)}`;
}

export function InventoryKpis() {
  const k = INVENTORY_KPIS;
  const shrinkOverTarget = k.shrinkAvg > k.shrinkTarget;
  const items = [
    {
      label: "On-hand value",
      value: currency(k.onHandValue),
      sub: "Cost basis · all SKUs",
      icon: Boxes,
      tone: "slate" as const,
    },
    {
      label: "Below reorder",
      value: `${k.skusBelowReorder}`,
      sub: "SKUs need PO or expedite",
      icon: AlertOctagon,
      tone: k.skusBelowReorder > 0 ? ("red" as const) : ("emerald" as const),
    },
    {
      label: "Expiring < 48h",
      value: `${k.expiringUnits}u`,
      sub: `${currency(k.expiringValue)} at risk`,
      icon: Clock,
      tone: "gold" as const,
    },
    {
      label: "Receiving today",
      value: `${k.receivingTodayCount} POs`,
      sub: `${currency(k.receivingTodayValue)} inbound`,
      icon: Truck,
      tone: "emerald" as const,
    },
    {
      label: "Shrink (30d avg)",
      value: `${k.shrinkAvg.toFixed(2)}%`,
      sub: `Target ≤ ${k.shrinkTarget.toFixed(2)}%`,
      icon: ShieldAlert,
      tone: shrinkOverTarget ? ("gold" as const) : ("emerald" as const),
    },
  ];

  const toneMap = {
    slate: { text: "text-slate-700", bg: "bg-slate-100" },
    emerald: { text: "text-emerald-700", bg: "bg-emerald-100" },
    gold: { text: "text-gold-700", bg: "bg-gold-500/12" },
    red: { text: "text-red-700", bg: "bg-red-50" },
  };

  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 md:gap-4">
      {items.map((k, i) => {
        const t = toneMap[k.tone];
        const Icon = k.icon;
        return (
          <motion.div
            key={k.label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: i * 0.05 }}
            className="min-w-0 rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:p-4"
          >
            <div className="mb-1 flex items-center gap-1.5">
              <span
                className={clsx(
                  "inline-flex h-5 w-5 items-center justify-center rounded-md",
                  t.bg,
                  t.text
                )}
              >
                <Icon size={11} strokeWidth={2.25} />
              </span>
              <span className="truncate text-[9px] font-bold uppercase tracking-widest text-slate-500 sm:text-[10px]">
                {k.label}
              </span>
            </div>
            <div className="truncate font-serif text-lg font-semibold leading-none tabular-nums text-slate-900 sm:text-2xl">
              {k.value}
            </div>
            <div className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-500">{k.sub}</div>
          </motion.div>
        );
      })}
    </section>
  );
}
