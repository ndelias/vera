// Vera Agents' token service (Nahuel's calls, 2 Dec 2026). Every team's Vera
// runs in its own GitHub Action, on its own Anthropic key; to post as
// "vera-agents" rather than "github-actions", the Action asks here for a pass.
// It sends GitHub's signed proof of which repo it's running in (an OIDC token);
// this checks the proof, checks Vera Agents is installed on that repo, and
// returns a one-hour pass for that repo alone, to post comments, threads and
// checks. Nothing else: the app can't read or change code, this keeps nothing,
// and it logs only which repo asked and when. The app's private key lives
// only in this function's environment.
//
// Node's own crypto does the signing and checking: no dependencies.

import { createPublicKey, createSign, createVerify, type JsonWebKey } from "node:crypto";

export const ISSUER = "https://token.actions.githubusercontent.com";
export const AUDIENCE = "vera-agents";
/** What the pass can do: post comments and threads, and the sign-off check. */
export const PERMISSIONS = { pull_requests: "write", issues: "write", checks: "write", metadata: "read" } as const;

export type Env = { appId: string; privateKey: string; blocked: Set<string> };
export type Deps = { fetch: typeof fetch; now: () => number; keys: (fresh?: boolean) => Promise<(JsonWebKey & { kid?: string })[]> };

export function envFrom(e: NodeJS.ProcessEnv): Env | null {
  const appId = e.VERA_AGENTS_APP_ID?.trim();
  // Vercel keeps a multi-line key as is; one pasted with \n in it is turned back into lines.
  const privateKey = e.VERA_AGENTS_PRIVATE_KEY?.trim().replace(/\\n/g, "\n");
  if (!appId || !privateKey) return null;
  return { appId, privateKey, blocked: new Set((e.VERA_AGENTS_BLOCKED ?? "").split(/[\s,]+/).filter(Boolean).map((r) => r.toLowerCase())) };
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** GitHub's public keys for Actions' proofs, kept for an hour. */
let cached: { at: number; keys: (JsonWebKey & { kid?: string })[] } | null = null;
export async function githubKeys(f: typeof fetch = fetch, now = Date.now(), fresh = false): Promise<(JsonWebKey & { kid?: string })[]> {
  if (cached && !fresh && now - cached.at < 3_600_000) return cached.keys;
  const res = await f(`${ISSUER}/.well-known/jwks`);
  if (!res.ok) throw new Error(`GitHub's keys: ${res.status}`);
  const keys = ((await res.json()) as { keys: (JsonWebKey & { kid?: string })[] }).keys;
  cached = { at: now, keys };
  return keys;
}

export type Claims = { iss: string; aud: string | string[]; exp: number; nbf?: number; iat?: number; repository: string; repository_id: string };

/** The proof's claims, when GitHub signed it for this audience and it's current; why not, otherwise. */
export async function verify(token: string, deps: Pick<Deps, "now" | "keys">): Promise<Claims | { error: string }> {
  const parts = token.split(".");
  if (parts.length !== 3) return { error: "not a token" };
  const [h, p, s] = parts as [string, string, string];
  let header: { alg?: string; kid?: string }, claims: Claims;
  try {
    header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
    claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  } catch {
    return { error: "not a token" };
  }
  if (header.alg !== "RS256") return { error: "unexpected signing" };
  // A key GitHub started using since the list was kept: fetch the list again, once.
  const jwk = (await deps.keys()).find((k) => k.kid === header.kid) ?? (await deps.keys(true)).find((k) => k.kid === header.kid);
  if (!jwk) return { error: "unknown signing key" };
  const { kid: _, ...key } = jwk;
  const ok = createVerify("RSA-SHA256").update(`${h}.${p}`).verify(createPublicKey({ key, format: "jwk" }), Buffer.from(s, "base64url"));
  if (!ok) return { error: "bad signature" };
  const now = Math.floor(deps.now() / 1000);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== ISSUER) return { error: "not from GitHub Actions" };
  if (!aud.includes(AUDIENCE)) return { error: `not for ${AUDIENCE}` };
  if (typeof claims.exp !== "number" || claims.exp < now - 30) return { error: "expired" };
  if (typeof claims.nbf === "number" && claims.nbf > now + 60) return { error: "not valid yet" };
  if (!/^[\w.-]+\/[\w.-]+$/.test(claims.repository ?? "") || !/^\d+$/.test(String(claims.repository_id ?? ""))) return { error: "no repository" };
  return claims;
}

/** At most 30 passes per repo in 10 minutes, per running copy of the service: a flood of proofs
 * (any workflow can make one) can't use up the app's GitHub limit for everyone. A review asks once. */
export const CAP = { passes: 30, windowMs: 600_000 };
const recent = new Map<string, number[]>();
export function allowed(repo: string, now: number, seen: Map<string, number[]> = recent): boolean {
  const times = (seen.get(repo) ?? []).filter((t) => now - t < CAP.windowMs);
  if (times.length >= CAP.passes) {
    seen.set(repo, times);
    return false;
  }
  seen.set(repo, [...times, now]);
  return true;
}

/** A short-lived token that proves to GitHub it's the Vera Agents app. */
export function appJwt(env: Env, now: number): string {
  const t = Math.floor(now / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iat: t - 60, exp: t + 540, iss: env.appId }));
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(env.privateKey);
  return `${head}.${body}.${b64url(sig)}`;
}

/** POST /api/token with `Authorization: Bearer <GitHub Actions OIDC token>` (audience vera-agents). */
export async function handle(request: Request, env: Env | null, deps: Deps): Promise<Response> {
  if (request.method !== "POST") return json(405, { error: "POST a GitHub Actions token here" });
  if (!env) return json(503, { error: "the service isn't set up" });
  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!bearer) return json(401, { error: "send GitHub Actions' token as a Bearer token" });
  const claims = await verify(bearer, deps);
  if ("error" in claims) return json(401, { error: `GitHub's proof didn't check out: ${claims.error}` });
  const repo = claims.repository;
  if (env.blocked.has(repo.toLowerCase())) return json(403, { error: `${repo} can't post as Vera Agents` });
  if (!allowed(repo.toLowerCase(), deps.now())) return json(429, { error: `too many passes for ${repo} just now; try again in a few minutes` });

  const gh = (path: string, init: RequestInit = {}) => deps.fetch(`https://api.github.com${path}`, {
    ...init,
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${appJwt(env, deps.now())}`, "User-Agent": "vera-agents-token", "X-GitHub-Api-Version": "2022-11-28", ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  const inst = await gh(`/repos/${repo}/installation`);
  if (inst.status === 404) return json(404, { error: `Vera Agents isn't installed on ${repo}` });
  if (!inst.ok) return json(502, { error: `GitHub answered ${inst.status} for the installation` });
  const { id } = (await inst.json()) as { id: number };
  // For this one repository, by its id: a repo renamed or replaced since the proof gets nothing.
  const res = await gh(`/app/installations/${id}/access_tokens`, { method: "POST", body: JSON.stringify({ repository_ids: [Number(claims.repository_id)], permissions: PERMISSIONS }) });
  if (!res.ok) return json(res.status === 422 || res.status === 404 ? 404 : 502, { error: `GitHub answered ${res.status} for the pass: is Vera Agents installed on ${repo}?` });
  const { token, expires_at } = (await res.json()) as { token: string; expires_at: string };
  console.log(JSON.stringify({ repo, at: new Date(deps.now()).toISOString() }));
  return json(200, { token, expires_at });
}
