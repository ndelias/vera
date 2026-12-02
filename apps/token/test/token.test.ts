import { test } from "node:test";
import assert from "node:assert/strict";
import { createSign, createVerify, generateKeyPairSync } from "node:crypto";
import { allowed, appJwt, CAP, envFrom, handle, ISSUER, PERMISSIONS, verify, type Deps, type Env } from "../src/token.ts";

// A stand-in for GitHub's signing key, and the app's own key.
const github = generateKeyPairSync("rsa", { modulusLength: 2048 });
const app = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...github.publicKey.export({ format: "jwk" }), kid: "k1" };
const NOW = 1_800_000_000_000;
const t = Math.floor(NOW / 1000);

function proof(claims: Record<string, unknown>, opts: { kid?: string; key?: typeof github.privateKey } = {}): string {
  const head = Buffer.from(JSON.stringify({ alg: "RS256", kid: opts.kid ?? "k1" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(opts.key ?? github.privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}
const good = { iss: ISSUER, aud: "vera-agents", exp: t + 300, nbf: t - 10, repository: "acme/web", repository_id: "42" };
const env: Env = { appId: "123", privateKey: app.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), blocked: new Set(["bad/repo"]) };

function deps(answers: Record<string, () => Response>, seen: { url: string; init?: RequestInit }[] = []): Deps {
  return {
    now: () => NOW,
    keys: async () => [jwk],
    fetch: (async (url: string, init?: RequestInit) => {
      seen.push({ url, ...(init ? { init } : {}) });
      const key = Object.keys(answers).find((k) => url.endsWith(k));
      return key ? answers[key]!() : new Response("{}", { status: 500 });
    }) as typeof fetch,
  };
}
const post = (token?: string) => new Request("https://x/api/token", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {} });

test("only a current proof GitHub signed for vera-agents, naming a repository, checks out", async () => {
  const d = deps({});
  assert.equal((await verify(proof(good), d) as { repository: string }).repository, "acme/web");
  assert.deepEqual(await verify(proof({ ...good, aud: "someone-else" }), d), { error: "not for vera-agents" });
  assert.deepEqual(await verify(proof({ ...good, iss: "https://evil.example" }), d), { error: "not from GitHub Actions" });
  assert.deepEqual(await verify(proof({ ...good, exp: t - 120 }), d), { error: "expired" });
  assert.deepEqual(await verify(proof(good, { key: app.privateKey }), d), { error: "bad signature" });
  assert.deepEqual(await verify(proof(good, { kid: "k9" }), d), { error: "unknown signing key" });
  assert.deepEqual(await verify(proof({ ...good, repository: "" }), d), { error: "no repository" });
  assert.deepEqual(await verify("nope", d), { error: "not a token" });
});

test("a good proof gets a pass for that one repository, with the posting permissions only", async () => {
  const seen: { url: string; init?: RequestInit }[] = [];
  const d = deps({
    "/repos/acme/web/installation": () => Response.json({ id: 7 }),
    "/app/installations/7/access_tokens": () => Response.json({ token: "ghs_pass", expires_at: "2027-01-15T09:00:00Z" }, { status: 201 }),
  }, seen);
  const res = await handle(post(proof(good)), env, d);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { token: "ghs_pass", expires_at: "2027-01-15T09:00:00Z" });
  assert.deepEqual(JSON.parse(String(seen[1]!.init!.body)), { repository_ids: [42], permissions: PERMISSIONS });
  // The app proves itself to GitHub with its own key.
  const auth = (seen[0]!.init!.headers as Record<string, string>).Authorization!.replace("Bearer ", "");
  const [h, p, s] = auth.split(".");
  assert.ok(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(app.publicKey, Buffer.from(s!, "base64url")));
  assert.equal(JSON.parse(Buffer.from(p!, "base64url").toString()).iss, "123");
});

test("no pass without the app installed, for a blocked repo, without a proof, or before it's set up", async () => {
  const d = deps({ "/repos/acme/web/installation": () => new Response("{}", { status: 404 }) });
  const res = await handle(post(proof(good)), env, d);
  assert.equal(res.status, 404);
  assert.match((await res.json() as { error: string }).error, /isn't installed on acme\/web/);
  assert.equal((await handle(post(proof({ ...good, repository: "bad/repo" })), env, d)).status, 403);
  assert.equal((await handle(post(), env, d)).status, 401);
  assert.equal((await handle(post(proof({ ...good, aud: "x" })), env, d)).status, 401);
  assert.equal((await handle(new Request("https://x/api/token"), env, d)).status, 405);
  assert.equal((await handle(post(proof(good)), null, d)).status, 503);
});

test("a key GitHub just started using is fetched again, once", async () => {
  let fetched = 0;
  const d = { now: () => NOW, keys: async (fresh?: boolean) => (fetched++, fresh ? [jwk] : []) };
  assert.equal((await verify(proof(good), d) as { repository: string }).repository, "acme/web");
  assert.equal(fetched, 2);
});

test("a repo gets at most 30 passes in 10 minutes", () => {
  const seen = new Map<string, number[]>();
  for (let i = 0; i < CAP.passes; i++) assert.ok(allowed("acme/web", NOW + i, seen));
  assert.ok(!allowed("acme/web", NOW + 100, seen));
  assert.ok(allowed("other/repo", NOW + 100, seen));
  assert.ok(allowed("acme/web", NOW + CAP.windowMs + 50, seen));
});

test("the setup reads the app's id and key, and the blocked repos", () => {
  assert.equal(envFrom({}), null);
  const e = envFrom({ VERA_AGENTS_APP_ID: "9", VERA_AGENTS_PRIVATE_KEY: "-----BEGIN-----\\nabc\\n-----END-----", VERA_AGENTS_BLOCKED: "A/b, c/d" })!;
  assert.equal(e.privateKey, "-----BEGIN-----\nabc\n-----END-----");
  assert.deepEqual([...e.blocked], ["a/b", "c/d"]);
  assert.equal(appJwt(env, NOW).split(".").length, 3);
});
