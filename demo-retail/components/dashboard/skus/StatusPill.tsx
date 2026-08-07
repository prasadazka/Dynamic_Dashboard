import { AlertOctagon, Check, PackageMinus, Snowflake, TrendingDown } from "lucide-react";
import clsx from "clsx";
import type { SkuStatus } from "@/lib/skusData";

const STYLES: Record<
  SkuStatus,
  { label: string; icon: typeof Check; bg: string; text: string }
> = {
  reorder: { label: "Reorder", icon: AlertOctagon, bg: "bg-red-50", text: "text-red-700" },
  low: { label: "Low stock", icon: PackageMinus, bg: "bg-gold-500/12", text: "text-gold-700" },
  overstock: { label: "Overstock", icon: Snowflake, bg: "bg-sky-50", text: "text-sky-700" },
  slow: { label: "Slow mover", icon: TrendingDown, bg: "bg-gold-500/12", text: "text-gold-700" },
  healthy: { label: "Healthy", icon: Check, bg: "bg-emerald-50", text: "text-emerald-700" },
};

export function StatusPill({ status }: { status: SkuStatus }) {
  const s = STYLES[status];
  const Icon = s.icon;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold",
        s.bg,
        s.text
      )}
    >
      <Icon size={10} strokeWidth={2.5} />
      {s.label}
    </span>
  );
}
