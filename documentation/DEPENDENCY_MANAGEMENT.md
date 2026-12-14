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
| Introduction/update reviewed in the SDLC | Updates arrive as pull requests, reviewed as described below |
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
5. **CI is green**, including `npm audit` (see below).

## Vulnerabilities

- Run `npm audit` in the project (also part of the release steps, see
  [Release and Deployment](./RELEASE_AND_DEPLOYMENT.md)). Production dependencies must report no known vulnerabilities.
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
- Install scripts of third-party packages run on `npm install`/`npm ci`. Only `puppeteer` needs one in `Framework`
  (it downloads a browser for the front-end tests).
