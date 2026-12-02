// Builds the npm package vera-agents: `npx vera-agents review <pull request URL>`.
// Node doesn't run TypeScript from inside node_modules, so tsc compiles the CLI and
// the workspace packages it uses into dist/, and this rewrites their imports of
// each other ("@vera/agents/triage") to relative paths, from each package's exports.
//   node npm/build.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const DIST = join(HERE, "dist");
rmSync(DIST, { recursive: true, force: true });
execFileSync(join(ROOT, "node_modules/.bin/tsc"), ["-p", join(HERE, "tsconfig.json")], { stdio: "inherit" });

// "@vera/<package>[/<sub>]" → the compiled file, from that package's exports.
const target = new Map();
for (const pkg of ["core", "rules", "tools", "agents"]) {
  const exports = JSON.parse(readFileSync(join(ROOT, "packages", pkg, "package.json"), "utf8")).exports;
  for (const [key, file] of Object.entries(exports)) {
    target.set(`@vera/${pkg}${key === "." ? "" : key.slice(1)}`, join(DIST, pkg, file.replace(/^\.\//, "").replace(/\.ts$/, ".js")));
  }
}
const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith(".js") ? [join(dir, f)] : []));
let rewritten = 0;
for (const file of files(DIST)) {
  const src = readFileSync(file, "utf8");
  const out = src.replace(/(from\s+|import\s*\(\s*)"(@vera\/[^"]+)"/g, (m, lead, spec) => {
    const to = target.get(spec);
    if (!to) throw new Error(`${relative(DIST, file)} imports ${spec}, which no package exports`);
    rewritten++;
    const rel = relative(dirname(file), to);
    return `${lead}"${rel.startsWith(".") ? rel : `./${rel}`}"`;
  });
  if (out !== src) writeFileSync(file, out);
}
// The Claude Code skill travels with the package (skills/vera-review).
rmSync(join(HERE, "skills"), { recursive: true, force: true });
cpSync(join(ROOT, "skills"), join(HERE, "skills"), { recursive: true });
const main = join(DIST, "cli/src/main.js");
writeFileSync(main, `#!/usr/bin/env node\n${readFileSync(main, "utf8").replace(/^#!.*\n/, "")}`);
chmodSync(main, 0o755);

// Checks, so a broken package can't be published: the compiled command runs (loading it
// resolves every file and import, or fails), and the outside packages the code imports
// are exactly the manifest's dependencies.
const usage = spawnSync(process.execPath, [main, "--help"], { encoding: "utf8" });
if (!/npx vera-agents setup/.test(usage.stdout)) throw new Error(`the compiled command didn't start:\n${usage.stderr}`);
// And knows its own version, from this package.json (setup and --version show it).
const shown = spawnSync(process.execPath, [main, "--version"], { encoding: "utf8" }).stdout.trim();
if (shown !== JSON.parse(readFileSync(join(HERE, "package.json"), "utf8")).version) throw new Error(`--version says "${shown}", not the package's version`);
const bare = new Set();
for (const file of files(DIST)) {
  for (const [, spec] of readFileSync(file, "utf8").matchAll(/(?:from\s+|import\s*\(\s*)"([^".][^"]*)"/g)) {
    if (!spec.startsWith("node:")) bare.add(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
  }
}
// Nothing of the workspace left: any import form the rewrite above didn't catch fails here.
const left = files(DIST).filter((f) => readFileSync(f, "utf8").includes('"@vera/'));
if (left.length) throw new Error(`workspace imports left in ${left.map((f) => relative(DIST, f)).join(", ")}`);
const declared = JSON.parse(readFileSync(join(HERE, "package.json"), "utf8")).dependencies;
const deps = Object.keys(declared);
// The same versions Vera itself runs on (the workspace packages' own dependencies).
for (const pkg of ["core", "rules", "tools", "agents", "cli"]) {
  for (const [d, v] of Object.entries(JSON.parse(readFileSync(join(ROOT, "packages", pkg, "package.json"), "utf8")).dependencies ?? {})) {
    if (!d.startsWith("@vera/") && declared[d] !== v) throw new Error(`${d} is ${declared[d] ?? "missing"} in npm/package.json but ${v} in packages/${pkg}`);
  }
}
const missing = [...bare].filter((d) => !deps.includes(d)), unused = deps.filter((d) => !bare.has(d));
if (missing.length || unused.length) throw new Error(`package.json's dependencies don't match the code: missing ${missing.join(", ") || "none"}, unused ${unused.join(", ") || "none"}`);
console.log(`vera-agents: compiled to ${relative(ROOT, DIST)}, ${rewritten} workspace imports made relative; the command starts; dependencies match (${deps.join(", ")})`);
