"use client";

import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { TrendingUp } from "lucide-react";
import { REVENUE_TREND } from "@/lib/data";

const W = 800;
const H = 260;
const PAD_L = 40;
const PAD_R = 16;
const PAD_T = 20;
const PAD_B = 28;

function buildPath(values: number[]) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const iw = W - PAD_L - PAD_R;
  const ih = H - PAD_T - PAD_B;
  const step = iw / (values.length - 1);

  const pts = values.map((v, i) => {
    const x = PAD_L + i * step;
    const y = PAD_T + ih - ((v - min) / range) * ih;
    return { x, y };
  });

  // Smooth path via catmull-rom-ish curve
  const line = pts.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    const prev = pts[i - 1];
    const cpx = (prev.x + p.x) / 2;
    return `${acc} C ${cpx.toFixed(1)},${prev.y.toFixed(1)} ${cpx.toFixed(1)},${p.y.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }, "");

  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)},${H - PAD_B} L ${pts[0].x.toFixed(1)},${H - PAD_B} Z`;
  return { line, area, pts, max, min };
}

export function RevenueChart() {
  const online = useMemo(() => buildPath([...REVENUE_TREND.online]), []);
  const store = useMemo(() => buildPath([...REVENUE_TREND.store]), []);
  const [hover, setHover] = useState<number | null>(null);

  const allMax = Math.max(...REVENUE_TREND.online, ...REVENUE_TREND.store);
  const gridSteps = 4;

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-slate-900/5 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-6"
    >
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Revenue trend
          </div>
          <div className="mt-0.5 flex items-baseline gap-3">
            <div className="font-serif text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">
              $2.42M
            </div>
            <div className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">
              <TrendingUp size={12} strokeWidth={2.5} />
              12.4% vs prior 30d
            </div>
          </div>
        </div>
        <div className="flex gap-4 text-[12px] font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-700" />
            Online
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-gold-600" />
            In-store
          </span>
        </div>
      </div>

      <div
        className="relative"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * W;
          const iw = W - PAD_L - PAD_R;
          const step = iw / (REVENUE_TREND.days.length - 1);
          const idx = Math.round((relX - PAD_L) / step);
          if (idx >= 0 && idx < REVENUE_TREND.days.length) setHover(idx);
        }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full md:h-72">
          <defs>
            <linearGradient id="rev-online" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#047857" stopOpacity="0.28" />
              <stop offset="1" stopColor="#047857" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="rev-store" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#B8860B" stopOpacity="0.18" />
              <stop offset="1" stopColor="#B8860B" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Grid lines */}
          {Array.from({ length: gridSteps + 1 }).map((_, i) => {
            const y = PAD_T + ((H - PAD_T - PAD_B) / gridSteps) * i;
            const v = Math.round(allMax - (allMax / gridSteps) * i);
            return (
              <g key={i}>
                <line x1={PAD_L} x2={W - PAD_R} y1={y} y2={y} stroke="#E5EBE7" strokeDasharray="2 4" />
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

          {/* Day ticks (every 5) */}
          {REVENUE_TREND.days.map((d, i) => {
            if (i % 5 !== 0 && i !== REVENUE_TREND.days.length - 1) return null;
            const iw = W - PAD_L - PAD_R;
            const step = iw / (REVENUE_TREND.days.length - 1);
            const x = PAD_L + i * step;
            return (
              <text
                key={d}
                x={x}
                y={H - 8}
                textAnchor="middle"
                className="fill-slate-400"
                style={{ fontSize: 10 }}
              >
                D{d}
              </text>
            );
          })}

          {/* Areas */}
          <motion.path
            d={store.area}
            fill="url(#rev-store)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1, delay: 0.6 }}
          />
          <motion.path
            d={online.area}
            fill="url(#rev-online)"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1, delay: 0.8 }}
          />

          {/* Lines */}
          <motion.path
            d={store.line}
            fill="none"
            stroke="#B8860B"
            strokeWidth="2"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.2, delay: 0.5, ease: "easeOut" }}
          />
          <motion.path
            d={online.line}
            fill="none"
            stroke="#047857"
            strokeWidth="2.25"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.2, delay: 0.7, ease: "easeOut" }}
          />

          {/* Hover crosshair */}
          {hover !== null && (
            <>
              <line
                x1={online.pts[hover].x}
                x2={online.pts[hover].x}
                y1={PAD_T}
                y2={H - PAD_B}
                stroke="#0F1A15"
                strokeOpacity="0.15"
                strokeDasharray="3 3"
              />
              <circle cx={online.pts[hover].x} cy={online.pts[hover].y} r="4" fill="#047857" />
              <circle cx={online.pts[hover].x} cy={online.pts[hover].y} r="7" fill="#047857" opacity="0.2" />
              <circle cx={store.pts[hover].x} cy={store.pts[hover].y} r="4" fill="#B8860B" />
            </>
          )}
        </svg>

        {/* Hover tooltip */}
        {hover !== null && (
          <div
            className="pointer-events-none absolute z-10 rounded-lg border border-slate-900/10 bg-white px-3 py-2 shadow-lg"
            style={{
              left: `calc(${(online.pts[hover].x / W) * 100}% - 60px)`,
              top: 8,
            }}
          >
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Day {REVENUE_TREND.days[hover]}
            </div>
            <div className="mt-1 flex items-center gap-3 text-[11px]">
              <div>
                <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-700" />
                <span className="font-semibold text-slate-900">${REVENUE_TREND.online[hover]}k</span>
              </div>
              <div>
                <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-gold-600" />
                <span className="font-semibold text-slate-900">${REVENUE_TREND.store[hover]}k</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </motion.section>
  );
}
