"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { Topbar } from "@/components/dashboard/Topbar";
import { MobileTabBar } from "@/components/dashboard/MobileTabBar";
import { ChatWidget } from "@/components/ChatWidget";
import { SkuFilters, INITIAL_SKU_FILTERS, type SkuFilterValue } from "@/components/dashboard/skus/SkuFilters";
import { SkuList } from "@/components/dashboard/skus/SkuList";
import { SkuDetail } from "@/components/dashboard/skus/SkuDetail";
import { SKUS, getSku, type SkuStatus } from "@/lib/skusData";

function statusMatches(filter: SkuFilterValue["status"], status: SkuStatus) {
  if (filter === "All") return true;
  return filter.toLowerCase() === status.toLowerCase();
}

export default function SkusPage() {
  const [filters, setFilters] = useState<SkuFilterValue>(INITIAL_SKU_FILTERS);
  const [selected, setSelected] = useState<string | null>(SKUS[0]?.sku ?? null);

  const filtered = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    return SKUS.filter((s) => {
      if (filters.category !== "All" && s.category !== filters.category) return false;
      if (!statusMatches(filters.status, s.status)) return false;
      if (q) {
        const hay = `${s.sku} ${s.name} ${s.vendor}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [filters]);

  const selectedSku = useMemo(() => (selected ? getSku(selected) : null), [selected]);

  // Health counters for the summary strip
  const counts = useMemo(
    () => ({
      reorder: SKUS.filter((s) => s.status === "reorder").length,
      low: SKUS.filter((s) => s.status === "low").length,
      overstock: SKUS.filter((s) => s.status === "overstock").length,
      slow: SKUS.filter((s) => s.status === "slow").length,
      healthy: SKUS.filter((s) => s.status === "healthy").length,
    }),
    []
  );

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          title="SKU catalog"
          breadcrumb={["Merchandising", `${SKUS.length} SKUs`]}
        />
        <main className="flex-1 px-4 pb-32 pt-6 md:px-8 md:pb-24 md:pt-8">
          <div className="mx-auto flex max-w-7xl flex-col gap-5">
            {/* Health strip */}
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="grid grid-cols-2 gap-3 md:grid-cols-5 md:gap-4"
            >
              <HealthTile label="Reorder now" count={counts.reorder} tone="red" onClick={() => setFilters({ ...filters, status: "Reorder" })} />
              <HealthTile label="Low stock" count={counts.low} tone="gold" onClick={() => setFilters({ ...filters, status: "Low" })} />
              <HealthTile label="Overstock" count={counts.overstock} tone="sky" onClick={() => setFilters({ ...filters, status: "Overstock" })} />
              <HealthTile label="Slow movers" count={counts.slow} tone="gold" onClick={() => setFilters({ ...filters, status: "Slow" })} />
              <HealthTile label="Healthy" count={counts.healthy} tone="emerald" onClick={() => setFilters({ ...filters, status: "Healthy" })} />
            </motion.section>

            <SkuFilters value={filters} onChange={setFilters} matchCount={filtered.length} totalCount={SKUS.length} />

            {/* Desktop: master-detail. Mobile: list only; detail opens as full-screen sheet */}
            <section className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <SkuList items={filtered} selected={selected} onSelect={setSelected} />
              <div className="hidden lg:block">
                <div className="sticky top-24">
                  <SkuDetail sku={selectedSku ?? null} />
                </div>
              </div>
            </section>
          </div>
        </main>
        <MobileTabBar />
      </div>
      <ChatWidget />

      {/* Mobile detail sheet */}
      <AnimatePresence>
        {selectedSku && selected && (
          <motion.div
            key="mobile-sheet"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm lg:hidden"
            onClick={() => setSelected(null)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-x-0 bottom-0 max-h-[92vh] overflow-hidden rounded-t-3xl bg-white"
              onClick={(e) => e.stopPropagation()}
            >
              <SkuDetail sku={selectedSku} onClose={() => setSelected(null)} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function HealthTile({
  label,
  count,
  tone,
  onClick,
}: {
  label: string;
  count: number;
  tone: "red" | "gold" | "sky" | "emerald";
  onClick: () => void;
}) {
  const map = {
    red: { text: "text-red-700", bg: "bg-red-50", ring: "border-red-100" },
    gold: { text: "text-gold-700", bg: "bg-gold-500/10", ring: "border-gold-500/25" },
    sky: { text: "text-sky-700", bg: "bg-sky-50", ring: "border-sky-100" },
    emerald: { text: "text-emerald-700", bg: "bg-emerald-50", ring: "border-emerald-100" },
  }[tone];
  return (
    <button
      onClick={onClick}
      className={`flex min-w-0 items-center justify-between gap-3 rounded-2xl border ${map.ring} ${map.bg} p-3 text-left transition hover:-translate-y-0.5 sm:p-4`}
    >
      <div className="min-w-0">
        <div className={`text-[9px] font-bold uppercase tracking-widest ${map.text} sm:text-[10px]`}>
          {label}
        </div>
        <div className="mt-0.5 font-serif text-2xl font-semibold tabular-nums text-slate-900 sm:text-3xl">
          {count}
        </div>
      </div>
      <span className={`shrink-0 text-[10px] font-bold ${map.text}`}>Filter →</span>
    </button>
  );
}
