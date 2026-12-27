/** The Mac service that reads text (ops/read-text.mjs), with a script in place of Apple's recogniser. */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { createReader } from "../../ops/read-text.mjs";

const dir = mkdtempSync(path.join(tmpdir(), "read-text-"));
const script = (name: string, body: string) => {
  const file = path.join(dir, name);
  writeFileSync(file, `#!${process.execPath}\n${body}`, { mode: 0o755 });
  return file;
};
const echo = script("echo", `const c=[];process.stdin.on("data",d=>c.push(d)).on("end",()=>console.log(JSON.stringify({pages:[Buffer.concat(c).toString()],total:1})))`);
const servers: { close(): void }[] = [];
async function start(bin: string, options = {}) {
  const server = createReader({ bin, ...options });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const HEADERS = { "x-anamnesis": "read-text", "content-type": "application/octet-stream" };
const send = (url: string, body: string, headers: Record<string, string> = HEADERS) => fetch(`${url}/read`, { method: "POST", headers, body });

after(() => {
  servers.forEach((server) => server.close());
  rmSync(dir, { recursive: true, force: true });
});

test("the file goes in on standard input and the words come back", async () => {
  const answer = await send(await start(echo), "hello");
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), { pages: ["hello"], total: 1 });
});

test("a web page cannot use it: no header, or an Origin, is refused", async () => {
  const url = await start(echo);
  assert.equal((await send(url, "x", {})).status, 403);
  assert.equal((await send(url, "x", { ...HEADERS, origin: "https://evil.example" })).status, 403);
  assert.equal((await fetch(`${url}/read`)).status, 404);
  assert.equal((await fetch(`${url}/other`, { method: "POST", headers: HEADERS, body: "x" })).status, 404);
  assert.equal((await fetch(`${url}/health`)).status, 200);
});

test("too large, empty, unreadable, talking nonsense and stuck are each an answer, never a hang", async () => {
  assert.equal((await send(await start(echo, { maxBytes: 4 }), "12345")).status, 413);
  assert.equal((await send(await start(echo), "")).status, 400);
  assert.equal((await send(await start(script("fail", "process.exit(2)")), "x")).status, 422);
  assert.equal((await send(await start(script("partial", `console.log('{"pages":["a"],"total":1}');process.exitCode=2`)), "x")).status, 422);
  assert.equal((await send(await start(script("noise", "console.log('hi')")), "x")).status, 422);
  assert.equal((await send(await start(script("stuck", "setInterval(()=>{},1000)"), { timeoutMs: 200 }), "x")).status, 422);
  assert.equal((await send(await start(path.join(dir, "missing")), "x")).status, 503);
});

test("one file at a time, the others wait their turn, and past the queue they are refused", async () => {
  // It fails if another one is running, which its answer would show as a 422.
  const alone = `const fs=require("fs"),f=${JSON.stringify(path.join(dir, "running"))};fs.mkdirSync(f);process.on("exit",()=>fs.rmdirSync(f));`;
  const url = await start(script("slow", `${alone}process.stdin.resume().on("end",()=>setTimeout(()=>console.log('{"pages":["a"],"total":1}'),150))`), { maxWaiting: 2 });
  const statuses = (await Promise.all(["a", "b", "c", "d", "e"].map((body) => send(url, body)))).map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 200, 200, 503, 503]);
});
