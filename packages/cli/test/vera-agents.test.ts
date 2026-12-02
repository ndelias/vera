import { test } from "node:test";
import assert from "node:assert/strict";
import { pass, SERVICE } from "../src/vera-agents.ts";

const env = { ACTIONS_ID_TOKEN_REQUEST_URL: "https://gh.example/oidc?x=1", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "req" };
const fake = (answers: (url: string, init?: RequestInit) => Response, seen: string[] = []) =>
  (async (url: string, init?: RequestInit) => (seen.push(`${init?.method ?? "GET"} ${url} ${(init?.headers as Record<string, string>)?.Authorization ?? ""}`), answers(url, init))) as typeof fetch;

test("with GitHub's proof and the app installed, the Action gets a pass", async () => {
  const seen: string[] = [];
  const out = await pass(env, fake((url) => (url.startsWith("https://gh.example") ? Response.json({ value: "proof" }) : Response.json({ token: "ghs_pass" })), seen));
  assert.deepEqual(out, { token: "ghs_pass" });
  assert.deepEqual(seen, ["GET https://gh.example/oidc?x=1&audience=vera-agents bearer req", `POST ${SERVICE} Bearer proof`]);
});

test("without id-token, the app, or the service, Vera posts as github-actions and says why", async () => {
  const noId = await pass({}, fake(() => Response.json({})));
  assert.match("why" in noId ? noId.why : "", /id-token: write/);
  const notInstalled = await pass(env, fake((url) => (url.startsWith("https://gh.example") ? Response.json({ value: "p" }) : Response.json({ error: "x" }, { status: 404 }))));
  assert.match("why" in notInstalled ? notInstalled.why : "", /isn't installed on this repo: https:\/\/github.com\/apps\/vera-agents/);
  const down = await pass(env, fake((url) => { if (url.startsWith("https://gh.example")) return Response.json({ value: "p" }); throw new Error("down"); }));
  assert.match("why" in down ? down.why : "", /didn't answer/);
  const noProof = await pass(env, fake(() => new Response("", { status: 403 })));
  assert.match("why" in noProof ? noProof.why : "", /didn't give a proof/);
});
