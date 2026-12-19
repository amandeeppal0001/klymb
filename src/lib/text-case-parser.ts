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
    /(?:INR|Rs\.?|USD|\$)\s*(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?)\s*(?:INR|Rs\.?)\b/i
  );

  const regIdMatch = req.records_text.match(
    /\b(EXC[-_A-Z0-9]*REG[-_A-Z0-9]+|REG[-_][A-Z0-9-]+|REG\d+)\b/i
  );
  const regUnavailable = /\b(register|exception\s+register)\s+(is\s+)?(unavailable|offline|down)\b/i.test(
    req.records_text
  );

  const excEntryIdMatch = req.records_text.match(/\b(EXC-\d+)\b/i);
  const hasApprovedException =
    Boolean(excEntryIdMatch) &&
    !/\bno\s+(valid\s+)?exception\b/i.test(req.records_text);
  const approverMatch = req.records_text.match(/\bapproved\s+by\s+([A-Z][a-z]+)\b/i);
  const extDaysMatch = req.records_text.match(/\b(\d+)[-\s]*day\s+extension\b/i);

  let status: CaseInput["transaction_records"][number]["status"] = "delivered";
  if (/\brefunded\b/i.test(req.records_text)) status = "refunded";
  else if (/\bdisputed|chargeback\b/i.test(req.records_text)) status = "disputed";
  else if (/\blost[_\s]+in[_\s]+transit\b/i.test(req.records_text))
    status = "lost_in_transit";

  return CaseInputSchema.parse({
    case_id: req.case_id || `CUSTOM-${Date.now().toString().slice(-4)}`,
    policy_packet: {
      id: policyIdMatch ? policyIdMatch[1].toUpperCase() : "POL-CUSTOM-01",
      title: "Custom Company Policy",
      return_window_days: windowMatch ? Number(windowMatch[1]) : 14,
      allow_exception_register: allowExceptions,
      require_order_id: true,
      require_defect_proof_for_damaged: requireDefectProof,
      rules: [],
    },
    transaction_records: [
      {
        id: txIdMatch ? txIdMatch[1].toUpperCase() : "TX-CUSTOM-01",
        type: /\bchargeback\b/i.test(req.records_text) ? "chargeback" : "purchase",
        order_id: orderIdMatch ? orderIdMatch[1].toUpperCase() : "ORD-CUSTOM-01",
        days_since_purchase: daysMatch
          ? Number(daysMatch[1] ?? daysMatch[2])
          : undefined,
        amount: amountMatch ? Number(amountMatch[1] ?? amountMatch[2]) : 0,
        currency: "INR",
        status,
      },
    ],
    exception_register: {
      id: regIdMatch ? regIdMatch[1].toUpperCase() : "EXC-REG-CUSTOM",
      status: regUnavailable ? "unavailable" : "available",
      entries: hasApprovedException
        ? [
            {
              id: excEntryIdMatch![1].toUpperCase(),
              order_id: orderIdMatch ? orderIdMatch[1].toUpperCase() : "ORD-CUSTOM-01",
              transaction_id: txIdMatch ? txIdMatch[1].toUpperCase() : "TX-CUSTOM-01",
              approved_by: approverMatch ? approverMatch[1] : "Manager",
              extension_days: extDaysMatch ? Number(extDaysMatch[1]) : 30,
              active: true,
            },
          ]
        : [],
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

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";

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
      "approved_by": string,
      "extension_days": number | undefined,
      "valid_until": string | undefined,
      "active": boolean
    }]
  }
}

Use default IDs like "POL-CUSTOM-01", "TX-CUSTOM-01", "EXC-REG-CUSTOM" if IDs are not explicitly named.
Do NOT include customer claims as verified facts in transaction_records or exception_register.

Policy Text:
${req.policy_text}

Verified Records & Register Text:
${req.records_text}`;

    const response = await Promise.race([
      ai.models.generateContent({
        model,
        contents: prompt,
        config: { responseMimeType: "application/json" },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Plain-text parse timeout")), 15000)
      ),
    ]);

    const parsed = JSON.parse(response.text ?? "{}");
    return CaseInputSchema.parse({
      ...parsed,
      case_id: req.case_id || parsed.case_id || `CUSTOM-${Date.now().toString().slice(-4)}`,
      customer_message: req.customer_message,
      attachments: req.attachments ?? [],
    });
  } catch (err) {
    console.warn("[text-case-parser] Gemini fallback:", err instanceof Error ? err.message : err);
    return parsePlainTextCaseDeterministically(req);
  }
}
