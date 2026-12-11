import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = new URL("../bin/prose.js", import.meta.url);
const preload = `
import assert from "node:assert/strict";
globalThis.fetch = async (url, options) => {
  assert.equal(url, "https://api.slashy.com/v1/chat/completions");
  assert.equal(options.redirect, "error");
  assert.equal(options.headers.Authorization, "Bearer test-only");
  assert.deepEqual(JSON.parse(options.body), {
    model: "prose",
    messages: [{ role: "user", content: "Keep Tuesday.\\n\\nSource material:\\nLaunch is Tuesday." }],
    references: [{ text: "Quick heads up." }],
  });
  if (process.env.TEST_RATE_LIMIT) {
    return new Response("upstream rate limit", { status: 429, headers: { "retry-after": "8" } });
  }
  return Response.json({ choices: [{ message: { content: "Quick heads up, launch is Tuesday." } }] });
};
`;

function runWrite(t, env = {}) {
  const directory = mkdtempSync(join(tmpdir(), "prose-cli-test-"));
  t.after(() => rmSync(directory, { force: true, recursive: true }));
  const sample = join(directory, "sample.txt");
  writeFileSync(sample, "Quick heads up.");
  return spawnSync(process.execPath, [
    "--import", `data:text/javascript,${encodeURIComponent(preload)}`,
    fileURLToPath(cli), "write", "--prompt", "Keep Tuesday.", "--input", "-", "--reference", sample,
  ], {
    env: { ...process.env, SLASHY_API_KEY: "test-only", ...env },
    input: "Launch is Tuesday.",
    encoding: "utf8",
  });
}

test("write reads stdin and a reference file, and prints only the draft", (t) => {
  const result = runWrite(t);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "Quick heads up, launch is Tuesday.\n");
  assert.equal(result.stderr, "");
});

test("write reports a rate limit without printing a partial draft", (t) => {
  const result = runWrite(t, { TEST_RATE_LIMIT: "1" });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "prose: Rate limited. Retry in 8 seconds.\n");
});
