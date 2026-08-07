"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CornerDownLeft,
  Eraser,
  Expand,
  Maximize2,
  Minimize2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import clsx from "clsx";
import {
  FALLBACK_RESPONSE,
  matchResponse,
  RESPONSES,
  type ChartData,
  type ChatResponse,
} from "@/lib/chatResponses";

type Turn = {
  id: string;
  question: string;
  response: ChatResponse;
};

const INITIAL_TURN: Turn = {
  id: "initial",
  question: RESPONSES[0].question,
  response: RESPONSES[0],
};

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([INITIAL_TURN]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll on new turn
  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns, open]);

  function ask(question: string) {
    const q = question.trim();
    if (!q) return;
    const response = matchResponse(q);
    setTurns((prev) => [
      ...prev,
      { id: `t-${Date.now()}`, question: q, response },
    ]);
    setInput("");
  }

  function clearChat() {
    setTurns([]);
    setInput("");
  }

  const suggestions = useMemo(
    () =>
      RESPONSES.map((r) => r.question).filter(
        (q) => !turns.some((t) => t.question === q)
      ),
    [turns]
  );

  return (
    <>
      {/* Floating trigger */}
      <AnimatePresence>
        {!open && (
          <motion.button
            key="fab"
            initial={{ opacity: 0, scale: 0.7, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => setOpen(true)}
            aria-label="Open Ask Savaant"
            className="fixed bottom-20 right-4 z-40 inline-flex h-14 items-center gap-2 rounded-full bg-gradient-to-br from-emerald-700 to-emerald-900 px-5 py-3 text-sm font-bold text-white shadow-emerald-glow md:bottom-6 md:right-6"
          >
            <Sparkles size={18} strokeWidth={2.25} className="text-gold-400" />
            <span>Ask Savaant</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Panel */}
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              key="scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm"
              onClick={() => setOpen(false)}
              aria-hidden
            />

            <motion.aside
              key="panel"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed z-50"
              style={{ inset: "auto 0 0 0" }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-label="Savaant Ask"
            >
              <motion.div
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                className={clsx(
                  "ml-auto flex h-[88vh] w-full flex-col overflow-hidden bg-white text-slate-900 shadow-[0_-30px_60px_-20px_rgba(0,0,0,0.35)]",
                  "rounded-t-3xl md:h-[calc(100vh-24px)] md:rounded-l-3xl md:rounded-r-none",
                  expanded ? "md:max-w-3xl" : "md:max-w-md"
                )}
              >
                {/* Header */}
                <div className="flex shrink-0 items-center gap-3 border-b border-slate-900/5 bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900 px-4 py-3 text-white md:px-5">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10">
                    <Sparkles size={16} strokeWidth={2.25} className="text-gold-400" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-gold-400">
                      Savaant · Ask
                    </div>
                    <div className="flex items-center gap-2">
                      <h3 className="truncate font-serif text-base font-semibold tracking-tight md:text-lg">
                        Talk to your data
                      </h3>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold text-emerald-100">
                        <span className="relative inline-flex h-1.5 w-1.5">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        </span>
                        Live
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <IconButton
                      aria-label="Clear chat"
                      onClick={clearChat}
                      disabled={turns.length === 0}
                    >
                      <Eraser size={15} strokeWidth={2} />
                    </IconButton>
                    <IconButton
                      aria-label={expanded ? "Collapse" : "Expand"}
                      onClick={() => setExpanded((v) => !v)}
                      className="hidden md:inline-flex"
                    >
                      {expanded ? (
                        <Minimize2 size={15} strokeWidth={2} />
                      ) : (
                        <Maximize2 size={15} strokeWidth={2} />
                      )}
                    </IconButton>
                    <IconButton aria-label="Close" onClick={() => setOpen(false)}>
                      <X size={16} strokeWidth={2} />
                    </IconButton>
                  </div>
                </div>

                {/* Body — chat history */}
                <div
                  ref={scrollRef}
                  className="flex flex-1 flex-col gap-4 overflow-y-auto bg-slate-25 p-4 md:p-5"
                >
                  {turns.length === 0 && <EmptyState onPick={ask} />}

                  <AnimatePresence initial={false}>
                    {turns.map((t) => (
                      <TurnBlock key={t.id} turn={t} onDrill={ask} />
                    ))}
                  </AnimatePresence>
                </div>

                {/* Suggestions above input */}
                {suggestions.length > 0 && (
                  <div className="shrink-0 border-t border-slate-900/5 bg-white px-4 pt-3 md:px-5">
                    <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      Try
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {suggestions.slice(0, expanded ? 4 : 3).map((q) => (
                        <button
                          key={q}
                          onClick={() => ask(q)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-slate-900/10 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-emerald-700/40 hover:bg-emerald-50 hover:text-emerald-800"
                        >
                          <Sparkles size={10} strokeWidth={2} className="text-gold-600" />
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Input */}
                <div className="shrink-0 border-t border-slate-900/5 bg-white p-4 md:p-5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      ask(input);
                    }}
                    className="flex items-center gap-2 rounded-xl border border-slate-900/10 bg-slate-25 p-1.5 pl-4 focus-within:border-emerald-700 focus-within:ring-4 focus-within:ring-emerald-700/10"
                  >
                    <Sparkles size={16} strokeWidth={2} className="shrink-0 text-gold-600" />
                    <input
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder="Ask about baskets, SKUs, stores, margins…"
                      className="flex-1 bg-transparent py-2 font-serif text-[15px] italic text-slate-900 outline-none placeholder:text-slate-400"
                    />
                    <button
                      type="submit"
                      aria-label="Send"
                      disabled={!input.trim()}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                    >
                      <CornerDownLeft size={15} strokeWidth={2.5} />
                    </button>
                  </form>
                </div>
              </motion.div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

function IconButton({
  children,
  onClick,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  "aria-label": string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className={clsx(
        "inline-flex h-9 w-9 items-center justify-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-white/70",
        className
      )}
    >
      {children}
    </button>
  );
}

function EmptyState({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
      <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-glow">
        <Sparkles size={22} strokeWidth={2.25} className="text-gold-400" />
      </div>
      <h4 className="mt-4 font-serif text-lg font-semibold text-slate-900">Ask anything.</h4>
      <p className="mt-1 max-w-xs text-[13px] text-slate-500">
        Plain English. Real answers. Try one of these to start.
      </p>
      <div className="mt-4 flex flex-col gap-2">
        {RESPONSES.map((r) => (
          <button
            key={r.id}
            onClick={() => onPick(r.question)}
            className="rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-left text-[12px] text-slate-700 transition hover:border-emerald-700/30 hover:bg-emerald-50"
          >
            {r.question}
          </button>
        ))}
      </div>
    </div>
  );
}

function TurnBlock({ turn, onDrill }: { turn: Turn; onDrill: (q: string) => void }) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-3"
    >
      {/* User bubble — right aligned */}
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-gradient-to-br from-emerald-700 to-emerald-900 px-3.5 py-2.5 text-[13px] font-medium text-white shadow-emerald-soft">
          {turn.question}
        </div>
      </div>

      {/* Assistant card — left */}
      <div className="flex items-start gap-2.5">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 text-white">
          <Sparkles size={13} strokeWidth={2.25} className="text-gold-400" />
        </span>
        <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-slate-900/5 bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:p-4">
          <AnswerText text={turn.response.answer} />
          {turn.response.chart && <ChartRenderer chart={turn.response.chart} />}
          {turn.response.drill.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {turn.response.drill.map((d) => (
                <button
                  key={d}
                  onClick={() => onDrill(d)}
                  className="rounded-full border border-slate-900/10 bg-slate-25 px-2.5 py-1 text-[10px] font-semibold text-slate-700 transition hover:border-emerald-700/30 hover:bg-emerald-50 hover:text-emerald-800"
                >
                  {d}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function AnswerText({ text }: { text: string }) {
  // Render **bold** inside the text
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <p className="text-[13px] leading-relaxed text-slate-800">
      {parts.map((p, i) => {
        if (p.startsWith("**") && p.endsWith("**")) {
          return (
            <strong key={i} className="font-semibold text-emerald-800">
              {p.slice(2, -2)}
            </strong>
          );
        }
        return <span key={i}>{p}</span>;
      })}
    </p>
  );
}

function ChartRenderer({ chart }: { chart: ChartData }) {
  return (
    <div className="mt-3 rounded-xl border border-slate-900/5 bg-slate-25 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          {chart.title}
        </span>
        {chart.type === "bars" && (
          <ChartLegendPill negatives={chart.bars.filter((b) => b.highlight === "negative").length} />
        )}
      </div>
      {chart.type === "bars" ? <BarsChart chart={chart} /> : <GroupedBarsChart chart={chart} />}
    </div>
  );
}

function ChartLegendPill({ negatives }: { negatives: number }) {
  if (negatives === 0) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gold-700">
      <TrendingDown size={11} strokeWidth={2.5} />
      {negatives} down
    </span>
  );
}

function formatValue(v: number, unit: string) {
  if (unit === "$") return `$${v.toFixed(2)}`;
  if (unit === "%") return `${v}%`;
  return `${v}${unit}`;
}

function BarsChart({ chart }: { chart: Extract<ChartData, { type: "bars" }> }) {
  const max = Math.max(...chart.bars.map((b) => b.value), 1);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="relative">
      <div
        className={clsx("grid items-end gap-1.5 md:gap-2")}
        style={{
          gridTemplateColumns: `repeat(${chart.bars.length}, minmax(0, 1fr))`,
          height: 96,
        }}
      >
        {chart.bars.map((b, i) => {
          const pct = (b.value / max) * 100;
          const isNeg = b.highlight === "negative";
          const isPos = b.highlight === "positive";
          const isHover = hover === i;
          return (
            <div
              key={b.label}
              className="relative flex h-full flex-col justify-end"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: `${pct}%` }}
                transition={{ duration: 0.55, delay: 0.15 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                className={clsx(
                  "w-full rounded-t transition-[filter]",
                  isNeg
                    ? "bg-gradient-to-b from-gold-500 to-gold-700"
                    : isPos
                    ? "bg-gradient-to-b from-emerald-500 to-emerald-800"
                    : "bg-gradient-to-b from-emerald-600 to-emerald-800/80",
                  isHover && "brightness-125"
                )}
              />
            </div>
          );
        })}
      </div>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 shadow-lg"
          style={{ left: `${((hover + 0.5) / chart.bars.length) * 100}%`, top: -6 }}
        >
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            {chart.bars[hover].label}
          </div>
          <div className="mt-0.5 font-serif text-[13px] font-semibold tabular-nums text-slate-900">
            {formatValue(chart.bars[hover].value, chart.unit)}
          </div>
        </div>
      )}
      <div className="mt-1.5 grid gap-1.5 md:gap-2" style={{ gridTemplateColumns: `repeat(${chart.bars.length}, minmax(0, 1fr))` }}>
        {chart.bars.map((b) => (
          <div key={b.label} className="text-center">
            <div className="truncate text-[9px] font-semibold text-slate-800">{b.label}</div>
            <div className="text-[9px] tabular-nums text-slate-500">
              {formatValue(b.value, chart.unit)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function GroupedBarsChart({
  chart,
}: {
  chart: Extract<ChartData, { type: "grouped-bars" }>;
}) {
  const max = Math.max(
    ...chart.groups.flatMap((g) => [g.primary, g.secondary]),
    1
  );
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="relative">
      <div className="mb-2 flex flex-wrap gap-3 text-[10px] font-semibold text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-b from-emerald-600 to-emerald-800" />
          {chart.primaryLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-b from-gold-500 to-gold-700" />
          {chart.secondaryLabel}
        </span>
      </div>
      <div
        className="grid items-end gap-3 md:gap-4"
        style={{
          gridTemplateColumns: `repeat(${chart.groups.length}, minmax(0, 1fr))`,
          height: 96,
        }}
      >
        {chart.groups.map((g, i) => {
          const isHover = hover === i;
          return (
            <div
              key={g.label}
              className="flex h-full items-end gap-1"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: `${(g.primary / max) * 100}%` }}
                transition={{ duration: 0.55, delay: 0.15 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                className={clsx(
                  "flex-1 rounded-t bg-gradient-to-b from-emerald-600 to-emerald-800",
                  isHover && "brightness-125"
                )}
              />
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: `${(g.secondary / max) * 100}%` }}
                transition={{ duration: 0.55, delay: 0.2 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                className={clsx(
                  "flex-1 rounded-t bg-gradient-to-b from-gold-500 to-gold-700",
                  isHover && "brightness-125"
                )}
              />
            </div>
          );
        })}
      </div>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 shadow-lg"
          style={{ left: `${((hover + 0.5) / chart.groups.length) * 100}%`, top: 22 }}
        >
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            {chart.groups[hover].label}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-emerald-700" />
              <span className="font-semibold tabular-nums text-slate-900">
                {formatValue(chart.groups[hover].primary, chart.unit)}
              </span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-gold-600" />
              <span className="font-semibold tabular-nums text-slate-900">
                {formatValue(chart.groups[hover].secondary, chart.unit)}
              </span>
            </span>
          </div>
        </div>
      )}
      <div
        className="mt-1.5 grid gap-3 md:gap-4"
        style={{ gridTemplateColumns: `repeat(${chart.groups.length}, minmax(0, 1fr))` }}
      >
        {chart.groups.map((g) => (
          <div key={g.label} className="text-center">
            <div className="truncate text-[9px] font-semibold text-slate-800">{g.label}</div>
            <div className="text-[9px] tabular-nums text-slate-500">
              {g.primary}
              {chart.unit} · {g.secondary}
              {chart.unit}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
