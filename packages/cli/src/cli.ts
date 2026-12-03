// What every command shares: the command line, secrets that may not be set, the model, and how a
// warning shows in GitHub Actions.

import { secret } from "@vera/core";

export const args = process.argv.slice(2);
export const flag = (name: string, fallback: string) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};

export function optional(name: string): string | undefined {
  try {
    return secret(name);
  } catch {
    return undefined;
  }
}

export const WARN = process.env.GITHUB_ACTIONS ? "::warning::" : "";

/** A warning: in GitHub Actions, one that shows on the run's page. With an error, its message follows. */
export const warn = (what: string, e?: unknown) => console.log(`${WARN}${what}${e === undefined ? "" : `: ${(e as Error).message}`}`);

/** The model Vera uses unless --model names another. */
export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const model = () => flag("--model", DEFAULT_MODEL);

/** The GitHub App that posts sign-offs from Slack (the `slack-app` input). Not a secret. */
export const SLACK_APP = process.env.SLACK_APP?.trim() || undefined;

export const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
