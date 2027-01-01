# npm-launcher: how it works

Mapped at 2027-01-01 from commit 8466d3b by Atlas 1.28.0.

## What this is

11 parts, mostly JavaScript (20 files), CSS (2), TypeScript (2), Astro (1) and shell (1). Work enters through 8 doors; the busiest is CI, which reaches 10 parts. It publishes @mcptoolshop/npm-launcher to npm, and a package to npm, chosen at run time. It deploys a site to GitHub Pages. People run backpropagate and mcptoolshop-launch. People import @mcptoolshop/npm-launcher.

## What changed since 2026-12-08 (4be849e)

- test now imports .github.
- CI now also runs site/astro.config.mjs, site/src/ and test/wrapper.test.js.
- Publish wrapper now also runs .github/verify-wrapper.js.
- Release now also runs test/wrapper.test.js.
- And 3 more changes to doors.
- LICENSE is now read by .github/verify-wrapper.js.
- README.md is now read by .github/verify-wrapper.js.
- bin/ is now read by .github/verify-wrapper.js.
- And 2 more new writers and readers of places.
- 2 files added and 13 changed content, across 5 parts.

## What comes in

1. **CI.** On a pull request to main; on a push to main touching 13 paths; or by hand. Runs bin/mcptoolshop-launch.js, site/astro.config.mjs, site/src/ and 3 more; checks bin/, eslint.config.mjs, examples/ and 12 more.
2. **Release.** When a tag matching `v*` is pushed; or by hand. Runs test/fuzz/, test/launcher.test.js and test/wrapper.test.js; checks bin/, eslint.config.mjs, examples/ and 12 more.
3. **Deploy site to GitHub Pages.** On a push to main touching 2 paths; or by hand. Runs site/astro.config.mjs and site/src/.
4. **Publish wrapper.** By hand. On main, it runs .github/verify-wrapper.js.
5. **OpenSSF Scorecard.** On a `branch_protection_rule` event; on a schedule (`53 8 * * 1`), Monday at 08:53 UTC; or by hand. Runs no file this map can see.
6. **mcptoolshop-launch** (a command people run). Runs bin/mcptoolshop-launch.js.
7. **@mcptoolshop/npm-launcher** (the package people import). Loads src/index.js.
8. **backpropagate** (a command people run). Runs examples/backpropagate/bin/backpropagate.js.

## What happens through CI

1. The workflow runs bin/mcptoolshop-launch.js in bin, site/astro.config.mjs and site/src/ in the site, and test/fuzz/, test/launcher.test.js and test/wrapper.test.js in test; it checks bin/ in bin, eslint.config.mjs in the repository root, src/ in src, test/ in test and examples/ (5 parts).
2. That reaches .github (1 file).
3. It uploads coverage to Codecov.

## Who reads the results

CI writes nothing this map can see.

## The other doors

**Release** runs test/fuzz/, test/launcher.test.js and test/wrapper.test.js, checks bin/, eslint.config.mjs, examples/ and 12 more, reaches .github, publishes to npm, creates a GitHub release, and uploads release-assets/* and files named at run time to the release.

**Deploy site to GitHub Pages** runs site/astro.config.mjs and site/src/, and deploys the site.

**Publish wrapper** runs .github/verify-wrapper.js on main and publishes a package to npm, chosen at run time, on main.

**OpenSSF Scorecard** runs no file this map can see and uploads a SARIF report to code scanning.

**mcptoolshop-launch** (a command people run) runs bin/mcptoolshop-launch.js and reaches src.

**@mcptoolshop/npm-launcher** (the package people import) loads src/index.js.

**backpropagate** (a command people run) runs examples/backpropagate/bin/backpropagate.js.

## What breaks what

- **src** is imported by 1 part (bin), and by 1 more only from tests; it sits on the path of 4 doors.
- **.github** is imported only from tests, by 1 part (test), and sits on the path of 3 doors.
- **backpropagate** is imported by no other part and sits on the path of 3 doors.
- **bin** is imported by no other part and sits on the path of 3 doors.
- **the repository root** is imported by no other part and sits on the path of 2 doors.
- **the site** is imported by no other part and sits on the path of 2 doors.
- **sovereignty** is imported by no other part and sits on the path of 2 doors.
- **test** is imported by no other part and sits on the path of 2 doors.

## What tends to change together

No two source files changed together often enough to name.

Window: 180 days; a pair counts from 3 shared commits, since the window holds fewer than 30 qualifying commits.

## What no test touches

- **backpropagate** is imported by no test.
- **sovereignty** is imported by no test.
- **xrpl-camp** is imported by no test.
- **xrpl-lab** is imported by no test.

bin is touched by tests only through a spawn: a test runs its files as a child process.

## Written but never read

No place this map can see is written, so none goes unread.

## Helpers that look duplicated

No two parts export a helper that looks alike.

## Generated, never hand-edited

Nothing in this repository writes to a tracked place this map can see.

## Hand-authored

People write .github/, examples/ci/, the repository root and site/; 2 writes with paths built at run time may land here.

## Where to start

.github/workflows/ci.yml → bin/mcptoolshop-launch.js → src/index.js → src/cache.js → src/config.js

Read those in order to follow one pull request end to end.

Beside the path, src/index.js also calls src/log.js, src/platform.js, src/lock.js, src/github.js and 2 more files.

## What this map cannot see

- 2 writes and 3 reads use paths built at run time and are not named here.
- 4 writes and 6 reads go to a path their caller passes, not to this repository.
- 3 writes and 5 reads go to the home directory (.local/ and backpropagate/) or a path their caller passes, not to this repository.
- 3 commands are built at run time and not followed, 1 of them in tests.
- Statistics confidence is low: fewer than 30 qualifying commits in the window, and fewer than 25 source files reach 10 revisions.

Regenerate with `npx --yes @dogfood-lab/atlas map`.
