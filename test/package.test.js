import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

test("npm includes exactly the CLI, skill, and package metadata", () => {
  const output = execFileSync(process.execPath, [
    process.env.npm_execpath, "pack", "--dry-run", "--json", "--ignore-scripts",
  ], { encoding: "utf8" });
  const [{ files }] = JSON.parse(output);
  assert.deepEqual(files.map(({ path }) => path).sort(), [
    "LICENSE",
    "README.md",
    "bin/prose.js",
    "lib/auth.js",
    "package.json",
    "skills/prose-cli/SKILL.md",
  ]);
});
