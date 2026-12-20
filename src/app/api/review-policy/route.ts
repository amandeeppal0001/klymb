import { verifyPolicy } from "@/lib/verify-policy";
import { z } from "zod";
import { NextResponse } from "next/server";
import { compilePolicy } from "@/lib/policy-rules";

const input = z.object({ policy: z.string().min(5).max(50000) }).strict();

export async function POST(request: Request) {
  const body = input.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Provide 5–50,000 characters of policy text." }, { status: 400 });
  const packet = compilePolicy(body.data.policy);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Gemini is unavailable. Local evaluation still works." }, { status: 503 });
  try {
    return NextResponse.json(await verifyPolicy(packet,apiKey));
  } catch {
    return NextResponse.json({ error: "Model unavailable or source check failed. No model rules were applied." }, { status: 422 });
  }
}
