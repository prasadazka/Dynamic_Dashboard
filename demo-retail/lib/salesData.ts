// Hierarchical sales data for drill-down.
// Category → Store → SKU. All numbers hand-tuned to tell a coherent story.

import { CATEGORIES, STORES } from "./data";

export type Channel = "online" | "store";
export type Region = "North" | "South" | "East" | "West";

export type SkuRow = {
  sku: string;
  name: string;
  revenue: number;
  units: number;
  delta: number;
};

export type StoreRow = {
  id: string;
  name: string;
  region: Region;
  channelSplit: { online: number; store: number }; // fraction 0..1
  revenue: number;
  orders: number;
  delta: number;
  skus: SkuRow[];
};

export type CategoryRow = {
  name: string;
  description: string;
  revenue: number;
  orders: number;
  margin: number;
  delta: number;
  stores: StoreRow[];
};

// Region + channel-mix per store
const STORE_META: Record<
  string,
  { region: Region; channelSplit: { online: number; store: number } }
> = {
  "12": { region: "North", channelSplit: { online: 0.42, store: 0.58 } },
  "04": { region: "West", channelSplit: { online: 0.55, store: 0.45 } },
  "27": { region: "South", channelSplit: { online: 0.31, store: 0.69 } },
  "18": { region: "East", channelSplit: { online: 0.48, store: 0.52 } },
  "33": { region: "North", channelSplit: { online: 0.36, store: 0.64 } },
  "09": { region: "South", channelSplit: { online: 0.51, store: 0.49 } },
};

// Store share of each category's revenue — must sum to 1.0
const STORE_SHARES = [0.24, 0.19, 0.17, 0.14, 0.14, 0.12];

// Hand-authored SKU catalog per category
const CATEGORY_SKUS: Record<string, Array<{ sku: string; name: string; weight: number }>> = {
  Produce: [
    { sku: "SKU-11304", name: "Hass Avocados · 4ct", weight: 0.32 },
    { sku: "SKU-11221", name: "Organic Baby Spinach · 5oz", weight: 0.24 },
    { sku: "SKU-11408", name: "Heirloom Tomatoes · 1lb", weight: 0.22 },
    { sku: "SKU-11556", name: "Bananas · Organic · lb", weight: 0.22 },
  ],
  Dairy: [
    { sku: "SKU-40218", name: "Organic Whole Milk · 1gal", weight: 0.36 },
    { sku: "SKU-40311", name: "Greek Yogurt · Plain · 32oz", weight: 0.30 },
    { sku: "SKU-40402", name: "Grass-fed Butter · 16oz", weight: 0.34 },
  ],
  "Meat & Seafood": [
    { sku: "SKU-77012", name: "Grass-fed Ground Beef · 1lb", weight: 0.34 },
    { sku: "SKU-77118", name: "Wild Sockeye Salmon · 1lb", weight: 0.32 },
    { sku: "SKU-77244", name: "Free-range Chicken Breast · 2lb", weight: 0.34 },
  ],
  Beverages: [
    { sku: "SKU-88541", name: "Sparkling Water · 12pk", weight: 0.30 },
    { sku: "SKU-88602", name: "Cold Brew Coffee · 32oz", weight: 0.28 },
    { sku: "SKU-88710", name: "Kombucha · Ginger · 16oz", weight: 0.20 },
    { sku: "SKU-88822", name: "Organic Orange Juice · 64oz", weight: 0.22 },
  ],
  Pantry: [
    { sku: "SKU-31005", name: "Extra Virgin Olive Oil · 500ml", weight: 0.34 },
    { sku: "SKU-31114", name: "Sea Salt · Fine · 16oz", weight: 0.22 },
    { sku: "SKU-31229", name: "Whole Wheat Pasta · 16oz", weight: 0.20 },
    { sku: "SKU-31340", name: "Canned Chickpeas · 15oz", weight: 0.24 },
  ],
  Deli: [
    { sku: "SKU-55107", name: "Prosciutto di Parma · 4oz", weight: 0.36 },
    { sku: "SKU-55210", name: "Aged Cheddar · 8oz", weight: 0.30 },
    { sku: "SKU-55322", name: "Kalamata Olives · 6oz", weight: 0.34 },
  ],
  Bakery: [
    { sku: "SKU-52240", name: "Sourdough Loaf · 24oz", weight: 0.42 },
    { sku: "SKU-52318", name: "Whole Grain Baguette", weight: 0.28 },
    { sku: "SKU-52420", name: "Butter Croissants · 4ct", weight: 0.30 },
  ],
  Frozen: [
    { sku: "SKU-63102", name: "Frozen Pizza Party Pack", weight: 0.38 },
    { sku: "SKU-63214", name: "Ice Cream · Vanilla · 1qt", weight: 0.30 },
    { sku: "SKU-63325", name: "Frozen Berries Blend · 12oz", weight: 0.32 },
  ],
};

// SKU-level delta jitters (small offsets from the store delta so SKUs feel real)
const SKU_DELTA_JITTER = [-2.4, 3.1, 5.6, -1.8];

// Store-level delta jitters (relative to category delta)
const STORE_DELTA_JITTER = [4.2, -1.5, 2.8, -3.4, 1.7, -0.9];

// Deterministic pseudo-random with a seeded formula
function noise(seed: number) {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

export const SALES_DATA: CategoryRow[] = CATEGORIES.map((cat, ci) => {
  // Store rows for this category
  const stores: StoreRow[] = STORES.map((s, si) => {
    const share = STORE_SHARES[si] ?? 0.1;
    const revenue = Math.round(cat.revenue * share);
    const meta = STORE_META[s.id] ?? { region: "North" as Region, channelSplit: { online: 0.4, store: 0.6 } };
    const storeDelta = +(cat.delta + STORE_DELTA_JITTER[si]).toFixed(1);
    const orders = Math.round(revenue / (110 + noise(ci * 7 + si) * 40));

    // SKU rows for this (category, store)
    const catSkus = CATEGORY_SKUS[cat.name] ?? [];
    const skus: SkuRow[] = catSkus.map((k, ki) => {
      const skuRev = Math.round(revenue * k.weight);
      const skuUnits = Math.round(skuRev / (8 + noise(ci + si + ki) * 10));
      const skuDelta = +(storeDelta + (SKU_DELTA_JITTER[ki % SKU_DELTA_JITTER.length] || 0)).toFixed(1);
      return { sku: k.sku, name: k.name, revenue: skuRev, units: skuUnits, delta: skuDelta };
    });

    return {
      id: s.id,
      name: s.name,
      region: meta.region,
      channelSplit: meta.channelSplit,
      revenue,
      orders,
      delta: storeDelta,
      skus,
    };
  }).sort((a, b) => b.revenue - a.revenue);

  const margin = +(0.22 + noise(ci) * 0.12).toFixed(3);
  return {
    name: cat.name,
    description: cat.description,
    revenue: cat.revenue,
    orders: stores.reduce((acc, s) => acc + s.orders, 0),
    margin,
    delta: cat.delta,
    stores,
  };
});

export const REGIONS: readonly ("All" | Region)[] = ["All", "North", "South", "East", "West"] as const;
export const CHANNELS = ["All", "Online", "In-store"] as const;

// 30-day trend data — indexed the same way as REVENUE_TREND in data.ts,
// but we regenerate scaled per filter (revenue only).
export function computeTrend(
  categoryFilter: string | null,
  channel: (typeof CHANNELS)[number],
  region: (typeof REGIONS)[number],
  storeId: string | null
): number[] {
  // Start from a base curve
  const base = [
    42, 48, 45, 52, 58, 60, 55, 62, 68, 65, 70, 72, 68, 75, 80, 78, 82, 88, 85, 90, 92, 88, 94,
    98, 95, 100, 105, 108, 112, 118,
  ];

  const filtered = SALES_DATA.filter((c) => (categoryFilter ? c.name === categoryFilter : true));
  const stores = filtered.flatMap((c) =>
    c.stores.filter((s) => {
      if (region !== "All" && s.region !== region) return false;
      if (storeId && s.id !== storeId) return false;
      return true;
    })
  );

  const total = stores.reduce((acc, s) => {
    const mult =
      channel === "Online" ? s.channelSplit.online : channel === "In-store" ? s.channelSplit.store : 1;
    return acc + s.revenue * mult;
  }, 0);

  const baseSum = base.reduce((a, b) => a + b, 0);
  const scale = baseSum === 0 ? 1 : total / (baseSum * 1000);
  return base.map((v) => Math.round(v * scale));
}
