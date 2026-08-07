"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Clock, TrendingDown, TrendingUp } from "lucide-react";
import clsx from "clsx";
import type { StoreOps } from "@/lib/storesData";

type Props = { hourly: StoreOps["hourly"] };

const CURRENT_HOUR = 14; // hardcoded "now" for the demo (matches storesData updatedAt 14:22)

export function HourlyChart({ hourly }: Props) {
  const max = useMemo(
    () => Math.max(...hourly.map((h) => Math.max(h.sales, h.fourWkAvg))),
    [hourly]
  );
  const totalToday = hourly.reduce((a, h) => a + h.sales, 0);
  const totalAvg = hourly.reduce((a, h) => a + h.fourWkAvg, 0);
  const dailyDelta = totalAvg > 0 ? ((totalToday - totalAvg) / totalAvg) * 100 : 0;

  const [hover, setHover] = useState<number | null>(null);

  const peak = useMemo(
    () => [...hourly].sort((a, b) => b.sales - a.sales)[0],
    [hourly]
  );
  const underperform = useMemo(
    () =>
      [...hourly]
        .filter((h) => h.hour <= CURRENT_HOUR)
        .map((h) => ({ ...h, delta: (h.sales - h.fourWkAvg) / (h.fourWkAvg || 1) }))
        .sort((a, b) => a.delta - b.delta)[0],
    [hourly]
  );
  const dinnerWindow = hourly.filter((h) => h.hour >= 16 && h.hour <= 19);
  const dinnerPct = totalToday > 0 ? (dinnerWindow.reduce((a, h) => a + h.sales, 0) / totalToday) * 100 : 0;

  const soFarToday = hourly.filter((h) => h.hour <= CURRENT_HOUR).reduce((a, h) => a + h.sales, 0);
  const soFarAvg = hourly.filter((h) => h.hour <= CURRENT_HOUR).reduce((a, h) => a + h.fourWkAvg, 0);
  const soFarDelta = soFarAvg > 0 ? ((soFarToday - soFarAvg) / soFarAvg) * 100 : 0;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-slate-900/5 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-6"
    >
      <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Sales by hour
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Today vs 4-week average
          </h3>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-serif text-2xl font-semibold tabular-nums text-slate-900 md:text-3xl">
              {currency(soFarToday)}
            </span>
            <span className="text-[11px] text-slate-500">
              so far · {formatHour(CURRENT_HOUR)}
            </span>
            <DeltaPill delta={soFarDelta} label="vs avg pace" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 md:justify-end">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-gradient-to-b from-emerald-500 to-emerald-800" />
            Today
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-4 rounded-sm bg-slate-200" />
            After now
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded-full bg-gold-600" />
            4-wk avg
          </span>
        </div>
      </div>

      {/* Chart */}
      <div className="relative">
        {/* Bars container — items-stretch gives each column full height */}
        <div className="flex items-stretch gap-1.5 md:gap-2" style={{ height: 200 }}>
          {hourly.map((h, i) => {
            const hRatio = max > 0 ? h.sales / max : 0;
            const avgRatio = max > 0 ? h.fourWkAvg / max : 0;
            const past = h.hour <= CURRENT_HOUR;
            const isPeak = h.hour === peak?.hour;
            const isHover = hover === i;
            return (
              <div
                key={h.hour}
                className="relative flex flex-1 flex-col justify-end"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                {/* 4-week avg tick line at each column */}
                <div
                  className="absolute inset-x-0 z-10 pointer-events-none"
                  style={{ bottom: `${avgRatio * 100}%` }}
                >
                  <span className="block h-[2px] w-full bg-gold-600" />
                </div>
                {/* Bar */}
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: `${hRatio * 100}%` }}
                  transition={{ duration: 0.6, delay: 0.2 + i * 0.02, ease: [0.22, 1, 0.36, 1] }}
                  className={clsx(
                    "w-full rounded-t transition-opacity",
                    past
                      ? "bg-gradient-to-b from-emerald-500 to-emerald-800"
                      : "bg-slate-200",
                    isHover && "brightness-110",
                    isPeak && past && "ring-2 ring-gold-500 ring-offset-2 ring-offset-white"
                  )}
                />
              </div>
            );
          })}
        </div>

        {/* Current-hour vertical marker overlay */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 z-20 border-l border-dashed border-slate-900/30"
          style={{
            left: `${((CURRENT_HOUR - hourly[0].hour + 1) / hourly.length) * 100}%`,
          }}
        >
          <span className="absolute -top-4 -translate-x-1/2 rounded-md bg-slate-900 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-white">
            Now
          </span>
        </div>

        {/* Hover tooltip */}
        {hover !== null && (
          <div
            className="pointer-events-none absolute z-30 -translate-x-1/2 rounded-lg border border-slate-900/10 bg-white p-2.5 shadow-lg"
            style={{
              left: `${((hover + 0.5) / hourly.length) * 100}%`,
              top: -8,
            }}
          >
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {formatHour(hourly[hover].hour)} — {formatHour(hourly[hover].hour + 1)}
            </div>
            <div className="mt-1 flex items-center gap-3 text-[11px]">
              <div>
                <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-700" />
                <span className="font-semibold text-slate-900 tabular-nums">
                  {currency(hourly[hover].sales)}
                </span>
              </div>
              <div>
                <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-gold-600" />
                <span className="text-slate-700 tabular-nums">
                  {currency(hourly[hover].fourWkAvg)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Hour labels — every 2h to stay readable */}
      <div className="mt-2 flex gap-1.5 md:gap-2">
        {hourly.map((h) => (
          <div key={h.hour} className="flex-1 text-center">
            {h.hour % 2 === 0 && (
              <span
                className={clsx(
                  "text-[10px]",
                  h.hour === CURRENT_HOUR ? "font-bold text-slate-900" : "text-slate-500"
                )}
              >
                {formatHour(h.hour)}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* Insights row — three meaningful callouts */}
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Insight
          icon={<TrendingUp size={13} strokeWidth={2.25} />}
          tone="up"
          title={`Peak · ${formatHour(peak.hour)}`}
          body={`${currency(peak.sales)} · ${dinnerPct.toFixed(0)}% of today runs in the 4–7pm rush.`}
        />
        <Insight
          icon={<TrendingDown size={13} strokeWidth={2.25} />}
          tone={underperform.delta < -0.1 ? "down" : "flat"}
          title={`Weakest · ${formatHour(underperform.hour)}`}
          body={`${currency(underperform.sales)} · ${(underperform.delta * 100).toFixed(0)}% vs 4-wk avg at that hour.`}
        />
        <Insight
          icon={<Clock size={13} strokeWidth={2.25} />}
          tone={dailyDelta >= 0 ? "up" : "down"}
          title={`Projected close`}
          body={`${currency(totalToday)} at close · ${dailyDelta >= 0 ? "+" : ""}${dailyDelta.toFixed(1)}% vs 4-wk avg.`}
        />
      </div>
    </motion.section>
  );
}

function Insight({
  icon,
  title,
  body,
  tone,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  tone: "up" | "down" | "flat";
}) {
  const toneMap = {
    up: { bg: "bg-emerald-50", text: "text-emerald-700", ring: "border-emerald-100" },
    down: { bg: "bg-gold-500/10", text: "text-gold-700", ring: "border-gold-500/25" },
    flat: { bg: "bg-slate-50", text: "text-slate-700", ring: "border-slate-200" },
  }[tone];
  return (
    <div className={clsx("flex items-start gap-2.5 rounded-lg border p-3", toneMap.ring, toneMap.bg)}>
      <span className={clsx("mt-0.5 shrink-0", toneMap.text)}>{icon}</span>
      <div className="min-w-0">
        <div className={clsx("text-[10px] font-bold uppercase tracking-widest", toneMap.text)}>
          {title}
        </div>
        <div className="mt-0.5 text-[12px] leading-snug text-slate-700">{body}</div>
      </div>
    </div>
  );
}

function DeltaPill({ delta, label }: { delta: number; label: string }) {
  const positive = delta >= 0;
  return (
    <span
      className={
        positive
          ? "inline-flex items-center gap-1 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700"
          : "inline-flex items-center gap-1 rounded-md bg-gold-600/12 px-1.5 py-0.5 text-[10px] font-bold text-gold-700"
      }
    >
      {positive ? "+" : ""}
      {delta.toFixed(1)}% {label}
    </span>
  );
}

function formatHour(h: number) {
  const norm = ((h % 24) + 24) % 24;
  const ampm = norm >= 12 ? "p" : "a";
  const hr = norm > 12 ? norm - 12 : norm === 0 ? 12 : norm;
  return `${hr}${ampm}`;
}

function currency(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}
