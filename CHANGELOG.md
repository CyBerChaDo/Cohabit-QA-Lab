# Changelog — Cohabit QA Lab (standalone)

## [1.0.0] — v1 freeze

- **Test harness & safety model:** catalog with stable IDs and dual coverage reporting;
  three-layer production-safety enforcement (plan exclusion, runtime guard, verifier);
  fail-closed configuration, artifact policy, and an evidence history store with a
  single-writer boundary.
- **Guided First-Run:** dashboard First-Run section with readiness checklist and the single
  approved local Chromium smoke trigger (`POST /api/run/smoke`), atomic lock with stale
  recovery, operator cancel (`POST /api/run/smoke/cancel`), 300s server timeout, retained
  terminal status, and endpoint contract pinned by `OPS-004`; the operator guide documents it.
- **QA intelligence / analytics:** trend reporting, defect export, backup/restore, metrics
  store + alerting, failure clustering, flake analytics, SLO/defect-density analytics,
  trend-threshold policy, deterministic recommendations, risk/anomaly views, and failure
  recurrence — all deterministic, local-first, read-only dashboard panels (EN/FR).
- **Reliability, security, accessibility, performance, CI/CD, visual QA:** parallel-safety
  hardening; git-history secret scanning; dependency audit in the static gate;
  dependency-free accessibility collectors plus First-Run live-region fixes; synthetic,
  real-data, and dashboard-route performance harnesses (advisory, on-demand); GitHub Actions
  pipeline with pinned runner and A0/A1-only uploads; thresholded visual regression against
  committed reference snapshots.
- **Verification status:** VERIFIED (local release-candidate gate) — see the authoritative record in
  `documentation/phase-status.md` (Phase 16 final close-out): typecheck/preflight/verify/OPS-004 9/9/
  qa:all 271 total (267 passed, 4 failed = only the four known visual divergences)/
  perf trio/audit:deps 0 vulns/diff-check/manual dashboard pass/reproducibility all PASS.
- **GitHub Actions:** run 36979733180 on commit `efd6c67235bd5fd0b31aaa1c512344d46fb1c432` — 747 passed, 12 failed
  (the 12 failures are the four known visual divergences across Chromium, Firefox, and WebKit:
   RESP-002, VISUAL-002 default, VISUAL-002 details-expanded, VISUAL-002 echo-submitted);
  CI is NOT green — the release remains on v1.0.0 freeze with documented known limitations;
  no new functional regression was found; snapshots/tests were intentionally unchanged.
- **Known limitations:** four local-vs-CI visual divergences remain (`RESP-002`,
  `VISUAL-002` default, `VISUAL-002` details-expanded, `VISUAL-002` echo-submitted —
  environment divergence; snapshots intentionally unchanged); Firefox/WebKit execute in
  CI/remote only, never locally; 11 catalog entries remain manual/blocked with
  machine-checkable gates; real-world use on external projects is intentionally outside
  this v1 freeze and may justify v2 only on genuinely proven gaps.
