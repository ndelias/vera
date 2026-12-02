// Who owns what, from the repo itself: `.vera.yml` when the team has one,
// GitHub's CODEOWNERS otherwise. Plain code: these decide who is asked;
// the agents only propose which areas a change touches.

import { parse } from "yaml";

export const ROLES = ["engineer", "design", "product", "docs", "security", "lead"] as const;
export type Role = (typeof ROLES)[number];

/** `slack` is the person's Slack member ID (U…), for Vera to message them their part of a review. */
export type Person = { handle: string; role: Role; areas: string[]; slack?: string };
export type Area = { name: string; paths: string[]; description: string; lead?: string };

/** What Vera knows about a repo's people and areas, and where it came from. */
export type Ownership = {
  source: ".vera.yml" | "CODEOWNERS" | "none";
  lead?: string;
  areas: Area[];
  people: Person[];
};

export class ConfigError extends Error {}

const str = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Reads `.vera.yml`. Throws ConfigError with a plain message when it can't. */
export function fromVeraYml(text: string): Ownership {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (e) {
    throw new ConfigError(`.vera.yml isn't valid YAML: ${(e as Error).message.split("\n")[0]}`);
  }
  if (!doc || typeof doc !== "object") throw new ConfigError(".vera.yml is empty or not a map of settings");
  const d = doc as Record<string, unknown>;
  const areas: Area[] = [];
  for (const [i, a] of (Array.isArray(d.areas) ? d.areas : []).entries()) {
    const x = (a ?? {}) as Record<string, unknown>;
    if (!str(x.name)) throw new ConfigError(`areas[${i}] needs a name`);
    const paths = Array.isArray(x.paths) ? x.paths.filter(str) : [];
    areas.push({ name: x.name, paths, description: str(x.description) ? x.description : "", ...(str(x.lead) ? { lead: x.lead } : {}) });
  }
  const names = new Set(areas.map((a) => a.name));
  const people: Person[] = [];
  for (const [i, p] of (Array.isArray(d.people) ? d.people : []).entries()) {
    const x = (p ?? {}) as Record<string, unknown>;
    if (!str(x.handle)) throw new ConfigError(`people[${i}] needs a handle`);
    if (!ROLES.includes(x.role as Role)) throw new ConfigError(`people[${i}] (${x.handle}): role must be one of ${ROLES.join(", ")}`);
    const theirs = Array.isArray(x.areas) ? x.areas.filter(str) : [];
    const unknown = theirs.filter((a) => !names.has(a));
    if (unknown.length) throw new ConfigError(`people[${i}] (${x.handle}): no area named ${unknown.join(", ")}`);
    if (x.slack !== undefined && !(str(x.slack) && /^[UW][A-Z0-9]{6,}$/.test(x.slack))) throw new ConfigError(`people[${i}] (${x.handle}): slack must be a Slack member ID, like U0123ABCD (in Slack: their profile, ⋮, Copy member ID)`);
    people.push({ handle: x.handle, role: x.role as Role, areas: theirs, ...(str(x.slack) ? { slack: x.slack } : {}) });
  }
  return { source: ".vera.yml", ...(str(d.lead) ? { lead: d.lead } : {}), areas, people };
}

/** Screenshots for design calls (Nahuel's calls, 1 Dec 2026): desktop by default, phone when the
 * team says so (or a change is for phones, or someone comments `/vera phone`), and the pages to
 * photograph when the team would rather name them than let Vera pick. */
export type Screens = { sizes: "desktop" | "phone" | "both"; pages: string[];
  /** More folders where the team's tests keep screenshots (`screenshots-from`), besides the usual ones. */
  from: string[] };
export const SCREEN_SIZES = ["desktop", "phone", "both"] as const;

/** The `screens` and `pages` settings in `.vera.yml`; defaults when it has neither. */
export function screensConfig(text: string | null): Screens {
  const none: Screens = { sizes: "desktop", pages: [], from: [] };
  if (!text) return none;
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (e) {
    throw new ConfigError(`.vera.yml isn't valid YAML: ${(e as Error).message.split("\n")[0]}`);
  }
  if (!doc || typeof doc !== "object") return none;
  const d = doc as Record<string, unknown>;
  if (d.screens !== undefined && !SCREEN_SIZES.includes(d.screens as Screens["sizes"])) throw new ConfigError(`screens must be one of ${SCREEN_SIZES.join(", ")}`);
  const pages = d.pages === undefined ? [] : Array.isArray(d.pages) ? d.pages : null;
  if (!pages || !pages.every((p) => typeof p === "string" && /^\/(?!\/)[^\s\\`'"<>|]*$/.test(p) && !p.split(/[/?#]/).includes(".."))) throw new ConfigError("pages must be a list of paths on the app, like /pricing");
  const from = d["screenshots-from"] === undefined ? [] : Array.isArray(d["screenshots-from"]) ? d["screenshots-from"] : null;
  if (!from || !from.every((f) => typeof f === "string" && /^(?!\/)[\w./ -]+$/.test(f) && !f.split("/").includes("..")))
    throw new ConfigError("screenshots-from must be a list of folders in the repo, like tests/visual/");
  return { sizes: (d.screens as Screens["sizes"] | undefined) ?? "desktop", pages: [...new Set(pages as string[])].slice(0, 3),
    from: [...new Set((from as string[]).map((f) => f.replace(/\/*$/, "/")))] };
}

/** Reads CODEOWNERS: each owner becomes an area holding the paths it owns. */
export function fromCodeowners(text: string): Ownership {
  const byOwner = new Map<string, string[]>();
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line || line.startsWith("[")) continue; // GitLab-style sections
    const [pattern, ...owners] = line.split(/\s+/);
    for (const o of owners) byOwner.set(o, [...(byOwner.get(o) ?? []), pattern!]);
  }
  const areas = [...byOwner].map(([owner, paths]) => ({ name: owner, paths, description: `Paths ${owner} owns in CODEOWNERS` }));
  const people = [...byOwner.keys()].map((owner) => ({ handle: owner, role: "engineer" as const, areas: [owner] }));
  return { source: "CODEOWNERS", areas, people };
}

/** Does a CODEOWNERS / gitignore-style pattern match a repo path? */
export function matches(pattern: string, path: string): boolean {
  let p = pattern.trim();
  if (!p) return false;
  const anchored = p.startsWith("/") || p.slice(0, -1).includes("/");
  p = p.replace(/^\//, "");
  if (p.endsWith("/")) p += "**";
  const re = p
    .split("**")
    .map((part) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]"))
    .join(".*");
  return new RegExp(`^${anchored ? "" : "(?:.*/)?"}${re}(?:/.*)?$`).test(path);
}

/** The declared area a path falls under: the last matching rule wins, as in CODEOWNERS. */
export function areaOf(o: Ownership, path: string): string | undefined {
  let hit: string | undefined;
  for (const a of o.areas) if (a.paths.some((p) => matches(p, path))) hit = a.name;
  return hit;
}

/** Which declared areas each changed path falls under, with how many paths each. */
export function areasFor(o: Ownership, paths: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const hit = areaOf(o, path);
    if (hit) counts.set(hit, (counts.get(hit) ?? 0) + 1);
  }
  return counts;
}

/** Each handle's Slack member ID, from any of its entries in `.vera.yml`. */
export function slackIds(o: Ownership): Map<string, string> {
  const ids = new Map<string, string>();
  for (const p of o.people) if (p.slack && !ids.has(p.handle.toLowerCase())) ids.set(p.handle.toLowerCase(), p.slack);
  return ids;
}
