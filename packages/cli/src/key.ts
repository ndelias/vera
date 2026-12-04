// Vera's own Anthropic key on someone's machine (Nahuel's call, 3 Dec 2026). Claude Code reads
// ANTHROPIC_API_KEY for itself, so telling people to put that in their shell profile could change
// what Claude Code bills. `npx vera-agents setup` saves a key for Vera instead, in a file only the
// person can read, which Claude Code never looks at.
//
// Where Vera looks, in order: VERA_ANTHROPIC_API_KEY, the saved key, ANTHROPIC_API_KEY in the
// shell (the GitHub Action passes its secret this way), then ANTHROPIC_API_KEY in a .env file in
// this folder or one above it. What a person saved for Vera wins over a key that's there for
// something else. Vera's run logs sit next to the saved key, out of the repos it reviews.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { secret } from "@vera/core";

/** Vera's own folder on a person's machine: $XDG_CONFIG_HOME/vera, or ~/.config/vera. */
const veraDir = (env: NodeJS.ProcessEnv, home: string) => join(env.XDG_CONFIG_HOME?.trim() || join(home, ".config"), "vera");

/** Where setup saves the key: $XDG_CONFIG_HOME/vera/key, or ~/.config/vera/key. */
export const keyFile = (env: NodeJS.ProcessEnv = process.env, home = homedir()) => join(veraDir(env, home), "key");

/** Where a review's run log goes unless --out says otherwise: beside the key, not in the repo
 * being reviewed, where it would show up as a new folder. */
export const runsDir = (env: NodeJS.ProcessEnv = process.env, home = homedir()) => join(veraDir(env, home), "runs");

/** ANTHROPIC_API_KEY is the shell's, or ".env" when it came from a .env file. */
export type KeySource = "VERA_ANTHROPIC_API_KEY" | "saved" | "ANTHROPIC_API_KEY" | ".env";

/** The key Vera will use, and where it came from. Never printed. */
export function findKey(env: NodeJS.ProcessEnv = process.env, file = keyFile(env), cwd = process.cwd()): { key: string; from: KeySource } | null {
  const own = env.VERA_ANTHROPIC_API_KEY?.trim();
  if (own) return { key: own, from: "VERA_ANTHROPIC_API_KEY" };
  try {
    const saved = readFileSync(file, "utf8").trim();
    if (saved) return { key: saved, from: "saved" };
  } catch {
    // Nothing saved.
  }
  const shell = env.ANTHROPIC_API_KEY?.trim();
  if (shell) return { key: shell, from: "ANTHROPIC_API_KEY" };
  if (env !== process.env) return null;
  try {
    const dotenv = secret("ANTHROPIC_API_KEY", cwd).trim();
    if (dotenv) return { key: dotenv, from: ".env" };
  } catch {
    // Not set.
  }
  return null;
}

/** Saves the key where only this user can read it (folder 700, file 600). On Windows these modes
 * mean little; the file sits in the user's own profile folder, which other users can't open. */
export function saveKey(key: string, file = keyFile()): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  // A folder or file that was already there keeps its old permissions unless they're set again.
  chmodSync(dirname(file), 0o700);
  writeFileSync(file, `${key.trim()}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
}

/** The saved key's path for people: ~ for the home folder. */
export const shown = (file = keyFile(), home = homedir()) => (file.startsWith(`${home}/`) ? `~${file.slice(home.length)}` : file);
