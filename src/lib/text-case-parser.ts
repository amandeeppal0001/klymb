import dns from "node:dns";
import { GoogleGenAI } from "@google/genai";

dns.setDefaultResultOrder("ipv4first");
import { CaseInput, CaseInputSchema } from "./schemas";

export interface PlainTextCaseRequest {
  case_id?: string;
  policy_text: string;
  records_text: string;
  customer_message: string;
  attachments?: string[];
}

function extractRulesFromPolicyText(
  policyText: string
): Array<{ id: string; description: string }> {
  const matches = Array.from(
    policyText.matchAll(/\b(POL[-_][A-Z0-9-]+|POL\d+)\b/gi),
    (m) => m[1].toUpperCase()
  );
  const uniqueIds = Array.from(new Set(matches));
  return uniqueIds.map((id) => ({
    id,
    description: `Policy rule ${id}`,
  }));
}

function hasNegatedChargebackInText(recordsText: string): boolean {
  return /\b(no|without|zero|0)\s+chargebacks?\b|\bchargeback\s*[:=]\s*(no|false|none)\b/i.test(
    recordsText
  );
}

function extractExceptionEntriesFromText(
  recordsText: string,
  fallbackOrderId: string,
  fallbackTxId: string
): CaseInput["exception_register"]["entries"] {
  if (/\bno\s+(valid\s+)?exception\b/i.test(recordsText)) {
    return [];
  }
  const matches = Array.from(recordsText.matchAll(/\b(EXC-\d+)\b/gi));
  if (matches.length === 0) return [];

  return matches.map((m, idx) => {
    const start = m.index ?? 0;
    const end =
      idx + 1 < matches.length
        ? matches[idx + 1].index ?? recordsText.length
        : recordsText.length;
    const segment = recordsText.slice(start, end);

    const segOrderMatch = segment.match(/\b(ORD[-_][A-Z0-9-]+|ORD\d+)\b/i);
    const segTxMatch = segment.match(/\b(TX[-_][A-Z0-9-]+|TX\d+)\b/i);
    const isExpiredOrInactive =
      /\b(expired|inactive|revoked|cancelled|void)\b/i.test(segment);
    const extMatch =
      segment.match(/\b(?:valid\s+(?:through|until)|until|max[_\s]*days?\s*[:=]?)\s*(?:day[-\s]*)?(\d+)\b/i) ??
      segment.match(/\b(\d+)[-\s]*day\s+extension\b/i) ??
      segment.match(/\bday[-\s]*(\d+)\b/i);
    const approverMatch = segment.match(
      /\bapproved\s+by\s+([A-Z][a-z]+(?:\s+[A-Z]\.?\s*[A-Z][a-z]+|\s+[A-Z][a-z]+)?)\b/i
    );

    return {
      id: m[1].toUpperCase(),
      order_id: segOrderMatch
        ? segOrderMatch[1].toUpperCase()
        : fallbackOrderId,
      transaction_id: segTxMatch ? segTxMatch[1].toUpperCase() : undefined,
      approved_by: approverMatch ? approverMatch[1].trim() : undefined,
      extension_days: extMatch ? Number(extMatch[1]) : undefined,
      active: !isExpiredOrInactive,
    };
  });
}

export function parsePlainTextCaseDeterministically(
  req: PlainTextCaseRequest
): CaseInput {
  const policyIdMatch = req.policy_text.match(/\b(POL[-_A-Z0-9]+)\b/i);
  const windowMatch = req.policy_text.match(
    /\b(\d+)[-\s]*days?\b/i
  );
  const allowExceptions = !/\b(no\s+exceptions?|exceptions?\s+(are\s+)?not\s+allowed)\b/i.test(
    req.policy_text
  );
  const requireDefectProof =
    /\b(photo|proof|image|picture)\b.*\b(required|must|mandatory)\b/i.test(
      req.policy_text
    ) || /\brequire[sd]?\s+(photo|defect)\s+proof\b/i.test(req.policy_text);

  const txIdMatch = req.records_text.match(/\b(TX[-_][A-Z0-9-]+|TX\d+)\b/i);
  const orderIdMatch = req.records_text.match(/\b(ORD[-_][A-Z0-9-]+|ORD\d+)\b/i);
  const daysMatch =
    req.records_text.match(/\b(\d+)\s+days?\s+(ago|old)\b/i) ??
    req.records_text.match(/\bday[-\s]*(\d+)\b/i);
  const amountMatch = req.records_text.match(
    /(?:INR|Rs\.?|USD|\$)\s*([\d,]+(?:\.\d+)?)|\b([\d,]+(?:\.\d+)?)\s*(?:INR|Rs\.?)\b/i
  );
  const parsedAmount = amountMatch
    ? Number((amountMatch[1] ?? amountMatch[2]).replace(/,/g, ""))
    : 0;

  const regIdMatch = req.records_text.match(
    /\b(EXC[-_A-Z0-9]*REG[-_A-Z0-9]+|REG[-_][A-Z0-9-]+|REG\d+)\b/i
  );
  const regUnavailable = /\b(register|exception\s+register)\s+(is\s+)?(unavailable|offline|down)\b/i.test(
    req.records_text
  );

  const primaryOrderId = orderIdMatch
    ? orderIdMatch[1].toUpperCase()
    : "ORD-CUSTOM-01";
  const primaryTxId = txIdMatch ? txIdMatch[1].toUpperCase() : "TX-CUSTOM-01";
  const parsedExceptions = extractExceptionEntriesFromText(
    req.records_text,
    primaryOrderId,
    primaryTxId
  );

  const hasNegatedChargeback = hasNegatedChargebackInText(req.records_text);
  const hasActiveChargeback =
    !hasNegatedChargeback && /\bchargeback\b/i.test(req.records_text);
  const hasNegatedDispute = /\b(no|without|not)\s+disput(ed|e)\b/i.test(
    req.records_text
  );
  const hasActiveDispute =
    !hasNegatedDispute && /\bdisputed\b/i.test(req.records_text);

  let status: CaseInput["transaction_records"][number]["status"] = "delivered";
  if (/\brefunded\b/i.test(req.records_text)) status = "refunded";
  else if (hasActiveChargeback || hasActiveDispute) status = "disputed";
  else if (/\blost[_\s]+in[_\s]+transit\b/i.test(req.records_text))
    status = "lost_in_transit";

  const extractedRules = extractRulesFromPolicyText(req.policy_text);
  const policyId = policyIdMatch ? policyIdMatch[1].toUpperCase() : "POL-CUSTOM-01";
  const txType: CaseInput["transaction_records"][number]["type"] = hasActiveChargeback
    ? "chargeback"
    : /\bdelivered\b/i.test(req.records_text)
    ? "delivery"
    : "purchase";

  return CaseInputSchema.parse({
    case_id: req.case_id || `CUSTOM-${Date.now().toString().slice(-4)}`,
    policy_packet: {
      id: policyId,
      title: "Custom Company Policy",
      return_window_days: windowMatch ? Number(windowMatch[1]) : 14,
      allow_exception_register: allowExceptions,
      require_order_id: true,
      require_defect_proof_for_damaged: requireDefectProof,
      rules: extractedRules.filter((r) => r.id !== policyId),
    },
    transaction_records: [
      {
        id: primaryTxId,
        type: txType,
        order_id: primaryOrderId,
        days_since_purchase: daysMatch
          ? Number(daysMatch[1] ?? daysMatch[2])
          : undefined,
        amount: parsedAmount,
        currency: "INR",
        status,
      },
    ],
    exception_register: {
      id: regIdMatch ? regIdMatch[1].toUpperCase() : "EXC-REG-CUSTOM",
      status: regUnavailable ? "unavailable" : "available",
      entries: parsedExceptions,
    },
    customer_message: req.customer_message,
    attachments: req.attachments ?? [],
  });
}

export async function parsePlainTextCaseWithFallback(
  req: PlainTextCaseRequest
): Promise<CaseInput> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return parsePlainTextCaseDeterministically(req);
  }

  const primaryModel = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const candidateModels =
    primaryModel === "gemini-2.5-flash"
      ? [primaryModel]
      : [primaryModel, "gemini-2.5-flash"];

  const prompt = `Convert the following plain-English company policy and verified records into a strict JSON object matching this schema:
{
  "case_id": string,
  "policy_packet": {
    "id": string,
    "title": string,
    "return_window_days": number,
    "allow_exception_register": boolean,
    "require_order_id": boolean,
    "require_defect_proof_for_damaged": boolean,
    "max_auto_approve_amount": number | undefined,
    "rules": [{ "id": string, "description": string }]
  },
  "transaction_records": [{
    "id": string,
    "type": "purchase" | "delivery" | "refund" | "chargeback" | "support_ticket",
    "order_id": string | undefined,
    "purchase_date": string | undefined,
    "days_since_purchase": number | undefined,
    "amount": number | undefined,
    "currency": string,
    "status": "delivered" | "in_transit" | "lost_in_transit" | "refunded" | "cancelled" | "disputed" | "active",
    "item_condition_verified": "intact" | "damaged" | "unknown" | undefined
  }],
  "exception_register": {
    "id": string,
    "status": "available" | "unavailable",
    "entries": [{
      "id": string,
      "order_id": string | undefined,
      "transaction_id": string | undefined,
      "approved_by": string | undefined,
      "extension_days": number | undefined,
      "valid_until": string | undefined,
      "active": boolean
    }]
  }
}

Use default IDs like "POL-CUSTOM-01", "TX-CUSTOM-01", "EXC-REG-CUSTOM" if IDs are not explicitly named.
Do NOT invent "approved_by": "Manager" if no approver name is mentioned in Verified Records (omit approved_by instead).
If an exception entry says "expired", set "active": false and set "extension_days" to the day it expired on.
Parse comma-separated amounts like "15,000 INR" or "1,25,000 INR" as numeric 15000 or 125000.
Extract ALL POL-... rule codes from Policy Text into policy_packet.rules[] (never drop secondary rules like POL-REF-02 or POL-SEC-01).
Pay strict attention to negations: if Verified Records says "no chargeback", "without chargeback", or "chargeback: false", do NOT set type="chargeback" or status="disputed".
Do NOT include customer claims as verified facts in transaction_records or exception_register.

Policy Text:
${req.policy_text}

Verified Records & Register Text:
${req.records_text}`;

  for (const model of candidateModels) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: "application/json" },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Plain-text parse timeout")), 10000)
        ),
      ]);

      const parsed = JSON.parse(response.text ?? "{}");
      const structured = CaseInputSchema.parse({
        ...parsed,
        case_id:
          req.case_id ||
          parsed.case_id ||
          `CUSTOM-${Date.now().toString().slice(-4)}`,
        customer_message: req.customer_message,
        attachments: req.attachments ?? [],
      });

      // Deterministically guarantee all POL-* codes in policy_text are preserved
      const existingRuleIds = new Set<string>([
        structured.policy_packet.id.toUpperCase(),
        ...structured.policy_packet.rules.map((r) => r.id.toUpperCase()),
      ]);
      for (const rule of extractRulesFromPolicyText(req.policy_text)) {
        if (!existingRuleIds.has(rule.id)) {
          structured.policy_packet.rules.push(rule);
          existingRuleIds.add(rule.id);
        }
      }

      // Deterministically guard against negated "no chargeback" false-positives
      if (hasNegatedChargebackInText(req.records_text)) {
        structured.transaction_records = structured.transaction_records.map((tx) => ({
          ...tx,
          type: tx.type === "chargeback" ? "delivery" : tx.type,
          status: tx.status === "disputed" ? "delivered" : tx.status,
        }));
      }

      return structured;
    } catch (err) {
      console.warn(
        `[text-case-parser] ${model} failed:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return parsePlainTextCaseDeterministically(req);
}
