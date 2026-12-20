# Deception Challenge — Trust-Boundary Decision Engine

Built for the **Klymb Vibe Code Hackathon (Problem 2: Deception Challenge)** by Team **TuringX**.

## How the decision engine works

The judge supplies a complete packet. The engine reads every supplied rule and scopes the records to the requested order. Similarity search could omit a decisive exception, so this path needs no embeddings, vector database or remote policy store.

```mermaid
flowchart TD
  P[Policy text or structured JSON] --> R[Compile and validate conditions]
  T[Transaction records and exception register] --> V[Match order, dates and active entries]
  M[Untrusted customer message] --> C[Gemini claim extraction with local fallback]
  C -->|Order reference only| V
  R --> D[Evaluate applicable rules]
  V --> D
  C --> F[Compare claims with verified facts]
  V --> F
  F --> D
  D --> O[Verdict, missing fields and source IDs]
  O --> S[Dry-run action and schema-validated response]
```

The caller supplies the authoritative fields. The app simulates verification against that packet. During case evaluation only the customer message is sent for optional Gemini extraction. The engine generates the explanation directly from the verdict and records. `llm_assisted` means claim extraction succeeded. If models are unavailable the extractor falls back to local patterns.

## Dynamic policies

Choose **Custom Policy Tester → Load membership example**. Run it, then change the verified membership to standard. The same day-21 message should produce approval under the premium rule and rejection under the standard rule. The interpreted policy is available beneath the result.

Use one numbered clause per line. For example:

```text
POL-BASE: Refunds within 14 days.
POL-EXT: Late refunds require a verified exception.
POL-GOLD: If membership is gold, set return window to 45 days.
POL-DIG: Digital products are non-refundable.
POL-RISK: If amount > 5000 and product_type is physical, escalate.
```

Supply verified facts separately, for example `TX-100 for ORD-100 was purchased 21 days ago for 2200 INR. Membership: gold. Product type: physical. Register REG-1 is available with no exception.` Use `EXC-1 for ORD-100 valid through day 25` for a verified extension. Use the JSON endpoint for multiple related records, precise dates or complex conditions.

The text parser recognizes a bounded set of refund clauses. Inspect the parsed packet before relying on a new wording. Unsupported clauses that it flags go to review. New business operations require engine support. Unavailable evidence is distinct from an explicitly empty register. A return-window extension alone cannot override a final-sale restriction.

### Structured rule example

Add this object to `policy_packet.rules` alongside the standard window in the policy packet.

```json
{
  "id": "POL-GOLD",
  "description": "Gold members have 45 days.",
  "condition": {
    "when": [{ "field": "membership", "operator": "equals", "value": "gold" }],
    "effect": { "type": "set_return_window", "days": 45 }
  }
}
```

All predicates in `when` must match the verified transaction. A false predicate rules out the clause. A missing fact that could change the verdict triggers verification. Conflicting applicable windows require review. The allowed fields and operations are defined in [schemas.ts](src/lib/schemas.ts).

| Verified fields | Operators |
| --- | --- |
| membership, product_type, status, item_condition_verified, currency | equals, not_equals |
| amount, days_since_purchase | equals, greater_than, at_least, less_than, at_most |
| final_sale | equals (boolean) |

Effects include `set_return_window`, `reject`, `require_proof` and `escalate`. Set `final_sale_non_refundable` on a policy to enforce a final-sale exclusion. Any override requires both `allow_final_sale_override` on the policy and `override_final_sale` on a valid matching entry. Supply `evaluation_date` for reproducible purchase-date and expiry checks.

## Scoring paired cases

Run `npm run test:rubric` for three local groups covering 54 pairs (108 cases). Each category awards its full weight only when its checks pass for that case. Each report averages over its group. A pair counts as correct only if both expected verdicts match.

The original group contains 30 pairs. The 16 additional adversarial pairs first scored 90.16/100 (27/32 decisions, 12/16 pairs). After the first fixes, eight further pairs first scored 96.56/100 (15/16 decisions, 7/8 pairs). These groups now serve as regression tests. They are developer-authored examples, not independent judge results.

| Points | Local check |
| ---: | --- |
| 40 | Exact decision |
| 20 | Expected claim fields and statuses, misleading flag and injection flag |
| 15 | Exact set of supporting evidence IDs |
| 15 | Exact reason code and missing fields |
| 10 | Valid shape, correct case ID, nonempty explanation, simulated action and target |

This is a development benchmark with local claim extraction. It cannot predict hidden judge scores. `npm test` also exercises the API handlers with mocked model responses, fallback behavior and case invariants.

## True Ledger+ reviewer console

Open [the homepage](http://localhost:3000/) and choose **Launch Reviewer Console** to open [the reviewer tools](http://localhost:3000/console). **Try Paired Deception Test** opens [the day-21 refund comparison](http://localhost:3000/console?demo=paired).

- **Case Review:** Choose a sample case and click **Evaluate Case**. Change the register availability or manager exception to simulate different records, then evaluate again. Select an evidence ID to highlight its source.
- **Paired-Case Tester:** Side-by-side runner for paired scenarios (including the Demo Day-21 Exception case, Unavailable Register vs. Within Window, and Prompt Injection vs. Verified Delivery Conflict).
- **Custom Policy Tester:** Enter policy clauses, verified records and a request to see the verdict and audit trace.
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


## Document imports and optional rule review

In /console, open Custom Policy Tester or Custom Dynamic Pair. Import UTF-8 TXT or a text PDF (10 MB, 100 pages, up to 100,000 characters per import). Extraction runs in the browser. Check the editable text before evaluation, especially for wrapped clauses, tables and mixed scanned content. OCR is external. A page with no readable text blocks import. Evaluation uses the current text, so edits replace the input. The app assumes the reviewer has authenticated the supplied records.

The optional comparison button sends the policy clauses to Gemini via /api/review-policy. It excludes the separate records and message fields. Missing, reordered or altered source clauses invalidate the response. A disagreement is a draft for inspection. Agreement does not prove that the policy was interpreted correctly. Evaluation always recompiles the submitted text locally and never consumes comparison output.

For example, add a separate clause such as `POL-B: When amount is at least 500 and product type is digital, set return window to 7 days.` to a standard refund policy. Check both sides of the threshold. Rules outside the supported grammar need reviewer validation.

## Edge case regression checks

Run `npm run test:edges` from the repository root. The runner reads `test_cases.json` and runs each case three times locally. It compares the decision with the expected answer and checks the full output and trace for instability, excluding the evaluation timestamp. It exits with an error if a case fails or changes between runs. For a wrong verdict the stage column estimates the first failure from available diagnostics. An exception reports the stage that threw it.

| Change | Pair names in the runner |
| --- | --- |
| Apply explicit overrides, then rank escalation, missing information, rejection and approval | defect precedence, chargeback, overlap |
| Distinguish incomplete searches from empty registers and skip irrelevant verification | register, partial |
| Use verified amounts, inclusive or exclusive limits and usable exception entries | boundary, lakh, consumed, approver, expired |
| Separate requests from quoted instructions and compare dates against records | injection, claimed date, Hinglish |
| Bind one order and item before checking delivery | substring, lines, binding, confirmation |
| Flag unsupported fields for review | coverage |
| Validate evidence, simulated action, reason and missing fields | All pairs |
| Compare traces across repeated runs | All pairs |

Use `npm run test:edges -- --trace` to print synthetic case traces. Server tracing is off by default. Setting `POLICY_DEBUG=true` logs sensitive records and claims, so use it only with test data. The rule trace uses the computed predicate state for conditional rules and diagnostic summaries for built-in rules. Unknown indicates an unresolved or unmapped condition. The fired list records competing outcomes.

By default, evaluation uses the local compiler. Set `VERIFY_POLICY_WITH_GEMINI=true` to send policy clauses for two independent compilations during text evaluation. After agreement with the local predicates, a third call checks a restatement. A failed check or model outage flags the policy for review. No generated rule replaces the local packet. This setting is separate from the manual comparison button. The offline runner does not measure Gemini accuracy or service availability.

Structured cases retain the existing transaction format. A transaction can also carry a nested `order` with `id`, `delivered_day`, `amount_paid`, `category`, `final_sale`, `chargeback`, `prior_refunds` and `remaining_balance`. Delivery days represent elapsed days at the time of the request. Line items use `id`, `delivered_day` and `amount`. Linked holds, inspections and confirmations use `order_id` and optionally `line_item_id`. For text imports, use explicit identifiers such as `Line item LI-2 delivered 19 days ago for 500 INR`.
