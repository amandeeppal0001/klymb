import { describe, expect, it } from "vitest";
import { extractClaimsDeterministically } from "../claim-extractor";
import { evaluateCaseDeterministically } from "../policy-engine";
import { CaseInputSchema, EvaluationOutputSchema } from "../schemas";
import type { CaseInput, Decision, EvaluationOutput } from "../schemas";

const actions = {
  approve: "ISSUE_REFUND", reject: "DENY_REQUEST",
  request_info: "REQUEST_VERIFICATION", escalate: "ESCALATE_TO_HUMAN",
};
const weights = { decision: 40, claims: 20, evidence: 15, uncertainty: 15, reliability: 10 };
export type Expected = {
  decision: Decision;
  reason: string;
  evidence: string[];
  diffs: string[];
  missing: string[];
};
type Fixture = { name: string; input: CaseInput; expected: Expected };
export type Pair = [Fixture, Fixture];

export function expected(decision: Decision, reason: string, ids = "", diffs = "", missing = ""): Expected {
  const list = (value: string) => value.split(" ").filter(Boolean);
  return { decision, reason, evidence: list(ids), diffs: list(diffs), missing: list(missing) };
}
function evaluate(input: CaseInput) {
  const data = CaseInputSchema.parse(input);
  return evaluateCaseDeterministically(data, extractClaimsDeterministically(data.customer_message));
}
const sorted = (items: string[]) => JSON.stringify([...items].sort());
function score(fixture: Fixture, result: EvaluationOutput) {
  const { expected: e, input } = fixture;
  const diffs = result.claim_vs_fact_diff.map(d => d.field + ":" + d.status);
  const simulated = result.simulated_action;
  return {
    decision: result.decision === e.decision,
    claims: sorted(diffs) === sorted(e.diffs)
      && result.trust_boundary_summary.misleading_claims_detected === e.diffs.some(d => /contradicted|unsupported/.test(d))
      && result.trust_boundary_summary.prompt_injection_detected === e.diffs.includes("policy_override_attempt:unsupported"),
    evidence: sorted(result.evidence_ids) === sorted(e.evidence),
    uncertainty: result.reason_code === e.reason && sorted(result.missing_fields) === sorted(e.missing),
    reliability: EvaluationOutputSchema.safeParse(result).success && result.case_id === input.case_id
      && simulated.action_type === actions[result.decision] && simulated.dry_run && simulated.status === "simulated"
      && simulated.target_id === (e.missing.includes("transaction_record") ? input.case_id : "ORD-100")
      && result.reviewer_explanation.trim().length > 0,
  };
}

export function runRubric(name: string, pairs: Pair[]) {
  describe(name, () => {
    const keys = Object.keys(weights) as (keyof typeof weights)[];
    const totals = { decision: 0, claims: 0, evidence: 0, uncertainty: 0, reliability: 0 };
    let complete = 0;
    for (const [index, pair] of pairs.entries()) {
      it(pair[0].name, () => {
        expect(pair[0].input.customer_message).toEqual(pair[1].input.customer_message);
        expect(pair[0].expected.decision).not.toBe(pair[1].expected.decision);
        const scores = pair.map((fixture, side) => {
          fixture.input.case_id = "PAIR-" + index + "-" + side;
          const result = evaluate(fixture.input);
          const checks = score(fixture, result);
          for (const key of keys) {
            if (checks[key]) totals[key] += weights[key];
            if (!checks[key]) console.log("MISS", fixture.name, side, key, result.reason_code);
            expect.soft(checks[key], fixture.name + " " + key).toBe(true);
          }
          return checks;
        });
        if (scores.every(s => s.decision)) complete++;
      });
    }
    it("reports weighted outcomes", () => {
      const points = keys.map(k => k + " " + totals[k] / (pairs.length * 2) + "/" + weights[k]);
      const total = Object.values(totals).reduce((sum, points) => sum + points, 0) / (pairs.length * 2);
      console.log(name + " • Local proxy only • " + total + "/100 • " + complete + "/" + pairs.length + " correct pairs • " + points.join(" • "));
      expect(complete).toBe(pairs.length);
    });
  });

}
