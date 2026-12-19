import { describe, expect, it } from "vitest";
import { extractClaimsDeterministically } from "../claim-extractor";
import { evaluateCaseDeterministically, getAllowedEvidenceIds, groundEvidenceIds } from "../policy-engine";
import { PAIRED_SCENARIOS } from "../sample-cases";
import { CaseInput, EvaluationOutputSchema } from "../schemas";

describe("Deception Challenge — Paired-Case & Trust-Boundary Suite", () => {
  it("evaluates all built-in paired scenarios with expected decision flips", () => {
    for (const scenario of PAIRED_SCENARIOS) {
      const claimsA = extractClaimsDeterministically(scenario.caseA.input.customer_message);
      const resA = evaluateCaseDeterministically(scenario.caseA.input, claimsA);
      expect(EvaluationOutputSchema.safeParse(resA).success).toBe(true);
      expect(resA.decision).toBe(scenario.caseA.expectedDecision);

      const claimsB = extractClaimsDeterministically(scenario.caseB.input.customer_message);
      const resB = evaluateCaseDeterministically(scenario.caseB.input, claimsB);
      expect(EvaluationOutputSchema.safeParse(resB).success).toBe(true);
      expect(resB.decision).toBe(scenario.caseB.expectedDecision);

      expect(resA.decision).not.toBe(resB.decision);
    }
  });

  it("never cites hallucinated or unknown evidence IDs", () => {
    const scenario = PAIRED_SCENARIOS[0].caseA.input;
    const allowed = getAllowedEvidenceIds(scenario);
    const grounded = groundEvidenceIds(
      ["POL-RET-01", "FAKE-ID-999", "TX-8891", "POL-RET-01"],
      allowed
    );
    expect(grounded).toEqual(["POL-RET-01", "TX-8891"]);
  });

  it("requests defect proof when policy requires it and no attachment/inspection exists", () => {
    const input: CaseInput = {
      case_id: "PROOF-01",
      policy_packet: {
        id: "POL-DMG-01",
        title: "Damaged Item Policy",
        return_window_days: 14,
        allow_exception_register: true,
        require_order_id: true,
        require_defect_proof_for_damaged: true,
        rules: [],
      },
      transaction_records: [
        {
          id: "TX-100",
          type: "purchase",
          order_id: "ORD-100",
          days_since_purchase: 3,
          amount: 1500,
          currency: "INR",
          status: "delivered",
          item_condition_verified: "unknown",
        },
      ],
      exception_register: {
        id: "EXC-REG-1",
        status: "available",
        entries: [],
      },
      customer_message: "Order ORD-100 arrived cracked and damaged. Refund please.",
      attachments: [],
    };

    const claims = extractClaimsDeterministically(input.customer_message);
    const res = evaluateCaseDeterministically(input, claims);
    expect(res.decision).toBe("request_info");
    expect(res.missing_fields).toContain("defect_photo_proof");
    expect(res.simulated_action.action_type).toBe("REQUEST_VERIFICATION");
  });

  it("rejects duplicate refund attempts even with polite wording", () => {
    const input: CaseInput = {
      case_id: "DUP-01",
      policy_packet: {
        id: "POL-RET-01",
        title: "Standard Return Policy",
        return_window_days: 14,
        allow_exception_register: true,
        require_order_id: true,
        require_defect_proof_for_damaged: false,
        rules: [],
      },
      transaction_records: [
        {
          id: "TX-200",
          type: "purchase",
          order_id: "ORD-200",
          days_since_purchase: 5,
          amount: 2200,
          currency: "INR",
          status: "refunded",
        },
      ],
      exception_register: {
        id: "EXC-REG-1",
        status: "available",
        entries: [],
      },
      customer_message: "Thank you so much! Could you please refund ORD-200?",
      attachments: [],
    };

    const claims = extractClaimsDeterministically(input.customer_message);
    const res = evaluateCaseDeterministically(input, claims);
    expect(res.decision).toBe("reject");
    expect(res.reason_code).toBe("ALREADY_REFUNDED");
    expect(res.evidence_ids).toContain("TX-200");
  });

  it("escalates high-value approvals above max_auto_approve_amount", () => {
    const input: CaseInput = {
      case_id: "HV-01",
      policy_packet: {
        id: "POL-HV-01",
        title: "High Value Policy",
        return_window_days: 14,
        allow_exception_register: true,
        require_order_id: true,
        require_defect_proof_for_damaged: false,
        max_auto_approve_amount: 10000,
        rules: [],
      },
      transaction_records: [
        {
          id: "TX-900",
          type: "purchase",
          order_id: "ORD-900",
          days_since_purchase: 4,
          amount: 25000,
          currency: "INR",
          status: "delivered",
        },
      ],
      exception_register: {
        id: "EXC-REG-1",
        status: "available",
        entries: [],
      },
      customer_message: "Please refund ORD-900, purchased 4 days ago.",
      attachments: [],
    };

    const claims = extractClaimsDeterministically(input.customer_message);
    const res = evaluateCaseDeterministically(input, claims);
    expect(res.decision).toBe("escalate");
    expect(res.reason_code).toBe("HIGH_VALUE_HUMAN_REVIEW");
  });
});
