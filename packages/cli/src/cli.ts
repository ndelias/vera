// What every command shares: the command line, secrets that may not be set, and how a warning
// shows in GitHub Actions. Moved out of main.ts unchanged (3 Dec 2026).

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

/** The GitHub App that posts sign-offs from Slack (the `slack-app` input). Not a secret. */
export const SLACK_APP = process.env.SLACK_APP?.trim() || undefined;

export const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
