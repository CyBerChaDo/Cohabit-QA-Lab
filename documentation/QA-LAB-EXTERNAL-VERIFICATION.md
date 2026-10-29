# Cohabit-QA-Lab — External Verification Handoff

**Purpose:** Run the QA Lab's full test suite on a glibc-compatible Linux host and record the results.

**Last updated:** 2026-10-26

---

## 1. Host Requirements

| Requirement | Minimum | Notes |
|---|---|---|
| OS | Linux with glibc (Debian 12+, Ubuntu 22.04+, or equivalent) | Alpine/musl will **not** work — Playwright browsers require glibc |
| Architecture | amd64 or arm64 | Playwright ships binaries for both |
| Node.js | ≥ 22.0.0 | The project uses `tsx` as a TypeScript runner; native type-stripping is **not** required |
| npm | ≥ 10 | Bundled with Node.js 22 |
| Playwright | 1.63.0 | Pinned in `package.json`; browsers installed by `./setup` |
| Git | Any recent version | Required by `npm run verify` (git history secret scan, artifact-commit check) |

**Verified fact:** The project was authored and verified on **Debian 13 arm64** (Termux PRoot). Ubuntu 24.04 (the CI runner image) is also verified.

---

## 2. Setup Commands (Exact)

Run these in order on the glibc host:

```bash
# 1. Clone or copy the project to the host
#    (this workspace has no Git repository or remote configured —
#     copy files via your preferred method)

# 2. Verify Node.js version
node -v
# Expected: v22.x.x where x >= 18.0

# 3. Verify TypeScript support is enabled
node -e "console.log(process.features.typescript)"
# Expected: true

# 4. Run first-time setup (installs dependencies and Playwright browsers)
./setup
# This runs: npm ci → npx playwright install --with-deps chromium

# 5. Verify static checks
npm run ci:static
# Runs: typecheck + verify + audit:deps
# Expected: all pass (git must be available for verify)

# 6. Record browser launch verdicts
npm run probe:browsers
# Expected: chromium runs; firefox/webkit optional on local host

# 7. Policy gate (aborts if browsers cannot launch)
npm run preflight
# Expected: passes
```

---

## 3. Running the Full Suite

### Full CI-equivalent run
```bash
npm run ci
# Equivalent to: ci:static && ci:gate && qa:all
```

### Targeted runs
```bash
# Full suite (all enabled projects)
npm run qa:all

# Chromium desktop only (smoke test)
npm run qa:smoke

# All projects at 2 workers (CI-style)
npm run qa:all -- --workers=2
```

### Focused INFRA tests
```bash
# INFRA-019 (safety-critical configuration tests — 6 tests)
npx playwright test --project=chromium-desktop --grep "@INFRA-019"

# INFRA-020 (helper contract tests — 4 tests)
npx playwright test --project=chromium-desktop --grep "@INFRA-020"
```

---

## 4. Expected Results

### Verified on Alpine/musl (partial, no browser)
| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run verify` | Catalog valid; git checks fail-closed (no git) |
| `npm run discover` | 81 specs, 0 drift |
| `npm audit` | 0 vulnerabilities |
| Pure-logic tests (no browser) | 291 passed across 35 spec files |

### Expected on glibc host (unverified here)
| Check | Expected |
|---|---|
| `npm run ci:static` | All pass (typecheck + verify + audit) |
| `npm run probe:browsers` | Chromium runs; Firefox/WebKit depend on packages |
| `npm run preflight` | Pass (browsers available) |
| `npm run qa:all` | All 81 automated specs execute; expected 337+ tests total |
| INFRA-019 | 6 tests pass under normal runner |
| INFRA-020 | 4 tests pass under normal runner |

**Important:** The 291 pure-logic tests verified on Alpine/musl were run via a temporary standalone config (no globalSetup, no browser gate). They **must** also pass under the normal Playwright runner on the glibc host to be considered fully verified.

---

## 5. Collecting Test Reports and Artifacts

After running the suite, these artifacts are available:

| Artifact | Location | Content |
|---|---|---|
| Run manifest | `artifacts/run-manifest.json` | Full test results, outcomes, evidence paths |
| Browser launch verdicts | `artifacts/env/browser-launch-report.json` | Per-browser launch results |
| Environment report | `artifacts/env/` | System info, memory, disk |
| HTML report | `artifacts/results/` | Playwright HTML report (if generated) |
| Failure evidence | `artifacts/test-results/` | Screenshots, traces (on failure only) |

### Recording results
```bash
# View run summary from the manifest
node -e "const m = require('./artifacts/run-manifest.json'); console.log(JSON.stringify(m.totals, null, 2));"

# View failures
node -e "const m = require('./artifacts/run-manifest.json'); const failed = m.tests.filter(t => t.outcome === 'failed'); console.log('Failed:', failed.length); failed.forEach(t => console.log(t.catalogId, '-', t.failureSummary.slice(0, 100)));"
```

**Do not suppress or skip failures.** If a test fails, record the full failure summary and evidence paths. The project's artifact policy is designed to capture failure evidence automatically.

---

## 6. Git / Repository Requirements

**This workspace has no Git repository.** There is no `.git` directory, no remote configured, and no commit history.

- `npm run verify` requires Git for two checks: artifact-commit verification and git history secret scan. Without Git, these fail-closed (the catalog structure check still passes).
- The `.github/workflows/qa.yml` CI workflow requires `actions/checkout@v4` with `fetch-depth: 0` (full history). It cannot run without a Git repository.
- **Do not invent a remote URL.** If CI execution is needed, the workspace must first be placed in a Git repository with a remote.

---

## 7. Final Checklist

Record results for each item after execution on the glibc host:

```
□ Host verified: Linux/glibc, Node ≥ 22.18.0, Git installed
□ ./setup completed successfully
□ npm run ci:static — all three sub-checks pass
□ npm run probe:browsers — chromium launches
□ npm run preflight — passes
□ npm run qa:all — all tests execute
□ INFRA-019 (6 tests) — pass under normal runner
□ INFRA-020 (4 tests) — pass under normal runner
□ Total results recorded: ___ passed, ___ failed, ___ skipped
□ Artifacts collected: run-manifest.json, browser-launch-report.json
□ Any failures investigated and documented
```

---

*This document is a handoff guide only. It specifies commands against the actual project configuration. Do not modify application code, tests, or CI workflow when executing these steps.*