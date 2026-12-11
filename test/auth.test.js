import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { get } from "node:http";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { register, syncBuiltinESMExports } from "node:module";
import test from "node:test";

test("browser login verifies state, exchanges a PKCE code, refreshes, and revokes", async (t) => {
  const credential = { value: null };
  globalThis.proseTestCredential = credential;
  const mockKeyring = `export class Entry {
    getPassword() { return globalThis.proseTestCredential.value; }
    setPassword(value) { globalThis.proseTestCredential.value = value; }
    deletePassword() { globalThis.proseTestCredential.value = null; }
  }`;
  const moduleUrl = `data:text/javascript,${encodeURIComponent(mockKeyring)}`;
  const loader = `
    export async function resolve(specifier, context, nextResolve) {
      if (specifier !== "@napi-rs/keyring") return nextResolve(specifier, context);
      return { url: ${JSON.stringify(moduleUrl)}, shortCircuit: true };
    }
  `;
  register(`data:text/javascript,${encodeURIComponent(loader)}`, import.meta.url);
  t.after(() => { delete globalThis.proseTestCredential; });
  if (process.env.SLASHY_API_KEY !== undefined) {
    const original = process.env.SLASHY_API_KEY;
    delete process.env.SLASHY_API_KEY;
    t.after(() => { process.env.SLASHY_API_KEY = original; });
  }

  let resolveBrowser;
  let rejectBrowser;
  const browserFlow = new Promise((resolve, reject) => {
    resolveBrowser = resolve;
    rejectBrowser = reject;
  });
  let authorize;
  function visit(url) {
    return new Promise((resolve, reject) => {
      get(url, (response) => {
        response.resume();
        response.on("end", () => resolve(response.statusCode));
      }).on("error", reject);
    });
  }

  t.mock.method(childProcess, "spawn", (command, args) => {
    authorize = new URL(args.at(-1));
    void (async () => {
      assert.equal(authorize.origin, "https://labs.slashy.com");
      assert.equal(authorize.pathname, "/oauth/authorize");
      assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
      assert.equal(authorize.searchParams.get("resource"), "https://api.slashy.com/v1");
      const callback = new URL(authorize.searchParams.get("redirect_uri"));
      assert.equal(callback.hostname, "127.0.0.1");
      callback.search = new URLSearchParams({ code: "test-code", state: "wrong-state" });
      assert.equal(await visit(callback), 404);
      callback.searchParams.set("state", authorize.searchParams.get("state"));
      assert.equal(await visit(callback), 200);
    })().then(resolveBrowser, async (error) => {
      // End the loopback server on failure so a broken test cannot hang for five minutes.
      const callback = new URL(authorize.searchParams.get("redirect_uri"));
      callback.search = new URLSearchParams({ error: "access_denied", state: authorize.searchParams.get("state") });
      rejectBrowser(error);
      await visit(callback).catch(() => {});
    });
    return Object.assign(new EventEmitter(), { unref() {} });
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const grants = [];
  let refreshResponse;
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url, options) => {
    assert.equal(options.redirect, "error");
    if (url.endsWith("/oauth/revoke")) {
      assert.equal(options.body.get("token"), "refreshed-session");
      return new Response(null, { status: 200 });
    }
    assert.equal(url, "https://labs.slashy.com/oauth/token");
    assert.equal(options.body.get("client_id"), "prose-cli");
    assert.equal(options.body.get("resource"), "https://api.slashy.com/v1");
    const grant = options.body.get("grant_type");
    grants.push(grant);
    if (grant === "authorization_code") {
      assert.equal(options.body.get("code"), "test-code");
      const digest = createHash("sha256").update(options.body.get("code_verifier")).digest("base64url");
      assert.equal(digest, authorize.searchParams.get("code_challenge"));
      assert.equal(options.body.get("redirect_uri"), authorize.searchParams.get("redirect_uri"));
      return Response.json({ access_token: "initial", refresh_token: "initial-session", expires_in: 30 });
    }
    assert.equal(options.body.get("refresh_token"), "initial-session");
    if (refreshResponse) return refreshResponse;
    return Response.json({ access_token: "refreshed", refresh_token: "refreshed-session", expires_in: 3600 });
  };
  t.mock.method(console, "error", () => {});

  const { login, authorization, logout } = await import("../lib/auth.js");
  await Promise.all([login(), browserFlow]);
  assert.equal(await authorization(), "refreshed");
  assert.equal(await authorization(), "refreshed");
  assert.deepEqual(grants, ["authorization_code", "refresh_token"]);
  await logout();
  await assert.rejects(authorization(), /Run prose login/);

  credential.value = JSON.stringify({ accessToken: "expired", refreshToken: "initial-session", expiresAt: 0 });
  refreshResponse = new Response("<html>Service unavailable</html>", { status: 503 });
  await assert.rejects(authorization(), /Sign-in could not be completed/);

  refreshResponse = Response.json({ access_token: "no-rotation", expires_in: 3600 });
  assert.equal(await authorization(), "no-rotation");
  assert.equal(JSON.parse(credential.value).refreshToken, "initial-session");
});
