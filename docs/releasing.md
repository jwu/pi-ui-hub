# Releasing @johnnywu/pi-ui-hub

This fork publishes from `jwu/pi-ui-hub` on `main`. Keep the original MIT license and attribution. The [earlier changelog](../CHANGELOG-upstream.md) covers upstream history and the first Git-only fork release, `v0.3.3`. The marker `fork-v0.0.0` excludes that history from semantic-release. The first scoped npm release is `fork-v0.1.0`.

Use Node 24 and npm 11. Configure `origin` for the fork. To sync upstream, fetch `nantas/pi-ui-hub` with `git fetch upstream --no-tags`. Retain the scoped package name, lockfile metadata, fork changelog and release configuration when merging.

Use conventional commits. A fix or performance improvement increments the patch version. A feature increments the minor version. Mark incompatible changes with a breaking change footer.

Run the checks locally on a clean branch after committing the changes.

```sh
git switch main
git pull --ff-only origin main
npm ci
npm run typecheck
npm test
npm pack --dry-run
git status --short
gh auth status
```

After approval, push `main` without tagging. Pushes do not publish. In `jwu/pi-ui-hub`, manually run [Release](../.github/workflows/release.yml) on `main`. Confirm npm trusts this repository and `release.yml` for `@johnnywu/pi-ui-hub` before previewing.

1. **Check**. The default `mode=check` runs type checking, tests and `npm pack --dry-run`.
2. **Preview**. Select `mode=preview` for a semantic-release dry run with npm OIDC. Review the repository, proposed version and notes.
3. **Publish**. With approval, select `mode=publish` on the same SHA. Repeat the preview if `main` has advanced.

Verify the published version, dist-tags and GitHub release.

```sh
npm view @johnnywu/pi-ui-hub version dist-tags
gh release list --repo jwu/pi-ui-hub --limit 3
```

Semantic-release commits the version, lockfile and changelog, pushes the fork tag, and publishes to npm and GitHub. Allow time for registry processing. If a step fails, check both channels and recover only the missing step. Keep published tags immutable.
