---
title: Development
layout: default
nav_order: 8
---

# Development

## Setup

Install all dependencies (Ruby gems, Node packages, Playwright browsers, and database):

```bash
bin/setup
```

## Local development

To start both the Rails server and the JS watcher:

```bash
bin/dev
```

The sandbox app is available at http://lexxy.localhost:3000. There is also a CRUD example at http://lexxy.localhost:3000/posts.

To run multiple worktrees in parallel, give each worktree its own port:

```bash
PORT=3100 bin/dev
PORT=3200 bin/dev
```

Use the matching URL for that worktree, for example `http://lexxy.localhost:3100/posts`.

## Trying an unreleased change in another app

To QA a branch or a commit before it is released, point the app's `package.json` at
the git repo. A `prepare` script builds `dist/` on install, so a git install produces
the same output a published package would.

Use the full git URL, not the `basecamp/lexxy#<ref>` shorthand:

```bash
yarn add git+https://github.com/basecamp/lexxy.git#<sha>
```

Yarn 1 resolves the shorthand to a codeload tarball instead of cloning, so it never
runs `prepare`. The install exits 0 with no warning, the package is a copy of the
repo with no `dist/`, and the app only fails later, at bundle time, with
`ERR_MODULE_NOT_FOUND`. npm handles every form, so the full URL is the one to write
down.

If you already tried the shorthand, run `yarn cache clean @37signals/lexxy` before
switching. Yarn caches both forms under the same key and otherwise fails with
`Incorrect hash when fetching from the cache`.

`--ignore-scripts` skips `prepare` in both package managers, and likewise installs a
`dist/`-less package with no warning.

## Tests

CI runs the full suite on every pull request and push to `main` via GitHub Actions (see `.github/workflows/ci.yml`). It runs four jobs in parallel: lint, JS unit tests, Rails system tests, and Playwright browser tests (across Chromium, Firefox, and WebKit).

To run tests locally:

```bash
# JS unit tests (Vitest)
yarn test

# Playwright browser tests — all browsers
yarn test:browser

# Playwright browser tests — single browser
yarn test:browser:chromium
yarn test:browser:firefox
yarn test:browser:webkit

# Playwright browser tests — headed (visible browser window)
yarn test:browser:headed

# Rails system tests
bin/rails test:all

# Lint
bin/rubocop
yarn lint
```

### Two browser-facing test suites

#### Playwright (`test/browser/`) — JS editing behavior

Tests pure JS editing behavior: typing, cursor/selection, formatting, paste handling, toolbar interactions, keyboard shortcuts, node transforms, tables, code blocks, and other client-side interactions. Tests run against a Vite dev server serving static HTML fixtures — no Rails required. Playwright runs across Chromium, Firefox, and WebKit for local cross-browser coverage.

**WebKit on Omarchy/Arch Linux:** Playwright's bundled WebKit binaries are compiled against Ubuntu's system libraries (ICU 74, libjxl 0.8, etc.). Arch ships newer, ABI-incompatible versions of these libraries, so WebKit will fail to launch locally. Chromium and Firefox work fine. To run WebKit, use `yarn test:browser:docker --project=webkit`: it runs the tests inside Playwright's Docker image, the same one CI uses. It takes any `playwright test` arguments, so `yarn test:browser:docker` alone runs every browser, and it needs Docker.

#### Capybara (`test/system/`) — Rails integration

Tests the full Rails stack: Action Text rendering and persistence, Trix ↔ Lexxy conversion (both directions, in `test/system/trix/`), ActiveStorage uploads, SGID/prompt resolution, form behavior, Turbo/page refresh, authenticated storage, and gallery display after save. Tests run against the dummy Rails app using `selenium_chrome_headless`.

## Documentation

The site lives in `home/` (a Jekyll site): the landing page and sandbox at the
root, and the documentation under `home/docs/`. To run it locally:

```bash
cd home
bundle install
bundle exec jekyll serve
```

The site will be available at http://localhost:4000/, with the docs at
http://localhost:4000/docs/ and the sandbox at http://localhost:4000/sandbox/.

## Release

The gem and the npm package are published separately, at the same version. From an up-to-date `main`:

1. Check that you are logged in to the registry Yarn publishes to:

   ```bash
   npm whoami --registry=https://registry.yarnpkg.com
   ```

   If that fails, run `npm login --registry=https://registry.yarnpkg.com`. A login to `registry.npmjs.org` doesn't count. Without a valid login, `yarn release` fails with `Couldn't publish package: "https://registry.yarnpkg.com/@37signals%2flexxy: Not found"`.

2. Set the new version in both `lib/lexxy/version.rb` and `package.json`, and commit them together:

   ```bash
   git commit -am "Bump version to X.Y.Z"
   ```

3. Publish the gem. This also tags the commit and pushes the commit and the tag:

   ```bash
   rake release
   ```

   `rake build` (and therefore `rake release`) installs JavaScript dependencies from `yarn.lock` before bundling them into the gem, and fails if any package bundled into `lexxy.js` doesn't match the version locked in `yarn.lock`.

4. Publish the npm package. Press Enter at the `New version` prompt to keep the version you committed; a different version makes Yarn create its own commit and tag:

   ```bash
   yarn release
   ```

5. Create the GitHub release:

   ```bash
   gh release create vX.Y.Z --verify-tag --title vX.Y.Z --generate-notes
   ```

For an alpha, write the version as `X.Y.Z.alpha.N` in `version.rb` and `X.Y.Z-alpha.N` in `package.json`. The tag is `vX.Y.Z.alpha.N`. Run `yarn release:alpha` instead of `yarn release`, and add `--prerelease` to `gh release create`.

## Performance benchmarks

Lexxy also ships a browser benchmark harness for the JS side of the editor. These benchmarks run against the Vite fixture app in `test/browser/fixtures/`, just like the Playwright browser tests, so they measure editor bootstrap and content-loading cost without involving Rails, Action Text persistence, or Active Storage uploads.

Each sample runs the scenario in a tight loop for a fixed time budget (default 5 seconds) and reports the per-operation median duration. Per-op timing amortizes frame-quantized waits across many operations, which is why this gives stable numbers for scenarios whose work is dominated by `requestAnimationFrame` / vsync alignment.

To run the full browser benchmark suite locally:

```bash
yarn benchmark:browser
```

Results are written to `tmp/browser-benchmarks.json` by default. Use `--output <path>` to write elsewhere.

For quicker iteration, you can narrow the run to a single scenario, reduce the sample counts, or shorten the time budget:

```bash
# List scenarios
yarn benchmark:browser --list-scenarios

# Run one scenario with smaller sample sizes
yarn benchmark:browser --scenario load-very-large-table --warmup 1 --iterations 3

# Use a shorter time budget per sample (default is 5000 ms)
yarn benchmark:browser --time-budget 2000
```

The same knobs are available as environment variables: `BENCHMARK_ITERATIONS`, `BENCHMARK_WARMUP_ITERATIONS`, and `BENCHMARK_TIME_BUDGET_MS`.

The current benchmark scenarios are:

- `bootstrap-empty-editor`
- `bootstrap-many-editors`
- `load-large-content`
- `load-very-large-table`
- `load-many-attachments`

Each scenario's per-sample time budget defaults to 5 seconds (set in `test/browser/fixtures/benchmarks.js`). Slower scenarios fit fewer ops in that window, so their per-op variance is wider — `load-very-large-table` is the practical worst case at ~16 ops per sample. To tighten that scenario's spread at the cost of CI time, raise its `timeBudgetMs` in the scenario definition.

To compare two result files locally:

```bash
yarn benchmark:browser:compare tmp/baseline.json tmp/current.json
```

The compare script checks per-scenario median regressions against coarse thresholds so it can be used in CI without flapping on normal GitHub runner variance.

## Benchmark CI

GitHub Actions runs the browser benchmark workflow from `.github/workflows/benchmarks.yml` on pull requests, pushes to `main`, and manual dispatches.

- Pull requests run benchmarks against the latest commit on `main` for which there's a successful benchmark run, and use that as the baseline for comparison.
- The workflow only fails when a scenario median regresses by more than both the configured absolute and relative threshold.
- The comparison is written to the workflow summary, so you can inspect the deltas without downloading artifacts manually.
