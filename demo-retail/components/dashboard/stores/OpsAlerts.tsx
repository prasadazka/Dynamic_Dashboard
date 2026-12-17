"use client";

import { motion } from "framer-motion";
import {
  AlertOctagon,
  AlertTriangle,
  BellRing,
  ChevronRight,
  Clock,
  Info,
  Package,
  TrendingDown,
  Users,
  ShieldAlert,
} from "lucide-react";
import clsx from "clsx";
import type { OpsAlert } from "@/lib/storesData";

const SEVERITY = {
  critical: {
    label: "Critical",
    dot: "bg-red-500",
    ring: "ring-red-500/25",
    text: "text-red-700",
    bg: "bg-red-50",
    icon: AlertOctagon,
  },
  warn: {
    label: "Warn",
    dot: "bg-gold-500",
    ring: "ring-gold-500/25",
    text: "text-gold-700",
    bg: "bg-gold-500/10",
    icon: AlertTriangle,
  },
  info: {
    label: "Info",
    dot: "bg-emerald-500",
    ring: "ring-emerald-500/25",
    text: "text-emerald-700",
    bg: "bg-emerald-50",
    icon: Info,
  },
} as const;

const KIND_ICON = {
  inventory: Package,
  expiry: Clock,
  labor: Users,
  shrink: ShieldAlert,
  promo: TrendingDown,
  safety: ShieldAlert,
};

type Props = { alerts: OpsAlert[] };

export function OpsAlerts({ alerts }: Props) {
  const counts = alerts.reduce(
    (acc, a) => {
      acc[a.severity]++;
      return acc;
    },
    { critical: 0, warn: 0, info: 0 } as Record<OpsAlert["severity"], number>
  );

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-start justify-between gap-3 p-4 md:p-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <BellRing size={12} strokeWidth={2.25} />
            Action items
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Ops alerts
          </h3>
        </div>
        <div className="flex shrink-0 gap-1.5 text-[10px] font-bold">
          <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-1.5 py-0.5 text-red-700">
            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
            {counts.critical}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-gold-500/10 px-1.5 py-0.5 text-gold-700">
            <span className="h-1.5 w-1.5 rounded-full bg-gold-500" />
            {counts.warn}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {counts.info}
          </span>
        </div>
      </div>

      <ul className="flex flex-1 flex-col divide-y divide-slate-900/5 border-t border-slate-900/5">
        {alerts.map((a, i) => {
          const sev = SEVERITY[a.severity];
          const KindIcon = KIND_ICON[a.kind] ?? Info;
          return (
            <motion.li
              key={a.id}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.35, delay: 0.3 + i * 0.05 }}
              className="group flex items-start gap-3 p-4 transition hover:bg-slate-25 md:p-5"
            >
              <span
                className={clsx(
                  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-4",
                  sev.bg,
                  sev.text,
                  sev.ring
                )}
              >
                <KindIcon size={16} strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={clsx("text-[9px] font-bold uppercase tracking-widest", sev.text)}>
                    {sev.label}
                  </span>
                  {a.sku && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                      {a.sku}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[13px] font-semibold text-slate-900">{a.title}</div>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-600">{a.detail}</p>
              </div>
              <button
                className={clsx(
                  "inline-flex shrink-0 items-center gap-1 self-center rounded-lg border border-transparent px-2 py-1.5 text-[11px] font-semibold transition",
                  "text-slate-700 hover:border-slate-900/10 hover:bg-white group-hover:text-slate-900"
                )}
              >
                {a.actionLabel}
                <ChevronRight size={12} strokeWidth={2.25} />
              </button>
            </motion.li>
          );
        })}
      </ul>
    </motion.section>
  );
}
