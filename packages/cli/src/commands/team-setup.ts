// `npx vera-agents setup --team`: Vera on a team's repo in one command (../team.ts). Moved out
// of main.ts unchanged (3 Dec 2026).

import { askHidden, ghInstalled, ghToken, version } from "../solo.ts";
import { APP_INSTALL, gh as runGh, PR_BODY, pushFiles, readState, setSecret, starterVeraYml, teamPlan, updateWorkflow, WORKFLOW_PATH, workflowFor, fileOn } from "../team.ts";
import { findKey, type KeySource } from "../key.ts";
import { createInterface } from "node:readline/promises";
import { args, flag } from "../cli.ts";

export async function runTeamSetup(): Promise<void> {
  // Vera on a team's repo in one command (team.ts): says what it will do, asks, then saves the key
  // as a secret, opens a pull request with the workflow, and points to the Vera Agents install.
  const yes = args.includes("--yes") || args.includes("-y");
  const ask = async (q: string) => {
    if (yes) return true;
    if (!process.stdin.isTTY) return false;
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const a = await rl.question(q);
    rl.close();
    return /^y(es)?$/i.test(a.trim());
  };
  try {
    if (!ghInstalled() || !ghToken()) {
      console.error("vera: setup --team uses gh, logged in to GitHub: install it (https://cli.github.com), run gh auth login, then try again. Or follow the 5-minute guide: https://github.com/ndelias/vera/blob/main/SETUP.md");
      process.exit(2);
    }
    const repoArg = flag("--repo", "") || undefined;
    const s = readState(repoArg, version());
    console.log(teamPlan(s).join("\n"));
    if (!yes && !process.stdin.isTTY) {
      console.log("\nNothing changed. Run it again in a terminal to answer the questions, or with --yes.");
      process.exit(0);
    }
    if (!(await ask("\nGo ahead? [y/N] "))) {
      console.log("Nothing changed.");
      process.exit(0);
    }
    // The key first, so the pull request's own review can run.
    if (!s.keySet) {
      if (!s.admin) {
        console.log(`\nOnly a repo admin can see or add the key. If the repo doesn't have it yet, send them this, to run with their own key:\n  gh secret set ANTHROPIC_API_KEY --repo ${s.repo}`);
      } else {
        let key = "";
        const mine = findKey();
        const from: Record<KeySource, string> = { VERA_ANTHROPIC_API_KEY: "your VERA_ANTHROPIC_API_KEY", saved: "your saved Vera key", ANTHROPIC_API_KEY: "the ANTHROPIC_API_KEY from your shell" };
        if (mine && !yes && (await ask(`\nUse ${from[mine.from]} for this repo? A team often wants its own key, with its own spending limit. [y/N] `))) key = mine.key;
        if (!key && !yes) key = await askHidden("Paste the Anthropic key for this repo (it won't be shown): ");
        if (!key) {
          console.log(`\nNo key, so nothing changed. Add one yourself, then run this again:\n  gh secret set ANTHROPIC_API_KEY --repo ${s.repo}`);
          process.exit(yes ? 2 : 0);
        }
        if (!/^sk-ant-/.test(key) && !(await ask("That doesn't look like an Anthropic key (they start with sk-ant-). Save it anyway? [y/N] "))) {
          console.log("Nothing changed.");
          process.exit(0);
        }
        setSecret(s.repo, "ANTHROPIC_API_KEY", key);
        console.log("Saved ANTHROPIC_API_KEY as a secret on the repo.");
      }
    }
    // Vercel's bypass key, when previews are locked and it isn't saved yet: optional.
    let bypass = s.bypassSet;
    if (s.vercel && !s.bypassSet && s.admin && !yes) {
      console.log("\nVercel locks previews to your team, so screenshots need its bypass key: in Vercel, your project → Settings → Deployment Protection → Protection Bypass for Automation.");
      const key = await askHidden("Paste it to save it as a secret, or press Enter to skip: ");
      if (key) {
        setSecret(s.repo, "VERCEL_AUTOMATION_BYPASS_SECRET", key);
        bypass = true;
        console.log("Saved VERCEL_AUTOMATION_BYPASS_SECRET.");
      }
    }
    const current = fileOn(s.repo, WORKFLOW_PATH, s.defaultBranch);
    // A workflow from before screenshots: the current one instead, if they say so (their edits to it are replaced).
    const replace = s.old && !yes && (await ask("\nReplace your Vera workflow with the current one, so design calls get screenshots after each deploy? Changes you made to it would be replaced. [y/N] "));
    if (s.old && !replace) console.log(`Keeping your workflow's other lines. For screenshots, compare it with SETUP.md later: https://github.com/ndelias/vera/blob/main/SETUP.md`);
    const workflow = (!replace && current && updateWorkflow(current.text, s.pin, bypass)) || workflowFor(s.pin, bypass);
    if (replace) s.noToken = false; // the current workflow has id-token: write
    const files = [
      ...(s.workflow === "current" && !bypass ? [] : [{ path: WORKFLOW_PATH, text: workflow }]),
      ...(s.starter ? [{ path: ".vera.yml", text: starterVeraYml(s.login) }] : []),
    ];
    if (files.length) {
      const branch = pushFiles(s, files);
      const url = runGh(["pr", "create", "--repo", s.repo, "--base", s.defaultBranch, "--head", branch, "--title", s.workflow === "update" ? "Vera: update to the current release" : "Add Vera", "--body", PR_BODY(s)]);
      console.log(`\nOpened ${url}\nVera reviews it in about a minute. Merge it when you're ready.`);
    } else console.log("\nThe workflow is already current: nothing to open.");
    console.log(`\nLast, one click: install Vera Agents on ${s.repo}, so comments come from Vera:\n  ${APP_INSTALL}`);
    if (s.noToken) console.log("  It only takes effect once the job's permissions include id-token: write (see SETUP.md, step 2).");
    process.exit(0);
  } catch (e) {
    console.error(`vera: ${(e as Error).message}`);
    process.exit(1);
  }
}
