"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The research: off the main nav (the site sells the product), linked from the footer, with its own tabs.
export const EVIDENCE = [
  { href: "/research", label: "The case" },
  { href: "/evidence", label: "Evidence" },
  { href: "/hypotheses", label: "Hypotheses" },
  { href: "/work", label: "Work data" },
  { href: "/evals", label: "Evals" },
  { href: "/posts", label: "Posts" },
  { href: "/codebook", label: "Codebook" },
  { href: "/rounds", label: "Rounds" },
];

const isEvidence = (path: string) => EVIDENCE.some((e) => path === e.href || path.startsWith(`${e.href}/`));

export function Nav() {
  const path = usePathname();
  return (
    <ul className="nav">
      <li className="nav-wide">
        <Link href="/" aria-current={path === "/" ? "page" : undefined}>
          Product
        </Link>
      </li>
      <li>
        <Link href="/showcase" aria-current={path === "/showcase" ? "page" : undefined}>
          Showcase
        </Link>
      </li>
      <li className="nav-wide">
        <Link href="/demo" aria-current={path === "/demo" ? "page" : undefined}>
          Demo
        </Link>
      </li>
      <li>
        <Link href="/why" aria-current={path === "/why" ? "page" : undefined}>
          Why Vera
        </Link>
      </li>
      <li>
        <Link href="/#install" className="nav-install">
          Install
        </Link>
      </li>
    </ul>
  );
}

/** The evidence pages' own tabs, under the header. */
export function SubNav() {
  const path = usePathname();
  if (!isEvidence(path)) return null;
  return (
    <nav aria-label="The research">
      <ul className="nav subnav">
        {EVIDENCE.map(({ href, label }) => (
          <li key={href}>
            <Link href={href} aria-current={path === href || path.startsWith(`${href}/`) ? "page" : undefined}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
