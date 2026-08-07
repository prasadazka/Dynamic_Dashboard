// Demo data for the Savaant grocery dashboard.
// Values are static and hand-tuned to tell a coherent story:
// strong overall growth, with Frozen and Bakery softening basket size.

export const KPIS = [
  {
    key: "revenue",
    label: "Revenue",
    value: "$2.42M",
    delta: 12.4,
    deltaSuffix: "%",
    spark: [42, 48, 45, 55, 52, 60, 58, 68, 65, 72, 78, 75, 88, 92],
  },
  {
    key: "baskets",
    label: "Baskets",
    value: "18,204",
    delta: 8.1,
    deltaSuffix: "%",
    spark: [30, 36, 34, 42, 40, 48, 46, 52, 55, 60, 64, 62, 70, 74],
  },
  {
    key: "basket-avg",
    label: "Basket avg",
    value: "$132.85",
    delta: 3.9,
    deltaSuffix: "%",
    spark: [70, 68, 72, 70, 75, 73, 78, 76, 80, 82, 78, 84, 86, 88],
  },
  {
    key: "sell-through",
    label: "Sell-through",
    value: "87.2%",
    delta: 2.1,
    deltaSuffix: "pt",
    spark: [60, 62, 65, 63, 68, 70, 72, 70, 75, 78, 80, 82, 84, 87],
  },
] as const;

// 30 daily data points, two series
export const REVENUE_TREND = {
  days: Array.from({ length: 30 }, (_, i) => i + 1),
  online: [
    42, 48, 45, 52, 58, 60, 55, 62, 68, 65, 70, 72, 68, 75, 80, 78, 82, 88, 85, 90, 92, 88, 94,
    98, 95, 100, 105, 108, 112, 118,
  ],
  store: [
    38, 40, 42, 45, 48, 50, 48, 52, 55, 58, 60, 58, 62, 65, 68, 70, 68, 72, 75, 78, 76, 80, 82,
    85, 88, 86, 90, 92, 95, 98,
  ],
};

export const CATEGORIES = [
  {
    name: "Produce",
    description: "Fresh fruits & vegetables",
    revenue: 482300,
    delta: 8.4,
    share: 100,
  },
  {
    name: "Dairy",
    description: "Milk, cheese, yogurt, butter",
    revenue: 421800,
    delta: 6.2,
    share: 87,
  },
  {
    name: "Meat & Seafood",
    description: "Fresh & counter-cut proteins",
    revenue: 388400,
    delta: 11.7,
    share: 80,
  },
  {
    name: "Beverages",
    description: "Non-alcoholic drinks & juices",
    revenue: 312900,
    delta: 5.1,
    share: 65,
  },
  {
    name: "Pantry",
    description: "Shelf-stable staples (oils, grains, canned)",
    revenue: 268100,
    delta: 3.8,
    share: 55,
  },
  {
    name: "Deli",
    description: "Prepared foods, cured meats, specialty cheese",
    revenue: 214600,
    delta: 2.4,
    share: 44,
  },
  {
    name: "Bakery",
    description: "Bread, pastries, cakes (in-store baked)",
    revenue: 168400,
    delta: -4.9,
    share: 35,
  },
  {
    name: "Frozen",
    description: "Frozen meals, veg, desserts & ice cream",
    revenue: 142900,
    delta: -9.3,
    share: 30,
  },
] as const;

export const STORES = [
  { id: "12", name: "Riverside · Store 12", revenue: 384200, delta: 14.2, share: 100 },
  { id: "04", name: "Westgate · Store 04", revenue: 342100, delta: 11.8, share: 89 },
  { id: "27", name: "Hilltop · Store 27", revenue: 298600, delta: -3.4, share: 78 },
  { id: "18", name: "Lakefront · Store 18", revenue: 276400, delta: 9.1, share: 72 },
  { id: "33", name: "Northline · Store 33", revenue: 241800, delta: 6.7, share: 63 },
  { id: "09", name: "Midtown · Store 09", revenue: 218300, delta: 4.2, share: 57 },
] as const;

export const TOP_SKUS = [
  { sku: "SKU-40218", name: "Organic Whole Milk · 1gal", category: "Dairy", revenue: 42800, delta: 18.4 },
  { sku: "SKU-77012", name: "Grass-fed Ground Beef · 1lb", category: "Meat & Seafood", revenue: 39100, delta: 22.1 },
  { sku: "SKU-11304", name: "Hass Avocados · 4ct", category: "Produce", revenue: 34600, delta: 12.6 },
  { sku: "SKU-88541", name: "Sparkling Water · 12pk", category: "Beverages", revenue: 28900, delta: 9.3 },
  { sku: "SKU-52240", name: "Sourdough Loaf · 24oz", category: "Bakery", revenue: 18200, delta: -8.7 },
  { sku: "SKU-63102", name: "Frozen Pizza Party Pack", category: "Frozen", revenue: 15400, delta: -14.2 },
] as const;

export const RECENT_QUESTIONS = [
  "Which categories dropped basket size last week?",
  "Compare Store 12 vs Store 27 on Frozen SKUs",
  "What's driving the Meat & Seafood spike?",
  "Show me SKUs with margin below 15%",
] as const;
