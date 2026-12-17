"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight,
  Calendar,
  ClipboardList,
  DollarSign,
  Loader2,
  Package,
  StickyNote,
  Truck,
  X,
} from "lucide-react";
import type { SkuDetail } from "@/lib/skusData";
import type { ReceivingPo } from "@/lib/inventoryData";

type Props = {
  sku: SkuDetail | null;
  open: boolean;
  onClose: () => void;
  onSubmit: (po: ReceivingPo) => void;
};

const WINDOWS = ["06:00–08:00", "08:00–10:00", "10:00–12:00", "13:00–15:00"] as const;

export function CreatePoDrawer({ sku, open, onClose, onSubmit }: Props) {
  const suggested = sku ? Math.max(sku.reorderPoint * 2 - sku.onHand, sku.reorderPoint) : 0;
  const [quantity, setQuantity] = useState(suggested);
  const [window, setWindow] = useState<(typeof WINDOWS)[number]>("08:00–10:00");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Reset form when the sku changes
  useEffect(() => {
    if (sku) {
      setQuantity(suggested);
      setNotes("");
      setSubmitting(false);
    }
  }, [sku, suggested]);

  const unitCost = sku ? sku.avgPrice * (1 - sku.margin) : 0;
  const lineTotal = unitCost * quantity;
  const eta = useMemo(() => {
    if (!sku) return "";
    const leadDays = sku.leadTimeDays;
    const bucket = leadDays <= 0 ? "Today" : leadDays === 1 ? "Tomorrow" : dayLabel(leadDays);
    return `${bucket} · ${window}`;
  }, [sku, window]);

  const dayBucket: ReceivingPo["dayBucket"] = sku
    ? sku.leadTimeDays <= 0
      ? "today"
      : sku.leadTimeDays === 1
      ? "tomorrow"
      : "this-week"
    : "this-week";

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!sku || quantity <= 0) return;
    setSubmitting(true);
    await new Promise((r) => setTimeout(r, 500));
    const poNumber = `PO-${Math.floor(90000 + Math.random() * 9999)}`;
    const po: ReceivingPo = {
      poNumber,
      vendor: sku.vendor,
      category: sku.category,
      lines: 1,
      units: quantity,
      value: Math.round(lineTotal),
      eta,
      dayBucket,
      status: "confirmed",
      window: eta,
    };
    onSubmit(po);
    setSubmitting(false);
    onClose();
  }

  return (
    <AnimatePresence>
      {open && sku && (
        <>
          <motion.div
            key="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden
          />
          <motion.aside
            key="drawer"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col overflow-hidden bg-white shadow-2xl"
            role="dialog"
            aria-label="Create purchase order"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-900/5 p-4 md:p-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-emerald-700">
                  <ClipboardList size={12} strokeWidth={2.25} />
                  New purchase order
                </div>
                <h3 className="mt-0.5 font-serif text-xl font-semibold tracking-tight text-slate-900">
                  {sku.name}
                </h3>
                <div className="mt-0.5 flex items-center gap-x-2 text-[11px] text-slate-500">
                  <span className="font-mono">{sku.sku}</span>
                  <span>·</span>
                  <span>{sku.unit}</span>
                  <span>·</span>
                  <span>{sku.category}</span>
                </div>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 text-slate-500 hover:bg-slate-25"
              >
                <X size={16} strokeWidth={2} />
              </button>
            </div>

            {/* Body */}
            <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-y-auto">
              <div className="flex flex-col gap-4 p-4 md:p-5">
                {/* Vendor summary */}
                <div className="rounded-xl border border-slate-900/5 bg-slate-25 p-3">
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    <Truck size={11} strokeWidth={2.25} />
                    Vendor
                  </div>
                  <div className="text-[13px] font-semibold text-slate-900">{sku.vendor}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Lead time {sku.leadTimeDays} day{sku.leadTimeDays === 1 ? "" : "s"} · unit cost{" "}
                    <strong className="text-slate-800">${unitCost.toFixed(2)}</strong>
                  </div>
                </div>

                {/* Inventory context */}
                <div className="grid grid-cols-3 gap-2">
                  <MiniStat label="On hand" value={sku.onHand.toString()} tone="red" />
                  <MiniStat label="Reorder pt" value={sku.reorderPoint.toString()} />
                  <MiniStat
                    label="Days of supply"
                    value={`${sku.daysOfSupply.toFixed(1)}d`}
                    tone={sku.daysOfSupply < 7 ? "red" : "default"}
                  />
                </div>

                {/* Quantity */}
                <div>
                  <label htmlFor="qty" className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Order quantity
                  </label>
                  <div className="relative">
                    <Package
                      size={16}
                      strokeWidth={2}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      id="qty"
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) => setQuantity(Math.max(0, Number(e.target.value)))}
                      className="w-full rounded-xl border border-slate-900/10 bg-white pl-10 pr-16 py-3 text-[15px] font-semibold text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-700 focus:ring-4 focus:ring-emerald-700/10"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-500">
                      units
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">
                      Suggested{" "}
                      <button
                        type="button"
                        onClick={() => setQuantity(suggested)}
                        className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700 hover:bg-slate-200"
                      >
                        {suggested}
                      </button>
                    </span>
                    <span className="tabular-nums text-slate-600">
                      Days of supply after receipt:{" "}
                      <strong className="text-slate-900">
                        {sku.velocity > 0
                          ? ((sku.onHand + quantity) / sku.velocity).toFixed(0)
                          : "∞"}
                        d
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Delivery window */}
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Delivery window
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {WINDOWS.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setWindow(w)}
                        className={
                          w === window
                            ? "inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-700 to-emerald-900 px-3 py-2.5 text-[12px] font-bold text-white shadow-emerald-soft"
                            : "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-900/10 bg-white px-3 py-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-25"
                        }
                      >
                        <Calendar size={12} strokeWidth={2} />
                        {w}
                      </button>
                    ))}
                  </div>
                  <div className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500">
                    <Calendar size={11} strokeWidth={2} />
                    ETA <strong className="text-slate-800">{eta}</strong>
                  </div>
                </div>

                {/* Notes */}
                <div>
                  <label htmlFor="notes" className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Notes (optional)
                  </label>
                  <div className="relative">
                    <StickyNote
                      size={16}
                      strokeWidth={2}
                      className="pointer-events-none absolute left-3.5 top-3 text-slate-400"
                    />
                    <textarea
                      id="notes"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Add receiving instructions or handling notes…"
                      className="w-full resize-none rounded-xl border border-slate-900/10 bg-white pl-10 pr-3 py-2.5 text-[13px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-700 focus:ring-4 focus:ring-emerald-700/10"
                    />
                  </div>
                </div>
              </div>

              {/* Footer summary + submit */}
              <div className="mt-auto flex flex-col gap-3 border-t border-slate-900/5 bg-slate-25 p-4 md:p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      Line total
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-serif text-2xl font-semibold tabular-nums text-slate-900">
                        ${lineTotal.toFixed(0)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {quantity} × ${unitCost.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="hidden text-right md:block">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      Vendor terms
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[12px] font-semibold text-slate-800">
                      <DollarSign size={12} strokeWidth={2} />
                      Net 30
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || quantity <= 0}
                  className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-emerald-700 to-emerald-900 px-5 py-3.5 text-sm font-bold text-white shadow-emerald-glow transition hover:-translate-y-0.5 hover:shadow-[0_18px_36px_rgba(4,120,87,0.4)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
                >
                  {submitting ? (
                    <>
                      <Loader2 size={16} strokeWidth={2.5} className="animate-spin" />
                      Sending to {sku.vendor}…
                    </>
                  ) : (
                    <>
                      Send PO to {sku.vendor}
                      <ArrowRight size={16} strokeWidth={2.5} className="transition-transform group-hover:translate-x-0.5" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function MiniStat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "red";
}) {
  return (
    <div className="rounded-lg border border-slate-900/5 bg-white p-2.5">
      <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">{label}</div>
      <div
        className={
          tone === "red"
            ? "mt-0.5 font-serif text-[15px] font-semibold tabular-nums text-red-700"
            : "mt-0.5 font-serif text-[15px] font-semibold tabular-nums text-slate-900"
        }
      >
        {value}
      </div>
    </div>
  );
}

function dayLabel(daysAhead: number) {
  const today = new Date();
  const target = new Date(today);
  target.setDate(today.getDate() + daysAhead);
  return target.toLocaleDateString(undefined, { weekday: "short" });
}
