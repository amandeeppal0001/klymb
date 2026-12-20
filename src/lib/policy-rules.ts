import { ConditionalRuleSchema, PolicyPacketSchema } from "./schemas";
import type { PolicyPacket, TransactionRecord } from "./schemas";

type Rule = PolicyPacket["rules"][number];
type Condition = NonNullable<Rule["condition"]>;
type Predicate = Condition["when"][number];

const restricted = /\b(?:non[- ]?refundable|cannot be refunded|no refunds?|not (?:eligible|refundable)|refunds? (?:are )?(?:prohibited|not allowed)|reject(?:ed)?)\b/i;
const finalSale = /\bfinal[-_ ]sale\b/i;

// An explicit clause has exactly the same semantics as a JSON condition.
function parseIfClause(text: string): Condition | undefined {
  const normalized = text.replace(/^(?:when|whenever)\s+/i, "if ")
    .replace(/\b(product type|days since purchase|final sale|item condition verified)\b/gi, s => s.replaceAll(" ", "_"))
    .replace(/\b(?:is )?at least\b/gi, ">=").replace(/\b(?:is )?at most\b/gi, "<=")
    .replace(/\b(?:is )?greater than\b/gi, ">").replace(/\b(?:is )?less than\b/gi, "<");
  const parts = normalized.match(/^if\s+(.+?),\s*(?:then\s+)?(.+?)\.?$/i);
  if (!parts) return;
  const operators: Record<string, string> = {
    "=": "equals", "is": "equals", "!=": "not_equals", "is not": "not_equals",
    ">": "greater_than", ">=": "at_least", "<": "less_than", "<=": "at_most",
  };
  const when = parts[1].split(/\s+and\s+/i).map(part => {
    const match = part.match(/^([a-z_]+)\s*(is not|is|>=|<=|!=|=|>|<)\s*([\w.-]+)$/i);
    if (!match) return null;
    const field = match[1].toLowerCase();
    const raw = match[3].toLowerCase();
    const value = ["amount", "days_since_purchase"].includes(field) ? Number(raw)
      : field === "final_sale" && /^(true|false)$/.test(raw) ? raw === "true" : raw;
    return { field, operator: operators[match[2].toLowerCase()], value };
  });
  const days = parts[2].match(/^(?:set )?(?:the )?return window (?:to )?(\d+) days?$/i);
  const effect = days ? { type: "set_return_window", days: Number(days[1]) }
    : { type: parts[2].toLowerCase().replace(" ", "_") };
  const result = ConditionalRuleSchema.safeParse({ when, effect });
  return result.success ? result.data : undefined;
}

function conditionalClause(text: string): Condition | undefined {
  if (/^(?:if|when|whenever)\b/i.test(text)) return parseIfClause(text);
  const categories = text.match(/^([\w-]+(?:(?:, | and | or )[\w-]+)*) refunds? (?:are )?allowed (?:up to|within) (\d+) (?:calendar )?days? (?:after|from) (?:verified )?delivery(?: \(inclusive\))?\.?$/i);
  if (categories && !/^(standard|all|regular|normal|default)$/i.test(categories[1])) {
    return {
      when: [{field:"product_type",operator:"one_of",value:categories[1].split(/, | and | or /i)}],
      effect: {type:"set_return_window", days:Number(categories[2])},
    };
  }
  if (/\b(?:unless|except|excluding|only if|or|business days?|hours?)\b/i.test(text)) return;
  const days = text.match(/\b(\d+)[- ]days?\b/i);
  const tier = text.match(/\b(?:membership|tier)\s*(?:is|=|:)\s*([\w-]+)/i)
    ?? text.match(/\b([\w-]+)\s+(?:members|customers)\b/i);
  const product = text.match(/\b(?:category|product type)\s*(?:is|=|:)\s*([\w-]+)/i)
    ?? text.match(/\b([\w-]+)\s+(?:items|products|goods|downloads)\b/i);
  const when: Predicate[] = [];
  if (tier && !/^(all|standard|regular|any|the|for)$/i.test(tier[1])) {
    when.push({ field: "membership", operator: "equals", value: tier[1] });
  }
  if (product && !finalSale.test(text) && !/^(all|any|the|for|damaged|defective)$/i.test(product[1])) {
    when.push({ field: "product_type", operator: "equals", value: product[1] });
  }
  if (!when.length) return;
  if (restricted.test(text)) return { when, effect: { type: "reject" } };
  if (/\b(?:escalate|human review)\b/i.test(text)) return { when, effect: { type: "escalate" } };
  if (/\b(?:photo|proof)\b/i.test(text)) return { when, effect: { type: "require_proof" } };
  if (days) return { when, effect: { type: "set_return_window", days: Number(days[1]) } };
}

// A bounded grammar keeps policy interpretation independent of customer text.
// Unrecognized clauses stay visible and block automatic decisions.
export function compilePolicy(text: string): PolicyPacket {
  const documentId = text.match(/\bdocument id:\s*(POL[-_][\w-]+)/i)?.[1].toUpperCase();
  // Rejoin wrapped document lines while keeping distinct numbered rules and prose sentences.
  if (/^\s*POL[-_][\w-]+:/im.test(text)) {
    text = text.split(/\r?\n/).map(s => s.trim()).filter(s => s &&
      !/^(?:policy version:|document id:|source:|verified internal policy$|page \d+ of \d+)|^.{0,100}(?:company policy packet|policy rules)$/i.test(s))
      .join("\n").replace(/([^.!?;\n])\n(?!POL[-_][\w-]+:)/gi, "$1 ");
  }
  const clauses = text.split(/[\n;]+|(?<=[.!?])\s+|\s+(?=POL[-_][\w-]+:)/i).map(s => s.trim()).filter(Boolean);
  const packet: PolicyPacket = {
    id: documentId ?? text.match(/\bPOL(?:[-_][\w-]+|\d+)\b/i)?.[0].toUpperCase() ?? "POLICY-UNNUMBERED",
    title: "Custom policy", require_order_id: true, require_defect_proof_for_damaged: false,
    allow_exception_register: false, rules: [],
  };
  const windows = new Set<number>();
  let forbidExceptions = false;
  let currentId = packet.id;
  for (const clause of clauses) {
    const tag = clause.match(/^(POL(?:[-_][\w-]+|\d+))\s*[:—-]?\s*/i);
    if (tag) currentId = tag[1].toUpperCase();
    const description = clause.slice(tag?.[0].length ?? 0).trim();
    if (!description) continue;
    const rule: Rule = { id: currentId, description };
    const condition = conditionalClause(description);
    if (/\b(?:exclusive|less than \d+ days|before day \d+)\b/i.test(description)) packet.inclusive = false;
    const roles = description.match(/\bonly ([a-z]+(?: or [a-z]+)*) may approve (?:exceptions|extensions)/i)
      ?? description.match(/\b(?:entry|exception|extension) is valid only if approved by (?:an? )?([a-z]+(?: or [a-z]+)*)\.?$/i);
    if (roles) packet.allowed_roles = roles[1].toLowerCase().split(" or ").map(role => role.replace(/s$/, ""));
    if (/\b(?:days? (?:of|after|from) (?:the )?(?:verified )?delivery)\b/i.test(description)) packet.delivery_window = true;
    const precedence = description.match(/(?:takes? precedence over|overrides?|regardless of|even if)\s+(.*)/i);
    rule.overrides = precedence?.[1].match(/\bPOL[-_][\w-]+/gi)?.map(id => id.toUpperCase()) ?? [];
    if (/^(?:a )?final.sale rejection does not require delivery (?:data|confirmation|date)\.?$/i.test(description)) {
      packet.final_independent_of_delivery = true;
    } else if (/^this takes precedence over/i.test(description) && rule.overrides.length) {
      // A continuation belongs to the preceding clause, never to all refunds.
      const previous = packet.rules.at(-1);
      if (previous?.id === rule.id && /quality inspection/i.test(previous.description) && finalSale.test(previous.description)) {
        packet.defect_overrides_final = true;
        previous.overrides = rule.overrides;
      } else if (previous?.id === rule.id && previous.condition) {
        previous.overrides = rule.overrides;
      } else packet.review_required = description;
    } else if (roles || /^(?:entries are single-use|an entry with consumed\s*=\s*yes is invalid)\.?$/i.test(description)) {
      // Checked on every exception candidate by resolveRecords.
    } else if (/\b(?:open|active) (?:verified )?risk hold\b/i.test(description) && /escalate/i.test(description)) {
      // Bound account holds are evaluated before approval.
    } else if (/^if two verified sources disagree on the delivery date,? escalate/i.test(description)) {
      // Verified delivery logs are compared during binding.
    } else if (/^the refund window starts only from a verified delivery confirmation\.?$/i.test(description)) {
      packet.delivery_window = true;
    } else if (/^if no order id is given\b.*exactly one order\b.*description and amount/i.test(description)) {
      packet.require_order_id = true;
    } else if (/verified (?:defect|damage)/i.test(description) && precedence && (rule.overrides.length || finalSale.test(precedence[1]))) {
      rule.condition = { when: [{field:"item_condition_verified", operator:"equals", value:"damaged"}],
        effect: {type:"override"} };
    } else if (/requester email/i.test(description) && /match/i.test(description)) {
      packet.verify_owner = true;
    } else if (/cannot exceed the verified (?:transaction|amount paid)|amount higher than the verified transaction|(?:more than|exceeds) the remaining refundable balance/i.test(description)) {
      packet.compare_requested_amount = true;
    } else if (/status\s*=\s*in[_ ]transit/i.test(description) && restricted.test(description)) {
      rule.condition = { when: [{ field: "status", operator: "equals", value: "in_transit" }], effect: { type: "reject" } };
    } else if (/status\s*=\s*cancelled/i.test(description) && restricted.test(description)) {
      rule.condition = { when: [{ field: "status", operator: "equals", value: "cancelled" }], effect: { type: "reject" } };
    } else if (/^reject the return request until delivery is confirmed|^escalation rules .*override refund approvals|internal systems .*contradict/i.test(description)) {
      // These precedence and conflict checks run before approval.
    } else if (/untrusted|ignore (?:customer|unverified)|prompt injection/i.test(description)) {
      // Claims cannot provide verified facts.
    } else if (/opened[_ ]software/i.test(description) && restricted.test(description) && /override/i.test(description)) {
      packet.restrict_opened_software = true;
    } else if (/quality inspection/i.test(description) && /defect|damage/i.test(description)) {
      packet.require_inspection = true;
      const bound = description.match(/(\d+) (?:calendar )?days/i);
      if (bound) packet.defect_window_days = Number(bound[1]);
    } else if (/request_info|ask for verification|verified matching order id|already been refunded|records contradict|purchase date is ignored/i.test(description)
      || (/register/i.test(description) && /unavailable|timed out/i.test(description))) {
      // Handled by the mandatory record checks.
    } else if (/chargeback|payment dispute/i.test(description) && /escalate/i.test(description)) {
      const cap = description.match(/(?:exceeds?|above|over)\s*(?:INR|₹)?\s*([\d,]+)/i);
      if (cap) packet.max_auto_approve_amount = Number(cap[1].replace(/,/g, ""));
    } else if ((!condition && /^(?:if|when|whenever)\b/i.test(description))
        || /\b(?:except|excluding|only if|business days?|hours?|provided that)\b/i.test(description)
        || (/\bunless\b/i.test(description) && !/exception|register|override/i.test(description))) {
      packet.review_required = description;
    } else if (condition) {
      rule.condition = condition;
    } else if (finalSale.test(description) && /override|except|unless/i.test(description)) {
      packet.final_sale_non_refundable = true;
      if (/marked final sale\s*=\s*yes/i.test(description)) packet.marked_final_only = true;
      packet.allow_final_sale_override = !/no overrides?|cannot (?:be )?overrid/i.test(description);
      if (/\b(?:officer|director|compliance)\b/i.test(description)) packet.review_required = description;
    } else if (finalSale.test(description) && restricted.test(description)) {
      packet.final_sale_non_refundable = true;
    } else if (/(?:\b(?:above|over|exceeds?|exceeding|greater than)|>)\s*(?:INR|Rs\.?|USD|₹|\$)?\s*[\d,]+/i.test(description)
      && /review|approval|escalat/i.test(description)) {
      const limit = description.match(/(?:above|over|exceeds?|exceeding|greater than|>)\s*(?:INR|Rs\.?|USD|₹|\$)?\s*([\d,]+(?:\.\d+)?)/i);
      if (limit) {
        const amount = Number(limit[1].replace(/,/g, ""));
        if (!amount || (packet.max_auto_approve_amount != null && amount !== packet.max_auto_approve_amount)) {
          packet.review_required = description;
        } else packet.max_auto_approve_amount = amount;
      }
    } else {
      const noExceptions = /\bno exceptions?\b|exceptions? (?:are )?not (?:permitted|allowed)/i.test(description);
      const exception = /\b(?:exceptions?|extensions?|register)\b/i.test(description);
      const proof = /\b(?:photo|proof|image|picture)\b/i.test(description) && /damag|defect/i.test(description);
      const days =
        description.match(/\b(\d+)[-\s]*(?:calendar )?days?\b/i) ??
        description.match(/\b(?:to|through|until|within)\s+day\s*(\d+)\b/i);
      const base = days && /refund|return|window|policy allows|eligible within/i.test(description)
        && !/\b(?:past|beyond|over|after)\s+(?:day\s*)?\d+/i.test(description)
        && !/\b(?:extension|exception)\b.*\b\d+[- ]days?\b/i.test(description);
      if (base) windows.add(Number(days[1]));
      if (/\b(?:\d+\s+days?\b.*\d+\s+days?|renewal|store credit|exchange only)\b/i.test(description)) {
        packet.review_required = description;
      }
      if (exception && !noExceptions) packet.allow_exception_register = true;
      if (noExceptions) forbidExceptions = true;
      if (proof) packet.require_defect_proof_for_damaged = true;
      if ((!base && !exception && !proof) || /\bonly for\b/i.test(description)
          || (!exception && !proof && /\bif\b/i.test(description))) {
        packet.review_required = description;
      }
    }
    if (packet.review_required === description) (packet.unparsed ??= []).push(description);
    rule.conditions = rule.condition?.when.map(p => [p.field,p.operator,p.value].join(" ")) ??
      description.split(/\s+(?=unless |only if |even if |regardless of )/i);
    const effect = rule.condition?.effect.type;
    rule.outcome = effect === "escalate" || /escalate|human review/i.test(description) ? "escalate"
      : effect === "reject" || restricted.test(description) ? "reject"
      : effect === "require_proof" || /request_info/i.test(description) ? "request_info" : "approve";
    rule.priority = ({ approve:1, reject:2, request_info:3, escalate:4 })[rule.outcome];
    packet.rules.push(rule);
  }
  if (forbidExceptions && packet.allow_exception_register) packet.review_required = "Conflicting exception permissions";
  if (forbidExceptions) packet.allow_exception_register = false;
  if (windows.size > 1) packet.review_required = "Conflicting standard return windows";
  if (windows.size === 1) packet.return_window_days = [...windows][0];
  for (const rule of packet.rules) {
    if (packet.defect_overrides_final && rule.overrides?.length &&
        /quality inspection|^this takes precedence/i.test(rule.description)) {
      // An exception can only relax the named restriction. Unrelated references need review.
      const targets = packet.rules.filter(s => rule.overrides?.includes(s.id));
      if (!targets.length && !packet.final_sale_non_refundable) {
        rule.overrides = [];
      } else if (!targets.some(s => finalSale.test(s.description) && restricted.test(s.description))) {
        packet.review_required = rule.description;
      }
    }
    if (rule.condition?.effect.type === "override" && !rule.overrides?.length) {
      rule.overrides = packet.rules.filter(s => s !== rule && finalSale.test(s.description) && restricted.test(s.description)).map(s => s.id);
    }
    if (rule.overrides?.some(id => !packet.rules.some(s => s.id === id && s !== rule))) packet.review_required = rule.description;
  }
  if (!packet.rules.length) packet.review_required = "No executable policy clauses";
  if (packet.review_required && !packet.unparsed?.includes(packet.review_required)) (packet.unparsed ??= []).push(packet.review_required);
  return PolicyPacketSchema.parse(packet);
}

function matches(predicate: Predicate, tx: TransactionRecord): boolean | undefined {
  const actual = tx[predicate.field];
  if (actual == null || String(actual).toLowerCase() === "unknown") return undefined;
  const expected = predicate.value;
  if (predicate.operator === "one_of") return predicate.value.some(value => value.toLowerCase() === String(actual).toLowerCase());
  if (predicate.operator === "equals" || predicate.operator === "not_equals") {
    const equal = String(actual).toLowerCase() === String(expected).toLowerCase();
    return predicate.operator === "equals" ? equal : !equal;
  }
  if (typeof actual !== "number" || typeof expected !== "number") return undefined;
  switch (predicate.operator) {
    case "greater_than": return actual > expected;
    case "at_least": return actual >= expected;
    case "less_than": return actual < expected;
    case "at_most": return actual <= expected;
  }
}

export function resolveRules(policy: PolicyPacket, tx: TransactionRecord) {
  const results = new Map<string, boolean | "unknown">();
  const matched: Rule[] = [];
  const unknown: { rule: Rule; fields: string[] }[] = [];
  const windows = new Set<number>();
  let final = policy.final_sale_non_refundable;
  let allowOverride = policy.allow_final_sale_override;
  for (const rule of policy.rules) {
    const condition = rule.condition ?? conditionalClause(rule.description);
    if (!condition) {
      if (finalSale.test(rule.description) && restricted.test(rule.description)) final = true;
      if (finalSale.test(rule.description) && /may override|unless .*override/i.test(rule.description)) allowOverride = true;
      continue;
    }
    const values = condition.when.map(test => matches(test, tx));
    results.set(rule.description, values.includes(false) ? false : values.includes(undefined) ? "unknown" : true);
    if (values.includes(false)) continue;
    const fields = condition.when.filter((_, i) => values[i] === undefined).map(test => test.field);
    if (fields.length) {
      unknown.push({ rule: { ...rule, condition }, fields });
      continue;
    }
    matched.push({ ...rule, condition });
    if (condition.effect.type === "set_return_window") windows.add(condition.effect.days);
  }
  const blocked = new Set(matched.flatMap(rule => rule.overrides ?? []));
  const effective = matched.filter(rule => !blocked.has(rule.id)).sort((a,b) => (b.priority ?? 0) - (a.priority ?? 0));
  windows.clear();
  for (const rule of effective) if (rule.condition?.effect.type === "set_return_window") windows.add(rule.condition.effect.days);
  if (policy.rules.some(rule => blocked.has(rule.id) && finalSale.test(rule.description))) final = false;
  return {
    results, matched: effective, unknown: unknown.filter(u => !blocked.has(u.rule.id)), final, allowOverride,
    conflict: windows.size > 1,
    days: windows.size ? [...windows][0] : policy.return_window_days,
  };
}
