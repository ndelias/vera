#!/usr/bin/env node
// vera review <pull request URL> [--config .vera.yml] [--markdown | --comment | --json] [--no-verify] [--model claude-sonnet-5-5] [--out ~/.config/vera/runs]
//   --markdown prints the review as a GitHub comment; --comment posts it (or updates Vera's earlier
//   one) and the "Vera: sign-off" check.
// vera sign-off <pull request URL> [--comment-id <id>] [--model claude-sonnet-5-5]
//   Updates the sign-off check from the PR's approvals and `/vera sign-off` comments. Its only
//   model calls grade answers to the understanding check, once each (needs ANTHROPIC_API_KEY).
// vera screens <pull request URL> | --sha <commit> [--preview <url>] [--environment <name>] [--comment-id <id>]
//   Screenshots for a design call, once the pull request's preview is ready (screens.ts). The
//   Action runs it when a host like Vercel reports a finished preview, or someone comments
//   `/vera phone`. Needs playwright-core (VERA_PLAYWRIGHT) and `contents: write`.
//
// review needs ANTHROPIC_API_KEY (your own key; a review costs a few cents to about 50, depending on size).
// GITHUB_TOKEN is optional for reading and raises GitHub's limit from 60 requests an hour;
// posting the comment and the check needs one that can write to the repo.
//
// Each command lives in commands/ and returns its exit code; this file reads the command line,
// hands over, and says plainly what a command didn't expect.

import { ACTION_HELP, explain as plainly, HELP, version } from "./solo.ts";
import { currentPull } from "./terminal.ts";
import { args } from "./cli.ts";
import { runReview } from "./commands/review.ts";
import { runScreens } from "./commands/screens.ts";
import { runSetup } from "./commands/setup.ts";
import { runSignOff } from "./commands/sign-off.ts";
import { runTeamSetup } from "./commands/team-setup.ts";

const USAGE = `Usage: vera review <GitHub pull request URL> [--config .vera.yml] [--markdown | --comment | --json] [--no-verify] [--model claude-sonnet-5-5] [--out ~/.config/vera/runs]
       vera sign-off <GitHub pull request URL> [--comment-id <id>] [--model claude-sonnet-5-5]
       vera screens <GitHub pull request URL> | --sha <commit> [--preview <url>] [--environment <name>]`;

/** The commands that take a pull request. */
const ON_A_PULL = new Map<string, () => Promise<number>>([
  ["review", runReview],
  ["sign-off", runSignOff],
  ["screens", runScreens],
]);

async function main(): Promise<number> {
  const command = args[0] ?? "";
  if (!command || ["--help", "-h", "help"].includes(command)) {
    console.log(`${HELP}\n\n${ACTION_HELP}`);
    return 0;
  }
  if (["--version", "-v", "version"].includes(command)) {
    console.log(version());
    return 0;
  }
  if (command === "setup") return args.includes("--team") ? runTeamSetup() : runSetup();
  const run = ON_A_PULL.get(command);
  if (!run) {
    console.error(`vera: there's no "${command}" command.\n\n${HELP}`);
    return 2;
  }
  if (command === "review" && (!args[1] || args[1].startsWith("--"))) {
    // No link: the pull request for the branch this is run on, through gh.
    const found = currentPull();
    if ("error" in found) {
      console.error(`vera: ${found.error}`);
      return 2;
    }
    console.error(`The pull request for this branch: ${found.url}`);
    args.splice(1, 0, found.url);
  }
  if (!args[1]) {
    console.error(USAGE);
    return 2;
  }
  return run();
}

const code = await main().catch((e: unknown) => {
  console.error(`vera: ${plainly(e)}`);
  return 1;
});
// Exit once everything printed has gone out: into a pipe (an agent reading the review), the last
// lines can still be on their way when the command returns.
process.stdout.write("", () => process.exit(code));
