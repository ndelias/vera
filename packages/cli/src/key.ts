// Vera's own Anthropic key on someone's machine (Nahuel's call, 3 Dec 2026). Claude Code reads
// ANTHROPIC_API_KEY for itself, so telling people to put that in their shell profile could change
// what Claude Code bills. `npx vera-agents setup` saves a key for Vera instead, in a file only the
// person can read, which Claude Code never looks at.
//
// Where Vera looks, in order: VERA_ANTHROPIC_API_KEY, the saved key, then ANTHROPIC_API_KEY (the
// shell or a .env file; the GitHub Action passes its secret this way). What a person saved for
// Vera wins over a key that's in the shell for something else.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { secret } from "@vera/core";

/** Where setup saves the key: $XDG_CONFIG_HOME/vera/key, or ~/.config/vera/key. */
export const keyFile = (env: NodeJS.ProcessEnv = process.env, home = homedir()) =>
  join(env.XDG_CONFIG_HOME?.trim() || join(home, ".config"), "vera", "key");

export type KeySource = "VERA_ANTHROPIC_API_KEY" | "saved" | "ANTHROPIC_API_KEY";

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
  try {
    const shared = env === process.env ? secret("ANTHROPIC_API_KEY", cwd) : env.ANTHROPIC_API_KEY?.trim();
    if (shared) return { key: shared, from: "ANTHROPIC_API_KEY" };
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
