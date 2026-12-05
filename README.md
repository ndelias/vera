<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/panel/public/brand/vera-lockup-on-dark.png">
  <img src="apps/panel/public/brand/vera-lockup.png" alt="Vera" height="56">
</picture>

### Brings reviewers the parts of a pull request that matter, so AI-written code ships faster.

[![Release](https://img.shields.io/github/v/release/ndelias/vera?include_prereleases&style=flat-square&label=release)](https://github.com/ndelias/vera/releases)
[![npm](https://img.shields.io/npm/v/vera-agents?style=flat-square&label=npm)](https://www.npmjs.com/package/vera-agents)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-0b0b0b?style=flat-square)](LICENSE)
[![GitHub Action](https://img.shields.io/badge/GitHub%20Action-ready-2088FF?style=flat-square&logo=githubactions&logoColor=white)](SETUP.md)
[![Claude Code skill](https://img.shields.io/badge/Claude%20Code-skill-c9f23c?style=flat-square)](skills/vera-review/SKILL.md)

**[Website](https://vera-agent.vercel.app) · [Showcase](https://vera-agent.vercel.app/showcase) · [Demo](https://vera-agent.vercel.app/demo) · [5-minute team setup](SETUP.md)**

<code>npx vera-agents setup</code>

<br />

https://github.com/user-attachments/assets/88737312-f4b5-42db-9108-7524763b4657

<sub>Vera on real pull requests, on GitHub and in Slack: what the change does, who signs off, the spots that need a person, each a thread on its lines, and a design change before and after. 0:46, no sound.</sub>

</div>

---

AI doubled the code in every change, and review didn't get faster. Vera reads each pull request and organizes it around what needs a person, so reviewers spend their time where it counts:

- **The spots that need a person.** The 3 to 5 places most likely to hide a bug or a product decision, each a thread on its exact lines, for whoever owns that code.
- **A walkthrough of everything else.** Every change in reading order, a sentence or two each, marked Verify, Skim, or Cleared, with the reason anything is safe to skip.
- **Sign-off where the work is.** Reply **ok** in a thread, ask a question (Vera answers from the whole change), or suggest a change. Design calls get their own threads with before-and-after screenshots, for the designer, and the screenshots your own tests keep show up too.

## Quick start

### Just you: one command

```bash
npx vera-agents setup
```

It adds Vera to Claude Code, after showing what it adds and where, and saves your own [Anthropic key](https://console.anthropic.com) for Vera, where only you can read it. Then try asking:

```text
review the pull request for my branch
```

Or skip Claude Code and review straight from the terminal:

```bash
npx vera-agents review https://github.com/owner/repo/pull/123
npx vera-agents review          # the pull request for your current branch
```

Nothing is posted anywhere: the review is yours to read. It runs on your own key, a few cents a review. Setup saves the key just for Vera rather than in your shell profile, because Claude Code reads `ANTHROPIC_API_KEY` too and may use it instead of your Claude subscription. To change it: `npx vera-agents setup --key`.

### Your team: the GitHub Action

Vera reviews every pull request on the repo and keeps one comment up to date on each: the spots as threads on their lines, the walkthrough, design threads with screenshots from your preview, and a **Vera: sign-off** check showing who has signed off. Install the [Vera Agents app](https://github.com/apps/vera-agents) and it all comes from Vera, with its name and logo. Slack is optional.

Inside the repo, one command sets it up: it saves your key as a secret, opens a pull request with the workflow, and links to the app.

```bash
npx vera-agents setup --team
```

Or [set it up by hand in 5 minutes](SETUP.md).

## See it on real pull requests

| | Pull request | What Vera flagged first |
|---|---|---|
| **next.js** | [#102597](https://github.com/vercel/next.js/pull/102597) Let coding agents run `next upgrade --ci` | A coding agent now opens a setup pull request with no confirmation |
| **react** | [#38278](https://github.com/react/react/pull/38278) Don't outline `'use no memo'` functions | The early `continue` skips everything after it in the loop for opted-out functions |
| **vscode** | [#351341](https://github.com/microsoft/vscode/pull/351341) Expand plugin root paths for a remote's OS | Converting paths between operating systems by string, which may break on Windows drive letters |
| **deno** | [#37128](https://github.com/denoland/deno/pull/37128) Match coverage filters against decoded paths | A filter now matches either the raw or the decoded path, so exclude can hit paths it shouldn't |

Each took about 7 seconds and a few cents. **[See them in full](https://vera-agent.vercel.app/showcase)**, exactly as Vera wrote them.

Ran Vera on a public pull request worth showing? Share the link and what Vera caught in [Show and tell](https://github.com/ndelias/vera/discussions/categories/show-and-tell), and it may join the showcase.

## How it works

Vera's agents each answer one question about the change: what it touches, where a person should look, which parts are safe to skim, and whether it makes a design call. Plain code, not a model, then decides who signs off, from your `.vera.yml` or `CODEOWNERS`. Vera reads the pull request through GitHub's API and never runs its code, approves it, or blocks it: the people do that.

## FAQ

<details>
<summary><strong>What does it cost?</strong></summary>

Vera is free and open source. It runs on your own Anthropic key: a review costs a few cents to about 50 cents, depending on the pull request's size. Answering spots and signing off cost little or nothing, and a design call adds about half a cent.

</details>

<details>
<summary><strong>Where does my code go?</strong></summary>

The pull request's title, file list, and diff go to Anthropic's API under your key, and nowhere else. Screenshots of design calls are taken on GitHub's machine running your workflow and saved in your repo. The review runs in your own workflow: the Vera Agents app only posts it, and can't read your code.

</details>

<details>
<summary><strong>Does it work on private repos?</strong></summary>

Yes. On your own machine, Vera uses your GitHub login from `gh` (or `GITHUB_TOKEN`). The Action uses the workflow's own token.

</details>

<details>
<summary><strong>Will it approve or block a merge?</strong></summary>

Never. The sign-off check stays grey until everyone asked has signed off, and it never turns red. People approve; Vera shows them where to look.

</details>

<details>
<summary><strong>How is it different from an AI review bot?</strong></summary>

A review bot comments on everything it finds. Vera organizes the review for the people doing it: the few places that need a person go to whoever owns that code, the rest is a walkthrough with the reason each part is safe to skim, and sign-off is tracked across engineering, design, and docs. It runs fine alongside a review bot.

</details>

<details>
<summary><strong>Which model does it use?</strong></summary>

Claude Sonnet 5.5 by default. Pass `--model` (or the Action's `model` input) to use another Claude model.

</details>

<details>
<summary><strong>GitLab or Bitbucket?</strong></summary>

Not yet: GitHub only.

</details>

## Built from research

The research chose the problem, not the other way round. I started with a different idea, which the data ranked last, then studied 78,276 public posts and 105,397 merge requests: AI doubled the code in each change while review didn't speed up. **[The case and the evidence](https://vera-agent.vercel.app/research)**.

## Docs

- [Team setup in 5 minutes](SETUP.md): the Action, `.vera.yml`, design threads and screenshots, and Slack.
- [The Action in full](docs/action.md): every option, signing off, posting under your own app's name, and upgrading.
- [Developing Vera](docs/development.md): running it from source, the research pipeline, the website, and the project's layout.
- [Releasing](RELEASING.md): how the Action, the npm package, and the skill ship together.

## Feedback and contributing

Questions, ideas, or how you use Vera: [Discussions](https://github.com/ndelias/vera/discussions). Found a bug? [Open an issue](https://github.com/ndelias/vera/issues). Pull requests are welcome too: [Developing Vera](docs/development.md) has the setup and the checks. Or write to me: njdelias@gmail.com.

## License

Free and open source under the [Apache License 2.0](LICENSE): use it, change it, and share it, at work too. You pay Anthropic for the model calls and nothing to anyone else.

The research data isn't part of that license. The published snapshot (`apps/panel/data/site.sqlite.gz`) holds counts and short, linked excerpts from public posts, which stay under their sources' terms (Stack Exchange content is CC BY-SA 4.0).
