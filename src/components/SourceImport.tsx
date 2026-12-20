import { useState } from "react";
import { loadPdf } from "./loadPdf";

export async function readSource(file: File) {
  if (file.size > 10 * 1024 * 1024) throw Error("Choose a file under 10 MB.");
  const data = await file.arrayBuffer();
  if (/\.txt$/i.test(file.name)) return new TextDecoder("utf-8", { fatal: true }).decode(data);
  if (!/\.pdf$/i.test(file.name)) throw Error("Choose a PDF or UTF-8 TXT file.");
  const pdf = await loadPdf();
  const task = pdf.getDocument({ data, isEvalSupported: false, stopAtErrors: true });
  try {
    const doc = await task.promise;
    if (doc.numPages > 100) throw Error("Choose a PDF with at most 100 pages.");
    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
      if (!text || text.includes("�")) throw Error("Unreadable page " + i + ". Run OCR or paste verified text.");
      pages.push(text);
      page.cleanup();
    }
    return pages.join("\n");
  } finally {
    await task.destroy();
  }
}

export function SourceImport({ label, disabled, busy, policy, onText }: {
  label: string; disabled: boolean; busy: (value: boolean) => void;
  policy?: string; onText: (value: string) => void;
}) {
  const [status, setStatus] = useState("");
  const [review, setReview] = useState<{ source: string; result: string }>();
  async function load(file: File) {
    busy(true);
    setStatus("Reading document…");
    setReview(undefined);
    try {
      const text = await readSource(file);
      if (text.trim().length < 5 || text.length > 100000 || text.includes("\0")) throw Error("Provide 5–100,000 readable characters.");
      onText(text);
      setStatus("Imported " + file.name + ". Check line breaks, numbers and completeness before evaluation.");
    } catch (error) {
      // Clear the previous example so it cannot be mistaken for the failed import.
      onText("");
      setStatus("Import failed for " + file.name + ". " + (error instanceof Error ? error.message : "") + " Paste the text below or retry.");
    } finally {
      busy(false);
    }
  }
  async function compare(source: string) {
    busy(true);
    setStatus("Checking proposed conditions…");
    setReview(undefined);
    try {
      const response = await fetch("/api/review-policy", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ policy: source }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      setReview({ source, result: JSON.stringify(result, null, 2) });
      setStatus("");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Review failed.");
    } finally { busy(false); }
  }
  return <div className="mb-2 space-y-1 text-xs text-slate-600">
    <input type="file" aria-label={"Import " + label} disabled={disabled} accept=".pdf,.txt"
      className="block w-full file:mr-2 file:rounded-lg file:bg-slate-200 file:px-3 file:py-2 file:font-semibold"
      onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void load(file);
      }} />
    <p>Text PDF or TXT · 10 MB max · Paste or edit below</p>
    {policy !== undefined && <button type="button" disabled={disabled || !policy.trim()}
      className="font-semibold text-emerald-800 underline" onClick={() => compare(policy)}>
      Send policy only to Gemini for optional rule comparison
    </button>}
    <p role="status">{status}</p>
    {review && review.source === policy && <details open>
      <summary>Rule comparison · model proposals never affect verdicts</summary>
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all">{review.result}</pre>
    </details>}
  </div>;
}
