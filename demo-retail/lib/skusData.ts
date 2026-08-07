// SKU-level catalog. Flattens SALES_DATA (which is Category → Store → SKU)
// into a per-SKU record with aggregate metrics + inventory + vendor
// + per-store distribution + status + recommended action.

import { SALES_DATA } from "./salesData";
import { CATEGORIES } from "./data";

export type SkuStatus = "healthy" | "reorder" | "low" | "overstock" | "slow";

export type SkuStore = {
  storeId: string;
  storeName: string;
  region: string;
  unitsSold: number;
  revenue: number;
};

export type SkuDetail = {
  sku: string;
  name: string;
  category: string;
  categoryDescription: string;
  unit: string;
  vendor: string;
  leadTimeDays: number;
  margin: number; // 0..1
  revenue: number;
  unitsSold: number;
  avgPrice: number;
  delta: number; // avg delta across stores
  onHand: number;
  onOrder: number;
  reorderPoint: number;
  velocity: number; // units per day
  daysOfSupply: number;
  status: SkuStatus;
  action: string; // recommended manager action
  trend30d: number[];
  storeDistribution: SkuStore[];
};

// Hand-authored overlay: unit label, vendor, margin, base on-hand inventory
// keyed by SKU code.
const OVERLAY: Record<
  string,
  { unit: string; vendor: string; margin: number; onHand: number; reorderPoint: number; leadTimeDays: number }
> = {
  // Produce
  "SKU-11304": { unit: "4 count", vendor: "Coastal Growers", margin: 0.36, onHand: 3, reorderPoint: 20, leadTimeDays: 1 },
  "SKU-11221": { unit: "5 oz", vendor: "Green Valley Organics", margin: 0.32, onHand: 84, reorderPoint: 40, leadTimeDays: 2 },
  "SKU-11408": { unit: "1 lb", vendor: "Sunny Farms Co-op", margin: 0.29, onHand: 62, reorderPoint: 30, leadTimeDays: 2 },
  "SKU-11556": { unit: "per lb", vendor: "Sunny Farms Co-op", margin: 0.24, onHand: 210, reorderPoint: 80, leadTimeDays: 1 },
  // Dairy
  "SKU-40218": { unit: "1 gal", vendor: "Meadowbrook Dairy", margin: 0.22, onHand: 96, reorderPoint: 60, leadTimeDays: 1 },
  "SKU-40311": { unit: "32 oz", vendor: "Alpine Creamery", margin: 0.31, onHand: 74, reorderPoint: 40, leadTimeDays: 2 },
  "SKU-40402": { unit: "16 oz", vendor: "Meadowbrook Dairy", margin: 0.28, onHand: 58, reorderPoint: 30, leadTimeDays: 2 },
  // Meat & Seafood
  "SKU-77012": { unit: "1 lb", vendor: "Grazeland Meats", margin: 0.34, onHand: 45, reorderPoint: 40, leadTimeDays: 3 },
  "SKU-77118": { unit: "1 lb", vendor: "Blue Harbor Seafood", margin: 0.42, onHand: 22, reorderPoint: 25, leadTimeDays: 3 },
  "SKU-77244": { unit: "2 lb", vendor: "Farmstead Poultry", margin: 0.30, onHand: 68, reorderPoint: 35, leadTimeDays: 2 },
  // Beverages
  "SKU-88541": { unit: "12 pack", vendor: "Cascade Beverages", margin: 0.38, onHand: 142, reorderPoint: 60, leadTimeDays: 4 },
  "SKU-88602": { unit: "32 oz", vendor: "Northline Distributors", margin: 0.44, onHand: 88, reorderPoint: 40, leadTimeDays: 3 },
  "SKU-88710": { unit: "16 oz", vendor: "Northline Distributors", margin: 0.46, onHand: 34, reorderPoint: 25, leadTimeDays: 4 },
  "SKU-88822": { unit: "64 oz", vendor: "Cascade Beverages", margin: 0.35, onHand: 110, reorderPoint: 50, leadTimeDays: 3 },
  // Pantry
  "SKU-31005": { unit: "500 ml", vendor: "Global Foods Import", margin: 0.34, onHand: 76, reorderPoint: 40, leadTimeDays: 7 },
  "SKU-31114": { unit: "16 oz", vendor: "Pantry Provisions Ltd", margin: 0.30, onHand: 240, reorderPoint: 80, leadTimeDays: 5 },
  "SKU-31229": { unit: "16 oz", vendor: "Pantry Provisions Ltd", margin: 0.28, onHand: 168, reorderPoint: 60, leadTimeDays: 5 },
  "SKU-31340": { unit: "15 oz", vendor: "Pantry Provisions Ltd", margin: 0.26, onHand: 320, reorderPoint: 100, leadTimeDays: 5 },
  // Deli
  "SKU-55107": { unit: "4 oz", vendor: "Continental Deli Co", margin: 0.44, onHand: 62, reorderPoint: 30, leadTimeDays: 3 },
  "SKU-55210": { unit: "8 oz", vendor: "Artisan Cheese Guild", margin: 0.40, onHand: 88, reorderPoint: 35, leadTimeDays: 3 },
  "SKU-55322": { unit: "6 oz", vendor: "Continental Deli Co", margin: 0.36, onHand: 74, reorderPoint: 30, leadTimeDays: 3 },
  // Bakery
  "SKU-52240": { unit: "24 oz", vendor: "In-house · Hearth", margin: 0.52, onHand: 52, reorderPoint: 20, leadTimeDays: 1 },
  "SKU-52318": { unit: "each", vendor: "In-house · Hearth", margin: 0.48, onHand: 38, reorderPoint: 15, leadTimeDays: 1 },
  "SKU-52420": { unit: "4 count", vendor: "In-house · Hearth", margin: 0.55, onHand: 42, reorderPoint: 18, leadTimeDays: 1 },
  // Frozen
  "SKU-63102": { unit: "each", vendor: "Frostwave Foods", margin: 0.28, onHand: 168, reorderPoint: 40, leadTimeDays: 7 },
  "SKU-63214": { unit: "1 qt", vendor: "Icelander Frozen", margin: 0.32, onHand: 220, reorderPoint: 50, leadTimeDays: 7 },
  "SKU-63325": { unit: "12 oz", vendor: "Icelander Frozen", margin: 0.34, onHand: 140, reorderPoint: 45, leadTimeDays: 7 },
};

const FALLBACK = {
  unit: "each",
  vendor: "Unassigned",
  margin: 0.28,
  onHand: 100,
  reorderPoint: 40,
  leadTimeDays: 3,
};

function noise(seed: number) {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

function build30dTrend(revenue: number, delta: number, seed: number): number[] {
  const base = revenue / 30;
  const bend = delta / 100;
  return Array.from({ length: 30 }, (_, d) => {
    const t = d / 29;
    const drift = 1 + bend * (t - 0.5);
    const wobble = Math.sin(d * 1.4 + seed) * 0.08;
    return +((base * (drift + wobble))).toFixed(0);
  });
}

function classifyStatus({
  daysOfSupply,
  onHand,
  reorderPoint,
  delta,
}: {
  daysOfSupply: number;
  onHand: number;
  reorderPoint: number;
  delta: number;
}): SkuStatus {
  if (onHand < reorderPoint * 0.5) return "reorder";
  if (daysOfSupply < 7) return "low";
  if (daysOfSupply > 60) return "overstock";
  if (delta < -8) return "slow";
  return "healthy";
}

function buildAction(status: SkuStatus, sku: SkuDetail): string {
  switch (status) {
    case "reorder":
      return `Auto-order ${Math.max(sku.reorderPoint * 2 - sku.onHand, sku.reorderPoint)} units from ${sku.vendor} (lead ${sku.leadTimeDays}d).`;
    case "low":
      return `Only ${sku.daysOfSupply.toFixed(1)} days of supply — expedite next PO with ${sku.vendor}.`;
    case "overstock":
      return `${sku.daysOfSupply.toFixed(0)} days on hand. Slow the next PO or run a promo to move product.`;
    case "slow":
      return `Movement down ${Math.abs(sku.delta).toFixed(1)}% — review facings and re-price to reactivate.`;
    default:
      return `On target. Keep current allocation and reorder cadence.`;
  }
}

function categoryDescription(name: string) {
  return CATEGORIES.find((c) => c.name === name)?.description ?? "";
}

// Build a flat catalog by iterating SALES_DATA
const rawSkuMap = new Map<
  string,
  {
    sku: string;
    name: string;
    category: string;
    revenue: number;
    unitsSold: number;
    deltaSum: number;
    count: number;
    storeDistribution: SkuStore[];
  }
>();

for (const cat of SALES_DATA) {
  for (const store of cat.stores) {
    for (const k of store.skus) {
      const rec = rawSkuMap.get(k.sku);
      if (rec) {
        rec.revenue += k.revenue;
        rec.unitsSold += k.units;
        rec.deltaSum += k.delta;
        rec.count += 1;
        rec.storeDistribution.push({
          storeId: store.id,
          storeName: store.name,
          region: store.region,
          unitsSold: k.units,
          revenue: k.revenue,
        });
      } else {
        rawSkuMap.set(k.sku, {
          sku: k.sku,
          name: k.name,
          category: cat.name,
          revenue: k.revenue,
          unitsSold: k.units,
          deltaSum: k.delta,
          count: 1,
          storeDistribution: [
            {
              storeId: store.id,
              storeName: store.name,
              region: store.region,
              unitsSold: k.units,
              revenue: k.revenue,
            },
          ],
        });
      }
    }
  }
}

export const SKUS: SkuDetail[] = Array.from(rawSkuMap.values())
  .map((r, i) => {
    const meta = OVERLAY[r.sku] ?? FALLBACK;
    const avgDelta = +(r.deltaSum / r.count).toFixed(1);
    const avgPrice = r.unitsSold > 0 ? +(r.revenue / r.unitsSold).toFixed(2) : 0;
    const velocity = +(r.unitsSold / 30).toFixed(2);
    const daysOfSupply = velocity > 0 ? +(meta.onHand / velocity).toFixed(1) : 999;

    const partial: Omit<SkuDetail, "status" | "action"> = {
      sku: r.sku,
      name: r.name,
      category: r.category,
      categoryDescription: categoryDescription(r.category),
      unit: meta.unit,
      vendor: meta.vendor,
      leadTimeDays: meta.leadTimeDays,
      margin: meta.margin,
      revenue: r.revenue,
      unitsSold: r.unitsSold,
      avgPrice,
      delta: avgDelta,
      onHand: meta.onHand,
      onOrder: meta.onHand < meta.reorderPoint ? Math.round(meta.reorderPoint * 1.5) : 0,
      reorderPoint: meta.reorderPoint,
      velocity,
      daysOfSupply,
      trend30d: build30dTrend(r.revenue, avgDelta, i),
      storeDistribution: r.storeDistribution.sort((a, b) => b.revenue - a.revenue),
    };
    const status = classifyStatus({
      daysOfSupply,
      onHand: partial.onHand,
      reorderPoint: partial.reorderPoint,
      delta: partial.delta,
    });
    const action = buildAction(status, { ...partial, status, action: "" });
    return { ...partial, status, action };
  })
  .sort((a, b) => b.revenue - a.revenue);

export const SKU_CATEGORIES = Array.from(new Set(SKUS.map((s) => s.category)));

export function getSku(id: string): SkuDetail | undefined {
  return SKUS.find((s) => s.sku === id);
}
