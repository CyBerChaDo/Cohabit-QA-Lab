# Operator guide

This guide is for the person who runs the QA Lab and reads its results — no programming required.
It explains what the dashboard shows, how to open it, how to run the tests, and how to read the
result honestly.

## What the QA Lab is

The QA Lab is a separate quality-assurance system that tests **Cohabit from the outside**, using a
real browser. Cohabit itself lives in a different repository and **is not connected yet**. Right now
everything the QA Lab runs targets its own placeholder page (`http://127.0.0.1:4173`) — a small,
deliberately simple test page that exists so the harness can be proven sound before it is pointed at
anything real. The dashboard makes that boundary visible on every screen.

Three facts shape everything you will see:

1. The suite only ever tests what the current target allows. Production, if ever configured, is
   restricted to read-only health checks **structurally** — a mutating test cannot run there, no
   matter how it is invoked.
2. Evidence is treated as sensitive. The dashboard only ever shows what this environment's artifact
   policy permits, and it only serves proof files (screenshots, logs) that the most recent run
   explicitly recorded.
3. A green run proves the checks passed; it does not prove Cohabit works. Coverage counts what the
   QA system tracks, not everything a product should do.

## Opening the dashboard

```bash
npm run dashboard
```

Open the address printed on startup in any browser on the same machine —

```
http://127.0.0.1:4180
```

The dashboard is **local** and **read-only for QA data and evidence**: it presents what the
QA Lab already recorded and never edits, invents, or deletes it. It has exactly one narrowly scoped
exception — the deliberate **First-Run** smoke trigger described below, which runs only the single
approved local Chromium smoke configuration against the placeholder target. It never runs arbitrary
tests, never starts any other browser, accepts no commands, URLs, or arguments from the operator,
and never contacts Cohabit. Press `Ctrl+C` in the terminal that started it to stop it. If another program is
already using the port, set a different one:

```bash
DASHBOARD_PORT=4181 npm run dashboard
```

## Running the tests

Runs are deliberate, visible acts. Most runs happen here, in the terminal, but the dashboard also
offers one deliberate in-dashboard act: the **First-Run** smoke trigger. The three commands you will use most:

| Command | What it does |
|---|---|
| `npm run qa:all` | The full suite configured for this machine (the definitive run) |
| `npm run qa:smoke` | The smoke suite only (chromium, no configuration needed) |
| `npm run visual:update` | Regenerate visual regression reference snapshots after intentional visual changes |
| `npm run report` | Print the latest run's report in the terminal |

After a run, refresh the dashboard (`F5`). Every figure is read live from the run's own records, so
the latest run panel always shows the newest evidence.

Useful checks before a run:

| Command | What it does |
|---|---|
| `npm run preflight` | What a run would do right now, without running anything |
| `npm run probe:browsers` | Record which browsers can actually start on this machine |

### First-Run smoke trigger (in the dashboard)

The dashboard's **First Run** section guides a first smoke run without the terminal. It is the one
exception to dashboard read-only operation, and it is tightly scoped by design:

- **Readiness checklist.** The trigger stays disabled until all four checks pass: the placeholder
  target is reachable and valid, no other run is in progress, Chromium is available on this machine,
  and the execution plan is valid. A stale lock left by a crashed process is detected and recovered
  automatically.
- **Fixed, non-parameterized.** The trigger runs only the approved local Chromium smoke
  configuration — the same suite as `npm run qa:smoke`. There is no way to choose a project,
  browser, URL, or argument from the dashboard.
- **Local only.** It runs bound to the local dashboard against the safe placeholder target. This
  mechanism is never a production execution path: production remains structurally limited to
  read-only health checks, and the trigger cannot aim anywhere else.
- **Cancellable with a timeout.** You can cancel a running smoke run from the dashboard. If a run
  hangs, the server stops it after 300 seconds.
- **Terminal status is retained.** After completion, cancellation, or timeout, the run's final
  status stays visible in the First-Run section until the next run replaces it.
- **Normal reporting path.** A finished dashboard-triggered smoke run flows through the same
  run-manifest and history recording as a terminal run, so it appears in **Latest run**, **History**,
  **Trend**, and **Quality Intelligence** like any other run. Refresh the dashboard (`F5`) to see it.

## Reading the dashboard

**Status cards** — QA Lab status, the latest run's result (passed x of y), automation coverage
(how many of the tracked checks actually execute), and the current target (placeholder unless a real
URL has been supplied).

**Latest run** — the run id (the identifier of that specific run), when it started and how long it
took, the environment targeted, the pass/fail/timed-out/skipped/interrupted/flaky counts, plus the
completeness verdict: a run that did not report every intended test is labelled incomplete, and a
run whose plan coverage did not match what executed is labelled as a coverage gap. Both are alerted
in red rather than hidden.

**Failures and interruptions** — each failed or timed-out check with the single-line failure reason
and links to the evidence (screenshot/log) that run actually recorded.

**Coverage** — total QA coverage vs automation coverage, broken down by status (automated, manual,
planned, blocked) and by domain. "Not yet automated" is a coverage gap, reported separately from
policy exclusions, so the two are never confused.

**History** — every recorded run, newest first, with outcome, totals and notes. Click any row to
inspect that run's full detail. Cumulative totals cover execution runs only; zero-test invocations
are kept as evidence but never counted as runs.

**Browsers** — the recorded verdict "does this browser launch here". Local runs are limited to
chromium by recorded decision; firefox and webkit are assigned to the remote/CI host, where their
system dependencies are installed.

**Environment** — the machine the QA Lab runs on, recorded by `npm run inspect:env`.

**Next run configuration** — what the QA Lab is configured to target for the *next* run (from
`.env.example` variables), any configuration warnings, and what a run would do right now via the
plan (eligible checks, excluded-by-policy count, projects and browsers, and the matrix-based
execution estimate).

**Quality Intelligence** — the read-only analytics section derived from the recorded runs: SLO status
and error budget, the trend threshold / rollback-review policy signals (baseline vs current,
threshold breaches, rollback-review state) and the failure gate, the deterministic per-test risk
scores and anomaly detection, and the cross-run failure-recurrence table (NEW / RECURRING /
RECOVERED). Everything shown here is computed read-only from recorded evidence; this panel never
starts a run and never contacts anything.

### Reading signal states (unseeded vs corrupt)

Every Quality Intelligence signal carries a three-state envelope. The dashboard renders each state
differently so you can tell them apart:

- **Available** — the signal resolved. Its content may legitimately be empty (e.g. zero failure
  clusters is a valid result).
- **Unseeded** (`available: false, unseeded: true`) — the signal's evidence has never been
  recorded or configured. This is a healthy "nothing yet" state, not a fault. Example: no
  `cluster-index.json` exists because no failures have been clustered yet.
- **Corrupt** (`available: false, unseeded: false`, with an error message) — the evidence exists
  but could not be read: the file is present but malformed or unreadable. This IS a fault, and
  the message names the artifact to fix (e.g. "cluster-index.json is corrupt or unreadable").

**Required signals** (policy, failure gate, SLO, trend) gate the whole panel: if any of them is
corrupt, the panel shows an unavailable state rather than a partial view. **Advisory signals**
(failure clusters, recurrence, alerts, metrics, recommendations, risks, anomalies) degrade
individually: one corrupt advisory artifact shows as a degraded banner naming that signal, while
the rest of the panel stays available. The client never invents a verdict when a signal is
unavailable — it renders the existing empty/degraded presentation.

### Recording metrics and checking alerts

Metrics are recorded deliberately, one run at a time, after a finished suite run:

- `npm run metrics:record` appends the latest verified run to the store at `reporting/metrics/`
  (one record file per run plus the store index). It needs a finished run manifest and browser
  verdicts present — run the suite and `npm run probe:browsers` first. Recording the same run twice
  is refused safely; records are append-only and never overwritten.
- `npm run metrics:alerts` evaluates the rules in `reporting/metrics/rules.json` against the latest
  record, writes any firings to `reporting/metrics/alerts/`, and prints them. It exits 0 normally
  and 1 on a corrupt store — or, only when you set `METRICS_ALERT_FAIL_ON_CRITICAL=1`, when a
  critical rule fires. Delivery is local-only files; nothing leaves the machine.
- The dashboard's Metrics History panel reads this same store. Before anything is recorded it shows
  an empty-state note instead of inventing data.

**Visual regression** — the read-only visual-regression section: deterministic harness states
(default, details-expanded, echo-submitted) are compared against committed, operator-reviewed
reference snapshots under `tests/**/*-snapshots/`. The visual preparation helper freezes animations
and transitions and hides the caret before each capture to ensure determinism. Thresholded
pixel-diff comparisons (`expect(page).toHaveScreenshot`) flag regressions that change rendering
without breaking functional assertions. Operator-reviewed snapshots are committed; runtime
mismatch PNGs stay gitignored as A1 evidence. Use `npm run visual:update` to regenerate
snapshots after intentional visual changes.

`npm run visual:update` only covers the browsers **this machine** can start, which is chromium
alone. The Firefox and WebKit reference images can only be produced on a Linux CI runner, so
there is a separate **Visual baselines** workflow that you start by hand from the GitHub Actions
tab. It never runs on its own, it produces the images and uploads them for you to download, and
it commits nothing. Review each new image before copying it into `tests/smoke/`, because a bad
image becomes the "correct" result for every later run. `documentation/ci.md` has the full
step-by-step procedure.

## Honest reading of a result

- **Green run** = every check that was *planned* passed, the run was complete, and coverage
  reconciled with the plan. The run against the placeholder still only proves the harness — that is
  the point of the placeholder banner.
- **Red run** = at least one check failed or timed out, or the run was incomplete/interrupted.
  Read the failure section before assuming anything: some failures describe the environment (for
  example "browser could not launch") rather than the product.
- **"No run yet"** = the evidence file has never been produced. It is not a result.
- **Policy violations** = a test's failure message matched the policy-violation pattern; these are
  alarmed red because they indicate an attempt to run a mutating check where it is not allowed.

## What is NOT done yet (and how this ends when it is)

- **No Cohabit connection.** Every run targets the placeholder. To connect, the real base URL, the
  sign-in flow and the role model must be supplied; the configuration layer already validates that
  nothing aims at Cohabit by accident. See `documentation/cohabit-integration-prerequisites.md`.
- **No cloud, no scheduler, no notification service.** Runs are deliberate, visible acts; unattended
  scheduling is not part of the standalone Lab (ADR-0021). CI is running and **verified on a real
  GitHub Actions runner**: run `35365221584` at commit `7e82ebd` ended SUCCESS on the `ci` host,
  where firefox and webkit join chromium — see `documentation/ci.md`.
- **Not all checks are automated.** 9 of the 47 catalogued checks are planned/manual/blocked (all
  need a real Cohabit connection); they are listed under Coverage so the gap stays visible.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `npm run dashboard` fails on the port | Another process is using 4180; use `DASHBOARD_PORT=4181 npm run dashboard` |
| Dashboard shows "Run configuration is unavailable" | An environment variable is set that the config layer refuses (see the message, and `.env.example` for the allowed values); run `npm run preflight` to see the same error, fix the variable, then restart the dashboard |
| Dashboard shows a history error | The evidence history store is corrupt or unreadable; it fails closed on purpose. `npm run history:report` gives the exact artifact; `npm run history:repair -- --apply` removes only dangling entries (never malformed ones) |
| A "Latest run" panel is empty after running | The run has not finished writing, or `npm run report` reached a different working directory — the dashboard and scripts read `artifacts/` relative to the repository root |
| Evidence links open nothing | Links are only active for the *latest* run (older runs' evidence is deliberately not served); the path is still listed so the proof can be browsed in `artifacts/` |
| First-Run shows "Not ready" | One of the four readiness checks is failing: the placeholder target is unreachable, Chromium cannot start here (run `npm run probe:browsers`), or the execution plan is invalid (run `npm run preflight` for the reason). This is a readiness failure — nothing was started. Fix the failing check, then reload the dashboard |
| Smoke trigger returns 409 | Either the dashboard was not ready when you pressed the button, or another run is already in progress (only one run at a time is allowed). A readiness failure means a precondition was unmet; a concurrent-run conflict means a run is active — wait for it to finish or cancel it from the First-Run section, then try again |
| First-Run status shows "failed: interrupted (owner process gone)" | The dashboard or its smoke run died mid-run (crash or restart), so nothing is running even though the retained status still says so. Just press the trigger again: a dead owner's lock is detected as stale and recovered automatically, and the fresh run overwrites the retained status |
| Trigger stays conflicted (409) with no run visibly active | A lock file is held but no run exists. First press cancel in the First-Run section (this clears locks the dashboard owns but no longer tracks). If it still reports a conflict, the lock file itself is unreadable and the dashboard will deliberately not touch it — as a **last resort** delete `/tmp/qa_run.lock` and `/tmp/qa_run_metadata.json`, then reload and trigger again. These files hold only a process id and run status (no evidence), and the next run recreates them |
| Dashboard reports an unreadable run, manifest, or metrics file | Fail-closed display is the intended behavior — the panel states what is missing or malformed instead of guessing. Never hand-edit files under `artifacts/` or `reporting/metrics/`; re-run the suite (and `npm run probe:browsers` for the browser report) to regenerate them. History repair (`npm run history:repair -- --apply`) removes only dangling entries, never malformed ones; recording the same run twice into the metrics store is refused, never overwritten |

## Where results live

| What | Where |
|---|---|
| Latest run report (machine-readable) | `artifacts/run-manifest.json` |
| All recorded runs | `artifacts/history/` (one file per run + `index.json`) |
| Browser verdicts | `artifacts/env/browser-launch-report.json` |
| Environment report | `artifacts/env/env-report.json` |
| Run evidence (screenshots, logs) | under `artifacts/`, reachable from failed checks when recorded |
| Metrics store (append-only, committed) | `reporting/metrics/` — one record per run plus the store index; alert firings under `reporting/metrics/alerts/` |

These are git-ignored by design: evidence is sensitive and is never committed.