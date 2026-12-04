# Releasing Vera

Vera ships three ways, and each release ships all three at the same version, so
what the README and the website promote is what people get:

- **The GitHub Action**: the tag (`ndelias/vera@v0.12.0`).
- **The npm package** `vera-agents`: `npx vera-agents review` and `npx vera-agents setup`.
- **The Claude Code skill** (`skills/vera-review`): it ships inside the npm package and
  pins `vera-agents@<major.minor>`, so it runs the release it was written for.

## Steps

1. **In the release's pull request**, before it merges:
   - `npm/package.json`: `"version"` set to the new version.
   - `skills/vera-review/SKILL.md`: both `vera-agents@` pins set to the new major.minor.
   - The docs' Action pins (`ndelias/vera@vX.Y.Z` in README.md, SETUP.md and
     apps/slack/README.md) set to the new tag.
2. **After it merges**, from an up-to-date `main`:
   - Tag and release: `gh release create vX.Y.Z --target main --title "vX.Y.Z" --notes "..."`. A full
     release, not a pre-release, so it's the repo's Latest and can be listed on the Marketplace.
   - The GitHub Marketplace lists the Action from its release. Since v0.15.1, a release made with gh
     shows up there as Latest on its own: check the listing, and only if it still shows the old
     version, on the release's page **Edit**, tick **Publish this Action to the GitHub
     Marketplace** (categories Code review and Agent apps), **Update release**.
   - The website's What's new (`apps/panel/lib/product-content.ts`, `WHATS_NEW`): the newest
     release first, three in all. Its description
     in `action.yml` must stay within 125 characters.
   - Build the package: `node npm/build.mjs`. It fails if the command doesn't start, if
     `--version` doesn't match `npm/package.json`, or if the imports don't match the
     dependencies.
   - Publish: `cd npm && npm publish`. npm asks for a one-time code: that step is the
     maintainer's.
   - Check it: `npx -y vera-agents@X.Y.Z --version` (a new version can take a few minutes
     to show up on npm).
3. **Teams on the Action** pin a commit or tag in their workflow, so they move when they
   choose to. The portfolio's workflow is bumped in its own pull request.
