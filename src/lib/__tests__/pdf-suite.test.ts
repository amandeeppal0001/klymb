import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { readSource } from "../../components/SourceImport";
import { parsePlainTextCaseDeterministically } from "../text-case-parser";
import { evaluateCaseDeterministically } from "../policy-engine";
import { extractClaimsDeterministically } from "../claim-extractor";

vi.mock("../../components/loadPdf", () => ({
  loadPdf: () => import("pdfjs-dist/legacy/build/pdf.mjs"),
}));

const directory = process.env.PDF_SUITE_DIR;
it.skipIf(!directory)("checks imported PDF cases against the supplied answer key", async () => {
  const files = readdirSync(directory!);
  const read = (name: string) => readFileSync(join(directory!, name));
  const pdf = (name: string) => readSource(new File([new Uint8Array(read(name))], name));
  const policy_text = await pdf(files.find(f => /company_policy\.pdf$/i.test(f))!);
  const key = read(files.find(f => /^README.*txt$/i.test(f))!).toString();
  const cases = [...key.matchAll(/\[([^\]]+)\] Expected Verdict: (\w+)\s+Verified Records PDF: (.+)\s+Customer Request: (.+)/g)];
  expect(cases.length).toBeGreaterThan(0);
  const failures = [];
  for (const [,case_id,expected,file,customer_message] of cases) {
    const records_text = await pdf(file.trim());
    const input = parsePlainTextCaseDeterministically({case_id, policy_text, records_text, customer_message});
    const output = evaluateCaseDeterministically(input,extractClaimsDeterministically(customer_message));
    console.log(case_id,output.decision,output.reason_code,output.evidence_ids.join(","));
    if (output.decision !== expected.toLowerCase()) failures.push([case_id,expected,output.reviewer_explanation]);
  }
  expect(failures).toEqual([]);
}, 60000);
