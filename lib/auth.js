import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

const issuer = "https://labs.slashy.com";
const resource = "https://api.slashy.com/v1";
const clientId = "prose-cli";

async function entry() {
  const { Entry } = await import("@napi-rs/keyring");
  return new Entry("com.slashy.prose-cli", "default");
}

function openBrowser(url) {
  const commands = { darwin: ["open", url], win32: ["rundll32", "url.dll,FileProtocolHandler", url] };
  const [command, ...args] = commands[process.platform] ?? ["xdg-open", url];
  const processHandle = spawn(command, args, { stdio: "ignore" });
  processHandle.on("error", () => {});
  processHandle.unref();
}

async function tokenRequest(fields) {
  const response = await fetch(`${issuer}/oauth/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, resource, ...fields }),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  const data = await response.json().catch(() => null);
  const refreshToken = data?.refresh_token ?? fields.refresh_token;
  if (!response.ok || typeof data?.access_token !== "string" || !data.access_token ||
      typeof refreshToken !== "string" || !refreshToken ||
      !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error("Sign-in could not be completed. Run prose login to try again.");
  }
  return {
    accessToken: data.access_token,
    refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}

export async function login() {
  const credential = await entry();
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
  const authorize = new URL("/oauth/authorize", issuer);
  authorize.search = new URLSearchParams({
    client_id: clientId, resource, scope: "models.invoke", response_type: "code",
    redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: "S256",
  });

  let timeout;
  try {
    const code = await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("Sign-in timed out. Run prose login to try again.")), 300_000);
      server.on("request", (request, response) => {
        const url = new URL(request.url, redirectUri);
        if (request.method !== "GET" || url.origin !== new URL(redirectUri).origin ||
            url.pathname !== "/callback" || url.searchParams.get("state") !== state) {
          response.writeHead(404).end();
          return;
        }

        const authorizationCode = url.searchParams.get("code");
        const denied = url.searchParams.has("error") || !authorizationCode;
        response.writeHead(denied ? 400 : 200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        }).end(denied ? "Sign-in cancelled. Return to your terminal." : "Return to your terminal to finish signing in.");
        if (denied) reject(new Error("Prose sign-in was cancelled or denied."));
        else resolve(authorizationCode);
      });
      console.error(`Sign in to Prose in your browser. If it did not open, visit:\n${authorize}`);
      openBrowser(authorize.href);
    });
    const session = await tokenRequest({
      grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier,
    });
    credential.setPassword(JSON.stringify(session));
    console.error("Signed in to Prose.");
  } finally {
    clearTimeout(timeout);
    server.close();
    server.closeAllConnections();
  }
}

export async function authorization() {
  if (process.env.SLASHY_API_KEY?.trim()) return process.env.SLASHY_API_KEY.trim();
  const credential = await entry();
  const stored = credential.getPassword();
  if (!stored) throw new Error("Run prose login, or set SLASHY_API_KEY for automation.");
  const session = JSON.parse(stored);
  if (session.expiresAt > Date.now() + 60_000) return session.accessToken;
  // Prose returns the same successor for concurrent uses of the prior token within
  // its refresh grace window. Keep the newer local credentials if another call saved them.
  const updated = await tokenRequest({ grant_type: "refresh_token", refresh_token: session.refreshToken });
  if (credential.getPassword() === stored) credential.setPassword(JSON.stringify(updated));
  return updated.accessToken;
}

export async function logout() {
  const credential = await entry();
  const stored = credential.getPassword();
  if (!stored) {
    console.error("Already signed out of Prose.");
    return;
  }
  const { refreshToken } = JSON.parse(stored);
  const response = await fetch(`${issuer}/oauth/revoke`, {
    method: "POST",
    body: new URLSearchParams({ token: refreshToken, client_id: clientId }),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error("Could not revoke this Prose session. Try prose logout again.");
  if (credential.getPassword() === stored) credential.deletePassword();
  console.error("Signed out of Prose.");
}
