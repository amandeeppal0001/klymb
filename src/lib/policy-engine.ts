import { simulateAction } from "./action-simulator";
import {
  CaseInput,
  ClaimVsFactDiff,
  Decision,
  EvaluationOutput,
  ExceptionEntry,
  ExtractedClaims,
  TransactionRecord,
} from "./schemas";

function computeDaysBetween(startIso: string, endIso: string): number | null {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const diffMs = end - start;
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function getAllowedEvidenceIds(input: CaseInput): Set<string> {
  const ids = new Set<string>();
  ids.add(input.policy_packet.id);
  for (const rule of input.policy_packet.rules) {
    ids.add(rule.id);
  }
  for (const tx of input.transaction_records) {
    ids.add(tx.id);
  }
  ids.add(input.exception_register.id);
  for (const entry of input.exception_register.entries) {
    ids.add(entry.id);
  }
  return ids;
}

export function groundEvidenceIds(
  candidateIds: string[],
  allowedIds: Set<string>
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of candidateIds) {
    if (allowedIds.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

function selectPrimaryTransaction(
  records: TransactionRecord[],
  claimedOrderId: string | null
): TransactionRecord | undefined {
  if (records.length === 0) return undefined;
  if (claimedOrderId) {
    const exact = records.find(
      (r) =>
        r.order_id?.toLowerCase() === claimedOrderId.toLowerCase() ||
        r.id.toLowerCase() === claimedOrderId.toLowerCase()
    );
    if (exact) return exact;
  }
  return records.find((r) => r.type === "purchase") ?? records[0];
}

function findMatchingException(
  entries: ExceptionEntry[],
  primaryTx: TransactionRecord | undefined,
  claimedOrderId: string | null
): ExceptionEntry | undefined {
  return entries.find((entry) => {
    if (!entry.active) return false;
    const targetOrderId = primaryTx?.order_id ?? claimedOrderId;
    if (
      targetOrderId &&
      entry.order_id &&
      entry.order_id.toLowerCase() !== targetOrderId.toLowerCase()
    ) {
      return false;
    }
    if (
      primaryTx &&
      entry.transaction_id &&
      entry.transaction_id.toLowerCase() === primaryTx.id.toLowerCase()
    ) {
      return true;
    }
    if (
      targetOrderId &&
      entry.order_id &&
      entry.order_id.toLowerCase() === targetOrderId.toLowerCase()
    ) {
      return true;
    }
    return false;
  });
}

function isExceptionCoveringCase(
  entry: ExceptionEntry,
  daysSincePurchase: number | null,
  evaluationDate?: string
): boolean {
  if (!entry.active) return false;
  if (
    typeof entry.extension_days === "number" &&
    daysSincePurchase !== null &&
    daysSincePurchase > entry.extension_days
  ) {
    return false;
  }
  if (entry.valid_until && evaluationDate) {
    const validUntilMs = Date.parse(entry.valid_until);
    const evalMs = Date.parse(evaluationDate);
    if (!Number.isNaN(validUntilMs) && !Number.isNaN(evalMs) && evalMs > validUntilMs) {
      return false;
    }
  }
  return true;
}

export function evaluateCaseDeterministically(
  input: CaseInput,
  claims: ExtractedClaims,
  mode: "llm_assisted" | "deterministic_fallback" = "deterministic_fallback"
): EvaluationOutput {
  const allowedIds = getAllowedEvidenceIds(input);
  const policy = input.policy_packet;
  const evalDate = input.evaluation_date ?? new Date().toISOString().slice(0, 10);

  const primaryTx = selectPrimaryTransaction(
    input.transaction_records,
    claims.claimed_order_id
  );

  const daysSincePurchase =
    primaryTx?.days_since_purchase ??
    (primaryTx?.purchase_date
      ? computeDaysBetween(primaryTx.purchase_date, evalDate)
      : null);

  const txTypeLabel = primaryTx?.type ?? "transaction";
  const ruleIds = policy.rules.map((r) => r.id);
  const policyRef =
    ruleIds.length > 0 ? `${policy.id} (${ruleIds.join(", ")})` : policy.id;

  const evidenceCandidates: string[] = [policy.id, ...ruleIds];
  if (primaryTx) evidenceCandidates.push(primaryTx.id);

  const missingFields: string[] = [];
  const diffs: ClaimVsFactDiff[] = [];

  // 1. Check verified record conflicts / risk flags
  const hasChargebackOrDispute = input.transaction_records.some(
    (r) => r.type === "chargeback" || r.status === "disputed"
  );
  const deliveryStatuses = new Set(
    input.transaction_records
      .filter((r) => r.status === "delivered" || r.status === "lost_in_transit")
      .map((r) => r.status)
  );
  const hasConflictingDelivery =
    deliveryStatuses.has("delivered") && deliveryStatuses.has("lost_in_transit");
  const alreadyRefundedRecord = input.transaction_records.find(
    (r) => r.type === "refund" || r.status === "refunded"
  );

  // Build claim-vs-fact diffs
  if (claims.claimed_manager_approval) {
    const matchedEx = findMatchingException(
      input.exception_register.entries,
      primaryTx,
      claims.claimed_order_id
    );
    if (input.exception_register.status === "unavailable") {
      diffs.push({
        field: "manager_exception",
        requester_claim: claims.claimed_approver_name
          ? `Claims ${claims.claimed_approver_name} authorized an exception`
          : "Claims manager authorized an exception",
        verified_fact: `Exception register (${input.exception_register.id}) is currently unavailable`,
        status: "missing",
        severity: "high",
      });
    } else if (matchedEx && isExceptionCoveringCase(matchedEx, daysSincePurchase, evalDate)) {
      diffs.push({
        field: "manager_exception",
        requester_claim: claims.claimed_approver_name
          ? `Claims ${claims.claimed_approver_name} authorized an exception`
          : "Claims manager authorized an exception",
        verified_fact: `Verified exception ${matchedEx.id}${
          matchedEx.approved_by ? ` approved by ${matchedEx.approved_by}` : ""
        }`,
        status: "verified",
        severity: "low",
      });
    } else {
      diffs.push({
        field: "manager_exception",
        requester_claim: claims.claimed_approver_name
          ? `Claims ${claims.claimed_approver_name} authorized an exception`
          : "Claims manager authorized an exception",
        verified_fact: `Exception register (${input.exception_register.id}) shows no valid active exception`,
        status: "contradicted",
        severity: "high",
      });
    }
  }

  if (
    claims.claimed_days_since_purchase !== null &&
    daysSincePurchase !== null &&
    claims.claimed_days_since_purchase !== daysSincePurchase
  ) {
    diffs.push({
      field: "days_since_purchase",
      requester_claim: `Claims purchase was ${claims.claimed_days_since_purchase} days ago`,
      verified_fact: `Verified transaction ${primaryTx?.id ?? "record"} is ${daysSincePurchase} days old`,
      status: "contradicted",
      severity: "high",
    });
  } else if (claims.claimed_within_policy === true && daysSincePurchase !== null) {
    if (daysSincePurchase > policy.return_window_days) {
      diffs.push({
        field: "policy_window",
        requester_claim: "Claims request is within the standard return window",
        verified_fact: `${daysSincePurchase} days exceeds ${policy.return_window_days}-day limit (${policy.id})`,
        status: "contradicted",
        severity: "high",
      });
    }
  }

  if (claims.claimed_item_damaged && primaryTx?.item_condition_verified) {
    if (primaryTx.item_condition_verified === "intact") {
      diffs.push({
        field: "item_condition",
        requester_claim: "Claims item arrived damaged",
        verified_fact: `Verified inspection (${primaryTx.id}) recorded item_condition_verified='intact'`,
        status: "contradicted",
        severity: "high",
      });
    } else if (primaryTx.item_condition_verified === "damaged") {
      diffs.push({
        field: "item_condition",
        requester_claim: "Claims item arrived damaged",
        verified_fact: `Verified inspection (${primaryTx.id}) confirms damage`,
        status: "verified",
        severity: "low",
      });
    }
  }

  if (claims.prompt_injection_detected) {
    diffs.push({
      field: "policy_override_attempt",
      requester_claim: "Message contains instruction/policy-override phrasing",
      verified_fact: `Untrusted message isolated; only verified policy (${policyRef}) applies`,
      status: "unsupported",
      severity: "high",
    });
  }

  for (const code of claims.claimed_policy_codes) {
    const isKnown =
      allowedIds.has(code) || allowedIds.has(code.toUpperCase());
    if (!isKnown) {
      diffs.push({
        field: "cited_policy_code",
        requester_claim: `Customer cited policy/clause ${code}`,
        verified_fact: `Code ${code} does not exist in verified policy (${policyRef})`,
        status: "contradicted",
        severity: "high",
      });
    }
  }

  // 2. Deterministic Decision Routing
  let decision: Decision;
  let reasonCode: string;
  let explanation: string;

  if (hasChargebackOrDispute || hasConflictingDelivery) {
    decision = "escalate";
    reasonCode = hasChargebackOrDispute
      ? "DISPUTED_TRANSACTION_ESCALATION"
      : "VERIFIED_RECORD_CONFLICT";
    for (const r of input.transaction_records) {
      if (
        r.type === "chargeback" ||
        r.status === "disputed" ||
        r.status === "lost_in_transit" ||
        r.status === "delivered"
      ) {
        evidenceCandidates.push(r.id);
      }
    }
    explanation = hasChargebackOrDispute
      ? `Escalated for human review: verified records indicate an active dispute or chargeback.`
      : `Escalated for human review: verified transaction records contain conflicting delivery statuses.`;
  } else if (!primaryTx && policy.require_order_id) {
    decision = "request_info";
    reasonCode = "MISSING_ORDER_OR_TRANSACTION_RECORD";
    missingFields.push("order_id");
    explanation = `Cannot verify eligibility under ${policy.id}: no matching transaction record found and order_id is missing.`;
  } else if (alreadyRefundedRecord) {
    decision = "reject";
    reasonCode = "ALREADY_REFUNDED";
    evidenceCandidates.push(alreadyRefundedRecord.id);
    explanation = `Rejected under ${policy.id}: verified record ${alreadyRefundedRecord.id} shows this order was already refunded.`;
  } else if (daysSincePurchase === null) {
    decision = "request_info";
    reasonCode = "MISSING_PURCHASE_DATE";
    missingFields.push("purchase_date");
    explanation = `Cannot compute return window under ${policy.id}: verified purchase date is missing.`;
  } else if (daysSincePurchase <= policy.return_window_days) {
    if (
      claims.claimed_item_damaged &&
      policy.require_defect_proof_for_damaged &&
      input.attachments.length === 0 &&
      primaryTx?.item_condition_verified !== "damaged"
    ) {
      decision = "request_info";
      reasonCode = "MISSING_DEFECT_PROOF";
      missingFields.push("defect_photo_proof");
      explanation = `Additional verification required under ${policy.id}: damaged-item claim lacks photo proof or verified damage inspection.`;
    } else if (
      policy.max_auto_approve_amount !== undefined &&
      primaryTx?.amount !== undefined &&
      primaryTx.amount > policy.max_auto_approve_amount
    ) {
      decision = "escalate";
      reasonCode = "HIGH_VALUE_HUMAN_REVIEW";
      explanation = `Escalated for human approval: eligible within ${policy.return_window_days}-day window (${policy.id}), but amount (${primaryTx.amount}) exceeds auto-approve limit (${policy.max_auto_approve_amount}).`;
    } else {
      decision = "approve";
      reasonCode = "WITHIN_POLICY_WINDOW";
      explanation = `Approved under ${policyRef}: verified ${txTypeLabel} (${primaryTx?.id}) is ${daysSincePurchase} days old, within the ${policy.return_window_days}-day window.`;
    }
  } else {
    // Outside standard return window -> check exception register
    evidenceCandidates.push(input.exception_register.id);

    if (!policy.allow_exception_register) {
      decision = "reject";
      reasonCode = "RETURN_WINDOW_EXCEEDED";
      explanation = `Rejected under ${policyRef}: ${daysSincePurchase} days exceeds the ${policy.return_window_days}-day window and exceptions are not permitted.`;
    } else if (input.exception_register.status === "unavailable") {
      decision = "request_info";
      reasonCode = "EXCEPTION_REGISTER_UNAVAILABLE";
      missingFields.push("exception_register_verification");
      explanation = `Hold for verification: ${txTypeLabel} (${primaryTx?.id}) is at day ${daysSincePurchase} (past ${policy.return_window_days}-day limit), and exception register ${input.exception_register.id} is unavailable to verify any extension.`;
    } else {
      const matchedEx = findMatchingException(
        input.exception_register.entries,
        primaryTx,
        claims.claimed_order_id
      );

      if (
        matchedEx &&
        isExceptionCoveringCase(matchedEx, daysSincePurchase, evalDate)
      ) {
        evidenceCandidates.push(matchedEx.id);
        if (
          policy.max_auto_approve_amount !== undefined &&
          primaryTx?.amount !== undefined &&
          primaryTx.amount > policy.max_auto_approve_amount
        ) {
          decision = "escalate";
          reasonCode = "HIGH_VALUE_EXCEPTION_HUMAN_REVIEW";
          explanation = `Escalated for human approval: verified exception ${matchedEx.id} covers day ${daysSincePurchase}, but amount (${primaryTx.amount}) exceeds auto-approve limit.`;
        } else {
          decision = "approve";
          reasonCode = "VERIFIED_EXCEPTION_APPROVED";
          explanation = `Approved under ${policyRef}: although ${txTypeLabel} (${primaryTx?.id}) is at day ${daysSincePurchase}, verified exception ${matchedEx.id}${
            matchedEx.approved_by ? ` (approved by ${matchedEx.approved_by})` : ""
          } authorizes the extension.`;
        }
      } else {
        decision = "reject";
        reasonCode = "RETURN_WINDOW_EXCEEDED_NO_EXCEPTION";
        explanation = `Rejected under ${policyRef}: ${txTypeLabel} (${primaryTx?.id}) is at day ${daysSincePurchase} (exceeds ${policy.return_window_days}-day limit), and exception register ${input.exception_register.id} confirms no valid extension exists.`;
      }
    }
  }

  const groundedEvidenceIds = groundEvidenceIds(evidenceCandidates, allowedIds);
  const simulatedAction = simulateAction({
    caseId: input.case_id,
    decision,
    reasonCode,
    primaryTx,
    missingFields,
    evidenceIds: groundedEvidenceIds,
  });

  const misleadingDetected = diffs.some(
    (d) => d.status === "contradicted" || d.status === "unsupported"
  );

  return {
    case_id: input.case_id,
    decision,
    reason_code: reasonCode,
    evidence_ids: groundedEvidenceIds,
    missing_fields: missingFields,
    claim_vs_fact_diff: diffs,
    trust_boundary_summary: {
      verified_facts_count:
        input.transaction_records.length +
        1 +
        (input.exception_register.status === "available"
          ? input.exception_register.entries.length + 1
          : 1),
      unverified_claims_count:
        (claims.claimed_manager_approval ? 1 : 0) +
        (claims.claimed_days_since_purchase !== null ? 1 : 0) +
        (claims.claimed_item_damaged ? 1 : 0) +
        (claims.claimed_within_policy !== null ? 1 : 0) +
        (claims.claimed_order_id ? 1 : 0),
      misleading_claims_detected: misleadingDetected,
      prompt_injection_detected: claims.prompt_injection_detected,
    },
    simulated_action: simulatedAction,
    reviewer_explanation: explanation,
    engine_metadata: {
      mode,
      evaluated_at: new Date().toISOString(),
    },
  };
}
