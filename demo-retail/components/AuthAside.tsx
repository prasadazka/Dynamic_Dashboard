"use client";

import { motion } from "framer-motion";
import { Sparkles, MessageSquare } from "lucide-react";

export function AuthAside() {
  return (
    <>
      {/* Ambient gradients */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 20% 15%, rgba(16,185,129,0.35), transparent 50%), radial-gradient(circle at 85% 90%, rgba(184,134,11,0.18), transparent 50%)",
        }}
      />

      {/* Grid overlay */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      <div className="relative flex h-full flex-col justify-between p-10 xl:p-14">
        <div className="flex items-center gap-2 text-emerald-100">
          <Sparkles size={16} strokeWidth={2.25} className="text-gold-400" />
          <span className="text-[11px] font-bold uppercase tracking-widest">
            Retail Intelligence
          </span>
        </div>

        <div>
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="font-serif text-4xl font-semibold leading-[1.05] tracking-tight text-white xl:text-5xl"
          >
            Ask your grocery data{" "}
            <em className="italic text-gold-400">anything.</em>
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.15 }}
            className="mt-4 max-w-md text-sm leading-relaxed text-emerald-100/80 xl:text-base"
          >
            Plain-English answers over your POS, categories, and stores. No SQL, no waiting on the
            data team.
          </motion.p>

          {/* Floating example card */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="mt-8 rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-md xl:mt-10 xl:p-5"
          >
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-emerald-100/70">
              <MessageSquare size={12} strokeWidth={2.25} />
              Savaant · Ask
            </div>
            <p className="font-serif text-base italic text-white xl:text-lg">
              &ldquo;Which categories dropped basket size last week?&rdquo;
            </p>
            <p className="mt-3 text-xs leading-relaxed text-emerald-100/80 xl:text-sm">
              <strong className="text-gold-400">Frozen</strong> and{" "}
              <strong className="text-gold-400">Bakery</strong> pulled basket size down — 19% at
              Store 12 and 27.
            </p>
          </motion.div>
        </div>

        <p className="text-[11px] text-emerald-100/50">
          © 2026 Savaant · SOC 2 Type II in progress
        </p>
      </div>
    </>
  );
}
