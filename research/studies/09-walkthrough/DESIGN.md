# Study 09: is the walkthrough right, and does it help?

Written 27 Nov 2026, before any walkthrough was generated for the sample.

## Why

The walkthrough (PR #53) explains every change in a pull request, in steps,
in reading order. The parts it builds on were measured in study 08: the
Briefer's spots hold 3 in 4 of what reviewers caught, and Triage wrongly
clears about 2 in 100. The walkthrough's own explanations weren't. A wrong
explanation is worse than none: a reviewer who trusts it skims past the
problem. So before Vera is offered to other teams, Nahuel rates them.

## Sample

15 pull requests from study 08's test set (never used to build or tune
anything): 5 each from Grafana, PostHog and Sentry, drawn at random (seed
`20261127-<repo>`), listed in `sample.json`. 5,746 changed lines. Each one
has the same diff the study used (the first version reviewers commented
on), the Briefer's places and Triage's skips from study 08's test runs, and
the spots that mattered.

## What Vera does

The Guide (`packages/agents/src/guide.ts`, as merged in #53) writes the
walkthrough for each pull request, on Sonnet 5.5 through the Batch API.
Each step's level comes from the study 08 runs, exactly as in the product:
Verify if it holds a Briefer place, Cleared if Triage cleared all of it (for
engineers), otherwise Skim.

## What Nahuel rates (cold: no rating or lean from Claude is shown)

For each step, with its code beside it:

1. **Accurate:** is everything the explanation says true of this code? (yes / no)
2. **Clear:** would a reviewer understand what this part does from it? (yes / no)

For each spot that mattered and falls in a Skim or Cleared step (outside
the Verify spots), shown as its lines highlighted in that step's code:

3. **Points there:** would this step's explanation have led you to look at
   these lines? (yes / no)

## Bar (Nahuel's call, 27 Nov 2026)

- **Accurate: at least 9 in 10 steps.**
- **Clear: at least 8 in 10 steps.**
- **Points there:** reported with no bar. There's nothing to compare it to
  yet, so this is the baseline.

## Budget

About $1 for the Guide on 15 pull requests (batch). Nahuel's time: about
45 minutes.

## Changes before any rating

**27 Nov 2026, after the walkthroughs were generated, before Nahuel rated
anything: "points there" counts spots outside the Briefer's places, not
outside Verify steps.** One Briefer place makes its whole step Verify, so
40 of the 64 steps are Verify and only 1 spot that mattered sits in a Skim
or Cleared step: too few to say anything. The question this measure is for
is the one study 08 left open: the spots that mattered outside the
Briefer's places (about 1 in 4), where the walkthrough's explanation is all
a reviewer has. So it now covers every spot that mattered that no Briefer
place covers (same file, within 3 lines, as study 08 scored Verify),
whatever its step's level. The step levels shown are unchanged, as the
product shows them. That 40 of 64 steps came out Verify is itself a
finding, reported with the results.

**27 Nov 2026, still before any rating: "points there" covers the whole
test set (Nahuel's call).** The 15 sampled PRs have only 3 spots that
mattered outside the Briefer's places (3 of 26; across all 105 test PRs
it's 53 of 215). So the Guide also writes walkthroughs for the other 90
test PRs, and their spots outside the Briefer's places are rated for
"points there" too, with the same question and the same view. Accuracy
and clarity stay on the 15 sampled PRs, with the bar unchanged.

## Round 2: Guide v2 on a fresh sample (written 27 Nov 2026, before any v2 walkthrough)

Round 1 missed both bars (accurate 81%, clear 79.7%; findings 13), rated by
Nahuel with AI assistance.

- **Guide v2** (`guide.ts`, tuned on round 1's 15 PRs only): never claim
  more than the code shows ("only", "every", "unless" only when proven), the
  exact verb for what happens, up to 70 words for steps that change logic,
  data, permissions, error handling or anything other code calls (with what
  changes for callers and what can fail), 35 for the rest, tests described
  by what they check, routine edits called what they are, and test fakes
  flagged when they share state.
- **Fresh sample:** 15 test PRs Nahuel has seen nothing of (not in round
  1's sample, and no spot of theirs was on the rating page), 5 per repo at
  random (seed `20261127b-<repo>`), in `sample-b.json`.
- **Rated by Nahuel alone, without AI help** (his call): accuracy and
  clarity only, same questions, same view.
- **Same bar:** accurate at least 9 in 10 steps, clear at least 8 in 10.

**27 Nov 2026, before round 2's ratings or any checker result: accuracy is
checked by a model; Nahuel rates clarity only.** Nahuel isn't trained to
read code, so rating whether an explanation is true of it isn't a judgment
he can make reliably (his words). So:

- **Clarity:** Nahuel, alone and without AI, rates round 2's 54 steps:
  "from this explanation, would you understand what this part of the change
  does?" Bar unchanged: at least 8 in 10.
- **Accuracy:** Claude Opus 5.5 (`packages/agents/src/evals/judge-walk.ts`)
  lists every claim in a step's explanation and checks each against that
  step's code: holds, doesn't hold (contradicted or wider than the code), or
  not shown. A step is accurate only if no claim fails. It checks every
  rated step of both rounds (v1: 64, v2: 54), so v1 and v2 face the same
  judge. Bar unchanged: at least 9 in 10, for v2. Reported as "checked by a
  model", not as a human rating. Its verdicts on round 1 are also compared
  with round 1's ratings, as a rough check on the checker.

## Round 3 and 4: fixing what read unclear (written 28 Nov 2026, before v4's results)

**Round 3 (v3, on round 2's PRs, so tuning data):** v3 added plain words
with jargon explained, a why sentence, tests described by what they check,
and a second pass for hunks the Guide leaves ungrouped. The accuracy
checker found 55 of 62 steps accurate (v2: 54 of 54); 5 of the 7 failures
were test steps summarising past what the tests show. Nahuel was shown
before-and-after text for his 7 unclear steps, and Claude gave its own read
before he answered, so any judgment he gives on those pairs isn't
independent and is reported that way.

**Round 4 (v4, a fresh 15):** v4 keeps v3's plain words, the why and the
second pass, and describes tests only by assertions shown in the diff,
never summing up the rest with "only", and quotes exact values and rules.
It runs on 15 test PRs not used before (not in rounds 1–2's samples, none
shown on round 1's page), 5 per repo at random (seed `20261128d-<repo>`),
in `sample-d.json`. Accuracy is checked by the same model checker. **Bar:
at least 9 in 10 steps accurate.** If v4 meets it, it becomes the product's
Guide; if not, the product keeps v2 plus the second pass. Clarity isn't
re-rated in this round.
