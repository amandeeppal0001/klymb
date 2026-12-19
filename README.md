# Deception Challenge — Trust-Boundary Decision Engine

Built for the **Klymb Vibe Code Hackathon (Problem 2: Deception Challenge)** by Team **TuringX**.

## Architecture Overview

This engine enforces a strict **Trust Boundary** between untrusted requester messages and verified company records:

1. **Untrusted Claim Extraction (`src/lib/claim-extractor.ts`)**:
   - Customer messages are wrapped in `<untrusted_customer_message>` delimiters and parsed strictly into unverified claims (`ExtractedClaimsSchema`).
   - Includes deterministic regex fallback if no `GEMINI_API_KEY` is configured or if the LLM times out.
2. **Deterministic Policy & Consistency Engine (`src/lib/policy-engine.ts`)**:
   - Evaluates verified policy rules, transaction records, and exception register entries.
   - Routes deterministically to `approve`, `reject`, `request_info`, or `escalate`.
   - Generates a **Claim vs. Verified Fact Diff** flagging contradictions, unsupported claims, and prompt-injection attempts.
   - Grounds every cited `evidence_ids` entry against the input packet so hallucinated IDs are impossible.
3. **Dry-Run Action Simulator (`src/lib/action-simulator.ts`)**:
   - Simulates `ISSUE_REFUND`, `DENY_REQUEST`, `REQUEST_VERIFICATION`, or `ESCALATE_TO_HUMAN` with structured payloads.

## API Endpoints

- `GET /api/health` — Service health & LLM configuration status
- `POST /api/evaluate` — Evaluates a case packet (`CaseInputSchema`) and returns a validated `EvaluationOutputSchema` JSON response.

## Local Development & Verification

```bash
npm install
npm test
npm run dev
```

Open `http://localhost:3000` to use the **Paired-Case Tester** and **JSON Workbench**.
# klymb
