// Vera for one person, from the terminal (Nahuel's calls, 1 Dec 2026): the first
// run should work, or say plainly what's missing. The help shows what a person
// runs; the Action's own commands are a footnote. Errors from Anthropic and
// GitHub are said in words, with what to do next. Secrets are never printed.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

export const HELP = `Vera brings reviewers the parts of a pull request that matter.

  npx vera-agents review <pull request link>   Review a pull request, here in the terminal
  npx vera-agents review                       The pull request for your current branch (uses gh)
  npx vera-agents setup                        Add Vera to Claude Code, so you can ask it to review
  npx vera-agents setup --team                 Add Vera to this repo for the team (run it inside the repo)

Review options: --json · --markdown · --model <model> · --config <.vera.yml> · --no-verify

It runs on your own Anthropic key: npx vera-agents setup saves one for Vera (setup --key to change it),
or set VERA_ANTHROPIC_API_KEY. A review costs a few cents to about 50 cents, depending on the pull request's size.
Private repos: log in with gh (gh auth login), or set GITHUB_TOKEN.

For a team, the GitHub Action posts the review on every pull request:
https://github.com/ndelias/vera/blob/main/SETUP.md`;

/** The Action's own commands, for whoever runs them by hand. */
export const ACTION_HELP = `The GitHub Action also runs:
  vera review <link> --comment     post the review and the sign-off check
  vera sign-off <link>             update the sign-off check
  vera screens <link> | --sha ...  screenshots for a design call`;

/** This package's version: from the vera-agents package.json above this file, or "dev" from the repo. */
export function version(from = dirname(fileURLToPath(import.meta.url))): string {
  let dir = from;
  for (let i = 0; i < 6; i++) {
    const file = join(dir, "package.json");
    if (existsSync(file)) {
      const pkg = JSON.parse(readFileSync(file, "utf8")) as { name?: string; version?: string };
      if (pkg.name === "vera-agents" && pkg.version) return pkg.version;
    }
    dir = dirname(dir);
  }
  return "dev";
}

export const MISSING_KEY = `Vera runs on your own Anthropic key, and it doesn't have one yet.
  Make one at https://console.anthropic.com (API keys), then save it for Vera, in a terminal:
    npx vera-agents setup --key
  It asks for the key without showing it, and keeps it where only you can read it.
  Or set VERA_ANTHROPIC_API_KEY. (Vera also reads ANTHROPIC_API_KEY, but Claude Code reads that
  name too, and may use it instead of your Claude subscription.)
  A review costs a few cents to about 50 cents, depending on the pull request's size.`;

/** Reads a line without showing it (a key being pasted). Empty when stdin isn't a terminal. */
export function askHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return Promise.resolve("");
  process.stdout.write(question);
  return new Promise((done) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          return done(value.trim());
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** gh's answer, or null when gh isn't installed or says no. Never echoes what it printed. */
function gh(args: string[], cwd?: string): string | null {
  try {
    return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000, ...(cwd ? { cwd } : {}) }).trim() || null;
  } catch {
    return null;
  }
}

export const ghInstalled = () => {
  try {
    execFileSync("gh", ["--version"], { stdio: "ignore", timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
};

/** The GitHub login gh already has, so private repos work without setting a token. */
export const ghToken = () => gh(["auth", "token"]);

/** The pull request for the current branch, or why there isn't one. */
export function currentPull(cwd?: string): { url: string } | { error: string } {
  if (!ghInstalled()) return { error: "Give a pull request link, or install gh (https://cli.github.com) so Vera can find the one for your branch." };
  const url = gh(["pr", "view", "--json", "url", "-q", ".url"], cwd);
  if (url && /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(url)) return { url };
  return { error: "gh found no pull request for this branch. Push it and open one, or give a pull request link." };
}

/** What went wrong, in words, with what to do. Anthropic's and GitHub's errors are the ones a first run hits. */
export function explain(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return process.env.GITHUB_ACTIONS
    ? "Anthropic didn't accept ANTHROPIC_API_KEY. Check it's a current key from https://console.anthropic.com (API keys)."
    : "Anthropic didn't accept the key Vera used. Check it's a current key from https://console.anthropic.com (API keys), then save the new one: npx vera-agents setup --key";
  if (e instanceof Anthropic.PermissionDeniedError) return "Anthropic says this key isn't allowed to use the model. Check the key's workspace at https://console.anthropic.com, or try --model with another model.";
  if (e instanceof Anthropic.RateLimitError) return "Anthropic's rate limit for this key is used up for now. Wait a minute and try again.";
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) return "This Anthropic account is out of credit. Add some at https://console.anthropic.com (Billing).";
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Anthropic's API. Check your connection and try again.";
  if (e instanceof Anthropic.APIError) return `Anthropic's API answered ${e.status ?? "with an error"}: ${(e.message || "").split("\n")[0]!.slice(0, 200)}`;
  return (e as Error).message;
}
