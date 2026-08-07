"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import clsx from "clsx";
import { Logo } from "./Logo";

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <motion.header
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className={clsx(
          "sticky top-0 z-40 transition-all",
          scrolled
            ? "bg-slate-100/80 backdrop-blur-md border-b border-slate-900/5"
            : "bg-transparent"
        )}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 md:px-8 md:py-4">
          <Logo />

          <nav className="hidden items-center gap-3 md:flex">
            <a
              href="/login"
              className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-900 transition hover:bg-white/50"
            >
              Log in
            </a>
            <a
              href="/try"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-700 to-emerald-900 px-4 py-2.5 text-sm font-bold text-white shadow-emerald-soft transition hover:shadow-emerald-glow"
            >
              Try it on your data
              <ArrowRight size={14} strokeWidth={2.5} />
            </a>
          </nav>

          <button
            aria-label="Open menu"
            onClick={() => setOpen(true)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-900/10 bg-white/70 md:hidden"
          >
            <Menu size={20} strokeWidth={2} />
          </button>
        </div>
      </motion.header>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm md:hidden"
            onClick={() => setOpen(false)}
          >
            <motion.div
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -20, opacity: 0 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-x-3 top-3 rounded-2xl bg-slate-100 p-4 shadow-card-lift"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between">
                <Logo />
                <button
                  aria-label="Close menu"
                  onClick={() => setOpen(false)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-900/10 bg-white"
                >
                  <X size={20} strokeWidth={2} />
                </button>
              </div>
              <div className="flex flex-col gap-2">
                <a
                  href="/login"
                  className="rounded-xl bg-white px-4 py-3 text-center text-sm font-semibold text-slate-900 border border-slate-900/10"
                >
                  Log in
                </a>
                <a
                  href="/try"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-emerald-700 to-emerald-900 px-4 py-3 text-sm font-bold text-white shadow-emerald-soft"
                >
                  Try it on your data
                  <ArrowRight size={14} strokeWidth={2.5} />
                </a>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
