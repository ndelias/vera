#!/usr/bin/env node
// vera review <pull request URL> [--config .vera.yml] [--markdown | --comment | --json] [--no-verify] [--model claude-sonnet-5-5] [--out .vera/runs]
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
// Each command lives in commands/; this file reads the command line and hands over.

import { ACTION_HELP, currentPull, HELP, version } from "./solo.ts";
import { args } from "./cli.ts";
import { runReview } from "./commands/review.ts";
import { runScreens } from "./commands/screens.ts";
import { runSetup } from "./commands/setup.ts";
import { runSignOff } from "./commands/sign-off.ts";
import { runTeamSetup } from "./commands/team-setup.ts";

const USAGE = `Usage: vera review <GitHub pull request URL> [--config .vera.yml] [--markdown | --comment | --json] [--no-verify] [--model claude-sonnet-5-5] [--out .vera/runs]
       vera sign-off <GitHub pull request URL> [--comment-id <id>] [--model claude-sonnet-5-5]
       vera screens <GitHub pull request URL> | --sha <commit> [--preview <url>] [--environment <name>]`;

const command = args[0] ?? "";
if (!command || ["--help", "-h", "help"].includes(command)) {
  console.log(`${HELP}\n\n${ACTION_HELP}`);
  process.exit(0);
}
if (["--version", "-v", "version"].includes(command)) {
  console.log(version());
  process.exit(0);
}
if (command === "setup" && args.includes("--team")) await runTeamSetup();
if (command === "setup") await runSetup();
if (command === "review" && (!args[1] || args[1].startsWith("--"))) {
  // No link: the pull request for the branch this is run on, through gh.
  const found = currentPull();
  if ("error" in found) {
    console.error(`vera: ${found.error}`);
    process.exit(2);
  }
  console.error(`The pull request for this branch: ${found.url}`);
  args.splice(1, 0, found.url);
}
if (!["review", "sign-off", "screens"].includes(command)) {
  console.error(`vera: there's no "${command}" command.\n\n${HELP}`);
  process.exit(2);
}
if (!args[1]) {
  console.error(USAGE);
  process.exit(2);
}

if (args[0] === "screens") await runScreens();
if (args[0] === "sign-off") await runSignOff();
await runReview();
