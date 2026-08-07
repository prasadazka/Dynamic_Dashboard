// Store-manager operational data for the /dashboard/stores page.
// Content is intentionally concrete and actionable — this is what a
// grocery store manager checks first thing in the morning.

import { STORES, CATEGORIES } from "./data";

export type AlertSeverity = "critical" | "warn" | "info";

export type OpsAlert = {
  id: string;
  severity: AlertSeverity;
  kind: "inventory" | "expiry" | "labor" | "shrink" | "promo" | "safety";
  title: string;
  detail: string;
  actionLabel: string;
  sku?: string;
};

export type PeerRow = {
  metric: string;
  unit: "%" | "$" | "pt";
  thisStore: number;
  district: number;
  chain: number;
  higherIsBetter: boolean;
};

export type StoreOps = {
  id: string;
  name: string;
  region: string;
  updatedAt: string; // ISO
  today: {
    salesActual: number;
    salesPlan: number;
    transactions: number;
    transactionsPlan: number;
    basketAvg: number;
    basketPrior: number;
    laborPctSales: number;
    laborTarget: number;
    shrinkPct: number;
    shrinkTarget: number;
  };
  hourly: Array<{ hour: number; sales: number; fourWkAvg: number }>;
  categoryMixToday: Array<{
    name: string;
    description: string;
    share: number;
    delta: number;
  }>;
  alerts: OpsAlert[];
  peers: PeerRow[];
};

// Store-specific multipliers so numbers vary meaningfully when switching stores.
const STORE_MULT: Record<string, number> = {
  "12": 1.0,
  "04": 0.92,
  "27": 0.78,
  "18": 0.72,
  "33": 0.62,
  "09": 0.55,
};

// Regions from the sales data — keep consistent.
const REGION_MAP: Record<string, string> = {
  "12": "North",
  "04": "West",
  "27": "South",
  "18": "East",
  "33": "North",
  "09": "South",
};

// Realistic hourly grocery pattern: coffee rush 7-9, lunch bump 11-13,
// peak dinner rush 16-19, tail 20-22.
const HOURLY_SHAPE = [
  { hour: 6, base: 320 },
  { hour: 7, base: 620 },
  { hour: 8, base: 940 },
  { hour: 9, base: 1080 },
  { hour: 10, base: 1210 },
  { hour: 11, base: 1580 },
  { hour: 12, base: 1820 },
  { hour: 13, base: 1620 },
  { hour: 14, base: 1240 },
  { hour: 15, base: 1180 },
  { hour: 16, base: 1780 },
  { hour: 17, base: 2340 },
  { hour: 18, base: 2680 },
  { hour: 19, base: 2210 },
  { hour: 20, base: 1420 },
  { hour: 21, base: 780 },
  { hour: 22, base: 340 },
];

function buildAlerts(id: string): OpsAlert[] {
  const shared: OpsAlert[] = [
    {
      id: `${id}-a1`,
      severity: "critical",
      kind: "inventory",
      title: "Hass Avocados running low",
      detail: "3 units on floor · reorder threshold 20. Vendor lead time 24h. Auto-order queued for 6pm cutoff.",
      actionLabel: "Confirm order",
      sku: "SKU-11304",
    },
    {
      id: `${id}-a2`,
      severity: "warn",
      kind: "expiry",
      title: "12 sourdough loaves expire tomorrow",
      detail: "At current sell rate, projected waste is 5 loaves. Suggest 30% markdown by 18:00 or move to bakery front rack.",
      actionLabel: "Apply markdown",
      sku: "SKU-52240",
    },
    {
      id: `${id}-a3`,
      severity: "warn",
      kind: "labor",
      title: "Labor % of sales trending above target",
      detail: "Running 15.2% vs 12.0% target. Two associates overlap in Deli 13:00–15:00. Shift Anna to Frozen refill?",
      actionLabel: "Adjust roster",
    },
    {
      id: `${id}-a4`,
      severity: "info",
      kind: "shrink",
      title: "Aged Cheddar shrink up 3.4pt vs 4-wk avg",
      detail: "Loss pattern suggests self-checkout scan-avoidance. LP flagged for review; consider moving to staffed lane.",
      actionLabel: "Open LP ticket",
      sku: "SKU-55210",
    },
    {
      id: `${id}-a5`,
      severity: "info",
      kind: "promo",
      title: "Ice cream 2-for-$9 promo underperforming",
      detail: "32% below forecast at hour 14. Endcap sign visible? Verify pricing at register (last audit 09:00).",
      actionLabel: "Verify endcap",
      sku: "SKU-63214",
    },
  ];
  return shared;
}

function buildPeers(id: string): PeerRow[] {
  const mult = STORE_MULT[id] ?? 0.7;
  const adj = (base: number, spread: number, dir: 1 | -1 = 1) =>
    +(base + spread * (mult - 0.8) * dir).toFixed(2);
  return [
    {
      metric: "Comp sales growth",
      unit: "%",
      thisStore: adj(6.4, 3.5, 1),
      district: 4.9,
      chain: 5.2,
      higherIsBetter: true,
    },
    {
      metric: "Avg basket",
      unit: "$",
      thisStore: adj(132.8, 20, 1),
      district: 128.4,
      chain: 124.9,
      higherIsBetter: true,
    },
    {
      metric: "Units per transaction (UPT)",
      unit: "pt",
      thisStore: adj(7.4, 1.2, 1),
      district: 6.9,
      chain: 7.1,
      higherIsBetter: true,
    },
    {
      metric: "Labor % of sales",
      unit: "%",
      thisStore: adj(12.6, 4, -1),
      district: 12.4,
      chain: 12.1,
      higherIsBetter: false,
    },
    {
      metric: "Shrink (30-day rolling)",
      unit: "%",
      thisStore: adj(1.4, 0.6, -1),
      district: 1.5,
      chain: 1.6,
      higherIsBetter: false,
    },
    {
      metric: "Mystery shop score",
      unit: "pt",
      thisStore: adj(88, 10, 1),
      district: 84,
      chain: 82,
      higherIsBetter: true,
    },
  ];
}

// Weighted category mix per store — same descriptions as the global taxonomy.
const CATEGORY_SHARE_TODAY = [
  { name: "Produce", share: 22 },
  { name: "Meat & Seafood", share: 18 },
  { name: "Dairy", share: 15 },
  { name: "Beverages", share: 12 },
  { name: "Pantry", share: 10 },
  { name: "Deli", share: 9 },
  { name: "Bakery", share: 8 },
  { name: "Frozen", share: 6 },
];

const CATEGORY_DELTA_TODAY = [3.1, 5.6, 1.2, -0.8, 0.4, -1.6, -4.2, -6.8];

function findDescription(name: string) {
  return CATEGORIES.find((c) => c.name === name)?.description ?? "";
}

export const STORE_OPS: StoreOps[] = STORES.map((s, i) => {
  const mult = STORE_MULT[s.id] ?? 0.7;
  const salesActual = Math.round(48200 * mult);
  const salesPlan = Math.round(46500 * mult);
  const transactions = Math.round(362 * mult);
  const transactionsPlan = Math.round(348 * mult);

  return {
    id: s.id,
    name: s.name,
    region: REGION_MAP[s.id] ?? "North",
    updatedAt: "2026-08-07T14:22:00-05:00",
    today: {
      salesActual,
      salesPlan,
      transactions,
      transactionsPlan,
      basketAvg: +(salesActual / transactions).toFixed(2),
      basketPrior: +((salesActual / transactions) * 0.97).toFixed(2),
      laborPctSales: +(12.6 - (mult - 0.8) * 4).toFixed(1),
      laborTarget: 12.0,
      shrinkPct: +(1.4 - (mult - 0.8) * 0.6).toFixed(2),
      shrinkTarget: 1.5,
    },
    hourly: HOURLY_SHAPE.map((h) => {
      const s = Math.round(h.base * mult);
      const avg = Math.round(h.base * (mult * 0.95));
      return { hour: h.hour, sales: s, fourWkAvg: avg };
    }),
    categoryMixToday: CATEGORY_SHARE_TODAY.map((c, ci) => ({
      name: c.name,
      description: findDescription(c.name),
      share: c.share,
      delta: CATEGORY_DELTA_TODAY[ci] ?? 0,
    })),
    alerts: buildAlerts(s.id),
    peers: buildPeers(s.id),
  };
});

export function getStore(id: string): StoreOps {
  return STORE_OPS.find((s) => s.id === id) ?? STORE_OPS[0];
}
