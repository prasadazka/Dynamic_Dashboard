"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { Topbar } from "@/components/dashboard/Topbar";
import { MobileTabBar } from "@/components/dashboard/MobileTabBar";
import { ChatWidget } from "@/components/ChatWidget";
import { SalesFilters, INITIAL_FILTERS, type Filters } from "@/components/dashboard/SalesFilters";
import { SalesTrend } from "@/components/dashboard/SalesTrend";
import { DrillTable } from "@/components/dashboard/DrillTable";
import { SALES_DATA } from "@/lib/salesData";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";

function computeKpis(filters: Filters) {
  const chanMult = (online: number, store: number) =>
    filters.channel === "Online" ? online : filters.channel === "In-store" ? store : 1;

  let revenue = 0;
  let orders = 0;
  let marginSum = 0;
  let marginWeight = 0;

  for (const cat of SALES_DATA) {
    if (filters.category && cat.name !== filters.category) continue;
    for (const s of cat.stores) {
      if (filters.region !== "All" && s.region !== filters.region) continue;
      if (filters.storeId && s.id !== filters.storeId) continue;
      const mult = chanMult(s.channelSplit.online, s.channelSplit.store);
      const rev = s.revenue * mult;
      revenue += rev;
      orders += s.orders * mult;
      marginSum += cat.margin * rev;
      marginWeight += rev;
    }
  }

  const avgBasket = orders > 0 ? revenue / orders : 0;
  const margin = marginWeight > 0 ? marginSum / marginWeight : 0;

  return { revenue, orders, avgBasket, margin };
}

export default function SalesPage() {
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const kpis = useMemo(() => computeKpis(filters), [filters]);

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          title="Sales"
          breadcrumb={["Analytics", filters.category ?? "All categories"]}
        />
        <main className="flex-1 px-4 pb-32 pt-6 md:px-8 md:pb-24 md:pt-8">
          <div className="mx-auto flex max-w-7xl flex-col gap-5">
            <SalesFilters value={filters} onChange={setFilters} />

            <KpiStrip
              revenue={kpis.revenue}
              orders={kpis.orders}
              avgBasket={kpis.avgBasket}
              margin={kpis.margin}
            />

            <SalesTrend filters={filters} />

            <DrillTable filters={filters} />
          </div>
        </main>
        <MobileTabBar />
      </div>
      <ChatWidget />
    </div>
  );
}

function KpiStrip({
  revenue,
  orders,
  avgBasket,
  margin,
}: {
  revenue: number;
  orders: number;
  avgBasket: number;
  margin: number;
}) {
  const items = [
    { label: "Revenue", value: currencyM(revenue), delta: 12.4 },
    { label: "Orders", value: orders.toLocaleString(undefined, { maximumFractionDigits: 0 }), delta: 8.1 },
    { label: "Avg basket", value: `$${avgBasket.toFixed(0)}`, delta: 3.9 },
    { label: "Gross margin", value: `${(margin * 100).toFixed(1)}%`, delta: -0.4 },
  ];
  return (
    <section className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
      {items.map((k, i) => {
        const positive = k.delta >= 0;
        return (
          <motion.div
            key={k.label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: i * 0.05 }}
            className="min-w-0 rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:p-4"
          >
            <div className="truncate text-[9px] font-bold uppercase tracking-widest text-slate-500 sm:text-[10px]">
              {k.label}
            </div>
            <div className="mt-1 flex flex-col gap-1.5 sm:mt-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2">
              <div className="truncate font-serif text-lg font-semibold leading-none tracking-tight text-slate-900 sm:text-2xl md:text-[24px]">
                {k.value}
              </div>
              <span
                className={
                  positive
                    ? "inline-flex w-fit items-center gap-0.5 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 sm:text-[11px]"
                    : "inline-flex w-fit items-center gap-0.5 rounded-md bg-gold-600/12 px-1.5 py-0.5 text-[10px] font-bold text-gold-700 sm:text-[11px]"
                }
              >
                {positive ? (
                  <ArrowUpRight size={10} strokeWidth={2.5} />
                ) : (
                  <ArrowDownRight size={10} strokeWidth={2.5} />
                )}
                {Math.abs(k.delta).toFixed(1)}%
              </span>
            </div>
          </motion.div>
        );
      })}
    </section>
  );
}

function currencyM(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n.toFixed(0)}`;
}
