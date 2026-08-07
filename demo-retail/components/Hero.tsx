"use client";

import { motion } from "framer-motion";
import { ArrowRight, LogIn } from "lucide-react";
import { ChatPreview } from "./ChatPreview";

const rise = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
};

export function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-24 h-[600px] w-[600px] rounded-full"
        style={{
          background:
            "radial-gradient(circle, rgba(4,120,87,0.14) 0%, transparent 62%)",
        }}
      />

      <div className="relative mx-auto grid max-w-6xl gap-10 px-4 pb-16 pt-8 md:grid-cols-[1fr_1.05fr] md:gap-12 md:px-8 md:pb-24 md:pt-16 lg:gap-16">
        <div className="flex flex-col">
          <motion.span
            {...rise}
            transition={{ duration: 0.5, delay: 0.05 }}
            className="mb-4 inline-flex w-fit items-center gap-2 rounded-full border border-gold-600/25 bg-gold-600/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-gold-700 md:text-[11px]"
          >
            Retail Intelligence
          </motion.span>

          <motion.h1
            {...rise}
            transition={{ duration: 0.6, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="font-serif text-4xl font-semibold leading-[1.03] tracking-tight text-slate-900 md:text-6xl"
            style={{ fontSize: "clamp(2rem, 6vw, 3.5rem)" }}
          >
            Ask your grocery data{" "}
            <em className="not-italic text-emerald-700 md:italic">anything.</em>
          </motion.h1>

          <motion.p
            {...rise}
            transition={{ duration: 0.55, delay: 0.2 }}
            className="mt-4 max-w-lg text-sm leading-relaxed text-slate-700 md:mt-6 md:text-base"
          >
            Upload one week of POS. Savaant reads your categories, stores, and SKUs — then answers
            questions in plain English. No SQL, no dashboards nobody opens.
          </motion.p>

          <motion.div
            {...rise}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="mt-6 flex flex-col gap-3 sm:flex-row md:mt-8"
          >
            <a
              href="/try"
              className="group inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-emerald-700 to-emerald-900 px-5 py-3.5 text-sm font-bold text-white shadow-emerald-glow transition hover:-translate-y-0.5 hover:shadow-[0_18px_36px_rgba(4,120,87,0.4)] sm:text-base"
            >
              Try it on your data
              <ArrowRight
                size={16}
                strokeWidth={2.5}
                className="transition-transform group-hover:translate-x-0.5"
              />
            </a>
            <a
              href="/login"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-900/10 bg-white px-5 py-3.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-25 sm:text-base"
            >
              <LogIn size={16} strokeWidth={2} />
              Log in
            </a>
          </motion.div>
        </div>

        <ChatPreview />
      </div>
    </section>
  );
}
