import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/review-policy/route";
import { compilePolicy, resolveRules } from "../policy-rules";
import { PAIRED_SCENARIOS } from "../sample-cases";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({ GoogleGenAI: class { models = { generateContent }; } }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

const policy = "POL-A: Refunds within 14 days. POL-B: When amount is at least 500 and product type is digital, set return window to 7 days.";
async function review(draft: unknown) {
  vi.stubEnv("GEMINI_API_KEY", "mock");
  generateContent.mockResolvedValue({ text: JSON.stringify(draft) });
  return POST(new Request("http://localhost/api/review-policy", { method: "POST", body: JSON.stringify({ policy }) }));
}

it("blocks changed quotations, missing clauses and invented IDs", async () => {
  const [a,b] = compilePolicy(policy).rules;
  for (const draft of [[a], [a,{...b,id:"POL-FAKE"}], [{...a,description:"Refunds within 90 days."},b]]) {
    expect((await review(draft)).status).toBe(422);
  }
});

it("keeps an altered deadline out of paired evaluations", async () => {
  const draft = compilePolicy(policy).rules;
  draft[1].condition!.effect = { type:"set_return_window", days:90 };
  const result = await (await review(draft)).json();
  expect(result.rules[1].status).toBe("unverified draft");
  const tx = PAIRED_SCENARIOS[0].caseB.input.transaction_records[0];
  for (const [amount, days] of [[499,14],[500,7]]) {
    expect(resolveRules(compilePolicy(policy), {...tx, product_type:"digital", amount}).days).toBe(days);
  }
});

it("rejects inconsistent repeated compilations", async () => {
  const draft = compilePolicy(policy).rules;
  generateContent.mockResolvedValueOnce({text:JSON.stringify(draft)});
  expect((await review(draft.slice(1))).status).toBe(422);
});

it("checks the independent restatement for changed numbers", async () => {
  const draft = compilePolicy(policy).rules;
  const response = {text:JSON.stringify(draft)};
  generateContent.mockResolvedValueOnce(response).mockResolvedValueOnce(response)
    .mockResolvedValueOnce({text:JSON.stringify(draft.map(rule => ({
      id:rule.id, restatement:rule.description.replace("14", "99"), equivalent:true,
    })))});
  const result = await (await review(draft)).json();
  expect(result.rules[0].status).toBe("unverified draft");
  expect(result.review_required).toBeTruthy();
  expect(generateContent).toHaveBeenCalledTimes(3);
});
