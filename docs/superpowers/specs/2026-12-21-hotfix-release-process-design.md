# Hotfix & Release Process — Design Spec

Status: Proposed (nothing below is implemented yet) · Date: 2026-12-21 · Owner: maintainers

## 1. Why

v2.10.2-beta shipped with two Apple Music bugs on Linux (the FairPlay libraries were checked in one folder and read from another, and the download progress label flickered). Fixing them as v2.10.3-beta worked, but the process was manual, order-sensitive and easy to get wrong. This spec records how a hotfix goes out today and what to change so the next one is boring.

## 2. How it works today

Releases are tag-driven. Pushing a `v*.*.*` tag runs `.github/workflows/release.yml`, which builds the Linux Apple helper, then Windows, macOS and Linux installers, and `npm run publish` creates a **draft** GitHub release. Publishing the draft triggers `changelog.yml`, which regenerates the site changelog and pushes it to `main`. The in-app update check (`main/updateCheck.js`) reads the latest published release and shows a banner.

Hotfix runbook (what was done for v2.10.3-beta):

1. Branch off `main`, commit the fix, open a PR. `test.yml` runs on it.
2. Merge the PR.
3. On `main`: `npm version <x.y.z-beta> --no-git-tag-version`, commit `chore: release v<x.y.z-beta>`, push.
4. `git tag v<x.y.z-beta>` and push the tag.
5. Wait for the draft release, write the notes, publish it.

Never move or re-use a published tag: users already have that build and the updater compares against the latest release.

## 3. Problems

| # | Problem | Consequence |
| --- | --- | --- |
| P1 | Five manual steps in a fixed order | A skipped or reordered step ships the wrong thing |
| P2 | Nothing checks that the tag matches `package.json` | A mismatched tag builds installers with the wrong version, after a long 3-OS build |
| P3 | Nothing checks the tagged commit is on `main` | A tag can be pushed from an unreviewed branch |
| P4 | Release notes are written by hand | Slow, and easy to forget a user-visible change |
| P5 | `changelog.yml` pushes straight to `main` | `main` drifts ahead of the last tag, which complicates "branch from the tag" hotfixes |
| P6 | A published beta is immediately "latest" | A bad build reaches every user through the update banner before anyone has tested the installers |
| P7 | Bug fixes often land without a regression test | The Apple lib path bug had none |

## 4. Proposed changes

Ordered by value for effort. R1–R3 are the recommended first batch.

### R1. One-command release (fixes P1)

Add `scripts/release.sh`, exposed as `npm run release -- <patch|minor|prerelease>`.

- Refuse to run unless: on `main`, working tree clean, up to date with `origin/main`.
- Run `npm test`.
- Run `npm version <bump>` **with** commit and tag enabled (add `tag-version-prefix=v` to `.npmrc`, commit message `chore: release v%s`).
- Run `git push --follow-tags`.

Acceptance: from a clean `main`, one command produces the bump commit, the tag, and a running Release workflow.

### R2. Fail-fast guard in `release.yml` (fixes P2, P3)

Add a first job that every build job `needs`. It fails unless:

- the tag name equals `v` + the `version` in `package.json`; and
- the tagged commit is reachable from `origin/main` (`git merge-base --is-ancestor`).

Acceptance: pushing `v9.9.9` on a commit whose `package.json` says `2.10.3-beta` fails in seconds, before any installer is built.

### R3. Generated release notes (fixes P4)

Set `generateReleaseNotes: true` on the forge GitHub publisher, so the draft is pre-filled from merged PR titles. The maintainer edits instead of writing from scratch.

Acceptance: a draft release created by the workflow already lists the PRs since the previous tag.

### R4. Changelog bot opens a PR (fixes P5)

Change `changelog.yml` to commit to a branch and open a PR (or write to a separate branch the site is served from) instead of pushing to `main`.

Acceptance: after publishing a release, `main` is unchanged until the changelog PR is merged.

### R5. Prerelease first (fixes P6)

Publish the draft as a **prerelease**, install and smoke-test the artifacts, then promote it to latest. Smoke test: app starts, library loads, one local track plays, Settings > Apple Music shows the right state.

Acceptance: a build that fails the smoke test is never offered by the in-app update banner.

### R6. Regression test with every bug fix (fixes P7)

Add the rule to `CLAUDE.md` / contributor docs: a `BUG:` PR includes a test that fails without the fix. Immediate backlog item: assert that `getAppleFairPlayDirs()` resolves to `<appData>/echovault/apple/fairplay`, the same path the Rust helper uses.

### R7. Release branches for when `main` is ahead (only when needed)

If `main` holds unreleased work and a fix must ship alone: branch `release/<x.y.x>` from the last tag, cherry-pick the fix, bump, tag on that branch. `linux-build.yml` already runs on `release/**` branches. Because R2 requires the tag to be on `main`, this would need an exception for `release/*` branches.

### R8. Not recommended now

release-please or changesets. The repo's commit prefixes (`BUG:`, `UI:`, `FEAT:`) are not conventional commits, and the extra bot is more machinery than a one-person release cadence needs.

## 5. Rollout

1. R1 + R2 + R3 in one PR (script, one workflow job, one forge option).
2. R6 test for the lib path, in the same PR or a follow-up.
3. R4 and R5 after one release has gone through the new flow.
4. R7 only when a hotfix is needed while `main` has unreleased work.

## 6. Open questions

- Should `-beta` releases stay "latest", or should betas be prereleases permanently until the beta is exited (see `BETA-EXIT.md`)?
- Should `release.sh` also open the changelog PR itself, or leave that to R4?
