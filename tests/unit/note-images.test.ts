/** Images pasted or dropped into a note (ROADMAP item 81): which files count, what is refused, the Markdown and where it goes. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { imageMarkdown, imageProblem, insertAfterUpload, takesFiles } from "@/lib/note-images";
import { MAX_ATTACHMENT_BYTES, sniffImage } from "@/lib/attachment-types";

const ID = "3f0c1b1e-0000-4000-8000-000000000001";
const file = (name: string, type = "image/png", size = 10) => ({ name, type, size });

test("a paste is a file only when the text beside it is not what was copied", () => {
  assert.equal(takesFiles([], "words"), false);
  assert.equal(takesFiles([file("image.png")], ""), true);
  assert.equal(takesFiles([file("image.png")], "a\tb\n1\t2"), false, "cells of a spreadsheet come with a picture of themselves");
  assert.equal(takesFiles([file("cat.png")], "cat.png"), true, "a file copied in the Finder comes with its name");
  assert.equal(takesFiles([file("a.png"), file("b.png")], "a.png\r\nb.png\n"), true);
  assert.equal(takesFiles([file("a.png"), file("b.png")], "a.png\nsomething else"), false);
});

test("only the four image types, not empty, within the attachment limit", () => {
  for (const type of ["image/png", "image/jpeg", "image/gif", "image/webp"]) assert.equal(imageProblem(file("a", type)), null);
  for (const type of ["image/svg+xml", "image/heic", "application/pdf", "text/html", "", "toString"])
    assert.match(imageProblem(file("a", type)) ?? "", /PNG, JPEG, GIF and WebP/);
  assert.equal(imageProblem(file("a", "image/png", MAX_ATTACHMENT_BYTES)), null);
  assert.match(imageProblem(file("a", "image/png", MAX_ATTACHMENT_BYTES + 1)) ?? "", /10 MB/);
  assert.match(imageProblem(file("a", "image/png", 0)) ?? "", /empty/);
});

test("the bytes say what an image is", () => {
  const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
  assert.equal(sniffImage(bytes([0x89], "PNG", [13, 10, 26, 10], "rest")), "image/png");
  assert.equal(sniffImage(bytes([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffImage(bytes("GIF89a")), "image/gif");
  assert.equal(sniffImage(bytes("RIFF", [1, 2, 3, 4], "WEBP")), "image/webp");
  for (const other of ["", "<svg xmlns='x'/>", "<html><script>1</script>", "%PDF-1.7", "RIFF1234WAVE"]) assert.equal(sniffImage(bytes(other)), null);
});

test("the Markdown names the image after its file and points at the attachment", () => {
  assert.equal(imageMarkdown("Cell diagram.png", ID), `![Cell diagram](/api/attachments/${ID})`);
  assert.equal(imageMarkdown("hücre_yapısı.v2.jpeg", ID), `![hücre yapısı.v2](/api/attachments/${ID})`);
  assert.equal(imageMarkdown("image.png", ID), `![Image](/api/attachments/${ID})`, "what a browser calls every pasted picture");
  assert.equal(imageMarkdown(".png", ID), `![Image](/api/attachments/${ID})`);
});

test("a file name cannot write Markdown of its own", () => {
  for (const name of ["a](http://evil.example)![b.png", "x\n\n# Title.png", "[[Secret]].png", "a\\.png", "`code`.png", "$x$.png", "<b>.png", "a|b.png"]) {
    const alt = /^!\[([^]*)\]\(\/api\/attachments\/[0-9a-f-]{36}\)$/.exec(imageMarkdown(name, ID))?.[1];
    assert.ok(alt !== undefined, name);
    assert.doesNotMatch(alt, /[[\]\\`$<>|\n#!:/]/, name);
  }
  assert.ok(imageMarkdown("a".repeat(500) + ".png", ID).length < 200);
});

test("the image lands where it was pasted, whatever was typed while it uploaded", () => {
  const before = "one two";
  const put = (now: string, caret: number) => insertAfterUpload({ before, at: 3, now, caret, markdown: "IMG" });
  assert.deepEqual(put("one two", 3), { text: "oneIMG two", caret: 6 });
  assert.deepEqual(put("one more two", 8), { text: "oneIMG more two", caret: 11 }, "typed after it");
  assert.deepEqual(put("Zone two", 1), { text: "ZoneIMG two", caret: 1 }, "typed before it");
  assert.deepEqual(put("one two three", 13), { text: "oneIMG two three", caret: 16 });
  assert.deepEqual(put("rewritten", 2), { text: "rewritten\n\nIMG", caret: 2 }, "its place is gone, so it goes last");
  assert.deepEqual(put("", 0), { text: "IMG", caret: 3 });
});
