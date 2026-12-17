"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import clsx from "clsx";

type Props = {
  label: string;
  value: string;
  delta: number;
  deltaSuffix: string;
  spark: readonly number[];
  index?: number;
};

export function KpiCard({ label, value, delta, deltaSuffix, spark, index = 0 }: Props) {
  const positive = delta >= 0;
  const stroke = positive ? "#047857" : "#B8860B";
  const fill = positive ? "url(#kpi-fill-emerald)" : "url(#kpi-fill-gold)";

  const w = 200;
  const h = 50;
  const max = Math.max(...spark);
  const min = Math.min(...spark);
  const step = w / (spark.length - 1);
  const points = spark.map((v, i) => ({
    x: i * step,
    y: h - ((v - min) / (max - min || 1)) * (h - 6) - 3,
  }));
  const pathPts = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const area = `M ${pathPts.split(" ").join(" L ")} L ${w},${h} L 0,${h} Z`;
  const line = `M ${pathPts.split(" ").join(" L ")}`;
  const [hover, setHover] = useState<number | null>(null);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: index * 0.07, ease: [0.22, 1, 0.36, 1] }}
      className="relative min-w-0 overflow-hidden rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_30px_-14px_rgba(4,120,87,0.28)] sm:p-4 md:p-5"
    >
      <div className="truncate text-[9px] font-bold uppercase tracking-widest text-slate-500 sm:text-[10px]">
        {label}
      </div>

      {/* Value + delta — stacks on mobile, inline on ≥sm */}
      <div className="mt-1 flex flex-col gap-1.5 sm:mt-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2">
        <div className="min-w-0 truncate font-serif text-lg font-semibold leading-none tracking-tight text-slate-900 sm:text-2xl md:text-[26px] lg:text-[28px]">
          {value}
        </div>
        <div
          className={clsx(
            "inline-flex w-fit shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold sm:text-[11px]",
            positive ? "bg-emerald-100 text-emerald-700" : "bg-gold-600/12 text-gold-700"
          )}
        >
          {positive ? (
            <ArrowUpRight size={10} strokeWidth={2.5} />
          ) : (
            <ArrowDownRight size={10} strokeWidth={2.5} />
          )}
          {Math.abs(delta).toFixed(1)}
          {deltaSuffix}
        </div>
      </div>

      <div
        className="relative mt-2.5 sm:mt-3"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * w;
          const idx = Math.round(relX / step);
          if (idx >= 0 && idx < spark.length) setHover(idx);
        }}
      >
      <svg viewBox={`0 0 ${w} ${h}`} className="h-9 w-full sm:h-10" preserveAspectRatio="none">
        <defs>
          <linearGradient id="kpi-fill-emerald" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#047857" stopOpacity="0.28" />
            <stop offset="1" stopColor="#047857" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="kpi-fill-gold" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#B8860B" stopOpacity="0.22" />
            <stop offset="1" stopColor="#B8860B" stopOpacity="0" />
          </linearGradient>
        </defs>
        <motion.path
          d={area}
          fill={fill}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 + index * 0.07, duration: 0.6 }}
        />
        <motion.path
          d={line}
          fill="none"
          stroke={stroke}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ delay: 0.3 + index * 0.07, duration: 0.9, ease: "easeOut" }}
        />
        {hover !== null && (
          <>
            <line x1={points[hover].x} x2={points[hover].x} y1={0} y2={h} stroke={stroke} strokeOpacity="0.25" />
            <circle cx={points[hover].x} cy={points[hover].y} r="2.5" fill={stroke} />
          </>
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-md border border-slate-900/10 bg-white px-1.5 py-0.5 text-[10px] font-semibold shadow"
          style={{ left: `${(points[hover].x / w) * 100}%`, top: -18 }}
        >
          <span className="tabular-nums text-slate-900">{spark[hover]}</span>
        </div>
      )}
      </div>
    </motion.div>
  );
}
