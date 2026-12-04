// `npx vera-agents setup`: adds the Vera skill to Claude Code (../setup.ts) and saves the
// person's Anthropic key for Vera (../key.ts).

import { readFileSync } from "node:fs";
import { version } from "../solo.ts";
import { askHidden, confirm, ghInstalled, ghToken, keyLooksRight, yes } from "../terminal.ts";
import { claudeDir, describe as setupLines, install, NEXT, plan as setupPlan, skillSource } from "../setup.ts";
import { findKey, keyFile, saveKey, shown } from "../key.ts";
import { args } from "../cli.ts";

export async function runSetup(): Promise<number> {
  // Adds the Vera skill to Claude Code (setup.ts), after saying what and where, and asking.
  const source = skillSource();
  if (!source) {
    console.error("vera: this copy of Vera has no skills/vera-review/SKILL.md to install.");
    return 1;
  }
  const skill = readFileSync(source, "utf8");
  const p = setupPlan(claudeDir(), skill);
  const gh = !ghInstalled() ? "missing" : ghToken() ? "in" : "out";
  const had = findKey();
  console.log(setupLines(p, version(), had?.from ?? null, gh, shown()).join("\n"));
  if (p.action !== "current") {
    if (!yes() && !process.stdin.isTTY) {
      console.log("\nNothing written. Run it again with --yes to add it.");
      return 0;
    }
    if (!(await confirm(`\n${p.action === "add" ? "Add" : "Update"} it? [y/N] `))) {
      console.log("Nothing written.");
      return 0;
    }
    install(p, skill);
    console.log(`\n${p.action === "add" ? "Added" : "Updated"}: ${p.target}`);
  }
  // The key, saved for Vera: asked when there's none of Vera's own, or with --key to change it.
  // Only in a terminal, where it can be typed without showing; never with --yes.
  const change = args.includes("--key");
  const found = had && (had.from === "ANTHROPIC_API_KEY" || had.from === ".env") ? had : null;
  if ((change || !had || found) && !yes() && process.stdin.isTTY) {
    const kept = `It's kept in ${shown()}, which only you can read, and Claude Code never reads it.`;
    // A key Vera already found is saved as it is: nothing to copy, nothing to paste.
    if (found && !change) {
      const where = found.from === ".env" ? "in the .env file here" : "in your shell";
      if (await confirm(`\nSave the Anthropic key Vera found ${where}, so Vera has its own copy? ${kept} [y/N] `)) {
        saveKey(found.key, keyFile());
        console.log(`Saved Vera's key in ${shown()}.${found.from === "ANTHROPIC_API_KEY" ? " If ANTHROPIC_API_KEY is in your shell profile only for Vera, you can take it out." : ""}`);
      } else console.log(`Nothing saved. To save a different key: npx vera-agents setup --key`);
      console.log(`\n${NEXT}`);
      return 0;
    }
    const q = change && had?.from === "saved" ? "Replace Vera's saved Anthropic key?" : "Save an Anthropic key for Vera on this computer?";
    if (await confirm(`\n${q} ${kept} [y/N] `)) {
      console.log("A key saved on GitHub, as a repo's secret, can't be read back, so Vera needs its own copy here. The\nconsole shows a key only once: if you don't have yours, make a new one at https://console.anthropic.com (API keys).");
      const key = await askHidden("Paste the key (it won't be shown): ");
      if (!key) console.log("No key, so nothing saved.");
      else if (!(await keyLooksRight(key))) console.log("Nothing saved.");
      else {
        saveKey(key, keyFile());
        console.log(`Saved Vera's key in ${shown()}.${had?.from === "ANTHROPIC_API_KEY" ? " Vera uses it from now on; if ANTHROPIC_API_KEY is in your shell profile only for Vera, you can take it out." : had?.from === ".env" ? " Vera uses it from now on, in every repo." : ""}`);
        if (process.env.VERA_ANTHROPIC_API_KEY?.trim()) console.log("VERA_ANTHROPIC_API_KEY is set in this shell, and Vera uses that first.");
      }
    }
  } else if (change && !process.stdin.isTTY) {
    console.log("\nTo save a key, run npx vera-agents setup --key in a terminal: it asks for the key without showing it.");
  }
  console.log(`\n${NEXT}`);
  return 0;
}
