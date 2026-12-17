"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Boxes,
  ClipboardList,
  Clock,
  Package,
  Tag,
  Truck,
  X,
} from "lucide-react";
import clsx from "clsx";
import type { SkuDetail as SkuDetailT } from "@/lib/skusData";
import { StatusPill } from "./StatusPill";

type Props = {
  sku: SkuDetailT | null;
  onClose?: () => void;
};

export function SkuDetail({ sku, onClose }: Props) {
  if (!sku) {
    return (
      <div className="flex h-full min-h-[400px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-900/10 bg-white p-10 text-center text-sm text-slate-500">
        <Package size={28} strokeWidth={1.5} className="mb-3 text-slate-300" />
        Select a SKU to see full detail.
      </div>
    );
  }

  const dosColor =
    sku.daysOfSupply < 7 ? "text-red-700" : sku.daysOfSupply > 60 ? "text-sky-700" : "text-emerald-700";
  const dosBar =
    sku.daysOfSupply < 7 ? "bg-red-500" : sku.daysOfSupply > 60 ? "bg-sky-500" : "bg-emerald-600";

  return (
    <motion.aside
      key={sku.sku}
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      {/* Header */}
      <div className="flex items-start gap-3 border-b border-slate-900/5 p-4 md:p-5">
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft">
          <Package size={18} strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h3 className="truncate font-serif text-lg font-semibold tracking-tight text-slate-900">
              {sku.name}
            </h3>
            <StatusPill status={sku.status} />
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
            <span className="font-mono">{sku.sku}</span>
            <span>·</span>
            <span>{sku.category}</span>
            <span>·</span>
            <span>{sku.unit}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">{sku.categoryDescription}</div>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close detail"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 text-slate-500 hover:bg-slate-25 md:hidden"
          >
            <X size={16} strokeWidth={2} />
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 md:p-5">
        {/* Vendor row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <MetaRow icon={<Truck size={13} />} label="Vendor" value={sku.vendor} />
          <MetaRow icon={<Clock size={13} />} label="Lead time" value={`${sku.leadTimeDays} days`} />
          <MetaRow icon={<Tag size={13} />} label="Avg price" value={`$${sku.avgPrice.toFixed(2)}`} />
        </div>

        {/* KPI strip */}
        <div className="grid grid-cols-3 gap-3">
          <Kpi label="Revenue (30d)" value={currency(sku.revenue)} />
          <Kpi label="Units sold" value={sku.unitsSold.toLocaleString()} />
          <Kpi label="Gross margin" value={`${(sku.margin * 100).toFixed(1)}%`} />
        </div>

        {/* 30-day trend */}
        <div className="rounded-xl border border-slate-900/5 bg-slate-25 p-3">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              30-day revenue trend
            </span>
            <span
              className={
                sku.delta >= 0
                  ? "text-[10px] font-bold text-emerald-700"
                  : "text-[10px] font-bold text-gold-700"
              }
            >
              {sku.delta >= 0 ? "+" : ""}
              {sku.delta.toFixed(1)}%
            </span>
          </div>
          <TrendPath values={sku.trend30d} positive={sku.delta >= 0} />
        </div>

        {/* Inventory */}
        <div className="rounded-xl border border-slate-900/5 bg-slate-25 p-3">
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <Boxes size={12} strokeWidth={2.25} />
            Inventory & supply
          </div>
          <div className="mb-3 grid grid-cols-3 gap-3 text-[12px]">
            <MetaCol label="On hand" value={sku.onHand.toLocaleString()} />
            <MetaCol
              label="On order"
              value={sku.onOrder > 0 ? sku.onOrder.toLocaleString() : "—"}
            />
            <MetaCol label="Reorder pt" value={sku.reorderPoint.toLocaleString()} />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-[10px]">
              <span className="text-slate-500">Days of supply</span>
              <span className={clsx("font-bold", dosColor)}>{sku.daysOfSupply.toFixed(1)} days</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={clsx("h-full rounded-full", dosBar)}
                style={{ width: `${Math.min((sku.daysOfSupply / 30) * 100, 100).toFixed(0)}%` }}
              />
            </div>
            <div className="mt-1 flex justify-between text-[9px] text-slate-400">
              <span>0d</span>
              <span>15d</span>
              <span>30d+</span>
            </div>
          </div>
        </div>

        {/* Recommended action */}
        <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-emerald-700">
            <ClipboardList size={11} strokeWidth={2.25} />
            Recommended action
          </div>
          <p className="text-[13px] leading-relaxed text-slate-800">{sku.action}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 px-3 py-1.5 text-[11px] font-bold text-white shadow-emerald-soft">
              Apply
              <ArrowRight size={12} strokeWidth={2.5} />
            </button>
            <button className="rounded-lg border border-slate-900/10 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700">
              Snooze
            </button>
          </div>
        </div>

        {/* Store distribution */}
        <div className="rounded-xl border border-slate-900/5 bg-slate-25 p-3">
          <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Store distribution (last 30d)
          </div>
          <ul className="flex flex-col gap-2">
            {sku.storeDistribution.map((s, i) => {
              const maxRev = Math.max(...sku.storeDistribution.map((x) => x.revenue));
              const width = maxRev > 0 ? (s.revenue / maxRev) * 100 : 0;
              return (
                <li key={s.storeId} className="grid grid-cols-[130px_1fr_74px] items-center gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-semibold text-slate-800">
                      {s.storeName}
                    </div>
                    <div className="text-[10px] text-slate-500">{s.region}</div>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={clsx(
                        "h-full rounded-full",
                        i === 0 ? "bg-emerald-700" : "bg-emerald-500/70"
                      )}
                      style={{ width: `${width.toFixed(0)}%` }}
                    />
                  </div>
                  <div className="text-right">
                    <div className="font-serif text-[12px] font-semibold tabular-nums text-slate-900">
                      {currency(s.revenue)}
                    </div>
                    <div className="text-[9px] text-slate-500">{s.unitsSold.toLocaleString()} u</div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </motion.aside>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-900/5 bg-slate-25 p-3">
      <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">{label}</div>
      <div className="mt-0.5 font-serif text-lg font-semibold tabular-nums text-slate-900">
        {value}
      </div>
    </div>
  );
}

function MetaRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
        <span className="text-slate-400">{icon}</span>
        {label}
      </div>
      <div className="mt-0.5 truncate text-[12px] font-semibold text-slate-800">{value}</div>
    </div>
  );
}

function MetaCol({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">{label}</div>
      <div className="mt-0.5 font-serif text-[15px] font-semibold tabular-nums text-slate-900">
        {value}
      </div>
    </div>
  );
}

function TrendPath({ values, positive }: { values: number[]; positive: boolean }) {
  const W = 400;
  const H = 60;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const step = W / (values.length - 1);
  const points = values.map((v, i) => ({
    x: i * step,
    y: H - ((v - min) / range) * (H - 6) - 3,
  }));
  const pathPts = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `M ${pathPts.split(" ").join(" L ")} L ${W},${H} L 0,${H} Z`;
  const linePath = `M ${pathPts.split(" ").join(" L ")}`;
  const stroke = positive ? "#047857" : "#B8860B";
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
      <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="sku-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={stroke} stopOpacity="0.28" />
            <stop offset="1" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        <motion.path
          d={areaPath}
          fill="url(#sku-fill)"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5 }}
        />
        <motion.path
          d={linePath}
          fill="none"
          stroke={stroke}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.9, ease: "easeOut" }}
        />
        {hover !== null && (
          <>
            <line x1={points[hover].x} x2={points[hover].x} y1={0} y2={H} stroke={stroke} strokeOpacity="0.25" />
            <circle cx={points[hover].x} cy={points[hover].y} r="3" fill={stroke} />
          </>
        )}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-md border border-slate-900/10 bg-white px-2 py-1 shadow-md"
          style={{ left: `${(points[hover].x / W) * 100}%`, top: -22 }}
        >
          <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
            Day {hover + 1}
          </div>
          <div className="font-serif text-[11px] font-semibold tabular-nums text-slate-900">
            ${values[hover].toLocaleString()}
          </div>
        </div>
      )}
    </div>
  );
}

function currency(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}
