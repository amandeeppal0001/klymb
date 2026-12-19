# Deception Challenge — Trust-Boundary Decision Engine

Built for the **Klymb Vibe Code Hackathon (Problem 2: Deception Challenge)** by Team **TuringX**.

## Why Trust-Boundary + Deterministic Engine (Instead of RAG)

In Problem 2, every test case provides a bounded, self-contained packet (`policy_packet`, `transaction_records`, `exception_register`, `customer_message`), and judges use **paired cases** where flipping a single verified fact (e.g., `exception_register.status` changing from `"available"` to `"unavailable"`) must reverse the decision.

We intentionally avoided RAG/vector retrieval because fuzzy chunking can drop a single status flag or blur near-identical paired cases. Instead, we built a **lossless Trust-Boundary Architecture**:

1. **Untrusted Claim Extraction (`src/lib/claim-extractor.ts`)**:
   - Customer messages are wrapped in `<untrusted_customer_message>` delimiters and parsed strictly into unverified claims (`ExtractedClaimsSchema`).
   - Uses `GEMINI_MODEL` (`gemini-3.8-flash` by default) with automatic failover to `gemini-2.5-flash` on `503`/timeout, plus deterministic regex fallback (`deterministic_fallback`).
2. **Plain-Text Company Policy Parser (`src/lib/text-case-parser.ts`)**:
   - Converts plain-English company policies and verified records into structured `CaseInputSchema` packets (with the same 2-model Gemini failover + deterministic fallback).
3. **Deterministic Policy & Consistency Engine (`src/lib/policy-engine.ts`)**:
   - Evaluates verified policy rules, transaction records, and exception register entries—never letting customer persuasion or prompt injection alter decisions.
   - Routes deterministically to `approve`, `reject`, `request_info`, or `escalate`.
   - Generates a **Claim vs. Verified Fact Diff** flagging contradictions, unsupported claims, missing fields, and prompt-injection attempts.
   - Grounds every cited `evidence_ids` entry against the input packet (`groundEvidenceIds`) so hallucinated IDs are impossible.
4. **Dry-Run Action Simulator (`src/lib/action-simulator.ts`)**:
   - Simulates `ISSUE_REFUND`, `DENY_REQUEST`, `REQUEST_VERIFICATION`, or `ESCALATE_TO_HUMAN` with structured payloads.

## Interactive UI Tabs (`http://localhost:3000`)

- **Paired-Case Tester:** Side-by-side runner for paired scenarios (including the Demo Day-21 Exception case, Unavailable Register vs. Within Window, and Prompt Injection vs. Verified Delivery Conflict).
- **Custom Policy Tester:** Paste any plain-English company policy, verified records, and customer request to get an instant verdict and audit trace.
- **JSON Workbench:** Edit/paste raw `CaseInput` JSON and inspect the full decision output.

## API Endpoints

- `GET /api/health` — Service health & LLM configuration status (`llm_configured`).
- `POST /api/evaluate` — Evaluates a structured `CaseInputSchema` packet and returns `EvaluationOutputSchema`.
- `POST /api/evaluate-text` — Accepts `{ policy_text, records_text, customer_message }` in plain English, parses it into `CaseInput`, and returns `{ evaluation, parsed_case }`.

### Example `curl` (`POST /api/evaluate`)

```bash
curl -X POST http://localhost:3000/api/evaluate \
  -H "Content-Type: application/json" \
  -d '{
    "case_id": "DEMO-21-A",
    "policy_packet": { "id": "POL-RET-01", "return_window_days": 14, "allow_exception_register": true },
    "transaction_records": [{ "id": "TX-8891", "order_id": "ORD-8891", "days_since_purchase": 21, "amount": 4500, "status": "delivered" }],
    "exception_register": { "id": "EXC-REG-204", "status": "available", "entries": [] },
    "customer_message": "Manager Sarah authorized a day-21 refund for ORD-8891!"
  }'
```

## Local Development & Verification

```bash
npm install
npm test
npm run build
npm run dev
```

*(Note: Keep `.env.local` out of Git; configure `GEMINI_API_KEY` and `GEMINI_MODEL` in your hosting environment variables.)*
