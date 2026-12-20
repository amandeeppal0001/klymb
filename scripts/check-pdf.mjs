// With npm run dev running, execute node --experimental-strip-types scripts/check-pdf.mjs
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { documentFile } from "../src/lib/__tests__/pdf-fixture.ts";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  const requests = [];
  await page.route("**/api/evaluate-text", async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 400, json: { error: "Test stopped before model call" } });
  });
  await page.goto("http://localhost:3000/console");
  await page.getByText("Paired-Case Tester", { exact: true }).click();
  const files = page.locator('input[type=file]');
  const lines = ["POL-A: Refunds within 14 days.", "TX-11 for ORD-11 purchased 21 days ago.", "TX-11 for ORD-11 purchased 10 days ago."];
  for (const [i, text] of lines.entries()) {
    const file = documentFile(text);
    await files.nth(i).setInputFiles({ name: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) });
    await page.getByText(/Imported example.pdf|Import failed for/).nth(i).waitFor();
    const status = await page.getByText(/Imported example.pdf|Import failed for/).nth(i).innerText();
    assert.match(status, /^Imported/, status);
    assert.equal(await page.locator("textarea").nth(i+1).inputValue(), text);
  }
  const run = page.getByText("Run Paired Comparison", { exact: true });
  await page.locator("textarea").nth(3).fill("");
  await run.click();
  await page.getByText(/Enter or import Case B/).waitFor();
  assert.equal(requests.length, 0);
  await page.locator("textarea").nth(3).fill(lines[2]);
  await run.click();
  await page.getByText("Test stopped before model call").waitFor();
  assert.equal(requests[0].policy_text, lines[0]);
  assert.equal(requests[0].records_text, lines[1]);
  console.log("Passed Chrome PDF previews, empty Case B validation and paired request payload.");
} finally {
  await browser.close();
}
