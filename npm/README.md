# vera-agents

Vera brings reviewers the parts of a pull request that matter, so AI-written code ships faster.

```bash
npx vera-agents setup
```

That adds Vera to Claude Code and saves your Anthropic key for Vera: then ask it to *review the pull request for my branch*. It shows what it will add, and where, and asks first.

Or review straight from the terminal:

```bash
npx -y vera-agents review https://github.com/owner/repo/pull/123
npx -y vera-agents review        # the pull request for your current branch (uses gh)
```

You get what the change does, the 3 to 5 spots that need a person (each linked to its lines), and a walkthrough of every change, marked Verify, Skim or Cleared. Nothing is posted: it reads the pull request and prints the review.

It runs on your own Anthropic key, which `npx vera-agents setup` saves for Vera where only you can read it (`setup --key` changes it; or set `VERA_ANTHROPIC_API_KEY`). It isn't kept in `ANTHROPIC_API_KEY`, because Claude Code reads that name too and may use it instead of your Claude subscription. A review costs a few cents to about 50 cents, depending on size. The pull request's title, file list and diff go to Anthropic's API under your key, and nothing goes anywhere else. When gh is logged in, Vera uses that login for GitHub, so private repos work; otherwise set `GITHUB_TOKEN`.

**For your team:** Vera also runs as a GitHub Action, posting each spot as a thread on its lines, design threads with screenshots, and a sign-off check. Inside the repo, `npx vera-agents setup --team` sets it up: it saves your key as the repo's secret, opens a pull request with the workflow, and links to the Vera Agents app. Or by hand: https://github.com/ndelias/vera/blob/main/SETUP.md
