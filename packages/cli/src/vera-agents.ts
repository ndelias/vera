// Run by the Action before Vera's step: asks Vera Agents' token service
// (apps/token) for a pass to post as "vera-agents" on this repo. It needs the
// workflow's `id-token: write`, so GitHub can prove which repo this is, and
// the Vera Agents app installed on the repo. Without either, it says why in
// the log and Vera posts as "github-actions", as before. The pass is masked
// in the log and handed to the next steps as this step's output.

import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const SERVICE = process.env.VERA_AGENTS_URL?.trim() || "https://vera-agents-token.vercel.app/api/token";
export const INSTALL = "https://github.com/apps/vera-agents";

type Env = Record<string, string | undefined>;
export type Outcome = { token: string } | { why: string };

/** The pass, or why there isn't one. */
export async function pass(env: Env, f: typeof fetch = fetch): Promise<Outcome> {
  const url = env.ACTIONS_ID_TOKEN_REQUEST_URL, req = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !req) return { why: "the workflow doesn't give `id-token: write`, so GitHub can't vouch for this repo (pull requests from forks never can)" };
  const proof = await f(`${url}&audience=vera-agents`, { headers: { Authorization: `bearer ${req}` } }).catch(() => null);
  const value = proof?.ok ? ((await proof.json()) as { value?: string }).value : undefined;
  if (!value) return { why: `GitHub didn't give a proof of this repo (${proof?.status ?? "no answer"})` };
  const res = await f(SERVICE, { method: "POST", headers: { Authorization: `Bearer ${value}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res) return { why: "Vera Agents' token service didn't answer" };
  const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
  if (res.ok && body.token) return { token: body.token };
  if (res.status === 404) return { why: `Vera Agents isn't installed on this repo: ${INSTALL}` };
  return { why: `Vera Agents' token service said ${res.status}${body.error ? `: ${body.error}` : ""}` };
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const out = await pass(process.env);
  if ("token" in out) {
    console.log(`::add-mask::${out.token}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `token=${out.token}\n`);
    console.log("Vera posts as Vera Agents on this run.");
  } else console.log(`Vera posts as github-actions on this run: ${out.why}.`);
}
