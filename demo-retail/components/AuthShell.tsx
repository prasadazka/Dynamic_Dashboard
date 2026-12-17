import Link from "next/link";
import { Logo } from "./Logo";

export function AuthShell({
  children,
  aside,
}: {
  children: React.ReactNode;
  aside: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* Form side */}
      <div className="relative flex flex-col">
        <header className="flex items-center justify-between px-4 py-4 md:px-8 md:py-6">
          <Link href="/" aria-label="Savaant home">
            <Logo />
          </Link>
          <Link
            href="/"
            className="text-xs font-semibold text-slate-600 transition hover:text-slate-900 md:text-sm"
          >
            ← Back to home
          </Link>
        </header>
        <main className="flex flex-1 items-center justify-center px-4 pb-10 md:px-8">
          <div className="w-full max-w-md">{children}</div>
        </main>
      </div>

      {/* Aside — desktop only */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900 lg:block">
        {aside}
      </div>
    </div>
  );
}
