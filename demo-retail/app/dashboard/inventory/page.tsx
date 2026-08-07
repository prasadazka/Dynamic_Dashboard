"use client";

import { useCallback, useEffect, useState } from "react";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { Topbar } from "@/components/dashboard/Topbar";
import { MobileTabBar } from "@/components/dashboard/MobileTabBar";
import { ChatWidget } from "@/components/ChatWidget";
import { InventoryKpis } from "@/components/dashboard/inventory/InventoryKpis";
import { ReorderQueue } from "@/components/dashboard/inventory/ReorderQueue";
import { ExpiringSoon } from "@/components/dashboard/inventory/ExpiringSoon";
import { ReceivingSchedule } from "@/components/dashboard/inventory/ReceivingSchedule";
import { ShrinkHotspots } from "@/components/dashboard/inventory/ShrinkHotspots";
import { CreatePoDrawer } from "@/components/dashboard/inventory/CreatePoDrawer";
import { Toast } from "@/components/dashboard/inventory/Toast";
import type { SkuDetail } from "@/lib/skusData";
import type { ReceivingPo } from "@/lib/inventoryData";

export default function InventoryPage() {
  const [drawerSku, setDrawerSku] = useState<SkuDetail | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [orderedSkus, setOrderedSkus] = useState<Set<string>>(new Set());
  const [extraReceiving, setExtraReceiving] = useState<ReceivingPo[]>([]);
  const [toast, setToast] = useState<{ title: string; detail?: string } | null>(null);

  const openCreatePo = useCallback((sku: SkuDetail) => {
    setDrawerSku(sku);
    setDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
  }, []);

  const handleSubmit = useCallback(
    (po: ReceivingPo) => {
      if (drawerSku) {
        setOrderedSkus((prev) => {
          const next = new Set(prev);
          next.add(drawerSku.sku);
          return next;
        });
      }
      setExtraReceiving((prev) => [po, ...prev]);
      setToast({
        title: `${po.poNumber} sent to ${po.vendor}`,
        detail: `${po.units.toLocaleString()} units · $${po.value.toLocaleString()} · ETA ${po.eta}`,
      });
    },
    [drawerSku]
  );

  // Auto-dismiss the toast
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar title="Inventory" breadcrumb={["Operations", "Fresh + shelf-stable"]} />
        <main className="flex-1 px-4 pb-32 pt-6 md:px-8 md:pb-24 md:pt-8">
          <div className="mx-auto flex max-w-7xl flex-col gap-5">
            <InventoryKpis />

            <section className="grid gap-4 lg:grid-cols-2">
              <ReorderQueue orderedSkus={orderedSkus} onCreatePo={openCreatePo} />
              <ExpiringSoon />
            </section>

            <ReceivingSchedule extras={extraReceiving} />

            <ShrinkHotspots />
          </div>
        </main>
        <MobileTabBar />
      </div>
      <ChatWidget />

      <CreatePoDrawer
        sku={drawerSku}
        open={drawerOpen}
        onClose={closeDrawer}
        onSubmit={handleSubmit}
      />

      <Toast
        open={toast !== null}
        title={toast?.title ?? ""}
        detail={toast?.detail}
        onClose={() => setToast(null)}
      />
    </div>
  );
}
