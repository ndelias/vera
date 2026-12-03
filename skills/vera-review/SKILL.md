---
name: vera-review
description: Review a GitHub pull request with Vera before you read it. Vera organizes the change around what needs a person - what it does, the 3 to 5 spots most likely to hide a bug or a product decision (each linked to its lines), and a walkthrough of every change marked Verify, Skim or Cleared. Use when someone shares a pull request link, asks "review this PR", "what does this PR do", "where should I look in this PR", "help me review", or asks about the pull request for the current branch.
---

# Vera: review a pull request

Vera reads a pull request and organizes it so a reviewer finds what matters fast. It never approves, blocks or changes the code: the reviewer decides.

## 1. Find the pull request

- If they gave a link (`https://github.com/<owner>/<repo>/pull/<n>`), use it.
- If they mean "this PR" or "my PR", leave the link out: run from the repo's folder, Vera finds the current branch's pull request with gh.
- If neither works, ask for the link.

## 2. Run Vera

The first time in a conversation, say what will happen and wait for a yes: it installs the `vera-agents` package from npm, runs on their Anthropic key (a few cents a review), and sends the pull request's title, file list and diff to Anthropic's API. Nothing is posted anywhere.

```bash
npx -y vera-agents@0.15 review <pull request URL>
npx -y vera-agents@0.15 review          # the current branch's pull request
```

The version is pinned to the release this skill was written for (`@0.15` takes its latest fixes, never a new major change). To update, run `npx vera-agents@latest setup`.

It runs on the person's own Anthropic key (a review costs a few cents to about 50 cents, depending on size). Vera finds the key itself: the one `npx vera-agents setup` saved for it, `VERA_ANTHROPIC_API_KEY`, or `ANTHROPIC_API_KEY`. When gh is logged in, Vera uses that login for GitHub, so private repos work; otherwise it reads `GITHUB_TOKEN` when it's set.

If Vera says it has no key, tell them to run `npx vera-agents setup --key` in their own terminal (it asks for the key without showing it), and stop: don't look for a key anywhere, and never ask them to paste one into the chat. Don't suggest putting `ANTHROPIC_API_KEY` in their shell profile: Claude Code reads that name too, and may use it instead of their Claude subscription.

It takes under a minute.

## 3. Show what Vera found

Lead with the parts, in this order, keeping Vera's words:

1. **What this change does**, in a sentence or two.
2. **The spots to verify**, numbered, each with its risk, file and lines as a link, and why it needs a person. These are what they should read closely.
3. **The walkthrough**: the steps in order, each marked Verify, Skim or Cleared, with its one-line explanation. Mention what was cleared and why, so they know what they can skip.

End with the cost line Vera prints. Don't add your own verdict on whether the change is good.

## 4. Help them through it

Offer to go deeper, one spot at a time:

- **Open a spot**: show its lines with `gh pr diff <URL>` (the part of that file's diff that covers the spot's lines), then explain what they do.
- **A question about a spot**: answer from the diff and the files the pull request changes, pointing at lines. Say so when something isn't in the diff.
- **A step they're unsure about**: walk through that step's files.

If their team runs Vera's GitHub Action, the same spots are threads on the pull request: they can reply **ok** there when they've checked one, **skip:** and why if it doesn't need them, or comment **verify:** on a line Vera missed. Setup for a team: https://github.com/ndelias/vera/blob/main/SETUP.md
