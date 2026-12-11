#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { authorization, login, logout } from "../lib/auth.js";

const usage = `Usage:
  prose login
  prose logout
  prose write --prompt <instructions> [--input <file|->] [--reference <file|https://url>]...`;

async function readInput(path) {
  if (path !== "-") return readFile(path, "utf8");
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function write(args) {
  const { values } = parseArgs({
    args,
    options: {
      prompt: { type: "string" },
      input: { type: "string" },
      reference: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(usage);
  if (!values.prompt?.trim()) throw new Error("Provide writing instructions with --prompt.");
  if ((values.reference?.length ?? 0) > 5) throw new Error("Provide up to five voice references.");
  const input = values.input ? await readInput(values.input) : null;
  const references = await Promise.all((values.reference ?? []).map(async (reference) =>
    reference.startsWith("https://") ? { url: reference } : { text: await readFile(reference, "utf8") },
  ));
  const content = input === null ? values.prompt : `${values.prompt}\n\nSource material:\n${input}`;
  const token = await authorization();
  const response = await fetch("https://api.slashy.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ model: "prose", messages: [{ role: "user", content }], references }),
    redirect: "error",
    signal: AbortSignal.timeout(600_000),
  });
  const data = await response.json().catch(() => null);
  if (response.status === 401 && !process.env.SLASHY_API_KEY) {
    throw new Error("Prose sign-in expired or was revoked. Run prose login.");
  }
  if (response.status === 402) throw new Error("Not enough Prose credit. Check https://labs.slashy.com/keys.");
  if (response.status === 429) {
    const retry = response.headers.get("retry-after");
    throw new Error(retry && /^\d+$/.test(retry) ? `Rate limited. Retry in ${retry} seconds.` : "Rate limited. Try again shortly.");
  }
  if (!response.ok) {
    const code = data?.error?.code;
    if (code === "reference_unreadable") throw new Error("A reference URL could not be read. Pass a local text file instead.");
    throw new Error(`Prose request failed (HTTP ${response.status}).`);
  }
  const draft = data?.choices?.[0]?.message?.content;
  if (typeof draft !== "string" || !draft.trim()) throw new Error("Prose returned an empty draft.");
  process.stdout.write(draft.endsWith("\n") ? draft : `${draft}\n`);
}

async function main([command, ...args]) {
  if (!command || command === "--help" || command === "-h") return console.log(usage);
  if (command === "write") return write(args);
  if (args.length === 0 && command === "login") return login();
  if (args.length === 0 && command === "logout") return logout();
  throw new Error(usage);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`prose: ${error.message}`);
  process.exitCode = 1;
}
