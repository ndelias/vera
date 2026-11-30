// Copy for the product page. Draft in Nahuel's voice, for him to edit.
// Agents, surfaces and milestones follow BUILD-PLAN.md.

export type Status = "done" | "next" | "planned";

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
    body: "Your .vera.yml or CODEOWNERS decides who's asked, not a model. Each reviewer approves, asks, or suggests a change on their spots, and a check shows who's left. It works the same from Slack.",
  },
];

export const SURFACES: { name: string; status: Status; label?: string; body: string }[] = [
  {
    name: "GitHub Action",
    status: "done",
    label: "Live",
    body: "Runs in your CI on your own Anthropic key, a few cents to about 50 cents a review depending on size. One comment and a thread on each spot per pull request, and a sign-off check. No server.",
  },
  {
    name: "Slack",
    status: "done",
    label: "Live, optional",
    body: "Each reviewer gets their spots as a message, kept current. The basic version takes about 10 minutes and needs no server. With a small server you deploy, reviewers can approve, ask, or suggest a change from Slack, and ask Vera about the change in chat.",
  },
  {
    name: "CLI",
    status: "done",
    label: "Live",
    body: "vera review <pull request URL> with your own key, on any GitHub pull request you can read. It prints the review without posting anything.",
  },
  {
    name: "Run viewer",
    status: "planned",
    body: "Real runs on public pull requests, replayed step by step, with no install. For now, the demo plays a scripted run.",
  },
];

export const MILESTONES: { id: string; title: string; status: Status; body: string }[] = [
  {
    id: "R",
    title: "Research",
    status: "done",
    body: "Six rounds of research on public data, each planned and committed before its data was pulled, picked the problem. This site shows all of it.",
  },
  {
    id: "M0",
    title: "Foundations",
    status: "done",
    body: "Workspace, CI, secrets handling and the trace format every run writes.",
  },
  {
    id: "M1",
    title: "Evals before agents",
    status: "done",
    body: "Datasets from GitLab's history and a rules-only baseline: the number the agents have to beat.",
  },
  {
    id: "M2",
    title: "The agents, from the CLI",
    status: "done",
    body: "The agents on any public pull request, each scored on the Evals page before it shipped. Two didn't pass and stay out: a judge of fix-ups, and questions for designers without screenshots.",
  },
  {
    id: "M4",
    title: "GitHub Action, and checks for engineers",
    status: "done",
    body: "Installable from a tagged release (v0.5.0): the comment, the sign-off check and questions for engineers, running on Vera's repo and my portfolio.",
  },
  {
    id: "M6",
    title: "Slack",
    status: "next",
    body: "Live on a demo workspace (v0.8.0): each person's part as a message, answers about the change from its diff, and signing off from Slack, posted on the pull request by the team's GitHub App. Still being tried on Vera's own pull requests.",
  },
  {
    id: "M4",
    title: "Questions for designers",
    status: "planned",
    body: "Screenshots of the change from preview deployments, so the Briefer and the Examiner can work for designers too.",
  },
  {
    id: "M3",
    title: "Run viewer",
    status: "planned",
    body: "Recorded runs on real pull requests, replayed here.",
  },
  {
    id: "M5",
    title: "Demo company",
    status: "planned",
    body: "Seeded roles and realistic AI-written changes, measured against the targets in the case.",
  },
];
