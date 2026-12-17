// Inventory-manager view data. Combines the SKU catalog with grocery-specific
// concerns (expiry, receiving schedule, shrink hotspots).

import { SKUS, type SkuDetail } from "./skusData";
import { CATEGORIES } from "./data";

export type ExpiringItem = {
  sku: string;
  name: string;
  category: string;
  storeId: string;
  storeName: string;
  units: number;
  unitPrice: number;
  hoursToExpiry: number;
  recommendedAction: string;
  suggestedMarkdown: number; // percent 0..1
};

export type ReceivingPo = {
  poNumber: string;
  vendor: string;
  category: string;
  lines: number;
  units: number;
  value: number;
  eta: string; // human readable
  dayBucket: "today" | "tomorrow" | "this-week";
  status: "on-time" | "delayed" | "confirmed";
  window: string; // time window e.g., 06:00-08:00
};

export type ShrinkHotspot = {
  storeId: string;
  storeName: string;
  category: string;
  categoryDescription: string;
  shrinkPct30d: number;
  shrinkTarget: number;
  primaryDriver: string;
};

// Reorder queue = SKUs where status is reorder or low, sorted by urgency
export const REORDER_QUEUE: SkuDetail[] = SKUS.filter(
  (s) => s.status === "reorder" || s.status === "low"
).sort((a, b) => {
  // reorder first, then by days-of-supply ascending
  if (a.status !== b.status) return a.status === "reorder" ? -1 : 1;
  return a.daysOfSupply - b.daysOfSupply;
});

function findDescription(cat: string) {
  return CATEGORIES.find((c) => c.name === cat)?.description ?? "";
}

// Expiring items — hand-authored, grocery-realistic
export const EXPIRING: ExpiringItem[] = [
  {
    sku: "SKU-52240",
    name: "Sourdough Loaf · 24oz",
    category: "Bakery",
    storeId: "12",
    storeName: "Riverside · Store 12",
    units: 12,
    unitPrice: 5.99,
    hoursToExpiry: 18,
    recommendedAction: "Move to bakery front rack + 30% markdown by 18:00",
    suggestedMarkdown: 0.3,
  },
  {
    sku: "SKU-11304",
    name: "Hass Avocados · 4ct",
    category: "Produce",
    storeId: "27",
    storeName: "Hilltop · Store 27",
    units: 8,
    unitPrice: 6.49,
    hoursToExpiry: 20,
    recommendedAction: "Bundle with tomatoes as guacamole kit · 20% markdown",
    suggestedMarkdown: 0.2,
  },
  {
    sku: "SKU-40311",
    name: "Greek Yogurt · Plain · 32oz",
    category: "Dairy",
    storeId: "04",
    storeName: "Westgate · Store 04",
    units: 16,
    unitPrice: 6.99,
    hoursToExpiry: 36,
    recommendedAction: "Rotate to eye-level + 15% markdown starting tomorrow",
    suggestedMarkdown: 0.15,
  },
  {
    sku: "SKU-77118",
    name: "Wild Sockeye Salmon · 1lb",
    category: "Meat & Seafood",
    storeId: "12",
    storeName: "Riverside · Store 12",
    units: 6,
    unitPrice: 18.99,
    hoursToExpiry: 12,
    recommendedAction: "Feature at fish counter + 25% markdown for dinner rush",
    suggestedMarkdown: 0.25,
  },
  {
    sku: "SKU-55107",
    name: "Prosciutto di Parma · 4oz",
    category: "Deli",
    storeId: "18",
    storeName: "Lakefront · Store 18",
    units: 4,
    unitPrice: 12.49,
    hoursToExpiry: 40,
    recommendedAction: "Bundle with aged cheddar as charcuterie promo",
    suggestedMarkdown: 0.2,
  },
  {
    sku: "SKU-52420",
    name: "Butter Croissants · 4ct",
    category: "Bakery",
    storeId: "33",
    storeName: "Northline · Store 33",
    units: 9,
    unitPrice: 7.49,
    hoursToExpiry: 22,
    recommendedAction: "Move next to coffee bar · 30% markdown after 15:00",
    suggestedMarkdown: 0.3,
  },
];

// Inbound POs — grocery-realistic receiving schedule
export const RECEIVING: ReceivingPo[] = [
  {
    poNumber: "PO-88214",
    vendor: "Coastal Growers",
    category: "Produce",
    lines: 14,
    units: 620,
    value: 4820,
    eta: "Today · 06:00–08:00",
    dayBucket: "today",
    status: "confirmed",
    window: "06:00–08:00",
  },
  {
    poNumber: "PO-88220",
    vendor: "Meadowbrook Dairy",
    category: "Dairy",
    lines: 9,
    units: 480,
    value: 3140,
    eta: "Today · 09:00–11:00",
    dayBucket: "today",
    status: "on-time",
    window: "09:00–11:00",
  },
  {
    poNumber: "PO-88231",
    vendor: "Blue Harbor Seafood",
    category: "Meat & Seafood",
    lines: 6,
    units: 220,
    value: 4180,
    eta: "Today · 14:00–15:30",
    dayBucket: "today",
    status: "delayed",
    window: "14:00–15:30 (was 12:00)",
  },
  {
    poNumber: "PO-88245",
    vendor: "Grazeland Meats",
    category: "Meat & Seafood",
    lines: 11,
    units: 340,
    value: 5620,
    eta: "Tomorrow · 07:00–09:00",
    dayBucket: "tomorrow",
    status: "confirmed",
    window: "07:00–09:00",
  },
  {
    poNumber: "PO-88251",
    vendor: "Cascade Beverages",
    category: "Beverages",
    lines: 22,
    units: 1240,
    value: 6980,
    eta: "Tomorrow · 10:00–12:00",
    dayBucket: "tomorrow",
    status: "on-time",
    window: "10:00–12:00",
  },
  {
    poNumber: "PO-88262",
    vendor: "Frostwave Foods",
    category: "Frozen",
    lines: 18,
    units: 860,
    value: 4340,
    eta: "Thu · 08:00–10:00",
    dayBucket: "this-week",
    status: "confirmed",
    window: "Thu 08:00–10:00",
  },
  {
    poNumber: "PO-88278",
    vendor: "Pantry Provisions Ltd",
    category: "Pantry",
    lines: 32,
    units: 2140,
    value: 5820,
    eta: "Fri · 06:00–08:00",
    dayBucket: "this-week",
    status: "confirmed",
    window: "Fri 06:00–08:00",
  },
  {
    poNumber: "PO-88284",
    vendor: "Global Foods Import",
    category: "Pantry",
    lines: 8,
    units: 480,
    value: 2960,
    eta: "Fri · 13:00–15:00",
    dayBucket: "this-week",
    status: "delayed",
    window: "Fri 13:00–15:00 (customs hold)",
  },
];

// Shrink hotspots
export const SHRINK_HOTSPOTS: ShrinkHotspot[] = [
  {
    storeId: "12",
    storeName: "Riverside · Store 12",
    category: "Deli",
    categoryDescription: findDescription("Deli"),
    shrinkPct30d: 3.4,
    shrinkTarget: 1.8,
    primaryDriver: "Aged Cheddar scan-avoidance at self-checkout · flagged by LP",
  },
  {
    storeId: "27",
    storeName: "Hilltop · Store 27",
    category: "Meat & Seafood",
    categoryDescription: findDescription("Meat & Seafood"),
    shrinkPct30d: 2.9,
    shrinkTarget: 2.0,
    primaryDriver: "Salmon markdown-to-waste ratio elevated · review par levels",
  },
  {
    storeId: "18",
    storeName: "Lakefront · Store 18",
    category: "Produce",
    categoryDescription: findDescription("Produce"),
    shrinkPct30d: 2.6,
    shrinkTarget: 1.5,
    primaryDriver: "Berry waste up 42% vs 4wk avg · check receiving temperature",
  },
  {
    storeId: "04",
    storeName: "Westgate · Store 04",
    category: "Bakery",
    categoryDescription: findDescription("Bakery"),
    shrinkPct30d: 2.4,
    shrinkTarget: 1.4,
    primaryDriver: "Overproduction on croissants (Mon–Wed) · adjust bake schedule",
  },
  {
    storeId: "33",
    storeName: "Northline · Store 33",
    category: "Dairy",
    categoryDescription: findDescription("Dairy"),
    shrinkPct30d: 2.1,
    shrinkTarget: 1.6,
    primaryDriver: "Milk near-date rotation gap on weekend shifts",
  },
];

// Top-level KPIs — computed
export const INVENTORY_KPIS = (() => {
  const onHandValue = SKUS.reduce((acc, s) => acc + s.onHand * s.avgPrice * (1 - s.margin), 0);
  const skusBelowReorder = REORDER_QUEUE.length;
  const expiringUnits = EXPIRING.reduce((acc, e) => acc + e.units, 0);
  const expiringValue = EXPIRING.reduce((acc, e) => acc + e.units * e.unitPrice, 0);
  const receivingToday = RECEIVING.filter((r) => r.dayBucket === "today");
  const receivingTodayValue = receivingToday.reduce((acc, r) => acc + r.value, 0);
  const shrinkAvg =
    SHRINK_HOTSPOTS.reduce((acc, h) => acc + h.shrinkPct30d, 0) / SHRINK_HOTSPOTS.length;

  return {
    onHandValue,
    skusBelowReorder,
    expiringUnits,
    expiringValue,
    receivingTodayCount: receivingToday.length,
    receivingTodayValue,
    shrinkAvg: +shrinkAvg.toFixed(2),
    shrinkTarget: 1.6,
  };
})();
