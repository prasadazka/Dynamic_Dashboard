import { Logo } from "./Logo";

export function Footer() {
  return (
    <footer className="border-t border-slate-900/5 bg-white/40">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-5 text-xs text-slate-600 sm:flex-row md:px-8">
        <Logo size="sm" />
        <div className="flex items-center gap-4">
          <span>© 2026 Savaant</span>
          <a href="/privacy" className="hover:text-slate-900">
            Privacy
          </a>
          <a href="/contact" className="hover:text-slate-900">
            Contact
          </a>
        </div>
      </div>
    </footer>
  );
}
