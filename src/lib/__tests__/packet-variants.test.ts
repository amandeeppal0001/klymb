import { expect, it } from "vitest";
import { extractClaimsDeterministically } from "../claim-extractor";
import { evaluateCaseDeterministically } from "../policy-engine";
import { parsePlainTextCaseDeterministically } from "../text-case-parser";

const standard = "POL-D: Standard refunds within 12 days of verified delivery.";
const late = "POL-E: Late refunds require an active exception register entry.";
const message = "I'm keeping ORD-430, I only want a refund for ORD-43.";
const tx = "TX-42 for order ORD-43 was delivered 13 days ago for 700 INR.";
const empty = "Exception Register EXC-REG-4 available. No exceptions.";
function run(policy_text: string, records_text: string) {
  const input = parsePlainTextCaseDeterministically({policy_text,records_text,customer_message:message});
  return evaluateCaseDeterministically(input,extractClaimsDeterministically(message));
}

it("uses the matching category and cites only its window", () => {
  const policy = "POL-A: Books and Games refunds are allowed up to 18 calendar days after verified delivery (inclusive).\nPOL-B: Appliances refunds are allowed up to 9 days after verified delivery.";
  expect(run(policy,tx+" Category = Games.").decision).toBe("approve");
  const out = run(policy,tx+" Category = Appliances.");
  expect(out.decision).toBe("reject");
  expect(out.evidence_ids).toContain("POL-B");
  expect(out.evidence_ids).not.toContain("POL-A");
  expect(run(policy,tx).decision).toBe("request_info");
});

it("checks a separate approver role even if a different role appears in the name", () => {
  const policy = [standard,late,"An entry is valid only if approved by a Supervisor or Director."].join("\n");
  const entry = tx+" Exception Register EXC-REG-9 available. EXC-42 for ORD-43 (status = ACTIVE, valid through Day 14, approved by Director, role = Trainee).";
  expect(run(policy,entry).decision).toBe("reject");
  expect(run(policy,entry.replace("Trainee","Supervisor")).decision).toBe("approve");
});

it("distinguishes two corroborating delivery logs from conflicting dates", () => {
  const records = tx+" Courier log CL-4 says delivered 13 days ago. Warehouse log WL-8 says delivered 13 days ago.";
  expect(run(standard,records).decision).toBe("reject");
  const out = run(standard,records.replace("WL-8 says delivered 13","WL-8 says delivered 10"));
  expect(out.decision).toBe("escalate");
  expect(out.evidence_ids).toEqual(expect.arrayContaining(["CL-4","WL-8"]));
});

it("keeps an account risk register separate from the exception register", () => {
  const policy = [standard,late,"POL-H: If the account has an open verified Risk Hold, escalate to human review."].join("\n");
  const records = tx+" Account Risk Register RISK-REG-8 is available and shows no open holds for this account. "+empty;
  const normal = run(policy,records);
  expect(normal.decision).toBe("reject");
  expect(normal.evidence_ids).toContain("EXC-REG-4");
  const hold = run(policy,records.replace("no open holds","open hold RH-42"));
  expect(hold.decision).toBe("escalate");
  expect(hold.evidence_ids).toContain("RH-42");
});

it("applies a final-sale exception only within its window and with matching proof", () => {
  const policy = [standard,late,"POL-S: Items marked Final Sale = Yes are non-refundable.",
    "POL-Q: Defective items are refundable up to 13 days after delivery, including Final Sale items, ONLY if a verified Quality Inspection record confirms the defect. This takes precedence over POL-S."].join("\n");
  const records = tx+" Final Sale = Yes. Quality Inspection Register QI-REG-7 shows QI-8 for ORD-43 confirming fractured casing. "+empty;
  expect(run(policy,records).decision).toBe("approve");
  expect(run(policy,records.replace("13 days","14 days")).decision).toBe("reject");
  expect(run(policy,records.replace("QI-8 for ORD-43","QI-8 for ORD-430")).decision).toBe("reject");
  expect(run(policy.replace("over POL-S","over POL-D"),records).decision).toBe("escalate");
});
