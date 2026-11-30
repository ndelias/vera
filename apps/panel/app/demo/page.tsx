import type { Metadata } from "next";
import { Arrow } from "@/components/Arrow";
import { DemoPlayer } from "@/components/demo/DemoPlayer";

export const metadata: Metadata = {
  title: "Demo",
  description: "Watch Vera review a pull request, then answer its spots yourself. A scripted demo with a fictional shop.",
};

// Copy is a draft in Nahuel's voice, for him to edit.
export default function Demo() {
  return (
    <>
      <div className="page-head">
        <p className="eyebrow">Demo</p>
        <h1>Watch Vera review a pull request, then review it yourself</h1>
        <p className="lede">
          A scripted run on a made-up shop&apos;s pull request. Vera picks the spots that need a person, clears what&apos;s
          safe to skip, and walks through the rest. Then it&apos;s your turn. Answer each spot with ok, ask Vera about it,
          or suggest a change. Your last ok signs you off.
        </p>
      </div>

      <DemoPlayer />

      <section className="section" aria-labelledby="real">
        <div className="grid-2">
          <div>
            <h2 id="real" style={{ marginBottom: 12 }}>What&apos;s real here</h2>
            <p className="muted">
              The agents and steps are the ones Vera runs. The run plays from a trace in the format Vera&apos;s real runs
              write, with every tool call and model call, its tokens and its time. Costs come from the price table Vera
              uses.
            </p>
          </div>
          <div>
            <h2 style={{ marginBottom: 12 }}>What&apos;s made up</h2>
            <p className="muted">
              Larkspur, its people and the pull request are fictional, and so are Vera&apos;s words here. For a real one,
              see{" "}
              <a href="https://github.com/ndelias/vera/pull/61#issuecomment-7267466635">Vera&apos;s review of one of its own pull requests<Arrow /></a>
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
