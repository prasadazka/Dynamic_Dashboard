"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { TrendingUp } from "lucide-react";
import type { Filters } from "./SalesFilters";
import { computeTrend } from "@/lib/salesData";

const W = 800;
const H = 240;
const PAD_L = 44;
const PAD_R = 16;
const PAD_T = 20;
const PAD_B = 28;

function buildPath(values: number[]) {
  const max = Math.max(...values, 1);
  const min = Math.min(...values);
  const range = max - min || 1;
  const iw = W - PAD_L - PAD_R;
  const ih = H - PAD_T - PAD_B;
  const step = iw / (values.length - 1);
  const pts = values.map((v, i) => ({
    x: PAD_L + i * step,
    y: PAD_T + ih - ((v - min) / range) * ih,
  }));
  const line = pts.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    const prev = pts[i - 1];
    const cpx = (prev.x + p.x) / 2;
    return `${acc} C ${cpx.toFixed(1)},${prev.y.toFixed(1)} ${cpx.toFixed(1)},${p.y.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }, "");
  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)},${H - PAD_B} L ${pts[0].x.toFixed(1)},${H - PAD_B} Z`;
  return { line, area, pts, max, min };
}

export function SalesTrend({ filters }: { filters: Filters }) {
  const values = useMemo(
    () => computeTrend(filters.category, filters.channel, filters.region, filters.storeId),
    [filters]
  );
  const total = useMemo(() => values.reduce((a, b) => a + b, 0) * 1000, [values]);
  const { line, area, pts, max } = useMemo(() => buildPath(values), [values]);
  const [hover, setHover] = useState<number | null>(null);

  const label = [
    filters.category ?? "All categories",
    filters.channel === "All" ? null : filters.channel,
    filters.region === "All" ? null : `${filters.region} region`,
    filters.storeId ? `Store ${filters.storeId}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-slate-900/5 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-6"
    >
      <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            {label}
          </div>
          <div className="mt-1 flex items-baseline gap-2 md:gap-3">
            <div className="font-serif text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">
              {formatCurrencyM(total)}
            </div>
            <div className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">
              <TrendingUp size={11} strokeWidth={2.5} />
              vs prior 30d
            </div>
          </div>
        </div>
      </div>

      <div
        className="relative"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * W;
          const iw = W - PAD_L - PAD_R;
          const step = iw / (values.length - 1);
          const idx = Math.round((relX - PAD_L) / step);
          if (idx >= 0 && idx < values.length) setHover(idx);
        }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full md:h-64">
          <defs>
            <linearGradient id="st-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#047857" stopOpacity="0.32" />
              <stop offset="1" stopColor="#047857" stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* Grid */}
          {[0, 1, 2, 3, 4].map((i) => {
            const y = PAD_T + ((H - PAD_T - PAD_B) / 4) * i;
            const v = Math.round(max - (max / 4) * i);
            return (
              <g key={i}>
                <line
                  x1={PAD_L}
                  x2={W - PAD_R}
                  y1={y}
                  y2={y}
                  stroke="#E5EBE7"
                  strokeDasharray="2 4"
                />
                <text
                  x={PAD_L - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400"
                  style={{ fontSize: 10 }}
                >
                  ${v}k
                </text>
              </g>
            );
          })}
          <motion.path
            key={`fill-${label}`}
            d={area}
            fill="url(#st-fill)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6 }}
          />
          <motion.path
            key={`line-${label}`}
            d={line}
            fill="none"
            stroke="#047857"
            strokeWidth="2.25"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1, ease: "easeOut" }}
          />
          {hover !== null && (
            <>
              <line
                x1={pts[hover].x}
                x2={pts[hover].x}
                y1={PAD_T}
                y2={H - PAD_B}
                stroke="#0F1A15"
                strokeOpacity="0.15"
                strokeDasharray="3 3"
              />
              <circle cx={pts[hover].x} cy={pts[hover].y} r="4" fill="#047857" />
              <circle
                cx={pts[hover].x}
                cy={pts[hover].y}
                r="7"
                fill="#047857"
                opacity="0.2"
              />
            </>
          )}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute z-10 rounded-lg border border-slate-900/10 bg-white px-3 py-2 shadow-lg"
            style={{ left: `calc(${(pts[hover].x / W) * 100}% - 40px)`, top: 8 }}
          >
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Day {hover + 1}
            </div>
            <div className="mt-0.5 font-serif text-[13px] font-semibold text-slate-900">
              ${values[hover]}k
            </div>
          </div>
        )}
      </div>
    </motion.section>
  );
}

function formatCurrencyM(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n.toFixed(0)}`;
}
