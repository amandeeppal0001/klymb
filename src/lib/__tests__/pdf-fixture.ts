export function documentFile(line: string) {
  const stream = line ? "BT /F1 12 Tf 40 720 Td (" + line + ") Tj ET" : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let data = "%PDF-1.4\n";
  let table = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((obj, i) => {
    table += String(data.length).padStart(10,"0") + " 00000 n \n";
    data += (i+1) + " 0 obj\n" + obj + "\nendobj\n";
  });
  data += table + "trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" + data.length + "\n%%EOF";
  return new File([data], "example.pdf");
}
