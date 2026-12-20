import Link from "next/link";

export function LedgerLogo() {
  return (
    <Link
      href="/"
      aria-label="True Ledger home"
      className="text-2xl sm:text-3xl font-serif italic font-bold tracking-tight text-slate-900 hover:opacity-80 transition inline-flex items-start"
    >
      <span>Ledger</span>
      <sup className="text-base sm:text-lg font-sans not-italic font-extrabold text-emerald-600 ml-0.5 -mt-0.5">
        +
      </sup>
    </Link>
  );
}
