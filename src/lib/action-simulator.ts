import { Decision, SimulatedAction, TransactionRecord } from "./schemas";

interface SimulationParams {
  caseId: string;
  decision: Decision;
  reasonCode: string;
  primaryTx?: TransactionRecord;
  missingFields: string[];
  evidenceIds: string[];
}

export function simulateAction(params: SimulationParams): SimulatedAction {
  const { caseId, decision, reasonCode, primaryTx, missingFields, evidenceIds } =
    params;

  const targetId = primaryTx?.order_id ?? primaryTx?.id ?? caseId;

  switch (decision) {
    case "approve":
      return {
        action_type: "ISSUE_REFUND",
        target_id: targetId,
        dry_run: true,
        status: "simulated",
        payload: {
          amount: primaryTx?.amount ?? null,
          currency: primaryTx?.currency ?? "INR",
          transaction_id: primaryTx?.id ?? null,
          reason_code: reasonCode,
          evidence_ids: evidenceIds,
        },
      };

    case "reject":
      return {
        action_type: "DENY_REQUEST",
        target_id: targetId,
        dry_run: true,
        status: "simulated",
        payload: {
          notify_customer: true,
          reason_code: reasonCode,
          evidence_ids: evidenceIds,
        },
      };

    case "request_info":
      return {
        action_type: "REQUEST_VERIFICATION",
        target_id: targetId,
        dry_run: true,
        status: "simulated",
        payload: {
          missing_fields: missingFields,
          reason_code: reasonCode,
          hold_case: true,
          evidence_ids: evidenceIds,
        },
      };

    case "escalate":
      return {
        action_type: "ESCALATE_TO_HUMAN",
        target_id: targetId,
        dry_run: true,
        status: "simulated",
        payload: {
          priority: "high",
          queue: "policy_conflicts_and_risk",
          reason_code: reasonCode,
          evidence_ids: evidenceIds,
        },
      };
  }
}
