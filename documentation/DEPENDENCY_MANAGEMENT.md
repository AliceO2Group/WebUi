# Dependency Management

This guide describes how third-party dependencies are kept up to date and how we reduce the risk of
supply-chain attacks (a compromised or malicious package release reaching our GUIs).
It applies to all the actively maintained projects (`Framework`, `Control`, `QualityControl`, `InfoLogger`).
The archived projects (`Configuration`, `Tokenization`) are not covered by automated updates.

## CERN Computer Security rule

The CERN Computer Security rule
[DEV7 - Control External Libraries & Packages](https://security.web.cern.ch/rules/en/dev.shtml#DEV7)
requires that external libraries from public repositories (e.g. npm) are managed in a controlled and reproducible
manner: dependencies must be explicitly version-pinned where possible, and their introduction or update must be
reviewed as part of the SDLC. Its comments add that a "cooldown period" for newly published packages should be
considered, and that trusted internal mirrors should be preferred over direct access to external repositories where
they exist.

| DEV7 | How it is met here |
|---|---|
| Controlled and reproducible | Committed lockfile, installs with `npm ci` |
| Explicitly version-pinned | Exact versions in `package.json`, exact `overrides` |
| Introduction/update reviewed in the SDLC | Updates arrive as pull requests, reviewed as described below; install scripts of third-party packages do not run |
| Consider a cooldown period | Dependabot `cooldown` of 14 days |
| Prefer trusted internal mirrors | Not applicable at the moment: dependencies are installed from the public npm registry |

## Principles

- **Pin exact versions.** Entries in `dependencies` and `devDependencies` use exact versions (e.g. `"ws": "8.23.2"`),
  not ranges, so nothing changes without a visible diff.
- **Commit the lockfile.** `package-lock.json` is always committed and CI installs with `npm ci`,
  which installs exactly what the lockfile records and fails if it is out of sync with `package.json`.
- **Update on purpose.** Versions change through reviewed pull requests, not through a plain `npm install`.

## Automated updates (Dependabot)

Updates are proposed by Dependabot, configured in [`.github/dependabot.yml`](../.github/dependabot.yml).

- **Schedule:** weekly for each npm project.
- **Cooldown:** as considered by DEV7, a release is proposed only once it is at least **14 days old**
  (`cooldown: default-days: 14`), so that it has had time to be tested by the community and for problems such as
  malicious releases to be noticed and withdrawn.
- **Security updates are not delayed.** The cooldown applies to version updates only. When a dependency has a
  published security advisory, the fix is proposed immediately.
- **Grouping:** development tooling (eslint, mocha, nock, c8, puppeteer, ...) is grouped into one pull request per
  project to limit noise.

## Local installs (`.npmrc`)

Dependabot only controls its own pull requests. To apply the same rules when a developer runs npm, each project has
an `.npmrc` (`Framework`, `Control`, `QualityControl`, `InfoLogger`). In `Framework`, `Control` and `InfoLogger` it is:

```ini
save-exact=true
ignore-scripts=true
```

- `save-exact=true`: `npm install <package>` records an exact version instead of a `^` range.
- `ignore-scripts=true`: npm does not run the `preinstall`/`install`/`postinstall` scripts of third-party packages
  (see [Install scripts](#install-scripts-and-the-test-browser)). The CI workflows and the instructions in the
  documentation also pass `--ignore-scripts` to `npm ci` explicitly, so the rule stays visible and does not depend on
  this file being picked up (it is only read when npm runs from the project folder).
- The file must be in the project folder (next to `package.json`). npm does not read an `.npmrc` from a parent
  folder, so one in the repository root would have no effect.
- `QualityControl` only sets `save-exact=true`, see the exception below.

## Install scripts and the test browser

Install scripts of third-party packages run with the permissions of whoever runs `npm install`/`npm ci`: a developer,
or a CI job. A compromised release only needs one such script to execute code on that machine, so install scripts are
disabled (`ignore-scripts=true`) in `Framework`, `Control` and `InfoLogger`.

The only script these projects need is the one of `puppeteer` (a development dependency), which downloads the
browser ("Chrome for Testing") used by the front-end tests. It is therefore installed explicitly, in CI and locally:

```bash
npm ci --ignore-scripts
npx puppeteer browsers install chrome
```

- The browser is stored in the Puppeteer cache (`~/.cache/puppeteer`; change it with `PUPPETEER_CACHE_DIR`), outside
  of the project, and is not part of the package.
- Run the second command again after the version of `puppeteer` changes, as every release expects a specific browser
  version. Without it, the front-end tests fail with `Could not find Chrome`. The back-end tests are not affected.
- To use a browser that is already installed, set `PUPPETEER_EXECUTABLE_PATH` to its executable instead.
- The CI workflows run the same command after `npm ci` in every job that runs the tests.

Other install scripts in the dependency tree are not needed:

- `Control`: `protobufjs` 7.x only prints a warning about its version scheme.
- `QualityControl`: it depends on `canvas` (through `jsroot`), a native module that is downloaded or compiled by its
  install script, so `ignore-scripts` is **not** enabled there. If it is enabled in the future, `canvas` has to be built
  explicitly with `npm rebuild canvas --ignore-scripts=false`.

If a new dependency needs an install script, review it as described below before allowing it, and run it explicitly
(`npm rebuild <package> --ignore-scripts=false`) rather than switching `ignore-scripts` off.

## Release packages (tarballs)

The GUIs (`Control`, `QualityControl`, `InfoLogger`) are released as a tarball (`npm pack`) that is installed with
`npm install <url of the tarball>`. A tarball does not contain `package-lock.json`, and npm only trusts packages listed in
`bundleDependencies`. Everything else is downloaded from the npm registry at installation time, resolved from the
`package.json` ranges, so transitive dependencies would not be the ones that were tested.

For this reason each of these projects sets `"bundleDependencies": true`, which puts **all** production dependencies
(taken from the lockfile by `npm ci --omit=dev` in the release job) inside the tarball. A new dependency is bundled
automatically, and the package can be installed without access to the npm registry.

This is verified via [`.github/scripts/verify-offline-install.sh`](../.github/scripts/verify-offline-install.sh)
installs the tarball in an empty folder with `--offline` and an empty npm cache, so any package that would have to be
downloaded fails the installation (`ENOTCACHED`). It runs in the CI workflow of each project (job
`self-contained-package`) and in the release workflow before the tarball is uploaded. To run it locally, use a clean
clone or copy of the project, as the first command removes development dependencies from `node_modules`:

```bash
cd Control                                  # or InfoLogger
npm ci --omit=dev --ignore-scripts          # QualityControl: npm ci --omit=dev
cd ..
.github/scripts/verify-offline-install.sh Control
```

Keep in mind:

- The check does not run install scripts. Bundled packages are shipped as they were installed in the release job, so
  native modules (`canvas` in `QualityControl`) are built for the platform of the release runner (`ubuntu-latest`, Linux
  x64) and must be installed on a compatible platform.
- Packages that are installed outside of the tarball (for example in the deployment repository) are not covered.

## Reviewing a dependency update

Before merging an update pull request, check:

1. **What changed in the published code**, not only in the repository:
   `npm diff --diff=<package>@<old> --diff=<package>@<new>`. Look for unexpected network calls, `eval`,
   obfuscated code or new files.
2. **Install scripts.** In the lockfile diff, look for changed `hasInstallScript` entries. A package that suddenly
   gains a `preinstall`/`install`/`postinstall` script needs a close look. At the time of writing, in `Framework`
   only `puppeteer` (a development dependency) has one.
3. **New dependencies.** A patch release that adds a new dependency is suspicious. The lockfile diff shows it.
4. **Source of the package.** `resolved` URLs must point at the npm registry. `npm audit signatures` verifies
   registry signatures and shows which packages carry build provenance.
5. **CI is green.** Note that CI does not run `npm audit`, so run it yourself (see below).

## Vulnerabilities

- Run `npm audit` in the project when updating dependencies and as part of the release steps, see
  [Release and Deployment](./RELEASE_AND_DEPLOYMENT.md). It is not run by the CI workflows. Production dependencies
  must report no known vulnerabilities.
- Do not use `npm audit fix --force`: it can downgrade tooling to older major versions.
- When a vulnerable package is only reachable through another dependency and no updated parent exists, pin the
  fixed version with `overrides` in `package.json`, using an **exact** version, e.g.:

  ```json
  "overrides": {
    "mocha": { "glob": "14.0.9", "minimatch": "11.0.12" }
  }
  ```

  Remove the override once the parent package depends on a fixed version itself.

## Packaging

The `Framework` package declares which files are published in the `files` field of `package.json`
(`Backend/`, `Frontend/`, excluding every `test/` folder). Tests, documentation and tooling configuration are not
shipped to consumers. After changing `files`, or when adding folders, check the result with:

```bash
npm pack --dry-run
```

## Further hardening

Updates only get a 14-day delay, which cannot catch a malicious release that stays unnoticed for longer.
Also keep in mind:

- Do not give publish or deployment credentials to jobs that run tests or install development dependencies.
