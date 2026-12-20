import { compilePolicy } from "./policy-rules";
import { CaseInput, CaseInputSchema, TransactionRecord } from "./schemas";

export interface PlainTextCaseRequest {
  case_id?: string;
  policy_text: string;
  records_text: string;
  customer_message: string;
  attachments?: string[];
  evaluation_date?: string;
}

const order = /\b(?:ORD[-_][\w-]+|ORD\d+)\b/i;
const txId = /\b(?:TX[-_][\w-]+|TX\d+)\b/i;
const registerId = /\b(?:EXC[-_]REG(?:ISTER)?[-_][\w-]+|REG[-_][\w-]+|REG\d+)\b/i;
const entryId = /\bEXC-(?!REG(?:ISTER)?-)[\w-]+\b/gi;

function parseTransaction(text: string): TransactionRecord {
  const line_items: NonNullable<TransactionRecord["line_items"]> = [];
  text = text.replace(/\b(?:line item\s+)?(LI-[\w-]+)\b([^.;\n]*)/gi, (_, id: string, details: string) => {
    const age = details.match(/delivered\s+(\d+) days? ago/i);
    const price = details.match(/([\d,]+)\s*(?:INR|USD)/i);
    line_items.push({ id, delivered_day: age ? Number(age[1]) : undefined, amount: price ? Number(price[1].replaceAll(",", "")) : undefined });
    return "";
  });
  const ledger = text.match(/\b(?:billing ledger\s+)?(BL-[\w-]+)[^\n]*/i);
  const billing = ledger?.[0] ?? "";
  const inspection = text.match(/\b(?:quality )?inspection register\s+(QI-REG-[\w-]+)[^\n]*/i);
  const inspectionText = inspection?.[0] ?? "";
  const refundId = text.match(/\bRF-[\w-]+/i)?.[0];
  text = text.replace(billing, "").replace(inspectionText, "");
  const delivery = text.match(/\b(?:delivered|delivery (?:occurred|was)|arrived)\s+(?:exactly |only )?(\d+) (?:calendar )?days? ago/i);
  const proof = inspectionText.match(/\bQI-(?!REG-)[\w-]+/i)?.[0];
  const confirmed = proof && order.test(text) && inspectionText.match(order)?.[0].toUpperCase() === text.match(order)?.[0].toUpperCase()
    && /\bconfirm\w*\b[^.;]*\b(?:crack(?:ed)?|defect(?:ive)?|damage[d]?|fault[y]?|broken|dead|loose|leaking|fractured|malfunction(?:ing)?)\b/i.test(inspectionText)
    && !/\b(?:no|not|without|unconfirmed|unverified|denied)\b/i.test(inspectionText);
  const age = text.match(/\b(\d+)[- ]days?[- ](?:ago|old)\b/i)
    ?? text.match(/\b(?:days[_ ]since[_ ]purchase|purchase age|order age)\s*[:=]\s*(\d+)\b/i)
    ?? text.match(/\bday[-\s]*(\d+)\b/i);
  const amount = text.match(/(?:INR|Rs\.?|USD|₹|\$)\s*([\d,]+(?:\.\d+)?)|\b([\d,]+(?:\.\d+)?)\s*(?:INR|USD|Rs\.?)\b/i);
  const owner = text.match(/verified account owner\s*[:=]\s*([^\s()]+)/i);
  const requester = text.match(/(?:matches?|match) requester\s+([^\s()]+@[^\s()]+)/i);
  const balance = text.match(/\bremaining (?:refundable )?balance\s*[:=]\s*(?:INR|USD|₹|\$)?\s*([\d,]+(?:\.\d+)?)/i);
  const partial = text.match(/\bprior partial refund\s*[:=]\s*(?:INR|USD|₹|\$)?\s*([\d,]+(?:\.\d+)?)/i);
  const risk = text.replace(/\bno (?:active |open )?(?:chargebacks?|disputes?) (?:or|nor) (?:active |open )?(?:disputes?|chargebacks?)\b(?!\s*(?:[:=]|is active))/gi, "").replace(/\b(?:dispute ledger\s+[\w-]+\s+shows\s+)?(?:chargeback|dispute)(?: status)?\s*[:=]\s*(?:closed|withdrawn|resolved)\b/gi, "").replace(/\b(?:no|without|zero|0|not|never)\s+(?:(?:active|open|been|previously|already|yet|any)\s+)*(?:chargebacks?|disputes?|disputed|refunded)\b|\b(?:chargeback|dispute|refunded)\s*[:=]\s*(?:no|false|none)\b/gi, "");
  const chargeback = /\bchargebacks?\b/i.test(risk);
  const disputed = /\bdisput(?:ed|es?)\b/i.test(risk);
  const membership = text.match(/\b(?:membership|tier)(?:\s+level)?\s*(?:is|[:=])\s*([\w-]+)/i)
    ?? text.match(/\b(premium|standard|platinum|gold|silver|vip)\s+(?:customer|member)\b/i);
  const product = text.match(/\b(?:category|product[-_ ]type)\s*(?:is|[:=])\s*([\w-]+)/i)
    ?? text.match(/\b(digital|physical|perishable|refrigerated)\s+(?:item|product|download|goods)\b/i);
  const finalSale = /\bfinal[-_ ]sale\b/i.test(text)
    ? !/\b(?:not|no)\s+(?:(?:marked|a)\s+)?final[-_ ]sale|final[-_ ]sale\s*(?:is|[:=])\s*(?:no|false)\b/i.test(text)
    : undefined;
  const status = chargeback || disputed ? "disputed"
    : /\brefunded\b/i.test(risk) ? "refunded"
    : /\blost[-_ ]in[-_ ]transit\b/i.test(text) ? "lost_in_transit"
    : /\bin[-_ ]transit\b/i.test(text) ? "in_transit"
    : /\bcancelled\b/i.test(text) ? "cancelled"
    : /\bdelivered\b/i.test(text) ? "delivered" : "active";
  const orderId = text.match(order)?.[0].toUpperCase();
  const confirmations = [...text.matchAll(/\blog\s+([\w-]+)\s+(?:says|shows|reports)\s+delivered\s+(\d+)\s+days? ago/gi)]
    .map(m => ({id:m[1], order_id:orderId ?? "", delivered_day:Number(m[2]), source:"record" as const}));
  const confirmationId = text.match(/\bdelivery confirmation\s+([A-Z]+-[\w-]+)/i)?.[1];
  if (delivery && confirmationId && orderId) confirmations.push({id:confirmationId,order_id:orderId,delivered_day:Number(delivery[1]),source:"record"});
  const accountHolds = [...text.matchAll(/\b(?:shows|has|reports)\s+(?:an?\s+)?(?:active|open)\s+(?:risk )?hold\s+([\w-]+)\s+for this account\b/gi)]
    .map(m => ({id:m[1],order_id:orderId ?? "",active:true,source:"record" as const}));
  return {
    source: "record", line_items,
    delivery_confirmations: confirmations.length && orderId ? confirmations : undefined,
    risk_holds: [...text.matchAll(/\b(?:risk hold|fraud hold)\s+([\w-]+)\s+(?:for (ORD[-_][\w-]+) )?(?:status\s*[:=]\s*|is )?(active|inactive|released)\b/gi)]
      .map(m => ({id:m[1],order_id:m[2] ?? orderId ?? "", active:m[3].toLowerCase()==="active",source:"record" as const})).concat(accountHolds),
    quality_inspections: proof && inspectionText.match(order) ? [{id:proof,order_id:inspectionText.match(order)![0],confirmed:Boolean(confirmed),source:"record"}] : [],
    id: text.match(txId)?.[0].toUpperCase() ?? text.match(order)?.[0].toUpperCase() ?? "TX-CUSTOM-01",
    order_id: orderId,
    type: chargeback ? "chargeback" : /\bdelivered \d+ days|delivery record\b/i.test(text) ? "delivery" : "purchase",
    days_since_purchase: age ? Number(age[1]) : undefined,
    days_since_delivery: delivery ? Number(delivery[1]) : undefined,
    owner_match: owner && requester ? owner[1].toLowerCase() === requester[1].toLowerCase()
      : owner && /matches requester/i.test(text) ? true : owner ? false : undefined,
    opened_software: /opened[_ ]software/i.test(text) ? /opened[_ ]software\s*[:=]\s*(?:yes|true)/i.test(text) : undefined,
    dispute_id: text.match(/\b(?:DSP|CB)-[\w-]+/i)?.[0],
    refund_id: refundId,
    billing_id: ledger?.[1],
    billing_refunded: ledger ? /\b(?:refunded|settled)\b/i.test(billing) && !/\b(?:no|never|not)\b/i.test(billing) : undefined,
    inspection_register: inspection?.[1],
    inspection_id: confirmed ? proof : undefined,
    purchase_date: text.match(/\b(?:purchased?|purchase date)\s*(?:on|[:=])?\s*(\d{4}-\d\d-\d\d)/i)?.[1],
    remaining_balance: balance ? Number(balance[1].replace(/,/g, "")) : undefined,
    partial_refund: partial ? Number(partial[1].replace(/,/g, "")) : undefined,
    amount: amount ? Number((amount[1] ?? amount[2]).replace(/,/g, "")) : undefined,
    currency: /\bUSD\b|\$/i.test(text) ? "USD" : "INR",
    item_condition_verified: confirmed ? "damaged" : /\b(?:intact|undamaged)\b/i.test(text) ? "intact"
      : /\b(?:verified|inspection|condition)\s*[:=]?\s*damaged\b/i.test(text) ? "damaged" : undefined,
    membership: membership?.[1], product_type: product?.[1], final_sale: finalSale, status,
  };
}

function parseRegister(text: string): CaseInput["exception_register"] {
  const id = text.match(registerId)?.[0].toUpperCase() ?? "REGISTER-UNSUPPLIED";
  const matches = [...text.matchAll(entryId)];
  const unavailable = /\b(?:unavailable|offline|unreachable|down|not available|cannot be verified|inaccessible|timed out|not accessible)\b/i.test(text);
  const known = /\b(?:available|online|no (?:matching |valid |active )?exceptions?|empty|no (?:matching )?entr(?:y|ies))\b/i.test(text) || matches.length > 0;
  // A group header binds only its own list. Never infer this link from the transaction.
  let groupOrder: string | undefined;
  const entries = matches.map((m, i) => {
    const before = text.slice(matches[i - 1]?.index ?? 0, m.index);
    const header = /\b(?:entries|exceptions|extensions|entry)\s+for\s+(?:order\s+)?(ORD[-_][\w-]+|ORD\d+)\s*:\s*$/i;
    const grouped = before.match(header);
    if (grouped) groupOrder = grouped[1].toUpperCase();
    else if (/[.;]\s+[^)]*$/.test(before)) groupOrder = undefined;
    const segment = text.slice(m.index, matches[i + 1]?.index).replace(header, "");
    const prefix = text.slice(0, m.index).match(/\b(?:expired|inactive|revoked|cancelled|void)\s+(?:entry\s+)?$/i);
    const expiry = segment.match(/\b(?:valid (?:until|through)|expires?)(?: on)?\s*(\d{4}-\d\d-\d\d)/i);
    const limit = segment.match(/\b(?:valid (?:until|through)|until|through|extension_days|expires?(?: on)?)\s*[:=]?\s*(?:day[- ]*)?(\d+)\b(?!-\d)/i)
      ?? segment.match(/\b(\d+)[- ]day extension\b/i);
    return {
      id: m[0].toUpperCase(), source:"record" as const,
      status: prefix ? "INACTIVE" as const : segment.match(/\bstatus\s*[:=]\s*(ACTIVE|EXPIRED|PENDING_APPROVAL|REVOKED|INACTIVE)\b/i)?.[1].toUpperCase() as "ACTIVE" | "EXPIRED" | "PENDING_APPROVAL" | "REVOKED" | "INACTIVE" | undefined,
      valid_through: limit ? Number(limit[1]) : undefined,
      line_item_id: segment.match(/\bLI-[\w-]+/i)?.[0],
      approver_role: segment.match(/\b(?:approver[_ ])?role\s*[:=]\s*([a-z]+(?: [a-z]+)*)(?=[,;.)\n]|$)/i)?.[1].toLowerCase()
        ?? segment.match(/\bapproved by\s+(?:an? )?([a-z]+)/i)?.[1].toLowerCase(),
      consumed: /\b(?:already consumed|consumed\s*[:=]\s*(?:true|yes|1)|already used)\b/i.test(segment),
      order_id: segment.match(order)?.[0].toUpperCase() ?? groupOrder,
      transaction_id: segment.match(txId)?.[0].toUpperCase(),
      extension_days: limit ? Number(limit[1]) : undefined,
      valid_until: expiry?.[1],
      approved_by: segment.match(/\bapproved by\s+([A-Z][a-z]+|[A-Z]\.\s*[A-Z][a-z]+)/)?.[1],
      pending: /\bpending[_ ]approval\b/i.test(segment),
      active: !/\bpending[_ ]approval\b/i.test(segment) && !prefix && !/\b(?:expired|inactive|revoked|cancelled|void|denied|rejected|not active|not approved)\b|\b(?:active|approved|authorized)\s*[:=]\s*(?:false|no|0)\b/i.test(segment.replace(/\b(?:not |non-)expired\b/gi, "")),
      override_final_sale: /\b(?:override[-_ ]final[-_ ]sale|final[-_ ]sale[-_ ]override)\s*[:=]/i.test(segment)
        ? /\b(?:override[-_ ]final[-_ ]sale|final[-_ ]sale[-_ ]override)\s*[:=]\s*(?:yes|true)\b/i.test(segment)
        : undefined,
      override_opened_software: /\bopened[-_ ]software[-_ ]override\s*[:=]\s*(?:yes|true)\b/i.test(segment),
    };
  });
  const partial = /\b(?:partial[_ ]coverage|outside (?:the )?(?:loaded |covered )?range|incomplete coverage|partially loaded)\b/i.test(text);
  const empty = !entries.length && /\bno[_ ]match[_ ]found\b/i.test(text);
  return { id, status: unavailable ? "unavailable" : partial ? "partial_coverage" : empty ? "no_match_found" : known ? "available" : "unavailable", entries };
}

export function parsePlainTextCaseDeterministically(req: PlainTextCaseRequest): CaseInput {
  // Never infer a purchase age or order ID from an exception or customer message.
  const normalized = req.records_text.replace(/\bord\s+(\d+)\b/gi,"ORD-$1")
    .replace(/\b(\d+(?:\.\d+)?)\s*lakhs?\b/gi, (_, n) => String(Math.round(Number(n)*100000)))
    .replace(/^ *verified (?:transaction & ledger record|exception & inspection register) *$/gim, "")
    .split(/\r?\n/).map(line => line.trim()).filter(Boolean).join("\n")
    .replace(/\n(?!(?:TX[-_]|ORD[-_]|(?:quality )?inspection register|exception register|billing ledger|BL-|EXC-|QI-REG-))/gi, " ")
    .replace(/[ \t]+/g, " ");
  const registerStart = normalized.search(/\b(?:(?:offline|online|unavailable|available|inaccessible|unreachable|down)\s+)?(?:exception\s+register|(?<!inspection )(?<!risk )register|EXC[-_]|(?<!QI-)(?<!RISK-)REG[-_]|no (?:active |valid )?exceptions?)/i);
  const records = registerStart < 0 ? normalized : normalized.slice(0, registerStart);
  const register = registerStart < 0 ? "" : normalized.slice(registerStart);
  const transactions = records.split(/(?:[.;]\s*|\n+)(?=(?:TX[-_]|TX\d|ORD[-_]))/i)
    .filter(part => txId.test(part) || order.test(part)).map(parseTransaction);
  return CaseInputSchema.parse({
    case_id: req.case_id ?? "CUSTOM-" + crypto.randomUUID(),
    evaluation_date: req.evaluation_date,
    policy_packet: compilePolicy(req.policy_text),
    transaction_records: transactions,
    exception_register: parseRegister(register),
    customer_message: req.customer_message,
    attachments: req.attachments ?? [],
  });
}
