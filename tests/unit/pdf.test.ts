import { test } from "node:test";
import assert from "node:assert/strict";
import { AppError } from "@/lib/api-response";
import { extractPdfText, normalizeExtractedText, MAX_TEXT_LENGTH } from "@/lib/pdf";

test("a scanned PDF with no text is refused rather than saved as an empty note", () => {
  assert.throws(
    () => normalizeExtractedText("   \n  "),
    (error: unknown) =>
      error instanceof AppError && error.code === "VALIDATION_ERROR",
  );
});

test("ordinary text passes through trimmed", () => {
  assert.equal(normalizeExtractedText("  Real content.  "), "Real content.");
});

test("over-long text is truncated and says so", () => {
  const result = normalizeExtractedText("x".repeat(MAX_TEXT_LENGTH + 5000));
  assert.ok(result.length < MAX_TEXT_LENGTH + 200);
  assert.ok(result.includes("Truncated"));
});

test("text exactly at the limit is not marked truncated", () => {
  const result = normalizeExtractedText("x".repeat(MAX_TEXT_LENGTH));
  assert.ok(!result.includes("Truncated"));
});

/** A PDF of blank pages, which is what a scan is to a reader of text. */
function blankPdf(pages: number, words = ""): Uint8Array {
  const stream = `BT /F 12 Tf 20 100 Td (${words}) Tj ET`;
  const page = words ? `/Contents ${pages + 3} 0 R /Resources << /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>` : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(" ")}] >>`,
    ...Array.from({ length: pages }, () => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] ${page} >>`),
    ...(words ? [`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`] : []),
  ];
  let body = "%PDF-1.4\n";
  const at = objects.map((object, i) => {
    const start = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return start;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}

test("a scan has no words of its own: page lines alone are refused", async () => {
  assert.throws(() => normalizeExtractedText("-- 1 of 2 --\n\n\n\n-- 2 of 2 --"), /scanned/);
  await assert.rejects(extractPdfText(blankPdf(2)), /scanned/);
});

test("with a reader, a scan is read: the reader gets the whole file and its pages become the note's", async () => {
  const pdf = blankPdf(2);
  const size = pdf.length;
  let got = 0;
  const text = await extractPdfText(pdf, async (bytes) => ((got = bytes.length), { pages: ["Week one", "Week two"], total: 2 }));
  assert.equal(got, size);
  assert.equal(text, "Week one\n\n-- 1 of 2 --\n\nWeek two\n\n-- 2 of 2 --");
  await assert.rejects(extractPdfText(blankPdf(1), async () => ({ pages: [""], total: 1 })), /No words/);
});

test("why a scan could not be read reaches the person, and a broken file never reaches the reader", async () => {
  await assert.rejects(extractPdfText(blankPdf(1), async () => { throw new AppError("INTEGRATION_ERROR", "not running"); }), /not running/);
  await assert.rejects(extractPdfText(new Uint8Array([1, 2, 3]), async () => assert.fail("read")), /Could not read that file as a PDF/);
});

test("a PDF with words of its own is not given to the reader", async () => {
  const text = await extractPdfText(blankPdf(1, "Typed words"), async () => assert.fail("read"));
  assert.match(text, /Typed words/);
});
