// Prefilled Q → A + chart pairs for the Ask widget.
// Charts render as bars (single series) or grouped-bars (two series).

export type ChartBar = {
  label: string;
  value: number;
  highlight?: "positive" | "negative";
};

export type ChartData =
  | {
      type: "bars";
      title: string;
      unit: string;
      bars: ChartBar[];
    }
  | {
      type: "grouped-bars";
      title: string;
      unit: string;
      groups: Array<{
        label: string;
        primary: number;
        secondary: number;
      }>;
      primaryLabel: string;
      secondaryLabel: string;
    };

export type ChatResponse = {
  id: string;
  question: string;
  answer: string; // supports **bold**
  chart?: ChartData;
  drill: string[]; // follow-up quick prompts
};

export const RESPONSES: ChatResponse[] = [
  {
    id: "basket-size",
    question: "Which categories dropped basket size last week?",
    answer:
      "**Frozen** and **Bakery** pulled basket size down. Frozen basket avg fell from **$18.40 to $14.90 (−19%)**, driven by fewer multi-buy purchases at Store 12 and 27. Bakery softened 8% after the sourdough overbake on Tuesday.",
    chart: {
      type: "bars",
      title: "Avg basket size, by category · vs prior week",
      unit: "$",
      bars: [
        { label: "Produce", value: 21.4 },
        { label: "Dairy", value: 18.2 },
        { label: "Deli", value: 22.6 },
        { label: "Frozen", value: 14.9, highlight: "negative" },
        { label: "Bakery", value: 12.4, highlight: "negative" },
        { label: "Beverages", value: 16.8 },
      ],
    },
    drill: ["Break down Frozen by store", "Show the offending SKUs", "Compare to last month"],
  },
  {
    id: "store-compare",
    question: "Compare Store 12 vs Store 27 on Frozen SKUs",
    answer:
      "Store 12 sells **2.1× the Frozen volume** Store 27 does. Ice cream is the widest gap — **$8.4k at Store 12 vs $2.1k at Store 27**. Store 27's freezer end-cap has been reallocated to Beverages since the July reset — worth reversing.",
    chart: {
      type: "grouped-bars",
      title: "Frozen SKU revenue · last 30 days",
      unit: "$k",
      primaryLabel: "Store 12",
      secondaryLabel: "Store 27",
      groups: [
        { label: "Pizza Party Pack", primary: 6.2, secondary: 3.8 },
        { label: "Vanilla Ice Cream", primary: 8.4, secondary: 2.1 },
        { label: "Berry Blend", primary: 5.6, secondary: 3.2 },
      ],
    },
    drill: ["Why is ice cream weaker at Store 27?", "Show endcap history", "Suggest a reset"],
  },
  {
    id: "meat-spike",
    question: "What's driving the Meat & Seafood spike?",
    answer:
      "Meat & Seafood is up **+11.7%** month-over-month. **Grass-fed Ground Beef** leads (+22.1%) on weekend BBQ demand. **Wild Sockeye Salmon** +18.4% after the endcap promo landed. Free-range Chicken Breast is steady.",
    chart: {
      type: "bars",
      title: "Meat & Seafood SKU revenue · 30d",
      unit: "$k",
      bars: [
        { label: "Ground Beef", value: 39.1, highlight: "positive" },
        { label: "Sockeye Salmon", value: 28.7, highlight: "positive" },
        { label: "Chicken Breast", value: 24.4 },
      ],
    },
    drill: ["Show me the promo lift", "Which stores are driving this?", "Forecast next month"],
  },
  {
    id: "top-margin",
    question: "Show me my highest-margin SKUs",
    answer:
      "The 4 highest-margin SKUs are all **in-house bakery or specialty deli** items. Butter Croissants lead at **55% margin** ($7.49 shelf, $3.37 cost). Consider expanding the artisan program at Store 04 and Store 18 — both have below-average bakery mix.",
    chart: {
      type: "bars",
      title: "Gross margin · top SKUs",
      unit: "%",
      bars: [
        { label: "Croissants", value: 55, highlight: "positive" },
        { label: "Sourdough", value: 52 },
        { label: "Baguette", value: 48 },
        { label: "Kombucha", value: 46 },
      ],
    },
    drill: [
      "How does this compare to chain avg?",
      "Which stores under-index on bakery?",
      "Suggest a promo",
    ],
  },
];

// Default fallback response if the input doesn't match any known question
export const FALLBACK_RESPONSE: ChatResponse = {
  id: "fallback",
  question: "",
  answer:
    "I can answer questions about categories, stores, SKUs, margins, inventory, shrink, promotions and staffing. Try one of the suggestions — or ask about a specific SKU or store by name.",
  drill: [
    "Which categories dropped basket size last week?",
    "What's driving the Meat & Seafood spike?",
    "Show me my highest-margin SKUs",
  ],
};

export function matchResponse(input: string): ChatResponse {
  const q = input.toLowerCase();
  if (/basket size|dropped|declined/.test(q)) return RESPONSES[0];
  if (/store 12.*store 27|compare store|frozen sku/.test(q)) return RESPONSES[1];
  if (/meat|seafood|spike|salmon|beef/.test(q)) return RESPONSES[2];
  if (/margin|profit|highest/.test(q)) return RESPONSES[3];
  return FALLBACK_RESPONSE;
}
