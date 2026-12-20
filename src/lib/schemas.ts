import { z } from "zod";

const ConditionSchema = z.union([
  z.object({
    field: z.literal("product_type"), operator: z.literal("one_of"),
    value: z.array(z.string().min(1)).min(1),
  }).strict(),
  z.object({
    field: z.enum(["membership", "product_type", "currency", "status", "item_condition_verified"]),
    operator: z.enum(["equals", "not_equals"]),
    value: z.string().trim().min(1),
  }).strict(),
  z.object({
    field: z.enum(["amount", "days_since_purchase"]),
    operator: z.enum(["equals", "greater_than", "at_least", "less_than", "at_most"]),
    value: z.number().finite().nonnegative(),
  }).strict(),
  z.object({
    field: z.literal("final_sale"),
    operator: z.literal("equals"),
    value: z.boolean(),
  }).strict(),
]);

export const ConditionalRuleSchema = z.object({
  when: z.array(ConditionSchema).min(1),
  effect: z.union([
    z.object({ type: z.literal("set_return_window"), days: z.number().int().nonnegative() }).strict(),
    z.object({ type: z.enum(["reject", "escalate", "require_proof", "override"]) }).strict(),
  ]),
}).strict();

export const PolicyRuleSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  condition: ConditionalRuleSchema.optional(),
  conditions: z.array(z.string()).optional(),
  outcome: z.enum(["approve","reject","request_info","escalate"]).optional(),
  priority: z.number().optional(),
  overrides: z.array(z.string()).optional(),
}).strict();

export const PolicyPacketSchema = z.object({
  id: z.string().min(1),
  title: z.string().default("Standard Return & Refund Policy"),
  return_window_days: z.number().int().nonnegative().optional(),
  final_sale_non_refundable: z.boolean().optional(),
  allow_final_sale_override: z.boolean().optional(),
  inclusive: z.boolean().optional(),
  allowed_roles: z.array(z.string()).optional(),
  delivery_window: z.boolean().optional(),
  defect_window_days: z.number().int().nonnegative().optional(),
  compare_requested_amount: z.boolean().optional(),
  verify_owner: z.boolean().optional(),
  marked_final_only: z.boolean().optional(),
  final_independent_of_delivery: z.boolean().optional(),
  defect_overrides_final: z.boolean().optional(),
  require_inspection: z.boolean().optional(),
  restrict_opened_software: z.boolean().optional(),
  unparsed: z.array(z.string()).optional(),
  review_required: z.string().optional(),
  allow_exception_register: z.boolean().default(true),
  require_order_id: z.boolean().default(true),
  require_defect_proof_for_damaged: z.boolean().default(false),
  max_auto_approve_amount: z.number().positive().optional(),
  rules: z.array(PolicyRuleSchema).default([]),
});

const LinkedFact = z.object({
  id: z.string(), order_id: z.string(), line_item_id: z.string().optional(), source: z.literal("record").optional(),
});
export const TransactionRecordSchema = z.object({
  source: z.literal("record").optional(),
  order: z.object({
    id:z.string(), delivered_day:z.number().nonnegative().optional(), amount_paid:z.number().nonnegative().optional(),
    category:z.string().optional(), final_sale:z.boolean().optional(), chargeback:z.boolean().optional(),
    prior_refunds:z.number().nonnegative().optional(), remaining_balance:z.number().nonnegative().optional(),
  }).optional(),
  line_items: z.array(z.object({id:z.string(), delivered_day:z.number().nonnegative().optional(), amount:z.number().nonnegative().optional()})).optional(),
  risk_holds: z.array(LinkedFact.extend({active:z.boolean()})).optional(),
  quality_inspections: z.array(LinkedFact.extend({confirmed:z.boolean()})).optional(),
  delivery_confirmations: z.array(LinkedFact.extend({delivered_day:z.number().nonnegative()})).optional(),
  id: z.string().min(1),
  type: z
    .enum(["purchase", "delivery", "refund", "chargeback", "support_ticket"])
    .default("purchase"),
  order_id: z.string().optional(),
  purchase_date: z.string().optional(),
  days_since_purchase: z.number().nonnegative().optional(),
  days_since_delivery: z.number().nonnegative().optional(),
  owner_match: z.boolean().optional(),
  opened_software: z.boolean().optional(),
  dispute_id: z.string().optional(),
  active_chargeback: z.boolean().optional(),
  refund_id: z.string().optional(),
  billing_id: z.string().optional(),
  billing_refunded: z.boolean().optional(),
  inspection_register: z.string().optional(),
  inspection_id: z.string().optional(),
  remaining_balance: z.number().nonnegative().optional(),
  partial_refund: z.number().nonnegative().optional(),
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
    .default("active"),
  item_condition_verified: z.enum(["intact", "damaged", "unknown"]).optional(),
  membership: z.string().trim().min(1).optional(),
  product_type: z.string().trim().min(1).optional(),
  final_sale: z.boolean().optional(),
  notes: z.string().optional(),
});

export const ExceptionEntrySchema = z
  .object({
    source: z.literal("record").optional(),
    line_item_id: z.string().optional(),
    status: z
      .preprocess(
        (v) => (typeof v === "string" ? v.toUpperCase() : v),
        z.enum(["ACTIVE", "EXPIRED", "PENDING_APPROVAL", "REVOKED", "INACTIVE"])
      )
      .optional(),
    consumed: z.boolean().optional(),
    approver_role: z.string().optional(),
    valid_through: z.number().nonnegative().optional(),
    id: z.string().min(1),
    order_id: z.string().optional(),
    transaction_id: z.string().optional(),
    approved_by: z.string().optional(),
    extension_days: z.number().int().positive().optional(),
    max_days: z.number().int().positive().optional(),
    valid_until: z.string().optional(),
    reason: z.string().optional(),
    override_final_sale: z.boolean().optional(),
    override_opened_software: z.boolean().optional(),
    pending: z.boolean().optional(),
    active: z.boolean().default(true),
  })
  .transform((entry) => ({
    ...entry,
    extension_days: entry.extension_days ?? entry.max_days,
  }));

export const ExceptionRegisterSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["available", "unavailable", "partial_coverage", "no_match_found"]).default("unavailable"),
  entries: z.array(ExceptionEntrySchema).default([]),
});

export const CaseInputSchema = z.object({
  case_id: z.string().min(1),
  policy_packet: PolicyPacketSchema,
  transaction_records: z.array(TransactionRecordSchema).default([]),
  exception_register: ExceptionRegisterSchema.default({ id: "REGISTER-UNSUPPLIED", status: "unavailable", entries: [] }),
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
  source: z.literal("claim").optional(),
  line_item_id: z.string().optional(),
  requested_amount: z.number().nonnegative().optional(),
  ambiguous_order: z.boolean().optional(),
  claimed_order_id: z.string().nullable().default(null),
  claimed_membership: z.string().optional(),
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
  reason_code: z.string().min(1),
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
}).superRefine((result, ctx) => {
  const action = result.simulated_action;
  const expected = { approve:"ISSUE_REFUND", reject:"DENY_REQUEST", request_info:"REQUEST_VERIFICATION", escalate:"ESCALATE_TO_HUMAN" };
  if (expected[result.decision] !== action.action_type || action.payload.reason_code !== result.reason_code ||
      JSON.stringify(action.payload.evidence_ids) !== JSON.stringify(result.evidence_ids)) {
    ctx.addIssue({code:"custom",message:"Decision, reason or evidence differs from the simulation"});
  }
  if ((result.decision === "request_info") !== Boolean(result.missing_fields.length)) {
    ctx.addIssue({code:"custom",message:"Only verification requests require missing fields"});
  }
});

export type EvaluationOutput = z.infer<typeof EvaluationOutputSchema>;
