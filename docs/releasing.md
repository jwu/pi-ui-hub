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
npm whoami
gh auth status
git push origin main
GITHUB_TOKEN="$(gh auth token)" npm run release -- --no-ci --dry-run
```

Check the proposed version, repository and notes before publishing.

```sh
GITHUB_TOKEN="$(gh auth token)" npm run release -- --no-ci
npm view @johnnywu/pi-ui-hub version dist-tags
gh release list --repo jwu/pi-ui-hub --limit 3
```

Semantic-release commits the version, lockfile and changelog, pushes the fork tag, and publishes to npm and GitHub. Allow time for registry processing. If a step fails, check both channels and recover only the missing step. Keep published tags immutable.
