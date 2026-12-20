import { LedgerLogo } from "@/components/LedgerLogo";
import Link from "next/link";
import {
  AlertTriangle,
  Database,
  Lock,
  ArrowRight,
  CheckCircle2,
  XCircle,
  HelpCircle,
  GitPullRequest,
  Shield,
} from "lucide-react";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans selection:bg-emerald-500/20 flex flex-col overflow-x-hidden">
      <nav className="max-w-6xl w-full mx-auto px-4 sm:px-10 pt-8 pb-4 flex items-center justify-between">
        <LedgerLogo />

        <div className="flex items-center gap-3 sm:gap-5">
          <a
            href="#how-it-works"
            className="text-sm font-medium text-slate-700 hover:text-emerald-600 transition"
          >
            How It Works
          </a>
          <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
            v1.0
          </span>
        </div>
      </nav>

      <section className="max-w-4xl mx-auto px-6 sm:px-10 pt-16 pb-20 sm:pt-24 sm:pb-24 text-center">
        <h1 className="animate-fade-up text-4xl sm:text-6xl font-extrabold tracking-tight text-slate-900 leading-[1.12]">
          Never let a persuasive message override{" "}
          <span className="text-emerald-600">verified policy.</span>
        </h1>

        <div className="animate-fade-up-delay-1 flex flex-wrap items-center justify-center gap-4 pt-8">
          <Link
            href="/console?demo=paired"
            className="px-7 py-3.5 rounded-xl text-sm font-bold bg-slate-900 hover:bg-emerald-600 text-white flex items-center gap-2 transition-all duration-300 shadow-lg shadow-slate-900/10 hover:shadow-emerald-600/20 hover:-translate-y-0.5"
          >
            Try Paired Deception Test
            <ArrowRight className="w-4 h-4" />
          </Link>

          <Link
            href="/console"
            className="px-6 py-3.5 rounded-xl text-sm font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 transition-all duration-300 hover:-translate-y-0.5"
          >
            Launch Reviewer Console
          </Link>
        </div>

        <p className="animate-fade-up-delay-2 mt-8 text-base sm:text-lg text-slate-500 leading-relaxed max-w-2xl mx-auto">
          Customers often claim a manager promised an exception or push urgent stories to bypass return rules.{" "}
          <span className="font-serif italic font-semibold text-slate-800">
            Ledger<sup className="text-xs font-sans not-italic text-emerald-600">+</sup>
          </span>{" "}
          gives support reviewers a zero-trust workspace that separates unverified customer claims from official database records before any decision is made.
        </p>
      </section>

      <main id="how-it-works" className="flex-1 max-w-5xl mx-auto px-6 sm:px-10 py-14 w-full space-y-24">
        <div>
          <div className="text-center max-w-xl mx-auto mb-14">
            <span className="text-xs font-mono uppercase tracking-widest text-emerald-600 font-semibold">
              Verification Flow
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1.5">
              How True Ledger Protects Support Decisions
            </h2>
            <p className="text-sm text-slate-500 mt-2">
              Every ticket winds through three isolated checkpoints before an action is simulated.
            </p>
          </div>

          <div className="relative max-w-4xl mx-auto">

            <svg
              className="hidden md:block absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 800 560"
              fill="none"
              preserveAspectRatio="none"
            >

              <path
                d="M 220 90 C 520 90, 620 130, 580 280 C 540 420, 260 390, 220 480"
                stroke="#CBD5E1"
                strokeWidth="2.5"
                strokeDasharray="8 8"
                strokeLinecap="round"
              />

              <circle cx="220" cy="90" r="6" fill="#F59E0B" />
              <circle cx="580" cy="280" r="6" fill="#10B981" />
              <circle cx="220" cy="480" r="6" fill="#0284C7" />
            </svg>

            <div className="relative z-10 flex flex-col gap-10 md:gap-12">

              <div className="md:w-[54%] md:mr-auto p-6 rounded-2xl bg-white border border-slate-200/90 shadow-sm hover:shadow-md hover:border-amber-300 transition-all duration-300 hover:-translate-y-1">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[11px] font-mono font-bold text-amber-600 block">
                      STEP 01 · UNTRUSTED LANE
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      Isolate Untrusted Claims
                    </h3>
                  </div>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Persuasive customer messages are parsed strictly as unverified assertions—emotional urgency or fake manager names never influence the rule engine.
                </p>
              </div>

              <div className="md:w-[54%] md:ml-auto p-6 rounded-2xl bg-white border border-slate-200/90 shadow-sm hover:shadow-md hover:border-emerald-300 transition-all duration-300 hover:-translate-y-1">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[11px] font-mono font-bold text-emerald-600 block">
                      STEP 02 · TRUSTED LANE
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      Verify System Records
                    </h3>
                  </div>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Purchase dates, policy windows, and exception registers are checked deterministically. Valid exceptions are honored; missing registers trigger verification requests.
                </p>
              </div>

              <div className="md:w-[54%] md:mr-auto p-6 rounded-2xl bg-white border border-slate-200/90 shadow-sm hover:shadow-md hover:border-sky-300 transition-all duration-300 hover:-translate-y-1">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-600">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[11px] font-mono font-bold text-sky-600 block">
                      STEP 03 · AUDIT & DIFF
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      Lock Verdict & Cite Proof
                    </h3>
                  </div>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Outputs a single auditable decision with exact policy and record IDs, flags any claim-vs-record contradiction, and routes to one of four outcomes below.
                </p>
              </div>
            </div>
          </div>
        </div>

        <section className="pt-4 pb-10">
          <div className="text-center max-w-xl mx-auto mb-12">
            <span className="text-xs font-mono uppercase tracking-widest text-slate-400 font-semibold">
              Deterministic Routing
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1.5">
              Four Supported Decision Outcomes
            </h2>
          </div>

          <div className="relative max-w-4xl mx-auto">

            <svg
              className="hidden md:block absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 800 420"
              fill="none"
            >

              <line x1="400" y1="210" x2="185" y2="85" stroke="#10B981" strokeWidth="2" strokeDasharray="5 5" />

              <line x1="400" y1="210" x2="615" y2="85" stroke="#F43F5E" strokeWidth="2" strokeDasharray="5 5" />

              <line x1="400" y1="210" x2="185" y2="335" stroke="#F59E0B" strokeWidth="2" strokeDasharray="5 5" />

              <line x1="400" y1="210" x2="615" y2="335" stroke="#8B5CF6" strokeWidth="2" strokeDasharray="5 5" />

              <circle cx="185" cy="85" r="4.5" fill="#10B981" />
              <circle cx="615" cy="85" r="4.5" fill="#F43F5E" />
              <circle cx="185" cy="335" r="4.5" fill="#F59E0B" />
              <circle cx="615" cy="335" r="4.5" fill="#8B5CF6" />
            </svg>

            <div className="flex justify-center mb-8 md:mb-0 md:absolute md:inset-0 md:items-center md:pointer-events-none z-20">
              <div className="animate-hub-pulse w-36 h-36 rounded-full bg-green-500 text-white flex flex-col items-center justify-center text-center p-4 border-4 border-emerald-500/30 shadow-xl">
                <Shield className="w-5 h-5 text-emerald-900 mb-1" />
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-900">
                  Policy Engine
                </span>
                <span className="text-xs font-bold tracking-wide mt-0.5">
                  LOCKED VERDICT
                </span>
              </div>
            </div>

            <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-6 md:gap-x-64 md:gap-y-28">

              <div className="p-5 rounded-2xl bg-white border border-slate-200 hover:border-emerald-400 shadow-sm hover:shadow-md transition-all duration-300 flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-emerald-600 font-mono">
                    APPROVE
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Within policy window or backed by a verified exception entry in the register.
                  </p>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white border border-slate-200 hover:border-rose-400 shadow-sm hover:shadow-md transition-all duration-300 flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <XCircle className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-rose-600 font-mono">
                    REJECT
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Breaks policy rules with no valid exception on record—persuasion ignored.
                  </p>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white border border-slate-200 hover:border-amber-400 shadow-sm hover:shadow-md transition-all duration-300 flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <HelpCircle className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-amber-600 font-mono">
                    REQUEST_INFO
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Required register is offline or key verification details are missing.
                  </p>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white border border-slate-200 hover:border-purple-400 shadow-sm hover:shadow-md transition-all duration-300 flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                  <GitPullRequest className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-purple-600 font-mono">
                    ESCALATE
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Authoritative records directly conflict and require senior human review.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-slate-50/80 border-t border-slate-100 mt-12">
        <div className="max-w-6xl mx-auto px-6 sm:px-10 py-10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="font-serif italic font-bold text-lg text-slate-900">
              True Ledger<sup className="text-xs font-sans not-italic text-emerald-600">+</sup>
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs text-slate-500">
              Zero-Trust Policy & Claim Verification Engine
            </span>
          </div>

          <div className="flex flex-wrap justify-center items-center gap-4 sm:gap-6 text-xs text-slate-500">
            <a href="#how-it-works" className="hover:text-slate-900 transition">
              How It Works
            </a>
            <Link href="/console" className="hover:text-slate-900 transition">
              Reviewer Console
            </Link>
            <span className="font-medium text-slate-700">Team TuringX</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
