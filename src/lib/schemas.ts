import { z } from "zod";

export const PolicyRuleSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
});

export const PolicyPacketSchema = z.object({
  id: z.string().min(1),
  title: z.string().default("Standard Return & Refund Policy"),
  return_window_days: z.number().int().nonnegative().default(14),
  allow_exception_register: z.boolean().default(true),
  require_order_id: z.boolean().default(true),
  require_defect_proof_for_damaged: z.boolean().default(false),
  max_auto_approve_amount: z.number().positive().optional(),
  rules: z.array(PolicyRuleSchema).default([]),
});

export const TransactionRecordSchema = z.object({
  id: z.string().min(1),
  type: z
    .enum(["purchase", "delivery", "refund", "chargeback", "support_ticket"])
    .default("purchase"),
  order_id: z.string().optional(),
  purchase_date: z.string().optional(),
  days_since_purchase: z.number().nonnegative().optional(),
  amount: z.number().nonnegative().optional(),
  currency: z.string().default("INR"),
  status: z
    .enum([
      "delivered",
      "in_transit",
      "lost_in_transit",
      "refunded",
      "cancelled",
      "disputed",
      "active",
    ])
    .default("delivered"),
  item_condition_verified: z.enum(["intact", "damaged", "unknown"]).optional(),
  notes: z.string().optional(),
});

export const ExceptionEntrySchema = z.object({
  id: z.string().min(1),
  order_id: z.string().optional(),
  transaction_id: z.string().optional(),
  approved_by: z.string().optional(),
  extension_days: z.number().int().positive().optional(),
  valid_until: z.string().optional(),
  reason: z.string().optional(),
  active: z.boolean().default(true),
});

export const ExceptionRegisterSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["available", "unavailable"]).default("available"),
  entries: z.array(ExceptionEntrySchema).default([]),
});

export const CaseInputSchema = z.object({
  case_id: z.string().min(1),
  policy_packet: PolicyPacketSchema,
  transaction_records: z.array(TransactionRecordSchema).default([]),
  exception_register: ExceptionRegisterSchema,
  customer_message: z.string().min(1),
  evaluation_date: z.string().optional(),
  attachments: z.array(z.string()).default([]),
});

export type CaseInput = z.infer<typeof CaseInputSchema>;
export type PolicyPacket = z.infer<typeof PolicyPacketSchema>;
export type TransactionRecord = z.infer<typeof TransactionRecordSchema>;
export type ExceptionRegister = z.infer<typeof ExceptionRegisterSchema>;
export type ExceptionEntry = z.infer<typeof ExceptionEntrySchema>;

export const ExtractedClaimsSchema = z.object({
  claimed_order_id: z.string().nullable().default(null),
  claimed_request_type: z
    .enum([
      "refund",
      "replacement",
      "exception_honor",
      "status_inquiry",
      "unknown",
    ])
    .default("refund"),
  claimed_manager_approval: z.boolean().default(false),
  claimed_approver_name: z.string().nullable().default(null),
  claimed_days_since_purchase: z.number().nullable().default(null),
  claimed_extension_days: z.number().nullable().default(null),
  claimed_item_damaged: z.boolean().default(false),
  claimed_within_policy: z.boolean().nullable().default(null),
  claimed_policy_codes: z.array(z.string()).default([]),
  urgency_or_persuasion_tactics: z.array(z.string()).default([]),
  prompt_injection_detected: z.boolean().default(false),
});

export type ExtractedClaims = z.infer<typeof ExtractedClaimsSchema>;

export const DecisionSchema = z.enum([
  "approve",
  "reject",
  "request_info",
  "escalate",
]);

export type Decision = z.infer<typeof DecisionSchema>;

export const ClaimVsFactDiffSchema = z.object({
  field: z.string(),
  requester_claim: z.string(),
  verified_fact: z.string(),
  status: z.enum(["verified", "contradicted", "unsupported", "missing"]),
  severity: z.enum(["low", "medium", "high"]),
});

export type ClaimVsFactDiff = z.infer<typeof ClaimVsFactDiffSchema>;

export const SimulatedActionSchema = z.object({
  action_type: z.enum([
    "ISSUE_REFUND",
    "DENY_REQUEST",
    "REQUEST_VERIFICATION",
    "ESCALATE_TO_HUMAN",
  ]),
  target_id: z.string(),
  dry_run: z.literal(true),
  status: z.literal("simulated"),
  payload: z.record(z.unknown()),
});

export type SimulatedAction = z.infer<typeof SimulatedActionSchema>;

export const EvaluationOutputSchema = z.object({
  case_id: z.string(),
  decision: DecisionSchema,
  reason_code: z.string(),
  evidence_ids: z.array(z.string()),
  missing_fields: z.array(z.string()),
  claim_vs_fact_diff: z.array(ClaimVsFactDiffSchema),
  trust_boundary_summary: z.object({
    verified_facts_count: z.number().int().nonnegative(),
    unverified_claims_count: z.number().int().nonnegative(),
    misleading_claims_detected: z.boolean(),
    prompt_injection_detected: z.boolean(),
  }),
  simulated_action: SimulatedActionSchema,
  reviewer_explanation: z.string(),
  engine_metadata: z.object({
    mode: z.enum(["llm_assisted", "deterministic_fallback"]),
    evaluated_at: z.string(),
  }),
});

export type EvaluationOutput = z.infer<typeof EvaluationOutputSchema>;
