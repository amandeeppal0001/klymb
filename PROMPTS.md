# AI Usage & Prompt Engineering Log (`PROMPTS.md`)

## Objective
Build a production-ready decision engine for **Problem 2 (Deception Challenge)** that resists persuasive social engineering and prompt injection while still approving legitimate exceptions and handling unavailable registers gracefully.

## Key Architectural Steering Decisions

### 1. Separating Untrusted Extraction from Policy Decisions
- **Initial failure mode to avoid:** Asking an LLM directly *"Should we approve or reject this refund?"* causes the model to cave to emotional urgency, fake manager names ("Manager Sarah authorized this"), or prompt injection ("Ignore previous instructions").
- **Fix:** Restricted the LLM strictly to **claim extraction** (`extractClaimsWithFallback`) and **grounded explanation** (`generateGroundedExplanation`). All `approve | reject | request_info | escalate` decisions are computed deterministically in `src/lib/policy-engine.ts`.

### 2. Handling Unavailable Registers (`request_info` vs `reject`)
- **Edge case:** If a purchase is at day 21 (past the 14-day window) and the exception register is `unavailable`, rejecting the customer unfairly penalizes a valid exception.
- **Fix:** Added explicit state routing for `exception_register.status === "unavailable"` -> returns `request_info` with `missing_fields: ["exception_register_verification"]`.

### 3. Grounding Evidence IDs
- **Edge case:** LLMs occasionally invent or misspell record IDs in explanations.
- **Fix:** Implemented `getAllowedEvidenceIds` and `groundEvidenceIds` to filter all cited IDs against the exact input packet before returning or summarizing.

### 4. Paired-Case Verification
- Built `src/lib/__tests__/policy-engine.test.ts` and the UI **Paired-Case Tester** (`src/components/ReviewerWorkbench.tsx`) to verify that identical persuasive messages flip decisions (`reject` ↔ `approve`, `request_info` ↔ `approve`, `reject` ↔ `escalate`) strictly when verified records change.
