// What the terminal commands share: gh, the questions setup asks, and finding this package's
// own files. Secrets typed here are never shown or printed.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { args } from "./cli.ts";

/** gh, with its output. Throws gh's own message when it fails; `input` goes to gh's stdin and nowhere else. */
export function gh(args: string[], o: { input?: string; cwd?: string; timeout?: number } = {}): string {
  try {
    return execFileSync("gh", args, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: o.timeout ?? 30_000, ...(o.input !== undefined ? { input: o.input } : {}), ...(o.cwd ? { cwd: o.cwd } : {}) }).trim();
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new Error((err.stderr || err.message).split("\n")[0]!.replace(/^gh: /, ""));
  }
}

/** gh's answer, or null when gh isn't installed, says no, or says nothing. */
function ghAnswer(args: string[], cwd?: string): string | null {
  try {
    return gh(args, { timeout: 10_000, ...(cwd ? { cwd } : {}) }) || null;
  } catch {
    return null;
  }
}

export const ghInstalled = () => ghAnswer(["--version"]) !== null;

/** The GitHub login gh already has, so private repos work without setting a token. */
export const ghToken = () => ghAnswer(["auth", "token"]);

/** The pull request for the current branch, or why there isn't one. */
export function currentPull(cwd?: string): { url: string } | { error: string } {
  if (!ghInstalled()) return { error: "Give a pull request link, or install gh (https://cli.github.com) so Vera can find the one for your branch." };
  const url = ghAnswer(["pr", "view", "--json", "url", "-q", ".url"], cwd);
  if (url && /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(url)) return { url };
  return { error: "gh found no pull request for this branch. Push it and open one, or give a pull request link." };
}

/** --yes (or -y): yes to every question, for scripts. */
export const yes = () => args.includes("--yes") || args.includes("-y");

/** A y/N question: true for y or yes. With --yes it's yes without asking; outside a terminal, no. */
export async function confirm(question: string): Promise<boolean> {
  if (yes()) return true;
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question(question);
  rl.close();
  return /^y(es)?$/i.test(a.trim());
}

/** An Anthropic key, or one the person chose to keep anyway after being told it doesn't look like one. */
export const keyLooksRight = async (key: string) =>
  /^sk-ant-/.test(key) || confirm("That doesn't look like an Anthropic key (they start with sk-ant-). Save it anyway? [y/N] ");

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

/** The first `path` in `from` or a folder above it (six at most) that `ok` accepts: how this
 * package finds its own files, from the repo or from wherever npm put it. */
export function findUp(from: string, path: string, ok: (file: string) => boolean = () => true): string | null {
  let dir = from;
  for (let i = 0; i < 6; i++) {
    const file = join(dir, path);
    if (existsSync(file) && ok(file)) return file;
    dir = dirname(dir);
  }
  return null;
}
