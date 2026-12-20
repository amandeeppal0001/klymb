import { createJiti } from "jiti";
import { readFileSync } from "node:fs";
const load = createJiti(import.meta.url, { fsCache: false });
const {parsePlainTextCaseDeterministically: parse} = load("../src/lib/text-case-parser.ts");
const {extractClaimsDeterministically: extract} = load("../src/lib/claim-extractor.ts");
const {evaluateCaseDeterministically: evaluate,getAllowedEvidenceIds} = load("../src/lib/policy-engine.ts");
const {compilePolicy} = load("../src/lib/policy-rules.ts");
const {resolveRecords} = load("../src/lib/verified-records.ts");
const {EvaluationOutputSchema} = load("../src/lib/schemas.ts");
const rows = [];
for (const pair of JSON.parse(readFileSync("test_cases.json","utf8"))) {
  for (const [index, c] of pair.cases.entries()) {
    const id = pair.name + " " + "AB"[index];
    const outputs = new Set();
    let stage, got;
    for (let n=0;n<3;n++) {
      try {
        stage = "compile";
        const packet = compilePolicy(c.policy ?? pair.policy);
        stage = "extract";
        const input = parse({case_id:id,policy_text:c.policy ?? pair.policy,records_text:c.records,customer_message:c.message});
        const claims = extract(c.message);
        stage = "bind";
        const binding = resolveRecords(input,claims.claimed_order_id,claims.line_item_id);
        stage = "evaluate";
        let audit;
        const result = evaluate(input,claims,undefined, event => {audit = event;});
        if (process.argv.includes("--trace")) console.log(JSON.stringify(audit));
        stage = "validate";
        EvaluationOutputSchema.parse(result);
        if(result.evidence_ids.some(id=>!getAllowedEvidenceIds(input).has(id))) throw Error("Ungrounded evidence");
        got = result.decision;
        outputs.add(JSON.stringify({audit,result:{...result,engine_metadata:undefined}}));
        stage = got === c.expected ? "" : packet.review_required ? "compile" :
          !input.transaction_records.length ? "extract" :
          !binding.tx || binding.ambiguous || binding.itemMissing ? "bind" :
          audit.fired.some(candidate=>candidate.decision===c.expected) ? "resolve" : "evaluate";
      } catch(error) { got = "error"; outputs.add(String(error)); }
    }
    rows.push({pair:id,expected:c.expected,got,stage,unstable:outputs.size!==1});
  }
}
const failed = rows.filter(r=>r.stage || r.unstable);
console.table(process.argv.includes("--brief") ? failed : rows);
console.log(rows.length-failed.length,"passed", failed.length,"failed",rows.filter(r=>r.unstable).length,"unstable");
if(failed.length) process.exitCode=1;
