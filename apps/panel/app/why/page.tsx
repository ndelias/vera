import type { Metadata } from "next";
import Link from "next/link";
import { Arrow } from "@/components/Arrow";
import { InstallCommand } from "@/components/InstallCommand";
import { COMPARE, FAQ, FOR_WHO, INSTALL, SAFE, SETUP_URL } from "@/lib/product-content";

export const metadata: Metadata = {
  title: "Why Vera",
  description: "Why install Vera: the spots that need a person, a walkthrough of the rest, design threads, and sign-off, on your own key, never blocking a merge.",
};

// Reasons to install Vera (Nahuel's call, 2 Dec 2026). The research that picked the problem is on /research.
export default function Why() {
  return (
    <>
      <section className="hero reveal" aria-labelledby="hero-title">
        <p className="eyebrow">Why Vera</p>
        <h1 className="hero-title" id="hero-title">
          <span>Review time</span>
          <span>where it counts.</span>
        </h1>
        <p className="lede hero-lede">
          AI writes more of every change, and someone still has to understand it before it ships. Vera doesn&apos;t
          approve anything for you. It organizes the change so each reviewer starts where a person is needed, knows
          what&apos;s safe to skim, and signs off without being chased.
        </p>
        <InstallCommand command={INSTALL} />
        <div className="hero-actions">
          <a href={SETUP_URL} className="pill">Set up for your team<Arrow /></a>
          <Link href="/showcase" className="pill is-quiet">See it on real pull requests</Link>
        </div>
      </section>

      <section className="section" id="compare">
        <div className="section-head">
          <h2>What you get, next to the usual ways</h2>
          <p>AI review bots and reviewing by hand both have their place. Here&apos;s what Vera does differently.</p>
        </div>
        <div className="table-wrap">
          <table className="compare">
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">What</span></th>
                <th scope="col" className="is-vera">Vera</th>
                <th scope="col">AI review bots</th>
                <th scope="col">Reviewing by hand</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((r) => (
                <tr key={r.what}>
                  <th scope="row">{r.what}</th>
                  <td className="is-vera">{r.vera}</td>
                  <td className="muted">{r.bots}</td>
                  <td className="muted">{r.hand}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" id="who">
        <div className="section-head">
          <h2>Who it&apos;s for</h2>
        </div>
        <div className="grid-2">
          {FOR_WHO.map((w, i) => (
            <div key={w.who} className="card list path-card">
              <h3>{w.who}</h3>
              <p className="muted">{w.body}</p>
              {i === 0 ? <InstallCommand command={w.cta} /> : <a href={SETUP_URL} className="pill is-quiet">{w.cta}<Arrow /></a>}
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="safe">
        <div className="section-head">
          <h2>Safe to try on a real repo</h2>
          <p>Free and open source under Apache 2.0.</p>
        </div>
        <div className="grid-4">
          {SAFE.map((x) => (
            <div key={x.title} className="card list" style={{ gap: 8 }}>
              <h3>{x.title}</h3>
              <p className="muted">{x.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="faq">
        <div className="section-head">
          <h2>Questions</h2>
        </div>
        <div className="faq">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p className="muted">{f.a}</p>
            </details>
          ))}
        </div>
        <p className="chart-note">
          <Link href="/research">How Vera was built: the research that picked the problem<Arrow /></Link>
        </p>
      </section>
    </>
  );
}
