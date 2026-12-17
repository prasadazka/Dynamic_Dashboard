"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  MapPin,
  Package,
  ShoppingBasket,
  TrendingDown,
} from "lucide-react";
import clsx from "clsx";
import type { CategoryCardData, CategoryHealth } from "@/lib/categoriesData";

const HEALTH = {
  strong: {
    label: "Strong",
    bar: "bg-emerald-600",
    dot: "bg-emerald-500",
    text: "text-emerald-700",
    ring: "border-emerald-100 bg-emerald-50",
  },
  watch: {
    label: "Watch",
    bar: "bg-gold-500",
    dot: "bg-gold-500",
    text: "text-gold-700",
    ring: "border-gold-500/25 bg-gold-500/10",
  },
  action: {
    label: "Action",
    bar: "bg-red-500",
    dot: "bg-red-500",
    text: "text-red-700",
    ring: "border-red-100 bg-red-50",
  },
} satisfies Record<CategoryHealth, { label: string; bar: string; dot: string; text: string; ring: string }>;

type Props = { data: CategoryCardData; index: number };

export function CategoryCard({ data, index }: Props) {
  const positive = data.delta >= 0;
  const health = HEALTH[data.health];

  return (
    <motion.article
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: index * 0.06, ease: [0.22, 1, 0.36, 1] }}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:-translate-y-0.5 hover:shadow-[0_20px_40px_-20px_rgba(4,120,87,0.28)]"
    >
      {/* Health band */}
      <div className={clsx("h-1", health.bar)} />

      {/* Header */}
      <div className="flex items-start gap-3 border-b border-slate-900/5 p-4 md:p-5">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft">
          <ShoppingBasket size={18} strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h3 className="truncate font-serif text-lg font-semibold tracking-tight text-slate-900">
              {data.name}
            </h3>
            <span
              className={clsx(
                "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-bold",
                positive ? "bg-emerald-100 text-emerald-700" : "bg-gold-600/12 text-gold-700"
              )}
            >
              {positive ? (
                <ArrowUpRight size={11} strokeWidth={2.5} />
              ) : (
                <ArrowDownRight size={11} strokeWidth={2.5} />
              )}
              {Math.abs(data.delta).toFixed(1)}%
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-slate-500">{data.description}</p>
        </div>
        <span
          className={clsx(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest",
            health.ring,
            health.text
          )}
        >
          <span className={clsx("h-1.5 w-1.5 rounded-full", health.dot)} />
          {health.label}
        </span>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-3 gap-2 border-b border-slate-900/5 p-4 md:p-5">
        <Metric label="Revenue" value={currency(data.revenue)} />
        <Metric label="Orders" value={data.orders.toLocaleString()} />
        <Metric label="Margin" value={`${(data.margin * 100).toFixed(1)}%`} />
      </div>

      {/* Sparkline */}
      <div className="border-b border-slate-900/5 p-4 md:p-5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Last 14 days
          </span>
          <span className="text-[10px] text-slate-500">
            {currency(data.trend14d[0])} → {currency(data.trend14d[data.trend14d.length - 1])}
          </span>
        </div>
        <Spark values={data.trend14d} positive={positive} />
      </div>

      {/* Top SKUs */}
      <div className="flex flex-col gap-2 border-b border-slate-900/5 p-4 md:p-5">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Top SKUs
        </span>
        {data.topSkus.map((sku, i) => (
          <div key={sku.sku} className="flex items-center gap-3 text-[12px]">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-500">
              {i + 1}
            </span>
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
              <Package size={12} strokeWidth={2} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12px] font-semibold text-slate-800">
                {sku.name}
              </div>
              <div className="font-mono text-[9px] text-slate-400">{sku.sku}</div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-serif text-[13px] font-semibold tabular-nums text-slate-900">
                {currency(sku.revenue)}
              </div>
              <div
                className={
                  sku.delta >= 0
                    ? "text-[10px] font-bold text-emerald-700"
                    : "text-[10px] font-bold text-gold-700"
                }
              >
                {sku.delta >= 0 ? "+" : ""}
                {sku.delta.toFixed(1)}%
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Best / Worst store row */}
      <div className="grid grid-cols-2 divide-x divide-slate-900/5 border-b border-slate-900/5">
        <div className="flex flex-col gap-1 p-4 md:p-5">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-emerald-700">
            <Award size={11} strokeWidth={2.25} />
            Best store
          </span>
          <div className="text-[12.5px] font-semibold text-slate-800">
            {data.bestStore.name}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
            <MapPin size={10} strokeWidth={2} />
            {data.bestStore.region} · {currency(data.bestStore.revenue)}
          </div>
        </div>
        <div className="flex flex-col gap-1 p-4 md:p-5">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-gold-700">
            <TrendingDown size={11} strokeWidth={2.25} />
            Softest store
          </span>
          <div className="text-[12.5px] font-semibold text-slate-800">
            {data.worstStore.name}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
            <MapPin size={10} strokeWidth={2} />
            {data.worstStore.region} · {data.worstStore.delta.toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Headline */}
      <div className={clsx("p-4 text-[12px] leading-relaxed md:p-5", health.text)}>
        {data.headline}
      </div>
    </motion.article>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
        {label}
      </div>
      <div className="mt-0.5 font-serif text-lg font-semibold tabular-nums text-slate-900 md:text-xl">
        {value}
      </div>
    </div>
  );
}

function Spark({ values, positive }: { values: number[]; positive: boolean }) {
  const W = 300;
  const H = 46;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const step = W / (values.length - 1);
  const points = values.map((v, i) => ({
    x: i * step,
    y: H - ((v - min) / range) * (H - 4) - 2,
  }));
  const pathPts = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `M ${pathPts.split(" ").join(" L ")} L ${W},${H} L 0,${H} Z`;
  const linePath = `M ${pathPts.split(" ").join(" L ")}`;
  const stroke = positive ? "#047857" : "#B8860B";
  const fillId = positive ? "cat-spark-emerald" : "cat-spark-gold";
  const fillStop = positive ? "#047857" : "#B8860B";
  const [hover, setHover] = useState<number | null>(null);

  return (
    <div
      className="relative"
      onMouseLeave={() => setHover(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / rect.width) * W;
        const idx = Math.round(relX / step);
        if (idx >= 0 && idx < values.length) setHover(idx);
      }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="h-11 w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={fillStop} stopOpacity="0.28" />
            <stop offset="1" stopColor={fillStop} stopOpacity="0" />
          </linearGradient>
        </defs>
        <motion.path
          d={areaPath}
          fill={`url(#${fillId})`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.15 }}
        />
        <motion.path
          d={linePath}
          fill="none"
          stroke={stroke}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.9, ease: "easeOut" }}
        />
        {hover !== null && (
          <>
            <line x1={points[hover].x} x2={points[hover].x} y1={0} y2={H} stroke={stroke} strokeOpacity="0.25" />
            <circle cx={points[hover].x} cy={points[hover].y} r="2.5" fill={stroke} />
          </>
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-md border border-slate-900/10 bg-white px-1.5 py-0.5 text-[10px] font-semibold shadow"
          style={{ left: `${(points[hover].x / W) * 100}%`, top: -18 }}
        >
          <span className="tabular-nums text-slate-900">
            D{hover + 1} · ${(values[hover] / 1000).toFixed(1)}k
          </span>
        </div>
      )}
    </div>
  );
}

function currency(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n.toFixed(0)}`;
}
