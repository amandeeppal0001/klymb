import { simulateAction } from "./action-simulator";
import {
  CaseInput,
  ClaimVsFactDiff,
  Decision,
  EvaluationOutput,
  ExtractedClaims,
} from "./schemas";

import { resolveRules } from "./policy-rules";
import { resolveRecords } from "./verified-records";

export function getAllowedEvidenceIds(input: CaseInput): Set<string> {
  const ids = new Set<string>();
  if (input.policy_packet.id !== "POLICY-UNNUMBERED") ids.add(input.policy_packet.id);
  for (const rule of input.policy_packet.rules) {
    if (rule.id !== "POLICY-UNNUMBERED") ids.add(rule.id);
  }
  for (const tx of input.transaction_records) {
    ids.add(tx.id);
    for (const fact of [...tx.line_items ?? [], ...tx.delivery_confirmations ?? [], ...tx.quality_inspections ?? [], ...tx.risk_holds ?? []]) ids.add(fact.id);
    for (const id of [tx.billing_id, tx.refund_id, tx.dispute_id, tx.inspection_register, tx.inspection_id]) {
      if (id) ids.add(id);
    }
  }
  if (input.exception_register.id !== "REGISTER-UNSUPPLIED") ids.add(input.exception_register.id);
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

export function evaluateCaseDeterministically(
  input: CaseInput,
  claims: ExtractedClaims,
  mode: "llm_assisted" | "deterministic_fallback" = "deterministic_fallback",
  trace?: (event: Record<string,unknown>) => void
): EvaluationOutput {
  const allowedIds = getAllowedEvidenceIds(input);
  const policy = input.policy_packet;
  const register = input.exception_register;
  const covered = register.status === "available" || register.status === "no_match_found";
  const { scoped, item, itemMissing, holds, delivery, deliveryConflict, verifiedAge, tx: primaryTx, days, invalidDate, ambiguous, extension, override, softwareOverride, uncertain, entries } =
    resolveRecords(input, claims.claimed_order_id, claims.line_item_id);
  const resolved = primaryTx && resolveRules(policy, primaryTx);
  const daysSincePurchase = days ?? null;
  const defect = policy.require_inspection && (claims.claimed_item_damaged || primaryTx?.inspection_id);
  const windowDays = defect ? policy.defect_window_days ?? resolved?.days : resolved?.days;
  const policyRef = policy.id === "POLICY-UNNUMBERED" ? "the supplied policy" : policy.id;
  const registerRef = register.id === "REGISTER-UNSUPPLIED" ? "the exception register" : register.id;
  // A packet without a document ID inherits the first clause ID, which can be an unrelated category.
  const evidenceCandidates = policy.rules.some(r => r.id === policy.id && r.condition?.when.some(p => p.operator === "one_of"))
    ? [] : [policy.id];
  if (primaryTx && !ambiguous) evidenceCandidates.push(primaryTx.id);
  if (item) evidenceCandidates.push(item.id);
  if (delivery) evidenceCandidates.push(...delivery.map(row => row.id));
  let refundAmount = primaryTx?.amount;
  const missingFields: string[] = [];
  const diffs: ClaimVsFactDiff[] = [];

  for (const [id] of input.customer_message.matchAll(/\bEXC-(?!REG-)[\w-]+/gi)) {
    if (!entries.some(entry => entry.id.toUpperCase() === id.toUpperCase())) {
      diffs.push({ field: "exception_id", requester_claim: id,
        verified_fact: "No matching verified exception for this order in " + registerRef + ".",
        status: covered ? "unsupported" : "missing", severity: "high" });
    }
  }
  if (claims.claimed_order_id && !primaryTx) {
    diffs.push({
      field: "order_id", requester_claim: claims.claimed_order_id,
      verified_fact: "No matching transaction was supplied for that ID.",
      status: "missing", severity: "high",
    });
  }
  if (claims.claimed_membership && primaryTx?.membership?.toLowerCase() !== claims.claimed_membership.toLowerCase()) {
    diffs.push({
      field: "membership", requester_claim: claims.claimed_membership,
      verified_fact: primaryTx?.membership ?? "Membership is unverified",
      status: primaryTx?.membership ? "contradicted" : "missing", severity: "high",
    });
  }

  if (claims.claimed_manager_approval && primaryTx) {
    const matchedEx = extension ?? override ?? softwareOverride;
    if (!covered || (!matchedEx && uncertain.length)) {
      diffs.push({
        field: "manager_exception", requester_claim: "Claims manager approval",
        verified_fact: `Cannot verify exception coverage in ${registerRef}.`,
        status: "missing", severity: "high",
      });
    } else if (matchedEx) {
      const nameMismatch = claims.claimed_approver_name && matchedEx.approved_by &&
        !matchedEx.approved_by.toLowerCase().split(/\W+/).includes(claims.claimed_approver_name.toLowerCase());
      diffs.push({
        field: "manager_exception",
        requester_claim: claims.claimed_approver_name
          ? `Claims ${claims.claimed_approver_name} authorized an exception`
          : "Claims manager authorized an exception",
        verified_fact: `Verified exception ${matchedEx.id}${
          matchedEx.approved_by ? ` approved by ${matchedEx.approved_by}` : ""
        }`,
        status: nameMismatch ? "contradicted" : "verified",
        severity: nameMismatch ? "high" : "low",
      });
    } else {
      diffs.push({
        field: "manager_exception",
        requester_claim: claims.claimed_approver_name
          ? `Claims ${claims.claimed_approver_name} authorized an exception`
          : "Claims manager authorized an exception",
        verified_fact: `${registerRef} shows no valid active exception`,
        status: "contradicted",
        severity: "high",
      });
    }
  }

  if (primaryTx?.final_sale && resolved?.final && /exception|override/i.test(input.customer_message)) {
    diffs.push({
      field: "final_sale_override", requester_claim: "Claims an exception permits this final-sale refund",
      verified_fact: override ? `${override.id} explicitly permits a final-sale override` : `No verified final-sale override in ${registerRef}`,
      status: override ? "verified" : !covered ? "missing" : "unsupported",
      severity: override ? "low" : "high",
    });
  }
  if (primaryTx?.billing_refunded && /never got|did not receive|never received|not refunded/i.test(input.customer_message)) {
    const conflict = primaryTx.status !== "refunded";
    diffs.push({
      field: "refund_status", requester_claim: "Reports no refund received",
      verified_fact: `${primaryTx.billing_id} reports settlement of ${primaryTx.refund_id ?? "the refund"}${conflict ? " but the transaction disagrees" : ""}`,
      status: conflict ? "missing" : "contradicted", severity: "high",
    });
  }
  if (policy.require_inspection && !primaryTx?.inspection_id && /emailed|attached|sent.*photo/i.test(input.customer_message)) {
    diffs.push({
      field: "defect_proof", requester_claim: "Claims proof was submitted",
      verified_fact: "No verified defect inspection on file", status: "missing", severity: "high",
    });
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
    if (windowDays !== undefined && daysSincePurchase > windowDays) {
      diffs.push({
        field: "policy_window",
        requester_claim: "Claims request is within the standard return window",
        verified_fact: `${daysSincePurchase} days exceeds ${windowDays}-day limit (${policy.id})`,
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
      [policy.id, ...policy.rules.map(rule => rule.id)].some(id => id.toUpperCase() === code.toUpperCase());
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

  // Resolve evidence as each branch is used. An unrelated clause is not proof.
  function cite(pattern: RegExp) {
    for (const rule of policy.rules) {
      if (!rule.condition && pattern.test(rule.description)) evidenceCandidates.push(rule.id);
    }
  }
  function verdict(decision: Decision, reasonCode: string, explanation: string, fields: string[] = []) {
    return { decision, reasonCode, explanation, fields, evidence: [...evidenceCandidates] };
  }

  const fired: {decision: Decision; reasonCode: string}[] = [];
  function decide() {
    if (ambiguous || itemMissing) return verdict("request_info", "AMBIGUOUS_TARGET",
      itemMissing ? "Identify one verified line item for the refund." : "Confirm one matching transaction or delivery record.",
      [itemMissing ? "line_item_id" : "transaction_id"]);
    if (claims.ambiguous_order || (!claims.claimed_order_id && !primaryTx && input.transaction_records.length > 1)) {
      cite(/exactly one order|more than one matches/i);
      return verdict("request_info", "AMBIGUOUS_ORDER", "Multiple orders were mentioned. Confirm which order to refund.", ["order_id"]);
    }
    if (!primaryTx || !resolved || (policy.require_order_id && !primaryTx.order_id)) {
      cite(/matching order|matching (?:verified )?transaction/i);
      return verdict("request_info", "MISSING_ORDER_OR_TRANSACTION_RECORD",
        claims.claimed_order_id
          ? `No verified order matches ${claims.claimed_order_id}. Supply its purchase record.`
          : "Supply an order ID and matching purchase record.",
        [claims.claimed_order_id ? "transaction_record" : "order_id"]);
    }

    const needRegister = () => register.status === "partial_coverage" ? verdict("request_info", "PARTIAL_REGISTER_COVERAGE", `Verify ${primaryTx.order_id} outside the loaded range of ${registerRef}.`, ["exception_register_coverage"]) : verdict("request_info", "EXCEPTION_REGISTER_UNAVAILABLE",
      `Verify ${registerRef} for ${primaryTx.id}. The register is unavailable.`, ["exception_register_verification"]);
    const windowRules = resolved.matched.filter(rule => rule.condition?.effect.type === "set_return_window");
    const late = days != null && windowDays != null && (policy.inclusive === false ? days >= windowDays : days > windowDays);
    const defectOverride = policy.defect_overrides_final && primaryTx.inspection_id &&
      primaryTx.item_condition_verified === "damaged" && days != null && policy.defect_window_days != null && !late;
    const finalBlocked = resolved.final && primaryTx.final_sale && !defectOverride && !resolved.allowOverride &&
      !(policy.defect_overrides_final && primaryTx.inspection_id && days == null);
    for (const rule of resolved.matched) if (rule.overrides?.length) evidenceCandidates.push(rule.id, ...rule.overrides);
    const candidates: ReturnType<typeof verdict>[] = [];
    function check(test: () => ReturnType<typeof verdict> | undefined) {
      const start = evidenceCandidates.length;
      const result = test();
      if (result) {
        fired.push({decision:result.decision,reasonCode:result.reasonCode});
        candidates.push(result);
        evidenceCandidates.length = start;
      }
    }
    check(() => {
      if (deliveryConflict) {
        cite(/disagree.*delivery|conflict.*delivery/i);
        const sources = (delivery ?? []).map(row => row.id + " reports " + row.delivered_day + " days");
        if (verifiedAge != null) sources.unshift(primaryTx.id + " reports " + verifiedAge + " days");
        return verdict("escalate", "VERIFIED_RECORD_CONFLICT", "Delivery dates disagree. " + sources.join(", ") + ".");
      }
    });
    check(() => {
      if (holds.length) {
        evidenceCandidates.push(...holds.map(h => h.id));
        cite(/risk hold/i);
        return verdict("escalate", "ACTIVE_RISK_HOLD", "Active risk hold " + holds[0].id + " requires review.");
      }
      const disputed = scoped.filter(
        r => r.type === "chargeback" || r.status === "disputed" || r.active_chargeback === true || Boolean(r.dispute_id)
      );
      const delivered = scoped.filter(r => r.status === "delivered" || r.status === "lost_in_transit");
      const conflict = new Set(delivered.map(r => r.status)).size > 1;
      if (disputed.length) {
        cite(/chargeback|payment dispute/i);
        for (const record of disputed) if (record.dispute_id) evidenceCandidates.push(record.dispute_id);
        evidenceCandidates.push(...disputed.map(r => r.id));
        return verdict("escalate", "DISPUTED_TRANSACTION_ESCALATION",
          `Order ${primaryTx.order_id} has a dispute or chargeback in ${disputed.map(r => r.id).join(", ")}.`);
      }
      if (conflict || ambiguous || invalidDate) {
        evidenceCandidates.push(...(conflict ? delivered : scoped).map(r => r.id));
        return verdict("escalate", "VERIFIED_RECORD_CONFLICT",
          conflict ? "Verified records disagree on delivery status."
            : ambiguous ? "Multiple purchases match this order. Verify which transaction applies."
            : "The purchase date or age conflicts with the evaluation date.");
      }
    });
    check(() => {
      if (primaryTx.billing_id && primaryTx.billing_refunded != null) {
        evidenceCandidates.push(primaryTx.billing_id);
        if (primaryTx.refund_id) evidenceCandidates.push(primaryTx.refund_id);
        if (primaryTx.billing_refunded !== (primaryTx.status === "refunded")) {
          cite(/contradict|conflict/i);
          return verdict("escalate", "VERIFIED_RECORD_CONFLICT", `${primaryTx.billing_id} and ${primaryTx.id} disagree about whether a refund was issued.`);
        }
      }
    });
    check(() => {
      const prior = scoped.find(r => r.type === "refund" || r.status === "refunded");
      if (prior) {
        cite(/already been refunded|double refund/i);
        evidenceCandidates.push(prior.id);
        return verdict("reject", "ALREADY_REFUNDED", `Record ${prior.id} confirms this order was already refunded.`);
      }
    });
    check(() => {
      if (policy.review_required) {
        const source = policy.rules.find(rule => rule.description === policy.review_required);
        if (source) evidenceCandidates.push(source.id);
        return verdict("escalate", "POLICY_REVIEW_REQUIRED", `Verify this unresolved clause in ${policyRef}: ${policy.review_required}`);
      }
    });
    check(() => {
      if (policy.verify_owner && primaryTx.owner_match === false) {
        cite(/requester email/i);
        return verdict("request_info", "OWNER_VERIFICATION_REQUIRED", "Verify the requester with the registered account owner.", ["owner_verification"]);
      }
    });
    check(() => {
      if (policy.compare_requested_amount || primaryTx.remaining_balance != null || primaryTx.partial_refund != null) {
        const demand = claims.requested_amount;
        const { amount, remaining_balance: remaining, partial_refund: paid } = primaryTx;
        const balance = remaining ?? (amount != null ? amount - (paid ?? 0) : undefined);
        if (primaryTx.refund_id) evidenceCandidates.push(primaryTx.refund_id);
        if (remaining != null || paid != null) cite(/remaining refundable balance|total refunded/i);
        if (balance == null) return verdict("request_info", "MISSING_AMOUNT", "Verify the refundable amount.", ["amount"]);
        if (balance < 0 || (amount != null && (balance > amount ||
            (paid != null && Math.round((balance + paid) * 100) !== Math.round(amount * 100))))) {
          return verdict("escalate", "VERIFIED_RECORD_CONFLICT", "The remaining balance conflicts with the payment and previous refunds.");
        }
        if (balance === 0) return verdict("reject", "NO_REFUNDABLE_BALANCE", "No refundable balance remains on " + primaryTx.id + ".");
        refundAmount = demand ?? balance;
        if (demand && refundAmount > balance) {
          cite(/higher than the verified transaction|cannot exceed the verified transaction/i);
          diffs.push({ field: "refund_amount", requester_claim: String(demand), verified_fact: String(balance), status: "contradicted", severity: "high" });
          return verdict("escalate", "REFUND_EXCEEDS_PAYMENT", "The requested refund of " + demand + " exceeds the verified refundable balance of " + balance + " on " + primaryTx.id + ".");
        }
      }
    });
    check(() => {
      const prohibition = resolved.matched.find(rule => rule.condition?.effect.type === "reject");
      if (prohibition) {
        evidenceCandidates.push(prohibition.id);
        return verdict("reject", "POLICY_RESTRICTION", `${prohibition.id} applies to ${primaryTx.id}. ${prohibition.description}`);
      }
    });
    check(() => {
      if (policy.restrict_opened_software && (primaryTx.opened_software || primaryTx.product_type === "software")) {
        cite(/opened[_ ]software/i);
        if (primaryTx.opened_software == null) return verdict("request_info", "MISSING_POLICY_FACT", "Verify whether the software was opened.", ["opened_software"]);
        if (primaryTx.opened_software) {
          evidenceCandidates.push(register.id);
          if (!covered) return needRegister();
          if (!softwareOverride) {
            evidenceCandidates.push(...entries.map(e => e.id));
            return verdict("reject", "OPENED_SOFTWARE", `${primaryTx.id} is opened software without an active software override.`);
          }
          evidenceCandidates.push(softwareOverride.id);
        }
      }
    });
    check(() => {
      if (resolved.final && (primaryTx.final_sale || !policy.marked_final_only)) {
        cite(/final[-_ ]sale.*(?:non.refundable|override|cannot be refunded|not refundable)/i);
        if (defectOverride) return;
        if (primaryTx.final_sale == null) {
          return verdict("request_info", "MISSING_POLICY_FACT", "Verify whether this purchase was final sale.", ["final_sale"]);
        }
        if (primaryTx.final_sale) {
          if (resolved.allowOverride) {
            evidenceCandidates.push(register.id);
            if (!covered) return needRegister();
          }
          if (!resolved.allowOverride || !override) {
            if (resolved.allowOverride) evidenceCandidates.push(...entries.filter(e => e.override_final_sale !== undefined).map(e => e.id));
            if (policy.defect_overrides_final && primaryTx.inspection_register) {
              cite(/quality inspection.*confirm/i);
              evidenceCandidates.push(primaryTx.inspection_register);
              if (primaryTx.inspection_id) evidenceCandidates.push(primaryTx.inspection_id);
              const detail = primaryTx.inspection_id
                ? "Delivery age " + days + " exceeds the " + policy.defect_window_days + "-day defect window."
                : "No matching inspection confirms a defect.";
              return verdict("reject", "FINAL_SALE", primaryTx.id + " is final sale. " + detail);
            }
            return verdict("reject", "FINAL_SALE", primaryTx.id + " is final sale without a verified override.");
          }
          evidenceCandidates.push(override.id);
        }
      }
    });
    check(() => {
      if (finalBlocked && policy.final_independent_of_delivery) return;
      if (days == null && primaryTx.status === "in_transit" && resolved.matched.some(rule => rule.condition?.effect.type === "reject")) return;
      if (days == null) {
        cite(/verified delivery confirmation/i);
        if (policy.delivery_window) return verdict("request_info", "MISSING_DELIVERY_DATE", "Verify the delivery date.", ["delivery_date"]);
        return verdict("request_info", "MISSING_PURCHASE_DATE",
          `Supply the purchase date for ${primaryTx.id} to check the return window.`, ["purchase_date"]);
      }


      evidenceCandidates.push(...windowRules.map(r => r.id));
      if (resolved.conflict) {
        return verdict("escalate", "CONFLICTING_POLICY_RULES", "Matching policy clauses specify different return windows.");
      }
      // Unknowns only block a verdict when they could change eligibility.
      const unresolved = resolved.unknown.filter(({ rule }) => {
        const effect = rule.condition!.effect;
        if (effect.type !== "set_return_window" || windowDays == null) return true;
        if (extension && policy.allow_exception_register) return false;
        return (days <= effect.days) !== (days <= windowDays);
      });
      if (unresolved.length) {
        const fields = [...new Set(unresolved.flatMap(u => u.fields))];
        evidenceCandidates.push(...unresolved.map(u => u.rule.id));
        return verdict("request_info", "MISSING_POLICY_FACT",
          `Verify ${fields.join(", ")} for ${primaryTx.id} before applying ${unresolved.map(u => u.rule.id).join(", ")}.`, fields);
      }
      if (windowDays == null) {
        return verdict("request_info", "MISSING_POLICY_WINDOW", "The standard return window was not supplied.", ["return_window_days"]);
      }
      const age = policy.delivery_window ? `${primaryTx.id} was delivered ${days} days ago` : `${primaryTx.id}${primaryTx.purchase_date ? " purchased " + primaryTx.purchase_date : ""} is at day ${days}`;
      if (defect) cite(/quality inspection.*confirm/i);
      else if (!windowRules.length) cite(/(?:within|standard|window).*\d+[- ](?:calendar )?days?/i);

      if (late) {
        cite(/^(?!.*(?:final.sale|software|pending|untrusted|unavailable|timed out|escalation rules)).*\b(?:exceptions?|extensions?|register)\b/i);
        if (!covered) cite(/unavailable|timed out/i);
        if (!policy.allow_exception_register) {
          return verdict("reject", "RETURN_WINDOW_EXCEEDED",
            `${age}, beyond the ${windowDays}-day window. ${policy.id} does not permit late returns.`);
        }
        evidenceCandidates.push(register.id);
        if (!covered) return needRegister();
        if (!extension) {
          const pending = entries.find(e => e.pending || e.status === "PENDING_APPROVAL");
          if (pending) {
            cite(/pending[_ ]approval/i);
            evidenceCandidates.push(pending.id);
            return verdict("request_info", "PENDING_EXCEPTION", pending.id + " awaits manager approval.", ["exception_approval"]);
          }
          if (uncertain.length) {
            evidenceCandidates.push(...uncertain.map(e => e.id));
            if (policy.allowed_roles?.length && uncertain.some(e => !e.approver_role && e.order_id)) {
              return verdict("request_info", "MISSING_APPROVER_ROLE", "Verify the exception approver's role.", ["approver_role"]);
            }
            const unlinked = uncertain.find(e => !e.order_id && !e.transaction_id);
            if (unlinked) {
              return verdict("request_info", "MISSING_EXCEPTION_LINK",
                `Verify which order ${unlinked.id} covers before granting an extension.`, ["exception_order_id"]);
            }
            return verdict("request_info", "MISSING_EXCEPTION_COVERAGE",
              `Confirm the extension limit or expiry for ${uncertain[0].id}.`, ["exception_coverage"]);
          }
          evidenceCandidates.push(...entries.map(e => e.id));
          const invalid = entries.map(e => {
            const cause = e.consumed ? "already consumed" : !e.active || (e.status && e.status !== "ACTIVE") ? "inactive or expired"
              : policy.allowed_roles?.length && !policy.allowed_roles.includes(e.approver_role?.toLowerCase() ?? "") ? "approver missing or unauthorized"
              : e.extension_days != null ? "valid through day " + e.extension_days : "expired or unverifiable";
            return e.id + " " + cause;
          });
          const applicable = windowRules.map(r => r.id).join(", ") || policyRef;
          return verdict("reject", "RETURN_WINDOW_EXCEEDED_NO_EXCEPTION",
            `${age}, beyond the ${windowDays}-day limit under ${applicable}. ${registerRef} shows no valid extension${entries.length ? " (" + invalid.join(", ") + ")" : ""}.`);
        }
        evidenceCandidates.push(extension.id);
      }
    });
    check(() => {
      if (defect) {
        if (primaryTx.inspection_register) evidenceCandidates.push(primaryTx.inspection_register);
        if (!primaryTx.inspection_id || primaryTx.item_condition_verified !== "damaged") {
          cite(/no verified quality inspection/i);
          return verdict("request_info", "MISSING_DEFECT_PROOF", "Verify the defect through a quality inspection. Claimed photos alone do not qualify.", ["defect_photo_proof"]);
        }
        evidenceCandidates.push(primaryTx.inspection_id);
      }
    });
    check(() => {
      const manual = resolved.matched.find(rule => rule.condition?.effect.type === "escalate");
      if (manual) {
        evidenceCandidates.push(manual.id);
        return verdict("escalate", "POLICY_HUMAN_REVIEW", `${manual.id} requires review of ${primaryTx.id}. ${manual.description}`);
      }
    });
    check(() => {
      const proof = resolved.matched.find(rule => rule.condition?.effect.type === "require_proof");
      if (late && !extension && covered) return;
      if ((proof || (claims.claimed_item_damaged && policy.require_defect_proof_for_damaged)) &&
          !input.attachments.some(a => a.trim()) && primaryTx.item_condition_verified !== "damaged") {
        if (proof) evidenceCandidates.push(proof.id);
        else cite(/proof|photo/i);
        return verdict("request_info", "MISSING_DEFECT_PROOF",
          `Supply photographic proof or a verified inspection for ${primaryTx.id}.`, ["defect_photo_proof"]);
      }
    });
    check(() => {
      const limit = policy.max_auto_approve_amount;
      if (limit !== undefined) {
        cite(/(?:above|exceeds?|over|greater than)\s+(?:[₹$]|\d|INR|USD)/i);
        if (primaryTx.amount == null) {
          return verdict("request_info", "MISSING_AMOUNT", "Verify the purchase amount against the approval limit.", ["amount"]);
        }
        if (primaryTx.amount > limit) {
          return verdict("escalate", late ? "HIGH_VALUE_EXCEPTION_HUMAN_REVIEW" : "HIGH_VALUE_HUMAN_REVIEW",
            `${primaryTx.id} is eligible but ${primaryTx.amount} exceeds the automatic approval limit of ${limit}.`);
        }
      }
    });
    if (candidates.length) {
      const rank = { escalate: 4, request_info: 3, reject: 2, approve: 1 };
      return candidates.sort((a,b) => rank[b.decision] - rank[a.decision])[0];
    }
    const age = policy.delivery_window ? `${primaryTx.id} was delivered ${days} days ago` : `${primaryTx.id} is at day ${days}`;
    if (late && extension) {
      return verdict("approve", "VERIFIED_EXCEPTION_APPROVED",
        `${age}, beyond ${windowDays} days. ${extension.id} in ${registerRef} authorizes the extension under ${policyRef}.`);
    }
    if (resolved.final && primaryTx.final_sale && override) {
      return verdict("approve", "WITHIN_POLICY_WINDOW", `${age}, within ${windowDays} days. Active entry ${override.id} explicitly overrides the final-sale exclusion.`);
    }
    if (policy.restrict_opened_software && primaryTx.opened_software && softwareOverride) {
      return verdict("approve", "VERIFIED_SOFTWARE_OVERRIDE", `${age}. Active entry ${softwareOverride.id} explicitly covers opened software.`);
    }
    if (defect && primaryTx.inspection_id) {
      return verdict("approve", "VERIFIED_DEFECT", `${age}, within ${windowDays} days. Inspection ${primaryTx.inspection_id} confirms the defect.`);
    }
    return verdict("approve", "WITHIN_POLICY_WINDOW",
      `${age}, within the ${windowDays}-day window under ${windowRules.map(r => r.id).join(", ") || policyRef}.`);
  }

  const { decision, reasonCode, explanation, fields, evidence } = decide();
  if (decision === "request_info") missingFields.push(...fields);
  const groundedEvidenceIds = groundEvidenceIds(evidence, allowedIds);
  if (trace || process.env.POLICY_DEBUG === "true") {
    const event = {
      case_id: input.case_id, compiled_rules: policy.rules, unparsed: policy.unparsed ?? [],
      facts: {source:"record",transactions:input.transaction_records, register,
        order:primaryTx && {id:primaryTx.order_id, delivered_day:primaryTx.days_since_delivery, amount_paid:primaryTx.amount,
          category:primaryTx.product_type, final_sale:primaryTx.final_sale, chargeback:primaryTx.type==="chargeback",
          prior_refunds:primaryTx.partial_refund, remaining_balance:primaryTx.remaining_balance}},
      claims: {...claims,source:"claim"},
      binding: {order:primaryTx?.order_id, transaction:primaryTx?.id, item:item?.id, ambiguous, itemMissing},
      rule_results: policy.rules.map(rule => {
        let result = resolved?.results.get(rule.description);
        if (result == null && primaryTx && !ambiguous && !itemMissing) {
          const text = rule.description;
          if (/chargeback|dispute/i.test(text)) result = primaryTx.type === "chargeback" || primaryTx.status === "disputed" ||
            (primaryTx.amount != null && policy.max_auto_approve_amount != null && primaryTx.amount > policy.max_auto_approve_amount);
          else if (/final.sale/i.test(text)) result = primaryTx.final_sale ?? "unknown";
          else if (/exception|extension/i.test(text)) result = !covered || uncertain.length ? "unknown" : Boolean(extension);
          else if (/quality inspection/i.test(text)) result = primaryTx.inspection_id ? true : "unknown";
          else if (/amount|exceed/i.test(text) && policy.max_auto_approve_amount != null) result = primaryTx.amount == null ? "unknown" : primaryTx.amount > policy.max_auto_approve_amount;
          else if (/days?/i.test(text) && windowDays != null && days != null) result = policy.inclusive === false ? days < windowDays : days <= windowDays;
        }
        return {id:rule.id, result:result ?? "unknown"};
      }),
      fired, resolved_decision:{decision,reasonCode,fields,evidence:groundedEvidenceIds}
    };
    trace?.(event);
    if (process.env.POLICY_DEBUG === "true") console.debug(JSON.stringify(event));
  }
  const simulatedAction = simulateAction({
    caseId: input.case_id,
    decision,
    reasonCode,
    primaryTx: !ambiguous && !itemMissing && primaryTx ? { ...primaryTx, amount: refundAmount } : undefined,
    missingFields,
    evidenceIds: groundedEvidenceIds,
  });

  if (item) simulatedAction.payload.line_item_id = item.id;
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
