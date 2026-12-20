// Run from the project root. Only policy, requester text and verified records go to the engine.
import { createJiti } from "jiti";
import { readFileSync,writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const load = createJiti(import.meta.url, {fsCache:false});
const {parsePlainTextCaseDeterministically:parse} = load("../src/lib/text-case-parser.ts");
const {extractClaimsDeterministically:extract} = load("../src/lib/claim-extractor.ts");
const {evaluateCaseDeterministically:evaluate,getAllowedEvidenceIds} = load("../src/lib/policy-engine.ts");
const {EvaluationOutputSchema} = load("../src/lib/schemas.ts");
const [file, csv] = process.argv.slice(2);
if (!file) throw Error("Pass the path to the paired text file and optionally a CSV output path");
const raw = readFileSync(file,"utf8").replace(/^\uFEFF/,"").replaceAll("\r","");
const groups = raw.split(/^={5,}\s*$/m).map(s=>s.trim()).filter(Boolean);
const rows = [], seen = new Set(), errors = new Map();
let correctPairs = 0;
for (const group of groups) {
  const [header,a,b,...other] = group.split(/^CASE [AB] VERIFIED RECORDS /m);
  assert(a && b && !other.length && group.indexOf("CASE A VERIFIED") < group.indexOf("CASE B VERIFIED"));
  const [,id,level,topic,policy_text,customer_message] = header.trim().match(/^Pair (\d+): .*?\[(\w+)\]\nTags: (.+?)\n+SHARED COMPANY POLICY RULES\n([\s\S]+?)\n+SHARED CUSTOMER REQUEST.*\n([\s\S]+)$/);
  assert(!seen.has(id)); seen.add(id);
  let good = true;
  for (const [side,text] of [["A",a],["B",b]]) {
    const [,answer,code,records_text] = text.trim().match(/^\(Expected Verdict: (APPROVE|REJECT|REQUEST_INFO|ESCALATE) \| (\w+)\)\n([\s\S]+)$/);
    const expected = answer.toLowerCase();
    const case_id = id+side;
    let got = "error", reason = "", evidence = "";
    try {
      const input = parse({case_id,policy_text,customer_message,records_text});
      const out = EvaluationOutputSchema.parse(evaluate(input,extract(customer_message)));
      const ids = getAllowedEvidenceIds(input);
      assert(out.case_id===case_id && out.simulated_action.dry_run && out.evidence_ids.every(key=>ids.has(key)));
      got = out.decision; reason = out.reason_code; evidence = out.evidence_ids.join(" ");
      if (got!==expected && process.env.SHOW_FAILURES && !errors.has(topic)) console.log(case_id,topic,out.reviewer_explanation);
    } catch(err) { reason = err.name; }
    if (got!==expected) { good = false; errors.set(topic,(errors.get(topic)??0)+1); }
    rows.push({case_id,level,topic,expected,got,code,reason,evidence});
  }
  if (good) correctPairs++;
}
assert(rows.length && rows.length===raw.match(/^CASE [AB] VERIFIED RECORDS /gm).length);
for (const level of [...new Set(rows.map(r=>r.level)), "ALL"]) {
  const subset = rows.filter(r=>level==="ALL" || r.level===level);
  console.log(level,subset.filter(r=>r.expected===r.got).length,"/",subset.length);
}
console.log("Both correct",correctPairs,"/",groups.length,"Invalid outputs",rows.filter(r=>r.got==="error").length);
console.log("Failures by topic",Object.fromEntries(errors));
if (csv) writeFileSync(csv,[Object.keys(rows[0]),...rows.map(r=>Object.values(r))].map(values=>values.map(v=>JSON.stringify(v)).join(",")).join("\n")+"\n");
if (errors.size) process.exitCode=1;
