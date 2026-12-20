import { useState } from "react";
import { AlertTriangle, Code2, Database, Lock, Play, Sliders } from "lucide-react";
import { PAIRED_SCENARIOS } from "@/lib/sample-cases";
import type { CaseInput, EvaluationOutput } from "@/lib/schemas";
import { ClaimComparison, EvaluationCard } from "./EvaluationCard";

const cases = PAIRED_SCENARIOS.flatMap(({ caseA, caseB }) => [caseA, caseB]);
const panel = "min-w-0 space-y-4 rounded-2xl border border-slate-200 border-t-4 bg-white p-5 shadow-sm [overflow-wrap:anywhere]";

type ReviewProps = {
  evaluate: (input: CaseInput) => Promise<EvaluationOutput>;
  inspect: (input: CaseInput) => void;
};

export function CaseReview({ evaluate, inspect }: ReviewProps) {
  const [input, setInput] = useState(cases[0].input);
  const [result, setResult] = useState<EvaluationOutput | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { policy_packet: policy, transaction_records: records, exception_register: register } = input;
  const online = register.status === "available";
  const approved = register.entries.length > 0;

  function changeCase(next: CaseInput) {
    setInput(next);
    setResult(null);
    setError(null);
    setHighlight(null);
  }

  function toggleException() {
    // Use the paired example's verified entry for the day-21 scenario.
    const demo = PAIRED_SCENARIOS[0].caseB.input;
    const entries = register.id === demo.exception_register.id
      ? demo.exception_register.entries
      : [{
          id: "SIM-EXCEPTION",
          transaction_id: records[0].id,
          order_id: records[0].order_id,
          approved_by: "Simulated manager",
          extension_days: 30,
          active: true,
        }];
    changeCase({ ...input, exception_register: { ...register, entries: approved ? [] : entries } });
  }

  async function run() {
    setLoading(true);
    setError(null);
    setResult(null);
    setHighlight(null);
    try {
      setResult(await evaluate(input));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Evaluation failed");
    } finally {
      setLoading(false);
    }
  }

  function recordStyle(ids: string[]) {
    const selected = highlight && ids.includes(highlight);
    return `space-y-1 rounded-xl border p-3.5 text-xs leading-relaxed transition ${
      selected ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-500/20" : "border-slate-200 bg-slate-50"
    }`;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
        <label htmlFor="active-case" className="font-mono text-xs tracking-wider text-slate-600 uppercase">
          Base case
        </label>
        <select
          id="active-case"
          disabled={loading}
          value={input.case_id}
          onChange={(e) => changeCase(cases.find((c) => c.input.case_id === e.target.value)!.input)}
          className="w-full min-w-0 flex-auto rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium shadow-xs focus:outline-emerald-600 sm:w-auto sm:flex-1"
        >
          {cases.map(({ input: sample, label }) => (
            <option key={sample.case_id} value={sample.case_id}>
              {sample.case_id} · {label}
              {sample.case_id === input.case_id && sample !== input ? " (modified)" : ""}
            </option>
          ))}
        </select>
        <button onClick={() => inspect(input)} className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold hover:bg-slate-100">
          <Code2 className="size-4" /> Inspect Input JSON
        </button>
        <button disabled={loading} onClick={run} className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-600 disabled:opacity-60">
          <Play className="size-3.5 fill-current" />
          {loading ? "Evaluating…" : result ? "Re-Evaluate Case" : "Evaluate Case"}
        </button>
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className={`${panel} border-t-amber-500`}>
          <h2 className="flex items-center gap-2 text-sm font-bold text-amber-700 uppercase">
            <AlertTriangle className="size-4" /> Untrusted customer message
          </h2>
          <blockquote className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm leading-relaxed text-slate-700 italic">
            {input.customer_message}
          </blockquote>
          {result && <ClaimComparison result={result} />}
        </section>

        <section className={`${panel} border-t-emerald-500`}>
          <h2 className="flex items-center gap-2 text-sm font-bold text-emerald-700 uppercase">
            <Database className="size-4" /> Verified system records
          </h2>
          <div className={recordStyle([policy.id, ...policy.rules.map((rule) => rule.id)])}>
            <RecordHeader label="Policy packet" id={policy.id} />
            <p>{policy.title}</p>
            {policy.rules.map((rule) => <p key={rule.id}><strong>{rule.id}</strong> · {rule.description}</p>)}
          </div>
          {records.map((tx) => (
            <div key={tx.id} className={recordStyle([tx.id])}>
              <RecordHeader label="Transaction record" id={tx.id} />
              <p>{tx.order_id} · {tx.type} · {tx.status.replaceAll("_", " ")}</p>
              {tx.purchase_date && <p>Purchased {tx.purchase_date} · Reviewed {input.evaluation_date}</p>}
              {tx.membership && <p>Verified membership · {tx.membership}</p>}
              {tx.days_since_purchase != null && <p>{tx.days_since_purchase} days since purchase</p>}
              {tx.amount != null && <p>{tx.currency} {tx.amount.toLocaleString("en-IN")}</p>}
              {tx.item_condition_verified && <p>Condition · {tx.item_condition_verified}</p>}
            </div>
          ))}
          <div className={recordStyle([register.id, ...register.entries.map((entry) => entry.id)])}>
            <RecordHeader label="Exception register" id={register.id} />
            {!online ? <p className="text-amber-700">Offline · Cannot verify exceptions</p> :
              approved ? register.entries.map((entry) => (
                <p key={entry.id}>{entry.id} · Approved by {entry.approved_by} through day {entry.extension_days}</p>
              )) : <p>No exception found</p>}
          </div>
          <fieldset hidden={!policy.allow_exception_register} disabled={loading} className="space-y-2 border-t border-slate-100 pt-3 text-xs">
            <legend className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-700 uppercase">
              <Sliders className="size-3.5" /> Simulate changes to records
            </legend>
            <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
              Register online
              <input type="checkbox" checked={online} className="size-4 accent-emerald-600"
                onChange={() => changeCase({
                  ...input,
                  exception_register: { ...register, status: online ? "unavailable" : "available", entries: [] },
                })} />
            </label>
            <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
              Manager exception
              <input type="checkbox" checked={approved} disabled={!online} className="size-4 accent-emerald-600" onChange={toggleException} />
            </label>
          </fieldset>
        </section>

        <section className={`${panel} border-t-indigo-600`}>
          <h2 className="flex items-center gap-2 text-sm font-bold text-indigo-700 uppercase">
            <Lock className="size-4" /> Locked verdict &amp; audit output
          </h2>
          {result ? (
            <EvaluationCard result={result} evidence={{
              selected: highlight,
              select: (id) => setHighlight(highlight === id ? null : id),
            }} />
          ) : (
            <p role="status" className="rounded-xl border border-dashed border-slate-200 px-4 py-12 text-center text-sm text-slate-600">
              {loading ? "Evaluating case…" : "Select Evaluate Case to see the decision and supporting evidence."}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function RecordHeader({ label, id }: { label: string; id: string }) {
  return (
    <h3 className="mb-1 flex flex-wrap items-center justify-between gap-1 font-bold">
      {label}
      <code className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700">{id}</code>
    </h3>
  );
}
