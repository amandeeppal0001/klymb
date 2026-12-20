export async function loadPdf() {
  // Keep PDF.js's internal module loader out of Next's development bundle.
  const url = new URL("pdfjs-dist/build/pdf.min.mjs", import.meta.url);
  const pdf: typeof import("pdfjs-dist") = await import(/* webpackIgnore: true */ url.href);
  pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;
  return pdf;
}
