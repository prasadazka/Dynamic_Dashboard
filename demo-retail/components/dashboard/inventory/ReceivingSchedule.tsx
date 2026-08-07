"use client";

import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, Clock, PackagePlus, Sparkles, Truck } from "lucide-react";
import clsx from "clsx";
import { RECEIVING, type ReceivingPo } from "@/lib/inventoryData";

function currency(n: number) {
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}

const STATUS = {
  "on-time": { text: "text-emerald-700", bg: "bg-emerald-50", icon: CheckCircle2, label: "On time" },
  confirmed: { text: "text-slate-700", bg: "bg-slate-100", icon: CheckCircle2, label: "Confirmed" },
  delayed: { text: "text-gold-700", bg: "bg-gold-500/12", icon: Clock, label: "Delayed" },
} as const;

function Group({
  title,
  items,
  accent,
  newPoNumbers,
}: {
  title: string;
  items: ReceivingPo[];
  accent: "emerald" | "slate";
  newPoNumbers: Set<string>;
}) {
  if (items.length === 0) return null;
  const dot = accent === "emerald" ? "bg-emerald-600" : "bg-slate-400";
  const totalValue = items.reduce((a, r) => a + r.value, 0);
  const totalUnits = items.reduce((a, r) => a + r.units, 0);
  return (
    <div>
      <div className="flex items-center justify-between px-4 py-2 md:px-6">
        <div className="flex items-center gap-2">
          <span className={clsx("h-1.5 w-1.5 rounded-full", dot)} />
          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            {title}
          </span>
          <span className="text-[10px] text-slate-400">
            {items.length} POs · {totalUnits.toLocaleString()} u · {currency(totalValue)}
          </span>
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-slate-900/5 border-y border-slate-900/5">
        <AnimatePresence initial={false}>
        {items.map((po) => {
          const s = STATUS[po.status];
          const StatusIcon = s.icon;
          const isNew = newPoNumbers.has(po.poNumber);
          return (
            <motion.li
              key={po.poNumber}
              layout
              initial={isNew ? { opacity: 0, x: -12 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className={clsx(
                "grid gap-3 p-4 transition md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_120px_120px] md:items-center md:gap-4 md:p-5",
                isNew ? "bg-emerald-50/60 hover:bg-emerald-50" : "hover:bg-slate-25"
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className={clsx(
                  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                  isNew ? "bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft" : "bg-emerald-50 text-emerald-700"
                )}>
                  <Truck size={16} strokeWidth={2} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-900">
                      {po.poNumber}
                    </span>
                    <span
                      className={clsx(
                        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-bold",
                        s.bg,
                        s.text
                      )}
                    >
                      <StatusIcon size={9} strokeWidth={2.5} />
                      {s.label}
                    </span>
                    {isNew && (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-gold-500/12 px-1.5 py-0.5 text-[9px] font-bold text-gold-700">
                        <Sparkles size={9} strokeWidth={2.5} />
                        New
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] font-semibold text-slate-800">{po.vendor}</div>
                  <div className="text-[11px] text-slate-500">{po.category}</div>
                </div>
              </div>
              <div className="text-[11px] text-slate-600">
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  Window
                </div>
                <div className="mt-0.5 font-semibold text-slate-800">{po.window}</div>
              </div>
              <div className="text-[11px] text-slate-600 md:text-right">
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 md:text-right">
                  Units · Lines
                </div>
                <div className="mt-0.5 font-serif text-[13px] font-semibold tabular-nums text-slate-900">
                  {po.units.toLocaleString()}
                </div>
                <div className="text-[10px] text-slate-500">{po.lines} lines</div>
              </div>
              <div className="text-[11px] text-slate-600 md:text-right">
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 md:text-right">
                  Value
                </div>
                <div className="mt-0.5 font-serif text-[13px] font-semibold tabular-nums text-slate-900">
                  {currency(po.value)}
                </div>
              </div>
            </motion.li>
          );
        })}
        </AnimatePresence>
      </ul>
    </div>
  );
}

type Props = {
  extras?: ReceivingPo[];
};

export function ReceivingSchedule({ extras = [] }: Props) {
  const newPoNumbers = new Set(extras.map((p) => p.poNumber));
  const all = [...extras, ...RECEIVING];
  const today = all.filter((r) => r.dayBucket === "today");
  const tomorrow = all.filter((r) => r.dayBucket === "tomorrow");
  const thisWeek = all.filter((r) => r.dayBucket === "this-week");

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-start justify-between gap-3 p-4 md:p-6">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <PackagePlus size={12} strokeWidth={2.25} />
            Inbound
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Receiving schedule
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {today.length} arriving today · {tomorrow.length} tomorrow · {thisWeek.length} later this
            week
          </p>
        </div>
      </div>

      <Group title="Today" items={today} accent="emerald" newPoNumbers={newPoNumbers} />
      <Group title="Tomorrow" items={tomorrow} accent="slate" newPoNumbers={newPoNumbers} />
      <Group title="Later this week" items={thisWeek} accent="slate" newPoNumbers={newPoNumbers} />
    </motion.section>
  );
}
