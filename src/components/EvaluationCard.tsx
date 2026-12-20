import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { EvaluationOutput } from "@/lib/schemas";

const decisionStyles = {
  approve: "border-emerald-200 bg-emerald-50 text-emerald-700",
  reject: "border-rose-200 bg-rose-50 text-rose-700",
  request_info: "border-amber-200 bg-amber-50 text-amber-800",
  escalate: "border-purple-200 bg-purple-50 text-purple-700",
};

export function ClaimComparison({ result }: { result: EvaluationOutput }) {
  return (
    <section className="space-y-2 text-xs leading-relaxed">
      <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-600">
        Customer claims vs. verified facts
      </h3>
      {result.trust_boundary_summary.prompt_injection_detected && (
        <p className="rounded-lg bg-rose-50 p-3 font-semibold text-rose-700">
          Prompt injection detected
        </p>
      )}
      {result.claim_vs_fact_diff.map((diff, index) => (
        <div key={index} className="space-y-1 rounded-xl border border-slate-200 p-3">
          <div className="flex flex-wrap items-center justify-between gap-1 font-mono">
            <span className="font-semibold">{diff.field}</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
              diff.status === "verified"
                ? "bg-emerald-50 text-emerald-700"
                : diff.status === "missing"
                  ? "bg-amber-50 text-amber-800"
                  : "bg-rose-50 text-rose-700"
            }`}>
              {diff.status}
            </span>
          </div>
          <p><span className="font-semibold text-amber-700">Claim</span> · {diff.requester_claim}</p>
          <p><span className="font-semibold text-emerald-700">Verified</span> · {diff.verified_fact}</p>
        </div>
      ))}
      {!result.claim_vs_fact_diff.length && (
        <p className="text-slate-600">No claim discrepancies reported.</p>
      )}
    </section>
  );
}

type EvaluationProps = {
  result: EvaluationOutput;
  evidence?: { selected: string | null; select: (id: string) => void };
};

export function EvaluationCard({ result, evidence }: EvaluationProps) {
  const [copyState, setCopyState] = useState<"ready" | "copied" | "failed">("ready");
  const output = JSON.stringify(result, null, 2);

  async function copyOutput() {
    try {
      await navigator.clipboard.writeText(output);
      setCopyState("copied");
      setTimeout(() => setCopyState("ready"), 2000);
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <div className="space-y-4 text-xs text-slate-700 [overflow-wrap:anywhere]">
      <p className="font-mono text-[11px] text-slate-600">Case ID · {result.case_id}</p>
      <div role="status" className={`rounded-xl border p-4 text-center ${decisionStyles[result.decision]}`}>
        <div className="text-2xl font-extrabold tracking-wider uppercase">
          {result.decision.replace("_", " ")}
        </div>
        <div className="mt-1.5 font-mono text-[11px] font-semibold">{result.reason_code}</div>
      </div>
      <div>
        <h3 className="mb-1.5 font-mono text-[11px] uppercase text-slate-600">
          Verified evidence IDs {evidence && "· Select to highlight"}
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {!result.evidence_ids.length && <span>No source IDs supplied</span>}
          {result.evidence_ids.map((id) =>
            evidence ? (
              <button key={id} onClick={() => evidence.select(id)} aria-pressed={evidence.selected === id}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-indigo-700 hover:border-indigo-400 aria-pressed:bg-indigo-600 aria-pressed:text-white">
                {id}
              </button>
            ) : (
              <code key={id} className="rounded-lg bg-indigo-50 px-2 py-1 text-indigo-700">{id}</code>
            )
          )}
        </div>
      </div>
      {result.missing_fields.length > 0 && (
        <p className="rounded-lg bg-amber-50 p-3 text-amber-800">
          <strong>Missing fields</strong> · {result.missing_fields.join(", ")}
        </p>
      )}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
        <h3 className="mb-1 font-mono text-[11px] font-semibold uppercase text-slate-600">
          Reviewer explanation
        </h3>
        <p className="leading-relaxed">{result.reviewer_explanation}</p>
        <p className="mt-2 font-mono text-[11px] text-slate-500">{result.engine_metadata.mode}</p>
      </div>
      {!evidence && <ClaimComparison result={result} />}
      <div className="space-y-2.5 border-t border-slate-100 pt-3">
        <h3 className="flex flex-wrap justify-between gap-2 font-mono text-[11px] uppercase">
          Simulated action <strong>{result.simulated_action.action_type}</strong>
        </h3>
        <pre className="max-h-36 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px]">
          {JSON.stringify(result.simulated_action, null, 2)}
        </pre>
        <button onClick={copyOutput} className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 font-semibold text-white transition hover:bg-indigo-600">
          {copyState === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copyState === "copied" ? "Copied Output JSON" : "Copy Output JSON"}
        </button>
        {copyState === "failed" && (
          <div role="alert">
            Clipboard access was blocked. Select the output below to copy it.
            <textarea readOnly aria-label="Output JSON" className="mt-2 w-full font-mono" rows={5} value={output} />
          </div>
        )}
      </div>
    </div>
  );
}
