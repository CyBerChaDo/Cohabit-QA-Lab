# Phase 0 — Environment compatibility findings

**Question this phase answers:** can this exact Free Buff / Linux environment reliably run Playwright tests?

## Verdict: YES

Chromium runs, and the harness passes repeatedly with zero flakiness and zero retries. Firefox and
WebKit are downloaded and theoretically available but remain blocked by system dependencies that are
deliberately deferred.

- Completed: 2026-09-13
- Evidence: `artifacts/env/env-report.json`, `artifacts/env/browser-launch-report.json`,
  `artifacts/run-manifest.json`
- Playwright 1.63.0 · Chrome Headless Shell 153.0.8010.12 · Node v22.23.2 · npm 10.9.8 · TypeScript 7.0.2

---

## 1. Environment as detected

Nothing here assumes a distribution; every value was read from the machine by
`scripts/inspect-environment.ts` (`npm run inspect:env`).

| Property | Value | How determined |
|---|---|---|
| OS identity | Debian GNU/Linux 13 (`ID=debian`, trixie) | `/etc/os-release` (present) |
| Kernel | `6.17.0-PRoot-Distro` | `os.release()` |
| Architecture | `arm64` / aarch64 | `os.arch()` |
| libc | glibc 2.41 | `process.report` |
| CPUs | 8 cores; model string not exposed on aarch64 | `os.cpus()`, `/proc/cpuinfo` |
| Memory | 7.48 GiB total · **2.24 GiB available** at inspection · 8.00 GiB swap (4.94 GiB free) | `/proc/meminfo` |
| Disk | **27 GiB free** of 103.43 GiB after Phase 0 installs (was 27.94 GiB) | `statfsSync` |
| `/tmp` | tmpfs, shared with the root filesystem | `/proc/mounts` |
| `/dev/shm` | exists; filesystem not identified (PRoot bind path); **no small-tmpfs risk** | `/proc/mounts` + `statfsSync` |
| Package managers | **`apt-get` only** (probed: apt-get, dnf, yum, pacman, zypper, apk, nix, brew) | PATH scan + `--version` |
| Node TypeScript support | `strip` — TS runs directly, no build step | `process.features.typescript` |
| Outbound network | Playwright CDN reachable, npm registry reachable, no proxy vars | `curl` status codes |
| System browsers | **none** on PATH | PATH scan |

### Isolation / emulation indicators

| Indicator | Value | Implication |
|---|---|---|
| Tracer | `TracerPid` non-zero | syscalls are mediated; measured cost is ~1 s browser launch |
| Seccomp | `Seccomp = 2` | a filter is active, but it does not block browser execution |
| PRoot marker | present in `/proc/version` | this is a PRoot distro inside Termux |
| Termux marker | `/data/data/com.termux` present | confirms the above |
| User namespaces | **could not be read** | sandbox capability unknown — a real detection gap, not an assumption |

**Conclusion:** PRoot mediation is compatible with Chromium. It costs roughly a second of launch
overhead, which is acceptable and is recorded rather than optimised away.

## 2. Browser inventory

`npx playwright install --only-shell` downloaded **818 MB** total:

| Component | Version | Note |
|---|---|---|
| `chromium_headless_shell-1243` | Chrome Headless Shell 153.0.8010.12 | the binary headless runs use — **working** |
| `firefox-1543` | Firefox 155.0 | built for **`firefox-debian-13-arm64`** — deps missing |
| `webkit-2359` | WebKit 26.6 | built for **`webkit-debian-13-arm64`** — deps missing |
| `ffmpeg-1011` | — | video support |

**Positive finding:** Playwright publishes explicit **Debian 13 arm64** builds for Firefox and
WebKit. This machine's architecture and distribution are a supported target, which removes the
forward-compatibility uncertainty that existed before Phase 0.

**Deviation, recorded honestly:** `--only-shell` restricts *which chromium variant* is installed; it
does **not** restrict the install to chromium. It therefore installed the default browser set (all
three browsers), 818 MB, against a Phase 0 estimate of ~150–250 MB for one browser. Nothing was
wasted harmfully — it made a complete three-browser verdict possible for free — but the estimate in
the plan was wrong and is corrected here.

## 3. Launch verdicts (measured, not inferred)

Each browser is actually launched and asked to render a page and return its text
(`npm run probe:browsers`).

| Browser | Verdict | Measurement | Remaining packages |
|---|---|---|---|
| **chromium** (headless shell) | **runs** | launch **1032 ms**, render **121 ms**, no extra flags required | 0 |
| firefox | fails | `libxcb-shm.so.0, libX11-xcb.so.1, libXrandr.so.2, …` (+18 more) | 84 |
| webkit | fails | `libgstreamer-1.0.so.0, libgmodule-2.0.so.0, libgtk-4.so.1, …` (+65 more) | 267 |

- Dependencies were resolved with Playwright's own resolver, `npx playwright install-deps --dry-run
  <target>` (read-only; non-zero exit when anything is missing) — deliberately not a hand-written
  package table, which would rot and could name packages that do not exist.
- Chromium was unblocked with **`npx playwright install-deps chromium-headless-shell`**: 90
  packages, 89 archives, 84.2 MB of downloads, ≈0.9 GiB installed (`xvfb` and X font packages
  dominate). The dependency set includes headed-mode support (xvfb), so it is a superset of strict
  headless needs.
- **No launch flags were required.** The sandbox flags Playwright passes by default
  (`--no-sandbox`, `--disable-dev-shm-usage`) were observed on the command line and the blocker was
  purely missing libraries, so `--disable-dev-shm-usage` is precautionary here rather than necessary.

## 4. Measured results

| Measurement | Value |
|---|---|
| INFRA-001 single run | **727 ms** (test) · 2261 ms (run) · 4716 ms wall clock including npm, banner and server startup |
| `--repeat-each=3` per-test times | run 1: 713, 719, 680 ms · run 2: 723, 687, 721 ms · run 3: 765, 692, 678 ms (**median ≈ 710 ms**) |
| `--repeat-each=3` run duration | 6504 / 6524 / 6540 ms, consistently ~6.5 s |
| Reliability | **9/9 passes across 3 consecutive runs · 0 retries · 0 flaky** |
| Isolation | each repeat asserts no `localStorage` marker from a previous execution; all 9 passed, so contexts are genuinely fresh |
| Green run artifacts | `run-manifest.json`, `results.json`, `test-results/.last-run.json` (Playwright-internal); **no screenshot, trace or video** |
| Failing run artifacts | `test-failed-1.png` (A2) + `error-context.md`; no trace, because `trace=on-first-retry` and `retries: 0` by design |
| Manifest failure summary | one truncated line (`Error: expect(locator).toBeVisible() failed`) — no diff or DOM dump in the shareable artifact |

This confirms the evidence strategy in both directions: green runs stay quiet, and failures produce
focused evidence. Verifying the failing path mattered — a policy that silently disabled all evidence
would have passed the green-run check too. It was probed with a deliberately failing temporary spec,
which was removed afterwards.

## 5. Exit criteria — final status

| # | Criterion | Status |
|---|---|---|
| 1 | `env-report.json` complete, with explicit `null`/`unsupported` | **met** |
| 2 | Minimal scaffold; dependency count stated | **met** — 0 runtime dependencies; 3 dev-only (`@playwright/test`, `@types/node`, `typescript`) |
| 3 | `tsc --noEmit` exits 0 | **met** |
| 4 | Chromium launch verdict recorded | **met** — chromium runs; firefox and webkit verdicts recorded as failing on defined, documented dependency gaps |
| 5 | `playwright test --project=chromium-desktop` exits 0 with INFRA-001 | **met** — exit 0, 1 passed |
| 6 | `--repeat-each=3` green with zero retries, three consecutive runs | **met** — 9/9, 0 retries, 0 flaky |
| 7 | Launch time and per-test duration recorded | **met** — see §4 |
| 8 | Required launch flags recorded | **met** — none required, explicitly |
| 9 | Isolation demonstrated; failure-only artifacts | **met** — isolation asserted on every repeat; green runs emit no failure evidence; failing runs emit screenshot + context |
| 10 | No external host referenced | **met** — only `127.0.0.1:4173` (repo-owned placeholder) |
| 11 | `verify` and `preflight` exist and pass | **met** — plus `catalog:report` |
| 12 | Findings document with viable/CI-only browsers and a "not proven" list | **met** (this document) |
| 13 | Hard-failure path documented | **met** and now superseded by the successful verdict |

**Phase 0 is complete.** All thirteen criteria are met.

## 6. Safety layers verified adversarially

Each layer was tested by attempting to defeat it, not merely by observing that it exists:

| Layer | Test | Result |
|---|---|---|
| Catalog verifier (static) | spec binding an unknown ID (`INFRA-999`) | **rejected** |
| Catalog verifier (static) | artifact force-staged into git | **rejected** (both the artifact-directory and archive rules fired) |
| Run planner + `grepInvert` | production plan | ineligible tests excluded **and listed with reasons**; 0 runnable tests; no browser launched |
| Runtime guard | `INFRA-001` under production config | **throws** `PolicyViolationError`; allowed locally |
| Runtime guard | test with no ID, and test with an unknown ID | **throws** in both cases |
| Risk engine | mutating test marked `productionSafe` | **throws** — cannot be expressed |
| Risk engine | read-only test with `created` side effect, in production | **refused** |
| Risk engine | destructive test without opt-in | **refused** in a mutable environment |
| Configuration | production without acknowledgement / without host allowlist | **`ConfigurationError`** with a specific message for each |

## 7. What is NOT proven

- **Firefox and WebKit locally.** Both need system packages (84 and 267). They are deferred by
  decision, not by failure.
- **Headed mode.** Only headless shell is installed; `--only-shell` does not include the full
  Chromium build.
- **Video recording.** `ffmpeg` is present but video is off by policy and untested.
- **Multi-worker parallelism.** `workers: 1` is deliberate Phase 0 conservatism; with 2.24 GiB of
  available memory, the safe ceiling is unmeasured.
- **Tracing under retries.** `trace=on-first-retry` cannot trigger while `retries: 0`; the trace
  artifact path is therefore unexercised.
- **Real networking, cross-origin behaviour, and authentication reuse.**
- **Cohabit itself.** Nothing in this repository has contacted it, by design.

## 8. Recommendations carried into Phase 1

1. Keep the enabled project set at **chromium-desktop** until Firefox/WebKit are unblocked. Enabling
   a browser this machine cannot start would produce failures that describe the environment rather
   than the product; the run banner already warns when that is about to happen.
2. **Firefox and WebKit are deferred to a remote/CI execution environment** — decided in
   [ADR-0001](decisions.md) and enforced in `configuration/projects.ts`, so local runs are
   chromium-only and the matrix cannot silently contradict the decision. Installing them locally
   remains a documented one-command reversal if cross-browser work moves earlier than planned.
3. Timings are stable enough to revisit `workers` and timeouts with measured data rather than
   guesses; the ~2.24 GiB memory ceiling is the binding constraint.
4. Known gaps to close later: `os.cpus()` exposes no model string on aarch64 (reported as `unknown`),
   and user-namespace capability is unreadable here, so a future Chromium sandbox problem could not
   be attributed confidently.
