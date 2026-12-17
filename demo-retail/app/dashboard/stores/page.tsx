"use client";

import { useMemo, useState } from "react";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { Topbar } from "@/components/dashboard/Topbar";
import { MobileTabBar } from "@/components/dashboard/MobileTabBar";
import { ChatWidget } from "@/components/ChatWidget";
import { StoreSelector } from "@/components/dashboard/stores/StoreSelector";
import { TodayKpis } from "@/components/dashboard/stores/TodayKpis";
import { HourlyChart } from "@/components/dashboard/stores/HourlyChart";
import { OpsAlerts } from "@/components/dashboard/stores/OpsAlerts";
import { CategoryMixToday } from "@/components/dashboard/stores/CategoryMixToday";
import { PeerBenchmark } from "@/components/dashboard/stores/PeerBenchmark";
import { STORE_OPS, getStore } from "@/lib/storesData";

export default function StoresPage() {
  const [storeId, setStoreId] = useState<string>(STORE_OPS[0].id);
  const store = useMemo(() => getStore(storeId), [storeId]);

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar title="Store operations" breadcrumb={["Stores", store.name]} />
        <main className="flex-1 px-4 pb-32 pt-6 md:px-8 md:pb-24 md:pt-8">
          <div className="mx-auto flex max-w-7xl flex-col gap-5">
            <StoreSelector value={storeId} onChange={setStoreId} updatedAt={store.updatedAt} />

            <TodayKpis today={store.today} />

            <section className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
              <HourlyChart hourly={store.hourly} />
              <OpsAlerts alerts={store.alerts} />
            </section>

            <section className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
              <CategoryMixToday mix={store.categoryMixToday} />
              <PeerBenchmark peers={store.peers} />
            </section>
          </div>
        </main>
        <MobileTabBar />
      </div>
      <ChatWidget />
    </div>
  );
}
