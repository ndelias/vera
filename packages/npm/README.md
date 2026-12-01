# vera-agents

Vera brings reviewers the parts of a pull request that matter, so AI-written code ships faster.

```bash
npx -y vera-agents review https://github.com/owner/repo/pull/123
```

You get what the change does, the 3 to 5 spots that need a person (each linked to its lines), and a walkthrough of every change, marked Verify, Skim or Cleared. Nothing is posted: it reads the pull request and prints the review.

It runs on your own Anthropic key: set `ANTHROPIC_API_KEY` in your environment. A review costs a few cents to about 50 cents, depending on size. The pull request's title, file list and diff go to Anthropic's API under your key, and nothing goes anywhere else. For private repos, or past GitHub's 60 requests an hour, set `GITHUB_TOKEN` too (`GITHUB_TOKEN=$(gh auth token)`).

**In Claude Code:** copy `skills/vera-review` from this package (or from [the repo](https://github.com/ndelias/vera/tree/main/skills/vera-review)) into `~/.claude/skills/`, then ask "review this pull request: <link>".

**For your team:** Vera also runs as a GitHub Action, posting each spot as a thread on its lines and a sign-off check. Set it up in 5 minutes: https://github.com/ndelias/vera/blob/main/SETUP.md
