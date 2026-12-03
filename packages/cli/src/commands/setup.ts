// `npx vera-agents setup`: adds the Vera skill to Claude Code (../setup.ts) and saves the
// person's Anthropic key for Vera (../key.ts). Moved out of main.ts unchanged (3 Dec 2026).

import { readFileSync } from "node:fs";
import { askHidden, ghInstalled, ghToken, version } from "../solo.ts";
import { claudeDir, describe as setupLines, install, NEXT, plan as setupPlan, skillSource } from "../setup.ts";
import { findKey, keyFile, saveKey, shown } from "../key.ts";
import { createInterface } from "node:readline/promises";
import { args } from "../cli.ts";

export async function runSetup(): Promise<void> {
  // Adds the Vera skill to Claude Code (setup.ts), after saying what and where, and asking.
  const source = skillSource();
  if (!source) {
    console.error("vera: this copy of Vera has no skills/vera-review/SKILL.md to install.");
    process.exit(1);
  }
  const skill = readFileSync(source, "utf8");
  const p = setupPlan(claudeDir(), skill);
  const gh = !ghInstalled() ? "missing" : ghToken() ? "in" : "out";
  const had = findKey();
  console.log(setupLines(p, version(), had?.from ?? null, gh, shown()).join("\n"));
  const yes = args.includes("--yes") || args.includes("-y");
  const ask = async (q: string) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const a = await rl.question(q);
    rl.close();
    return /^y(es)?$/i.test(a.trim());
  };
  if (p.action !== "current") {
    if (!yes && !process.stdin.isTTY) {
      console.log("\nNothing written. Run it again with --yes to add it.");
      process.exit(0);
    }
    if (!yes && !(await ask(`\n${p.action === "add" ? "Add" : "Update"} it? [y/N] `))) {
      console.log("Nothing written.");
      process.exit(0);
    }
    install(p, skill);
    console.log(`\n${p.action === "add" ? "Added" : "Updated"}: ${p.target}`);
  }
  // The key, saved for Vera: asked when there's none of Vera's own, or with --key to change it.
  // Only in a terminal, where it can be typed without showing; never with --yes.
  const change = args.includes("--key");
  if ((change || !had || had.from === "ANTHROPIC_API_KEY") && !yes && process.stdin.isTTY) {
    const q = change && had?.from === "saved" ? "Replace Vera's saved Anthropic key?" : "Save an Anthropic key for Vera?";
    if (await ask(`\n${q} It's kept in ${shown()}, which only you can read, and Claude Code never reads it. [y/N] `)) {
      const key = await askHidden("Paste the key (it won't be shown): ");
      if (!key) console.log("No key, so nothing saved.");
      else if (!/^sk-ant-/.test(key) && !(await ask("That doesn't look like an Anthropic key (they start with sk-ant-). Save it anyway? [y/N] "))) console.log("Nothing saved.");
      else {
        saveKey(key, keyFile());
        console.log(`Saved Vera's key in ${shown()}.${had?.from === "ANTHROPIC_API_KEY" ? " Vera uses it from now on; if ANTHROPIC_API_KEY is in your shell profile only for Vera, you can take it out." : ""}`);
        if (process.env.VERA_ANTHROPIC_API_KEY?.trim()) console.log("VERA_ANTHROPIC_API_KEY is set in this shell, and Vera uses that first.");
      }
    }
  } else if (change && !process.stdin.isTTY) {
    console.log("\nTo save a key, run npx vera-agents setup --key in a terminal: it asks for the key without showing it.");
  }
  console.log(`\n${NEXT}`);
  process.exit(0);
}
