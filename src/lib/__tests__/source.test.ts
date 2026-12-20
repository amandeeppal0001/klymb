import { expect, it, vi } from "vitest";
import { documentFile } from "./pdf-fixture";
import { readSource } from "../../components/SourceImport";
vi.mock("../../components/loadPdf", () => ({
  loadPdf: () => import("pdfjs-dist/legacy/build/pdf.mjs"),
}));





it("preserves policy and record text in both formats", async () => {
  for (const text of ["POL-A: Refunds within 14 days.", "TX-11 for ORD-11 purchased 21 days ago."]) {
    expect(await readSource(documentFile(text))).toBe(text);
    expect(await readSource(new File([text], "example.txt"))).toBe(text);
  }
}, 15000);
it("rejects a page without readable text", async () => {
  await expect(readSource(documentFile(""))).rejects.toThrow("Unreadable page");
});
