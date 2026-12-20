import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { extractClaimsWithFallback } from "@/lib/claim-extractor";
import { evaluateCaseDeterministically } from "@/lib/policy-engine";
import { CaseInput, CaseInputSchema, EvaluationOutputSchema } from "@/lib/schemas";
import { parsePlainTextCaseDeterministically } from "@/lib/text-case-parser";

const DocumentPacketSchema = z.object({
  case_id: z.string().min(1),
  documents: z
    .array(z.object({ id: z.string().min(1), text: z.string().min(1) }))
    .min(1),
});

function adaptDocumentPacket(body: unknown): CaseInput | null {
  const parsed = DocumentPacketSchema.safeParse(body);
  if (!parsed.success) return null;

  const policyDocs: string[] = [];
  const messageDocs: string[] = [];
  const recordDocs: string[] = [];
  let primaryPolicyId: string | undefined;
  let primaryTxId: string | undefined;
  let primaryExcId: string | undefined;

  for (const doc of parsed.data.documents) {
    const idUpper = doc.id.toUpperCase();
    if (/^POL[-_0-9]/i.test(idUpper)) {
      primaryPolicyId ??= doc.id;
      policyDocs.push(`${doc.id}: ${doc.text}`);
    } else if (/^(MSG|CUST|REQ)[-_0-9]/i.test(idUpper)) {
      messageDocs.push(doc.text);
    } else {
      if (/^TX/i.test(idUpper)) primaryTxId ??= doc.id;
      if (/^EXC/i.test(idUpper)) primaryExcId ??= doc.id;
      recordDocs.push(`${doc.id}: ${doc.text}`);
    }
  }

  const recordsText = recordDocs.join("\n");
  const structured = parsePlainTextCaseDeterministically({
    case_id: parsed.data.case_id,
    policy_text: policyDocs.join("\n") || "Standard 14-day return policy.",
    records_text: recordsText || "No verified records provided.",
    customer_message:
      messageDocs.join("\n") || "Requesting review of my order.",
  });

  if (primaryPolicyId) {
    structured.policy_packet.id = primaryPolicyId;
  }
  if (primaryTxId && structured.transaction_records[0]) {
    structured.transaction_records[0].id = primaryTxId;
  }
  if (primaryExcId) {
    structured.exception_register.id = primaryExcId;
    if (/\bno\s+(?:entry|entries|exception|extension|record)\b/i.test(recordsText)) {
      structured.exception_register.entries = [];
    }
  }

  // Extract explicit Purchase date & Refund requested dates if present
  const purchaseDateMatch = recordsText.match(
    /purchase\s+date\s*[:=]\s*(\d{4}-\d{2}-\d{2})/i
  );
  const evalDateMatch = recordsText.match(
    /(?:refund\s+requested|evaluation\s+date|requested)\s*[:=]\s*(\d{4}-\d{2}-\d{2})/i
  );
  if (purchaseDateMatch && structured.transaction_records[0]) {
    structured.transaction_records[0].purchase_date = purchaseDateMatch[1];
  }
  if (evalDateMatch) {
    structured.evaluation_date = evalDateMatch[1];
  }

  return structured;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    let input: CaseInput | null = null;

    if (body && typeof body === "object" && "documents" in body) {
      input = adaptDocumentPacket(body);
    }

    if (!input) {
      const parsedInput = CaseInputSchema.safeParse(body);

      if (!parsedInput.success) {
        return NextResponse.json(
          {
            error: "Invalid case input payload",
            issues: parsedInput.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
          },
          { status: 400 }
        );
      }
      input = parsedInput.data;
    }

    const { claims, mode } = await extractClaimsWithFallback(
      input.customer_message
    );

    const validatedOutput = EvaluationOutputSchema.parse(
      evaluateCaseDeterministically(input, claims, mode)
    );
    return NextResponse.json(validatedOutput, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Unable to validate or evaluate this case" },
      { status: 422 }
    );
  }
}
