"use client";

import { motion } from "framer-motion";
import { CornerDownLeft, MessageSquare, Sparkles, TrendingDown } from "lucide-react";

const BARS = [
  { label: "Produce", value: 70, down: false },
  { label: "Dairy", value: 82, down: false },
  { label: "Deli", value: 65, down: false },
  { label: "Frozen", value: 42, down: true },
  { label: "Bakery", value: 52, down: true },
  { label: "Beverages", value: 75, down: false },
];

export function ChatPreview() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-3 rounded-2xl border border-slate-900/8 bg-white p-4 shadow-card-lift md:p-5"
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500 md:text-[11px]">
          <MessageSquare size={12} strokeWidth={2.25} />
          Savaant · Ask
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-700 md:text-[10px]">
          <LiveDot />
          Live
        </span>
      </div>

      {/* Prompt */}
      <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-slate-25 px-3 py-2.5 md:px-4 md:py-3">
        <span className="flex items-center gap-2 font-serif text-xs italic text-slate-900 md:text-sm">
          <Sparkles size={16} strokeWidth={2} className="shrink-0 text-gold-600" />
          &ldquo;Which categories dropped basket size last week?&rdquo;
        </span>
        <button
          aria-label="Send"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft"
        >
          <CornerDownLeft size={14} strokeWidth={2.25} />
        </button>
      </div>

      {/* Answer text */}
      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, delay: 0.9 }}
        className="text-xs leading-relaxed text-slate-800 md:text-sm"
      >
        <strong className="text-emerald-700">Frozen</strong> and{" "}
        <strong className="text-emerald-700">Bakery</strong> pulled basket size down. Frozen basket
        avg fell from $18.40 to $14.90 (−19%), driven by fewer multi-buy purchases at Store 12 and
        27.
      </motion.p>

      {/* Chart */}
      <div className="rounded-xl border border-slate-900/5 bg-slate-25 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-bold text-slate-900 md:text-[11px]">
            Basket size, by category — vs prior week
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gold-700">
            <TrendingDown size={12} strokeWidth={2.25} />
            2 down
          </span>
        </div>
        <div className="grid grid-cols-6 gap-1.5 md:gap-2.5" style={{ alignItems: "end", height: 80 }}>
          {BARS.map((bar, i) => (
            <div key={bar.label} className="flex flex-col items-center gap-1.5">
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: `${bar.value}%` }}
                transition={{
                  duration: 0.7,
                  delay: 1.1 + i * 0.06,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className={
                  bar.down
                    ? "w-full rounded-t bg-gradient-to-b from-gold-600 to-gold-800"
                    : "w-full rounded-t bg-gradient-to-b from-emerald-700 to-emerald-900"
                }
                style={{ height: `${bar.value}%` }}
              />
              <span className="text-[8px] text-slate-500 md:text-[9px]">{bar.label}</span>
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}

function LiveDot() {
  return (
    <span className="relative inline-flex h-1.5 w-1.5">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
    </span>
  );
}
