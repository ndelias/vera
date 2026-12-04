// Copy for the product pages (/ and /why). A draft in Nahuel's voice, for him to edit.
// The site sells Vera as a tool to install (Nahuel's call, 2 Dec 2026); the research
// behind it is on /research, linked from the footer.

export const INSTALL = "npx vera-agents setup";
export const SETUP_URL = "https://github.com/ndelias/vera/blob/main/SETUP.md";
export const APP_URL = "https://github.com/apps/vera-agents";
export const MARKETPLACE_URL = "https://github.com/marketplace/actions/vera-review";
export const RELEASES_URL = "https://github.com/ndelias/vera/releases";

export const AGENTS: { name: string; job: string; body: string; icon: string }[] = [
  {
    name: "Verify",
    icon: "brief",
    job: "The spots that need a person",
    body: "Out of a 600-line change, you get the 3 to 5 places worth your time, each as a thread on the exact lines, for whoever owns that code. No wall of nitpicks. Just where a bug, a risky assumption, or a product decision is most likely hiding.",
  },
  {
    name: "Walkthrough",
    icon: "map",
    job: "Every change, in reading order",
    body: "The whole diff, grouped into steps in the order that makes sense to read, each explained in a sentence or two. Every step is marked Verify, Skim, or Cleared, and cleared parts like lockfiles or renames say why they're safe to skip. You know what changed before you open a file.",
  },
  {
    name: "Answers",
    icon: "examine",
    job: "Ask in the thread",
    body: "Not sure what a spot does? Ask in its thread and Vera answers in seconds, from the whole change, not just that file. If only the author knows, Vera tags them there.",
  },
  {
    name: "Sign-off",
    icon: "signoff",
    job: "Everyone at once",
    body: "Your .vera.yml or CODEOWNERS decides who's asked, not a model. Engineers reply ok on their spots, designers on their design threads, and a check shows who's left. It works the same from Slack.",
  },
];

/** Why it's safe to try: the promises that hold whichever way you run it. */
export const SAFE: { title: string; body: string }[] = [
  { title: "Your own key", body: "It runs on your Anthropic key, a few cents to about 50 cents a review. No account, no plan, nothing to cancel." },
  { title: "No server holds your code", body: "The pull request goes from GitHub to Anthropic's API under your key, and nowhere else. Vera has no database of anyone's code." },
  { title: "Never runs your code", body: "It reads the change. The Vera Agents app can post comments and checks, and can't read or change your code." },
  { title: "Never blocks a merge", body: "The sign-off check stays grey until everyone asked has signed off. It never turns red. People approve; Vera shows them where to look." },
];

/** The last three releases, one line each (RELEASING.md: update with each release). */
export const WHATS_NEW: { version: string; title: string; body: string; date: string }[] = [
  { version: "v0.15.2", title: "A key just for Vera", body: "Setup saves your Anthropic key for Vera alone, so Claude Code's billing never changes. If it already finds your key, one yes saves it. And run logs stay out of your repo.", date: "Dec 2026" },
  { version: "v0.15", title: "One command for a team, too", body: "Inside the repo, npx vera-agents setup --team saves your key as the repo's secret, opens a pull request with the workflow, and links to the Vera Agents app.", date: "Dec 2026" },
  { version: "v0.14", title: "Screenshots your tests already take", body: "When a pull request updates your visual tests' screenshots, Vera shows them before and after, grouped by page. Also: Vera is on the GitHub Marketplace.", date: "Dec 2026" },
];

/** /why: Vera next to the other ways teams review, as kinds of tools, no names. "Usually" where it varies. */
export const COMPARE: { what: string; vera: string; bots: string; hand: string }[] = [
  { what: "Where a person is needed", vera: "The 3 to 5 spots most likely to hide a bug or a product decision, on their lines, for whoever owns that code", bots: "Comments on everything they find, so the important ones sit among the rest", hand: "Whatever the reviewer happens to read closely" },
  { what: "The rest of the change", vera: "A walkthrough in reading order, each step marked Verify, Skim, or Cleared, with why", bots: "Usually a summary at the top", hand: "Read it all, or skim and hope" },
  { what: "Design", vera: "A thread per design change, with before-and-after screenshots, where the designer signs off", bots: "Rarely more than code comments", hand: "Pull the branch, or wait for a demo" },
  { what: "Questions", vera: "Ask in the thread: Vera answers from the whole change, or tags the author", bots: "Varies", hand: "Ask the author, then wait" },
  { what: "Who signs off", vera: "Engineering, design, and docs, each from your .vera.yml or CODEOWNERS, tracked in one check", bots: "Not their job", hand: "Chasing people in chat" },
  { what: "Your code", vera: "Goes to Anthropic's API under your key, and nowhere else", bots: "Usually sent to the vendor's servers", hand: "Stays with you" },
  { what: "Cost", vera: "Free and open source; a few cents a review on your key", bots: "Usually per seat, per month", hand: "Reviewers' time" },
];

export const FOR_WHO: { who: string; body: string; cta: string }[] = [
  { who: "You, with Claude Code", body: "Run one command and ask Claude to review the pull request for your branch, or any link. You get the spots and the walkthrough in your terminal before you open a file. Nothing is posted.", cta: "npx vera-agents setup" },
  { who: "Teams where more than engineers sign off", body: "Designers, PMs, and docs people get only their part, on GitHub or in Slack, and the sign-off check shows who's left. Changes stop waiting on whoever forgot to look.", cta: "The 5-minute team setup" },
];

export const FAQ: { q: string; a: string }[] = [
  { q: "Does it replace an AI review bot?", a: "It can run alongside one. A bot comments on what it finds; Vera organizes the review for the people doing it: where to look, what to skim, and who still has to sign off." },
  { q: "What if it misses something?", a: "Comment verify: and why on any line, and Vera looks into it and makes it a spot for that file's owner. A spot that doesn't need you: reply skip: and why." },
  { q: "Which model does it use?", a: "Claude Sonnet 5.5 by default, on your key. You can pick another Claude model." },
  { q: "Private repos?", a: "Yes. On your machine it uses your GitHub login from gh; the Action uses the workflow's own token." },
  { q: "GitLab or Bitbucket?", a: "Not yet: GitHub only." },
];
