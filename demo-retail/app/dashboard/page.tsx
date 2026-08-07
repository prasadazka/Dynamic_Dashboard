import type { Metadata } from "next";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { Topbar } from "@/components/dashboard/Topbar";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { RevenueChart } from "@/components/dashboard/RevenueChart";
import { CategoryBars } from "@/components/dashboard/CategoryBars";
import { StorePerformance } from "@/components/dashboard/StorePerformance";
import { SkuTable } from "@/components/dashboard/SkuTable";
import { MobileTabBar } from "@/components/dashboard/MobileTabBar";
import { ChatWidget } from "@/components/ChatWidget";
import { KPIS } from "@/lib/data";

export const metadata: Metadata = {
  title: "Overview — Savaant",
};

export default function DashboardPage() {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 px-4 pb-32 pt-6 md:px-8 md:pb-24 md:pt-8">
          <div className="mx-auto flex max-w-7xl flex-col gap-5">
            {/* KPI row */}
            <section className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
              {KPIS.map((kpi, i) => (
                <KpiCard
                  key={kpi.key}
                  label={kpi.label}
                  value={kpi.value}
                  delta={kpi.delta}
                  deltaSuffix={kpi.deltaSuffix}
                  spark={kpi.spark}
                  index={i}
                />
              ))}
            </section>

            {/* Revenue trend */}
            <RevenueChart />

            {/* Categories + Stores side-by-side on desktop */}
            <section className="grid gap-4 md:grid-cols-2">
              <CategoryBars />
              <StorePerformance />
            </section>

            {/* Top SKU movers */}
            <SkuTable />
          </div>
        </main>
        <MobileTabBar />
      </div>

      {/* Standalone floating chat — sits above everything, not in the grid */}
      <ChatWidget />
    </div>
  );
}
