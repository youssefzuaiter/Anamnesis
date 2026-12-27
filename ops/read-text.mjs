#!/usr/bin/env node
// Reads the text in photos and scanned PDFs with macOS's own recogniser (ROADMAP item 87). The app runs in a Linux container and cannot
// reach it, so this small service runs beside it on the Mac, as Ollama does. It listens on this machine only, keeps nothing, and gives each
// file to a fresh process (ops/read-text.swift, built by ops/read-text-setup.sh), so a damaged file can end only that process.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_ANSWER = 8 * 1024 * 1024;

/** Runs the recogniser on one file. Answers with an HTTP status and a body, and never throws. */
function recognise(bin, bytes, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    const out = [];
    let size = 0;
    const finish = (status, body) => {
      clearTimeout(timer);
      resolve({ status, body });
    };
    child.on("error", () => finish(503, { error: "The text reader is not built. Run ops/read-text-setup.sh." }));
    child.stdin.on("error", () => {}); // it may stop before it has read everything
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_ANSWER) child.kill("SIGKILL");
      else out.push(chunk);
    });
    child.on("close", (code) => {
      try {
        if (code !== 0) throw new Error("failed");
        finish(200, JSON.parse(Buffer.concat(out).toString("utf8")));
      } catch {
        finish(422, { error: "That file could not be read." });
      }
    });
    child.stdin.end(bytes);
  });
}

export function createReader({ bin, maxBytes = 16 * 1024 * 1024, timeoutMs = 150_000, maxWaiting = 20 }) {
  let last = Promise.resolve();
  let inside = 0;
  const server = createServer(async (req, res) => {
    const reply = (status, body) => {
      if (!res.headersSent) res.writeHead(status, { "content-type": "application/json", connection: "close" }).end(JSON.stringify(body));
    };
    if (req.method === "GET" && req.url === "/health") return reply(200, { ok: true });
    if (req.method !== "POST" || req.url !== "/read") return reply(404, { error: "Not found." });
    // A web page open on this Mac can send requests here too. It cannot add this header without a permission this never gives.
    if (req.headers["x-anamnesis"] !== "read-text" || req.headers.origin) return reply(403, { error: "Refused." });
    if (inside > maxWaiting) return reply(503, { error: "Too many files are waiting." });
    inside++;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBytes) return reply(413, { error: "That file is too large." });
        chunks.push(chunk);
      }
      if (size === 0) return reply(400, { error: "No file." });
      // One at a time: a scan of many pages would otherwise use every core.
      const turn = last.then(() => (res.destroyed ? null : recognise(bin, Buffer.concat(chunks), timeoutMs)));
      last = turn;
      const answer = await turn;
      if (answer) reply(answer.status, answer.body);
    } catch {
      reply(400, { error: "The file did not arrive." });
    } finally {
      inside--;
    }
  });
  server.requestTimeout = 60_000;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bin = process.env.READ_TEXT_BIN || path.join(HERE, "state", "read-text");
  const port = Number(process.env.READ_TEXT_PORT || 11535);
  createReader({ bin }).listen(port, "127.0.0.1", () => {
    console.log(`reading text on 127.0.0.1:${port}`);
    // The first reading after a restart or an update of macOS prepares the model (45 seconds measured), so it is done now.
    const blank = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAG7buVgAAAABJRU5ErkJggg==", "base64");
    recognise(bin, blank, 150_000);
  });
}
