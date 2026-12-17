"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import Link from "next/link";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
} from "lucide-react";

const rise = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
};

const DEMO_EMAIL = "biz-ops@azkashine.com";
const DEMO_PASSWORD = "savaant-demo";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState(DEMO_EMAIL);
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit: React.FormEventHandler<HTMLFormElement> = async (e) => {
    e.preventDefault();
    if (!email || !password) {
      setError("Enter your email and password.");
      return;
    }
    setError(null);
    setSubmitting(true);
    await new Promise((r) => setTimeout(r, 800));
    router.push("/dashboard");
  };

  return (
    <div>
      <motion.div {...rise} transition={{ duration: 0.5 }}>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-slate-900 md:text-4xl">
          Welcome back.
        </h1>
        <p className="mt-2 text-sm text-slate-600 md:text-base">
          Sign in to your Savaant workspace.
        </p>
      </motion.div>

      <motion.form
        {...rise}
        transition={{ duration: 0.5, delay: 0.1 }}
        onSubmit={onSubmit}
        className="mt-8 flex flex-col gap-4"
        noValidate
      >
        <div>
          <label htmlFor="email" className="mb-1.5 block text-xs font-semibold text-slate-700">
            Work email
          </label>
          <div className="relative">
            <Mail
              size={16}
              strokeWidth={2}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@grocer.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-900/10 bg-white pl-10 pr-3.5 py-3 text-[15px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-700 focus:ring-4 focus:ring-emerald-700/10"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="text-xs font-semibold text-slate-700">
              Password
            </label>
            <Link
              href="/forgot"
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
            >
              Forgot?
            </Link>
          </div>
          <div className="relative">
            <Lock
              size={16}
              strokeWidth={2}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-900/10 bg-white pl-10 pr-11 py-3 text-[15px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-700 focus:ring-4 focus:ring-emerald-700/10"
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            >
              {showPassword ? <EyeOff size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
            </button>
          </div>
        </div>

        {error && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            {error}
          </motion.p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="group mt-1 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-emerald-700 to-emerald-900 px-5 py-3.5 text-sm font-bold text-white shadow-emerald-glow transition hover:-translate-y-0.5 hover:shadow-[0_18px_36px_rgba(4,120,87,0.4)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
        >
          {submitting ? (
            <>
              <Loader2 size={16} strokeWidth={2.5} className="animate-spin" />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <ArrowRight
                size={16}
                strokeWidth={2.5}
                className="transition-transform group-hover:translate-x-0.5"
              />
            </>
          )}
        </button>
      </motion.form>

      {/* Divider */}
      <motion.div
        {...rise}
        transition={{ duration: 0.5, delay: 0.2 }}
        className="my-6 flex items-center gap-3"
      >
        <div className="h-px flex-1 bg-slate-900/10" />
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          or continue with
        </span>
        <div className="h-px flex-1 bg-slate-900/10" />
      </motion.div>

      {/* SSO */}
      <motion.div
        {...rise}
        transition={{ duration: 0.5, delay: 0.25 }}
        className="grid grid-cols-2 gap-3"
      >
        <SsoButton provider="google" />
        <SsoButton provider="microsoft" />
      </motion.div>

      <motion.p
        {...rise}
        transition={{ duration: 0.5, delay: 0.35 }}
        className="mt-8 text-center text-xs text-slate-600"
      >
        Don&apos;t have an account?{" "}
        <Link href="/" className="font-semibold text-emerald-700 hover:text-emerald-900">
          Book a demo
        </Link>
      </motion.p>
    </div>
  );
}

function SsoButton({ provider }: { provider: "google" | "microsoft" }) {
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-900/10 bg-white px-4 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-25"
    >
      {provider === "google" ? <GoogleMark /> : <MicrosoftMark />}
      {provider === "google" ? "Google" : "Microsoft"}
    </button>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.83Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.83C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
      <path fill="#F25022" d="M2 2h9.5v9.5H2z" />
      <path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z" />
      <path fill="#00A4EF" d="M2 12.5h9.5V22H2z" />
      <path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z" />
    </svg>
  );
}
