"use client";

import { motion } from "framer-motion";
import { RotateCcw, Store as StoreIcon } from "lucide-react";
import clsx from "clsx";
import { CHANNELS, REGIONS } from "@/lib/salesData";
import { STORES } from "@/lib/data";

export type Filters = {
  channel: (typeof CHANNELS)[number];
  region: (typeof REGIONS)[number];
  storeId: string | null;
  category: string | null;
};

export const INITIAL_FILTERS: Filters = {
  channel: "All",
  region: "All",
  storeId: null,
  category: null,
};

type Props = {
  value: Filters;
  onChange: (f: Filters) => void;
};

export function SalesFilters({ value, onChange }: Props) {
  const anyActive =
    value.channel !== "All" || value.region !== "All" || value.storeId || value.category;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-3 rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:flex-row md:items-center md:gap-4 md:p-4"
    >
      {/* Channel — segmented */}
      <Segmented
        label="Channel"
        options={CHANNELS as unknown as readonly string[]}
        value={value.channel}
        onChange={(v) => onChange({ ...value, channel: v as Filters["channel"] })}
      />

      <Divider />

      {/* Region — segmented */}
      <Segmented
        label="Region"
        options={REGIONS as unknown as readonly string[]}
        value={value.region}
        onChange={(v) => onChange({ ...value, region: v as Filters["region"] })}
      />

      <Divider />

      {/* Store — dropdown */}
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Store
        </span>
        <div className="relative">
          <StoreIcon
            size={13}
            strokeWidth={2}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <select
            value={value.storeId ?? ""}
            onChange={(e) => onChange({ ...value, storeId: e.target.value || null })}
            className="min-h-9 appearance-none rounded-lg border border-slate-900/10 bg-slate-25 py-1.5 pl-7 pr-8 text-[12px] font-semibold text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10"
          >
            <option value="">All stores</option>
            {STORES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
      </div>

      {/* Reset */}
      {anyActive && (
        <button
          onClick={() => onChange(INITIAL_FILTERS)}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-25"
        >
          <RotateCcw size={12} strokeWidth={2} />
          Reset
        </button>
      )}
    </motion.section>
  );
}

function Segmented({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="hidden text-[10px] font-bold uppercase tracking-widest text-slate-500 md:inline">
        {label}
      </span>
      <div className="flex items-center gap-0.5 rounded-lg border border-slate-900/10 bg-slate-25 p-0.5">
        {options.map((opt) => (
          <button
            key={opt}
            onClick={() => onChange(opt)}
            className={clsx(
              "min-h-8 rounded-md px-2.5 text-[11px] font-semibold transition md:min-h-9 md:text-[12px]",
              opt === value
                ? "bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}

function Divider() {
  return <div className="hidden h-8 w-px bg-slate-900/8 md:block" />;
}

function ChevronDown() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M2 4l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
