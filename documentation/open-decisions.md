# Open decisions

Decisions tracked until they are either resolved or closed. Each is pinned here so that settling one
is a recorded act rather than an implicit one, and so a fresh reader knows these values are (or were)
provisional. The QA Lab is standalone: nothing here depends on a real external system-under-test, and
target-dependent decisions stay deferred (ADR-0021) rather than open against a future integration.

Nothing in this file changed any safety rule. Each item is noted where it shows up in practice
(warnings, docs, or the pipeline) so the decision has somewhere to land once made. Resolved items
remain listed here with their resolution and date.

---

## Open decision 1 — Artifact retention window

- **RESOLVED (2026-09-19) — ADR-0022.** Retention is 14 days for the standalone Lab (A0/A1 metadata
  always; A2 failure evidence on failure only), the value the pipeline already uses. It is re-reviewed
  at whichever occurs first: the first run targeting a real external system-under-test, or 30 days of
  routine CI runs. Until then the standalone Lab's evidence volume is tiny and does not force a change.

## Open decision 2 — Repository visibility

- **RESOLVED (2026-09-19) — ADR-0022.** The repository is **private**. Run manifests are A0/A1 and
  shareable, but a private QA Lab has no reason for public visibility, and privacy keeps downloaded
  artifacts legible only to the operator and collaborators. The unchanged rule stands: A3-secret
  evidence (traces, storageState, HAR, video) is never uploaded regardless of visibility — see
  `documentation/ci.md`.

## Open decision 3 — Host allowlist for mutable environments

- **RESOLVED (2026-09-15) — ADR-0006.** `COHABIT_ALLOWED_HOSTS` is now mandatory for *every*
  non-local environment (test, staging, beta and production); a missing or mismatched allowlist is a
  `ConfigurationError` in `configuration/env.ts`, enforced by HEALTH-003 and INFRA-013 and documented in
  `documentation/decisions.md`. `local` remains the single documented exception, and only while the
  resolved target is the QA Lab placeholder origin (a wrong value at that origin cannot reach a real
  system), reporting a mismatch as a warning rather than refusing; aimed at any other host, `local`
  requires a matching allowlist like every non-local environment.

## Open decision 4 — CI provider

- **RESOLVED (2026-09-19) — ADR-0022.** The provider is **GitHub Actions** on a GitHub-hosted
  `ubuntu-latest` (Linux x64) runner, which supports chromium, Firefox and WebKit natively
  (ADR-0001). What ADR-0001 recorded as an assumption is now a decision. The pipeline stays
  provider-agnostic at the npm-script layer (`npm run ci`), so switching remains a thin wrapper,
  not a rewrite.

## Open decision 5 — Validating the health-assertion baseline against a real target

- **Currently:** `HEALTH-001` and `HEALTH-002` assert a non-empty title, exactly one level-1
  heading, a visible `main` landmark, at least one control, a clean console and no failed requests.
  Each is proven able to fail (`INFRA-015`), but they are expectations about an application the QA
  Lab has never seen.
- **Why it is open:** the assertions are only *correct* once Cohabit's real markup is observable.
  A real application may legitimately use several `h1`s, or fail a request for a benign reason
  (a blocked third-party script), which would produce a false health failure.
- **When it must be settled:** at the first real connection, before any health result is treated as
  evidence about the target. `documentation/health-readiness.md` classifies every assertion as
  verified, partially verified, unverified or blocked, and names the two most likely false alarms.
- **How it settles:** amend the catalog entry and `helpers/health-probe.ts` together, and record the
  amendment here, so the change is a decision rather than drift.

## Open decision 6 — SEC-001 security-baseline calibration against a real target

- **Currently:** `SEC-001` asserts a security-header baseline (CSP, HSTS, X-Frame-Options,
  X-Content-Type-Options, Referrer-Policy, cookie attributes) by resolving `/security-headers` from
  the configured base URL. Its expected values are calibrated against the repository-owned
  placeholder's own headers, so today it is scoped to `local/test/staging/beta` and is **not**
  production-eligible (`productionSafe: false`). The production run plan is pinned to exactly
  `HEALTH-001..003` by `INFRA-013`.
- **Why it is open:** running a placeholder-calibrated security baseline against a real Cohabit
  origin would assert an invented posture about an application nobody has seen — a fabricated
  contract, and a false health failure the first time `/security-headers` 404s. The headers a real
  Cohabit deployment legitimately serves (and the CSP it must allow) are unknown.
- **When it must be settled:** at the first real connection, once a target supplies a real
  `/security-headers` surface (or the real deployments' documented response headers), before any
  security result is treated as evidence about the target.
- **How it settles:** reinstate `production` in SEC-001's declared environments and set
  `productionSafe: true` only after the asserted baselines match the target's own headers, and record
  the amendment here so the change is a decision rather than drift.

---

Opened 2026-09-15. Items 1, 2 and 4 were resolved on 2026-09-19 (ADR-0022). Items 5 and 6 remain
deferred by ADR-0021 under the standalone scope — they have no external target to calibrate against,
and they are deliberately not Phase 4 inputs.