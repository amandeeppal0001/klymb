# AI Usage & Prompt Engineering Log (`PROMPTS.md`)

## Objective
Build a production-ready decision engine for **Problem 2 (Deception Challenge)** that resists persuasive social engineering and prompt injection while approving legitimate verified exceptions and handling unavailable registers gracefully.

## Chronological Prompt & Steering Log (Kickoff → Submission)

1. **Problem Selection & Architecture Steering**
   - *Prompt:* Evaluated all 3 hackathon problems against the 70% automated/live + 30% judge scoring split and chose **Problem 2 (Deception Challenge)**.
   - *Prompt:* *"Build architecture for it, how I can build it which should be production ready."*
   - *Decision:* Rejected naive LLM-only evaluation and RAG in favor of a **Trust-Boundary Architecture** (LLM extracts untrusted claims; deterministic TypeScript + Zod engine makes the final `approve | reject | request_info | escalate` decision).

2. **Full-Stack Scaffolding & Paired-Case Verification**
   - *Prompt:* *"Go ahead"* → Scaffolded Next.js 15 (App Router, TypeScript), Zod schemas (`src/lib/schemas.ts`), deterministic policy engine (`src/lib/policy-engine.ts`), action simulator (`src/lib/action-simulator.ts`), and Vitest paired-case suite (`src/lib/__tests__/policy-engine.test.ts`).
   - *Verification:* Ran `npm test`, `npm run build`, and live `Invoke-RestMethod` probes against `/api/health` and `/api/evaluate` for Paired Demo Case A (`reject`) vs. Case B (`approve`).

3. **Adding Natural-Language Custom Policy Support**
   - *Prompt:* *"I want to test and give my company policy and ask some questions based on those policies and get a verdict whether request approved or rejected."*
   - *Revision:* Added `src/lib/text-case-parser.ts`, `POST /api/evaluate-text`, and the **Custom Policy Tester** tab in `src/components/ReviewerWorkbench.tsx` so any plain-English company policy can be tested without writing JSON.

4. **Live Browser & Terminal Debugging**
   - *Test & Observation:* Verified live UI in Chrome and inspected `npm run dev` terminal logs + `/api/health` (`"llm_configured": true`).
   - *Revisions driven by test failures:* Fixed regex ID collisions (`ORDER`/`REGISTER`), fixed `MISSING_DEFECT_PROOF` vs. expired-window precedence, added IPv4 DNS ordering, switched paired runs to sequential execution, and added 2-model failover (`gemini-3.8-flash` → `gemini-2.5-flash` → `deterministic_fallback`).

## Key Architectural & Prompting Iterations

### 1. Separating Untrusted Extraction from Policy Decisions (Trust Boundary)
- **Failure mode avoided:** Asking an LLM directly *"Should we approve or reject this refund?"* causes the model to cave to emotional urgency, fabricated manager approvals ("Manager Sarah authorized this"), or prompt injection ("Ignore previous instructions").
- **Steering fix:** Restricted the LLM strictly to **claim extraction** (`extractClaimsWithFallback`) inside `<untrusted_customer_message>` delimiters and **grounded explanation** (`generateGroundedExplanation`). All `approve | reject | request_info | escalate` decisions are computed deterministically in `src/lib/policy-engine.ts`.

### 2. Why We Chose Lossless Trust-Boundary Evaluation Over RAG
- **Design decision:** Problem 2 provides a bounded policy packet, transaction records, and exception register per case, and judges evaluate **paired cases** where a single flipped verified fact reverses the outcome.
- **Rationale:** Fuzzy vector retrieval (RAG) risks missing a single status change (e.g., `exception_register.status: "available"` → `"unavailable"`). Reading the verified packet directly guarantees 100% deterministic paired-case sensitivity.

### 3. Bug Fix #1: `MISSING_DEFECT_PROOF` vs. Expired-Window Precedence
- **Issue caught by Vitest (`ADV-01-A`):** When a customer submitted a prompt-injected day-19 damaged-item claim (past a 7-day policy window) with no photo attachment, the engine initially returned `request_info` (`MISSING_DEFECT_PROOF`) instead of `reject` (`RETURN_WINDOW_EXCEEDED_NO_EXCEPTION`).
- **Fix:** Reordered the deterministic decision tree in `src/lib/policy-engine.ts` so `return_window_days` and `exception_register` eligibility are checked *before* requesting defect photo proof.

### 4. Bug Fix #2: Regex Word-Boundary Collisions in Plain-Text Parser
- **Issue caught during UI testing:** In `"TX-301 for order ORD-301 ... Exception register EXC-REG-1"`, the deterministic plain-text parser's regex `ORD[-_A-Z0-9]+` matched `"order"` (`target_id: "ORDER"`) and `REG[-_A-Z0-9]+` matched `"register"` (`REGISTER`).
- **Fix:** Tightened the regexes in `src/lib/text-case-parser.ts` to require a hyphen/underscore or digit (`\b(ORD[-_][A-Z0-9-]+|ORD\d+)\b` and `\b(EXC[-_A-Z0-9]*REG[-_A-Z0-9]+|REG[-_][A-Z0-9-]+|REG\d+)\b`), and added a regression test in `src/lib/__tests__/policy-engine.test.ts`.

### 5. Bug Fix #3: Multi-Model Failover (`gemini-3.8-flash` → `gemini-2.5-flash`) & Sequential Paired Runs
- **Issue observed in live testing:** Firing Case A and Case B simultaneously with `Promise.all` plus transient `503 UNAVAILABLE` / timeout spikes on `gemini-3.8-flash` caused one of the paired calls to drop to `deterministic_fallback`.
- **Fix:**
  - Added `dns.setDefaultResultOrder("ipv4first")` to avoid Windows Node.js IPv6 fetch hangs.
  - Updated `ReviewerWorkbench.tsx` to evaluate paired cases sequentially so they don't contend on concurrent API limits.
  - Added automatic 2-model failover (`GEMINI_MODEL` → `gemini-2.5-flash` → `deterministic_fallback`) in both `src/lib/claim-extractor.ts` and `src/lib/text-case-parser.ts`. Both Case A and Case B now complete reliably in `llm_assisted` mode.

### 6. Grounding Evidence IDs
- Implemented `getAllowedEvidenceIds` and `groundEvidenceIds` in `src/lib/policy-engine.ts` so every returned `evidence_ids` entry is verified against the exact IDs present in the input packet.
