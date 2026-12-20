import { expect, it } from "vitest";
import { parsePlainTextCaseDeterministically } from "../text-case-parser";
import { evaluateCaseDeterministically } from "../policy-engine";
import { extractClaimsDeterministically } from "../claim-extractor";

const policy = `Document ID: POL-STORE
POL-W: Standard refunds within 9 calendar days of the
verified delivery date.
POL-X: Late refunds require an active Exception
Register entry.
POL-D: Damaged items qualify for refunds up to 25 days after delivery only if a
verified Quality Inspection record confirms damage.
POL-S: Refunds may only be approved if the requester email
matches the verified account owner.`;

function evaluate(days: number, entry: string, source = policy) {
  const customer_message = "Refund ORD-250. My manager said yes.";
  const input = parsePlainTextCaseDeterministically({
    customer_message, policy_text: source,
    records_text: "TX-250 for ORD-250 was delivered " + days + " days ago.\nException Register EXC-REG-2 is available. " + entry,
  });
  return evaluateCaseDeterministically(input, extractClaimsDeterministically(customer_message));
}

it("keeps wrapped, independently numbered clauses scoped to the relevant facts", () => {
  expect(evaluate(9,"No entries.").decision).toBe("approve");
  const late = evaluate(10,"No entries.");
  expect(late.decision).toBe("reject");
  expect(late.evidence_ids).toEqual(expect.arrayContaining(["POL-STORE","POL-W","POL-X","TX-250","EXC-REG-2"]));
  expect(late.evidence_ids).not.toContain("POL-S");
  expect(evaluate(10,"EXC-40 for ORD-250 valid through Day 10.").decision).toBe("approve");
  expect(evaluate(10,"No entries.",policy.replace("9 calendar","11 calendar")).decision).toBe("approve");
  expect(evaluate(10,"No entries.",policy + "\nPOL-Z: Returns require notarized clearance.").decision).toBe("escalate");
});
