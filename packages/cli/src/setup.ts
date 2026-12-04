// `npx vera-agents setup` (Nahuel's call, 1 Dec 2026): adds the Vera skill to
// Claude Code in one line, so a person can ask "review the pull request for my
// branch". It says what it will write, and where, and asks first; an older copy
// is kept next to it. It checks the key is set and gh is logged in, without
// printing either. It also saves the person's Anthropic key for Vera (key.ts), not in the shell
// profile, where Claude Code would read it too.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { KeySource } from "./key.ts";
import { findUp } from "./terminal.ts";

export const SKILL = "vera-review";

/** The skill as this package ships it: skills/vera-review/SKILL.md, above this file. */
export const skillSource = (from = dirname(fileURLToPath(import.meta.url))): string | null => findUp(from, join("skills", SKILL, "SKILL.md"));

/** Claude Code's folder: CLAUDE_CONFIG_DIR when it's set, ~/.claude otherwise. */
export const claudeDir = (env: NodeJS.ProcessEnv = process.env, home = homedir()) => env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude");

export type Plan = {
  /** Where the skill goes. */
  target: string;
  /** What setup will do: add it, update it (keeping the old one as SKILL.md.bak), or nothing. */
  action: "add" | "update" | "current";
  found: boolean;
};

/** What setup would do, without doing it. `found`: Claude Code's folder exists. */
export function plan(dir: string, skill: string): Plan {
  const target = join(dir, "skills", SKILL, "SKILL.md");
  const found = existsSync(dir);
  if (!existsSync(target)) return { target, action: "add", found };
  return { target, action: readFileSync(target, "utf8") === skill ? "current" : "update", found };
}

/** Writes the skill; an older, different copy is kept as SKILL.md.bak beside it. */
export function install(p: Plan, skill: string): void {
  if (p.action === "current") return;
  mkdirSync(dirname(p.target), { recursive: true });
  if (p.action === "update") copyFileSync(p.target, `${p.target}.bak`);
  writeFileSync(p.target, skill);
}

/** The lines setup prints before asking. `key`: where Vera's key comes from (null: none);
 * `saved`: where setup saves one; `gh`: logged in, not installed, or logged out. */
export function describe(p: Plan, version: string, key: KeySource | null, gh: "in" | "missing" | "out", saved = "~/.config/vera/key"): string[] {
  const what = p.action === "add" ? `Add the Vera skill (vera-agents ${version}) to Claude Code:`
    : p.action === "update" ? `Update the Vera skill to vera-agents ${version} (the one there now is kept as SKILL.md.bak):`
    : `The Vera skill is already there, as in vera-agents ${version}:`;
  return [
    what,
    `  ${p.target}`,
    ...(p.found ? [] : ["  (Claude Code's folder isn't there yet: is Claude Code installed? https://claude.com/claude-code)"]),
    "",
    "Checks:",
    key === "VERA_ANTHROPIC_API_KEY" ? "  ✓ Vera's Anthropic key: VERA_ANTHROPIC_API_KEY"
      : key === "saved" ? `  ✓ Vera's Anthropic key is saved (${saved}, only you can read it)`
      : key === "ANTHROPIC_API_KEY" ? "  ○ Vera would use ANTHROPIC_API_KEY from your shell. Claude Code reads that name too, and may use it\n    instead of your Claude subscription: you can save it just for Vera next, and take it out of your profile"
      : key === ".env" ? "  ○ Vera found ANTHROPIC_API_KEY in a .env file here, so it works only in this folder: you can save it\n    for Vera next, and it works in every repo"
      : "  ✗ No Anthropic key for Vera yet. Vera runs on your own key: make one at https://console.anthropic.com,\n    and you can save it for Vera next",
    gh === "in" ? "  ✓ gh is logged in: Vera finds your branch's pull request, and private repos work"
      : gh === "out" ? "  ○ gh isn't logged in: run `gh auth login` for private repos and your branch's pull request"
      : "  ○ gh isn't installed: Vera works with pull request links; install gh (https://cli.github.com) for private repos and your branch's",
  ];
}

export const NEXT = `Next: restart Claude Code (or start a new session), then ask:
  review the pull request for my branch
or give it a link: review https://github.com/owner/repo/pull/123`;
