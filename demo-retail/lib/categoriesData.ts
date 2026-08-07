// Category-manager view data. For each category, aggregate across all stores
// to produce a rich card: top SKUs, best store, 14-day trend, health signal.

import { SALES_DATA } from "./salesData";

export type CategoryHealth = "strong" | "watch" | "action";

export type CategoryCardData = {
  name: string;
  description: string;
  revenue: number;
  orders: number;
  margin: number;
  delta: number;
  topSkus: Array<{ sku: string; name: string; revenue: number; delta: number }>;
  bestStore: { name: string; region: string; revenue: number; delta: number };
  worstStore: { name: string; region: string; revenue: number; delta: number };
  trend14d: number[];
  health: CategoryHealth;
  headline: string; // one-line manager takeaway
};

// A deterministic 14-day sparkline derived from category revenue + delta so it
// bends the direction the delta implies.
function build14d(revenue: number, delta: number): number[] {
  const base = revenue / 30; // daily-ish
  const bend = delta / 100; // fractional
  const out: number[] = [];
  for (let d = 0; d < 14; d++) {
    const t = d / 13;
    const drift = 1 + bend * (t - 0.5); // grows/shrinks toward the end
    const wobble = Math.sin(d * 1.7 + revenue) * 0.05;
    out.push(+((base * (drift + wobble))).toFixed(0));
  }
  return out;
}

function classifyHealth(delta: number, margin: number): CategoryHealth {
  if (delta <= -5) return "action";
  if (delta < 0 || margin < 0.24) return "watch";
  return "strong";
}

function headline(name: string, delta: number, margin: number, worstStore: string): string {
  if (delta <= -5) {
    return `${name} down ${Math.abs(delta).toFixed(1)}% — biggest drag at ${worstStore}. Needs intervention this week.`;
  }
  if (delta < 0) {
    return `${name} softening ${Math.abs(delta).toFixed(1)}%. Watch multi-buy promotions and endcap placement.`;
  }
  if (margin < 0.24) {
    return `${name} growing ${delta.toFixed(1)}% but margin compressed at ${(margin * 100).toFixed(0)}%. Review vendor terms.`;
  }
  return `${name} growing ${delta.toFixed(1)}% with healthy ${(margin * 100).toFixed(0)}% margin. Protect the space.`;
}

export const CATEGORY_CARDS: CategoryCardData[] = SALES_DATA.map((cat) => {
  // Top 3 SKUs across all stores (aggregate)
  const skuMap = new Map<
    string,
    { sku: string; name: string; revenue: number; deltaSum: number; count: number }
  >();
  for (const store of cat.stores) {
    for (const k of store.skus) {
      const existing = skuMap.get(k.sku);
      if (existing) {
        existing.revenue += k.revenue;
        existing.deltaSum += k.delta;
        existing.count += 1;
      } else {
        skuMap.set(k.sku, {
          sku: k.sku,
          name: k.name,
          revenue: k.revenue,
          deltaSum: k.delta,
          count: 1,
        });
      }
    }
  }
  const topSkus = Array.from(skuMap.values())
    .map((s) => ({
      sku: s.sku,
      name: s.name,
      revenue: s.revenue,
      delta: +(s.deltaSum / s.count).toFixed(1),
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 3);

  // Best and worst store for this category
  const storesSorted = [...cat.stores].sort((a, b) => b.revenue - a.revenue);
  const best = storesSorted[0];
  const worst = [...cat.stores].sort((a, b) => a.delta - b.delta)[0];

  const health = classifyHealth(cat.delta, cat.margin);
  const head = headline(cat.name, cat.delta, cat.margin, worst.name);

  return {
    name: cat.name,
    description: cat.description,
    revenue: cat.revenue,
    orders: cat.orders,
    margin: cat.margin,
    delta: cat.delta,
    topSkus,
    bestStore: {
      name: best.name,
      region: best.region,
      revenue: best.revenue,
      delta: best.delta,
    },
    worstStore: {
      name: worst.name,
      region: worst.region,
      revenue: worst.revenue,
      delta: worst.delta,
    },
    trend14d: build14d(cat.revenue, cat.delta),
    health,
    headline: head,
  };
});
