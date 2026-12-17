"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Package,
  ShoppingBasket,
  Store as StoreIcon,
} from "lucide-react";
import clsx from "clsx";
import { SALES_DATA, type CategoryRow, type StoreRow } from "@/lib/salesData";
import type { Filters } from "./SalesFilters";

function currency(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}

function filterRows(filters: Filters): CategoryRow[] {
  const chanMult = (s: StoreRow) =>
    filters.channel === "Online"
      ? s.channelSplit.online
      : filters.channel === "In-store"
      ? s.channelSplit.store
      : 1;

  return SALES_DATA.filter((c) => (filters.category ? c.name === filters.category : true)).map(
    (c) => {
      const stores = c.stores
        .filter((s) => {
          if (filters.region !== "All" && s.region !== filters.region) return false;
          if (filters.storeId && s.id !== filters.storeId) return false;
          return true;
        })
        .map((s) => {
          const mult = chanMult(s);
          return {
            ...s,
            revenue: Math.round(s.revenue * mult),
            orders: Math.round(s.orders * mult),
            skus: s.skus.map((k) => ({
              ...k,
              revenue: Math.round(k.revenue * mult),
              units: Math.round(k.units * mult),
            })),
          };
        });
      const revenue = stores.reduce((acc, s) => acc + s.revenue, 0);
      return { ...c, stores, revenue };
    }
  );
}

type Props = {
  filters: Filters;
};

export function DrillTable({ filters }: Props) {
  const rows = useMemo(() => filterRows(filters), [filters]);
  const [openCat, setOpenCat] = useState<string | null>(rows[0]?.name ?? null);
  const [openStore, setOpenStore] = useState<string | null>(null);

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
      className="overflow-hidden rounded-2xl border border-slate-900/5 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex items-start justify-between gap-4 p-4 md:p-6">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Drill-down
          </div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold tracking-tight text-slate-900">
            Category → Store → SKU
          </h3>
        </div>
        <div className="hidden text-[11px] text-slate-500 md:block">
          Click any row to expand
        </div>
      </div>

      {/* Header row (desktop) */}
      <div className="hidden grid-cols-[minmax(0,2fr)_1fr_1fr_120px] gap-4 border-t border-slate-900/5 bg-slate-25 px-6 py-2.5 text-[10px] font-bold uppercase tracking-widest text-slate-500 md:grid">
        <div>Category</div>
        <div className="text-right">Revenue</div>
        <div className="text-right">Orders</div>
        <div className="text-right">Δ</div>
      </div>

      <div className="flex flex-col">
        {rows.map((cat) => {
          const isOpen = openCat === cat.name;
          return (
            <div key={cat.name} className="border-t border-slate-900/5">
              {/* Category row */}
              <button
                onClick={() => {
                  setOpenCat(isOpen ? null : cat.name);
                  setOpenStore(null);
                }}
                className={clsx(
                  "grid w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-25 md:grid-cols-[minmax(0,2fr)_1fr_1fr_120px] md:gap-4 md:px-6 md:py-3.5",
                  isOpen && "bg-slate-25"
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <motion.span
                    animate={{ rotate: isOpen ? 90 : 0 }}
                    transition={{ duration: 0.2 }}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500"
                  >
                    <ChevronRight size={14} strokeWidth={2.25} />
                  </motion.span>
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                    <ShoppingBasket size={14} strokeWidth={2} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="truncate text-[13px] font-semibold text-slate-900 md:text-[14px]">
                        {cat.name}
                      </span>
                      <span className="hidden truncate text-[11px] font-normal text-slate-500 md:inline">
                        · {cat.description}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 md:hidden">
                      {cat.description}
                    </div>
                    <div className="text-[10px] text-slate-500 md:hidden">
                      {currency(cat.revenue)} · {cat.orders.toLocaleString()} orders
                    </div>
                  </div>
                </div>
                <div className="hidden text-right font-serif text-[14px] font-semibold text-slate-900 tabular-nums md:block">
                  {currency(cat.revenue)}
                </div>
                <div className="hidden text-right text-[13px] font-semibold text-slate-700 tabular-nums md:block">
                  {cat.orders.toLocaleString()}
                </div>
                <div className="flex justify-end">
                  <DeltaPill delta={cat.delta} />
                </div>
              </button>

              {/* Store rows */}
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    key="stores"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden bg-slate-25/60"
                  >
                    {cat.stores.length === 0 ? (
                      <div className="px-6 py-4 text-[13px] italic text-slate-500">
                        No stores match the current filters.
                      </div>
                    ) : (
                      cat.stores.map((store) => {
                        const storeKey = `${cat.name}:${store.id}`;
                        const storeOpen = openStore === storeKey;
                        return (
                          <div key={store.id} className="border-t border-slate-900/5">
                            <button
                              onClick={() =>
                                setOpenStore(storeOpen ? null : storeKey)
                              }
                              className={clsx(
                                "grid w-full items-center gap-3 py-2.5 pl-10 pr-4 text-left transition hover:bg-white md:grid-cols-[minmax(0,2fr)_1fr_1fr_120px] md:gap-4 md:pl-16 md:pr-6",
                                storeOpen && "bg-white"
                              )}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <motion.span
                                  animate={{ rotate: storeOpen ? 90 : 0 }}
                                  transition={{ duration: 0.2 }}
                                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center text-slate-400"
                                >
                                  <ChevronRight size={12} strokeWidth={2.5} />
                                </motion.span>
                                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white text-slate-600">
                                  <StoreIcon size={13} strokeWidth={2} />
                                </span>
                                <div className="min-w-0">
                                  <div className="truncate text-[12.5px] font-semibold text-slate-800">
                                    {store.name}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {store.region} region · {store.skus.length} SKUs
                                  </div>
                                </div>
                              </div>
                              <div className="hidden text-right font-serif text-[13px] font-semibold text-slate-900 tabular-nums md:block">
                                {currency(store.revenue)}
                              </div>
                              <div className="hidden text-right text-[12.5px] text-slate-700 tabular-nums md:block">
                                {store.orders.toLocaleString()}
                              </div>
                              <div className="flex justify-end">
                                <DeltaPill delta={store.delta} small />
                              </div>
                            </button>

                            {/* SKU rows */}
                            <AnimatePresence initial={false}>
                              {storeOpen && (
                                <motion.div
                                  key="skus"
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: "auto", opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{
                                    duration: 0.22,
                                    ease: [0.22, 1, 0.36, 1],
                                  }}
                                  className="overflow-hidden bg-white"
                                >
                                  {store.skus.map((sku) => (
                                    <div
                                      key={sku.sku}
                                      className="grid items-center gap-3 border-t border-slate-900/5 py-2 pl-16 pr-4 md:grid-cols-[minmax(0,2fr)_1fr_1fr_120px] md:gap-4 md:pl-24 md:pr-6"
                                    >
                                      <div className="flex min-w-0 items-center gap-2.5">
                                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-slate-50 text-slate-400">
                                          <Package size={12} strokeWidth={2} />
                                        </span>
                                        <div className="min-w-0">
                                          <div className="truncate text-[12px] font-medium text-slate-900">
                                            {sku.name}
                                          </div>
                                          <div className="font-mono text-[10px] text-slate-400">
                                            {sku.sku}
                                          </div>
                                        </div>
                                      </div>
                                      <div className="hidden text-right font-serif text-[12.5px] font-semibold text-slate-900 tabular-nums md:block">
                                        {currency(sku.revenue)}
                                      </div>
                                      <div className="hidden text-right text-[12px] text-slate-600 tabular-nums md:block">
                                        {sku.units.toLocaleString()} u
                                      </div>
                                      <div className="flex justify-end">
                                        <DeltaPill delta={sku.delta} small />
                                      </div>
                                    </div>
                                  ))}
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </motion.section>
  );
}

function DeltaPill({ delta, small = false }: { delta: number; small?: boolean }) {
  const positive = delta >= 0;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-0.5 rounded-md font-bold",
        small ? "px-1.5 py-0.5 text-[10px]" : "px-1.5 py-0.5 text-[11px]",
        positive ? "bg-emerald-100 text-emerald-700" : "bg-gold-600/12 text-gold-700"
      )}
    >
      {positive ? (
        <ArrowUpRight size={small ? 10 : 11} strokeWidth={2.5} />
      ) : (
        <ArrowDownRight size={small ? 10 : 11} strokeWidth={2.5} />
      )}
      {Math.abs(delta).toFixed(1)}%
    </span>
  );
}
