"use client";

import { MapPin, RefreshCw, Store as StoreIcon } from "lucide-react";
import { STORE_OPS } from "@/lib/storesData";

type Props = {
  value: string;
  onChange: (id: string) => void;
  updatedAt: string;
};

export function StoreSelector({ value, onChange, updatedAt }: Props) {
  const current = STORE_OPS.find((s) => s.id === value) ?? STORE_OPS[0];
  const updated = formatUpdated(updatedAt);

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-900/5 bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:flex-row md:items-center md:gap-4 md:p-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-700 to-emerald-900 text-white shadow-emerald-soft">
          <StoreIcon size={18} strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Viewing store
          </div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <div className="relative">
              <select
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className="appearance-none rounded-lg border border-slate-900/10 bg-slate-25 py-1 pl-2.5 pr-8 font-serif text-lg font-semibold tracking-tight text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10 md:text-xl"
              >
                {STORE_OPS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <svg
                width="10"
                height="10"
                viewBox="0 0 10 10"
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M2 4l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
          <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
            <MapPin size={11} strokeWidth={2} />
            {current.region} region
          </div>
        </div>
      </div>

      <div className="md:ml-auto md:flex md:items-center md:gap-3">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <RefreshCw size={11} strokeWidth={2} />
          Updated {updated}
        </div>
      </div>
    </section>
  );
}

function formatUpdated(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  } catch {
    return "moments ago";
  }
}
