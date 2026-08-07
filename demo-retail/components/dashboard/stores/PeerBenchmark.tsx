"use client";

import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, Trophy } from "lucide-react";
import clsx from "clsx";
import type { PeerRow } from "@/lib/storesData";

type Props = { peers: PeerRow[] };

function formatValue(v: number, unit: PeerRow["unit"]) {
  if (unit === "$") return `$${v.toFixed(2)}`;
  if (unit === "%") return `${v.toFixed(1)}%`;
  return v.toFixed(1);
}

export function PeerBenchmark({ peers }: Props) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-slate-900/5 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-6"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            <Trophy size={12} strokeWidth={2.25} />
            Benchmarks
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            This store vs district vs chain
          </h3>
        </div>
      </div>

      {/* Desktop table */}
      <div className="hidden md:block">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-900/5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              <th className="pb-2 text-left">Metric</th>
              <th className="pb-2 text-right">This store</th>
              <th className="pb-2 text-right">District avg</th>
              <th className="pb-2 text-right">Chain avg</th>
              <th className="pb-2 text-right">vs chain</th>
            </tr>
          </thead>
          <tbody>
            {peers.map((p, i) => {
              const diff = p.thisStore - p.chain;
              const beats = p.higherIsBetter ? diff >= 0 : diff <= 0;
              return (
                <tr
                  key={p.metric}
                  className={clsx(
                    "text-[13px]",
                    i > 0 && "border-t border-slate-900/5"
                  )}
                >
                  <td className="py-2.5 pr-3 font-semibold text-slate-800">{p.metric}</td>
                  <td className="py-2.5 pr-3 text-right font-serif font-semibold tabular-nums text-slate-900">
                    {formatValue(p.thisStore, p.unit)}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-600">
                    {formatValue(p.district, p.unit)}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-600">
                    {formatValue(p.chain, p.unit)}
                  </td>
                  <td className="py-2.5 text-right">
                    <DiffPill diff={diff} unit={p.unit} beats={beats} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked cards */}
      <div className="flex flex-col gap-2 md:hidden">
        {peers.map((p) => {
          const diff = p.thisStore - p.chain;
          const beats = p.higherIsBetter ? diff >= 0 : diff <= 0;
          return (
            <div
              key={p.metric}
              className="rounded-xl border border-slate-900/5 bg-slate-25 p-3"
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-slate-800">{p.metric}</span>
                <DiffPill diff={diff} unit={p.unit} beats={beats} small />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <MetricCol label="This" value={formatValue(p.thisStore, p.unit)} strong />
                <MetricCol label="District" value={formatValue(p.district, p.unit)} />
                <MetricCol label="Chain" value={formatValue(p.chain, p.unit)} />
              </div>
            </div>
          );
        })}
      </div>
    </motion.section>
  );
}

function MetricCol({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div>
      <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
        {label}
      </div>
      <div
        className={clsx(
          "mt-0.5 font-serif text-[13px] tabular-nums",
          strong ? "font-semibold text-slate-900" : "text-slate-600"
        )}
      >
        {value}
      </div>
    </div>
  );
}

function DiffPill({
  diff,
  unit,
  beats,
  small,
}: {
  diff: number;
  unit: PeerRow["unit"];
  beats: boolean;
  small?: boolean;
}) {
  const positive = diff >= 0;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-0.5 rounded-md font-bold",
        small ? "px-1.5 py-0.5 text-[10px]" : "px-1.5 py-0.5 text-[11px]",
        beats ? "bg-emerald-100 text-emerald-700" : "bg-gold-600/12 text-gold-700"
      )}
    >
      {positive ? (
        <ArrowUpRight size={small ? 10 : 11} strokeWidth={2.5} />
      ) : (
        <ArrowDownRight size={small ? 10 : 11} strokeWidth={2.5} />
      )}
      {Math.abs(diff).toFixed(unit === "$" ? 2 : 1)}
      {unit === "%" ? "pt" : unit === "$" ? "" : ""}
    </span>
  );
}
