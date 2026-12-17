"use client";

import { Search, X } from "lucide-react";
import clsx from "clsx";
import { SKU_CATEGORIES } from "@/lib/skusData";

export type StatusFilter = "All" | "Reorder" | "Low" | "Overstock" | "Slow" | "Healthy";

const STATUS_OPTIONS: StatusFilter[] = ["All", "Reorder", "Low", "Overstock", "Slow", "Healthy"];

export type SkuFilterValue = {
  query: string;
  category: string | "All";
  status: StatusFilter;
};

export const INITIAL_SKU_FILTERS: SkuFilterValue = {
  query: "",
  category: "All",
  status: "All",
};

type Props = {
  value: SkuFilterValue;
  onChange: (v: SkuFilterValue) => void;
  matchCount: number;
  totalCount: number;
};

export function SkuFilters({ value, onChange, matchCount, totalCount }: Props) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-4">
      {/* Search */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-4">
        <label className="relative flex h-11 flex-1 items-center rounded-xl border border-slate-900/10 bg-slate-25 px-3">
          <Search size={15} strokeWidth={2} className="text-slate-400" />
          <input
            value={value.query}
            onChange={(e) => onChange({ ...value, query: e.target.value })}
            placeholder="Search SKU code or product name…"
            className="ml-2 h-full flex-1 bg-transparent text-[13px] text-slate-900 outline-none placeholder:text-slate-400"
          />
          {value.query && (
            <button
              aria-label="Clear"
              onClick={() => onChange({ ...value, query: "" })}
              className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
            >
              <X size={14} strokeWidth={2} />
            </button>
          )}
        </label>

        <div className="shrink-0 text-[11px] font-semibold text-slate-500">
          {matchCount} of {totalCount} SKUs
        </div>
      </div>

      {/* Category chips */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Category
        </span>
        <Chip
          label="All"
          active={value.category === "All"}
          onClick={() => onChange({ ...value, category: "All" })}
        />
        {SKU_CATEGORIES.map((cat) => (
          <Chip
            key={cat}
            label={cat}
            active={value.category === cat}
            onClick={() => onChange({ ...value, category: cat })}
          />
        ))}
      </div>

      {/* Status chips */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Status
        </span>
        {STATUS_OPTIONS.map((s) => (
          <Chip
            key={s}
            label={s}
            active={value.status === s}
            onClick={() => onChange({ ...value, status: s })}
            tone={s === "Reorder" || s === "Low" ? "warn" : s === "Slow" ? "gold" : "default"}
          />
        ))}
      </div>
    </section>
  );
}

function Chip({
  label,
  active,
  onClick,
  tone = "default",
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  tone?: "default" | "warn" | "gold";
}) {
  const activeClass =
    tone === "warn"
      ? "bg-red-600 text-white shadow-[0_6px_16px_rgba(220,38,38,0.28)]"
      : tone === "gold"
      ? "bg-gold-600 text-white shadow-[0_6px_16px_rgba(184,134,11,0.28)]"
      : "bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft";
  return (
    <button
      onClick={onClick}
      className={clsx(
        "inline-flex min-h-8 items-center rounded-full border px-3 text-[11px] font-semibold transition",
        active
          ? `${activeClass} border-transparent`
          : "border-slate-900/10 bg-white text-slate-600 hover:bg-slate-25 hover:text-slate-900"
      )}
    >
      {label}
    </button>
  );
}
