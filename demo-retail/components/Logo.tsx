import { Sparkles } from "lucide-react";
import clsx from "clsx";

export function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dims = {
    sm: { box: "h-6 w-6 rounded-md", icon: 12, text: "text-sm" },
    md: { box: "h-7 w-7 rounded-lg", icon: 15, text: "text-base" },
    lg: { box: "h-9 w-9 rounded-xl", icon: 18, text: "text-lg" },
  }[size];

  return (
    <div className="flex items-center gap-2">
      <span
        className={clsx(
          dims.box,
          "inline-flex items-center justify-center bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft"
        )}
      >
        <Sparkles size={dims.icon} strokeWidth={2.25} />
      </span>
      <span className={clsx("font-extrabold tracking-tight", dims.text)}>Savaant</span>
    </div>
  );
}
