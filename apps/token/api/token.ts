// The Vercel side of the token service: everything else is in src/token.ts.
import { envFrom, githubKeys, handle } from "../src/token.ts";

export function POST(request: Request): Promise<Response> {
  return handle(request, envFrom(process.env), { fetch, now: Date.now, keys: (fresh) => githubKeys(fetch, Date.now(), fresh) });
}

export function GET(request: Request): Promise<Response> {
  return handle(request, envFrom(process.env), { fetch, now: Date.now, keys: (fresh) => githubKeys(fetch, Date.now(), fresh) });
}
