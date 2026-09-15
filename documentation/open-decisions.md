# Open decisions

Decisions that are unresolved because the information they depend on does not exist yet — chiefly a
real Cohabit connection, a chosen CI provider, or a repository remote. They are pinned here so that
settling one is a recorded act rather than an implicit one, and so a fresh reader knows that these
values are provisional today.

Nothing in this file changed any safety rule. Each item is noted where it shows up in practice
(warnings, docs, or the pipeline) so the decision has somewhere to land once made.

---

## Open decision 1 — Artifact retention window

- **Currently:** 14 days, stated provisionally in `documentation/ci.md` for GitHub Actions.
- **Why it is open:** no real system has been targeted, so no retention has mattered yet. The
  14-day figure is a placeholder chosen to be safe, not a decision grounded in how much A0/A1/A2
  evidence a real Cohabit run will produce.
- **What depends on it:** pipeline storage costs, and how long failure evidence remains available
  for triage of a real system.
- **When it must be settled:** before the pipeline reliably targets a non-local Cohabit
  environment, so evidence folding is agreed in advance.

## Open decision 2 — Repository visibility

- **Currently:** no remote (ADR-0001 records this). Nothing is pushed anywhere, and `npm run verify`
  fails if an artifact or environment file is ever tracked.
- **Why it is open:** the audience for this repository (and therefore for its run manifests, which
  are A0-public) has never been decided.
- **Question:** if the repository gains a remote, is it public or private?
- **Consideration that does not change:** A3-secret evidence (traces, storageState, HAR, video) is
  never uploaded regardless of visibility — see `documentation/ci.md`.

## Open decision 3 — Host allowlist for mutable environments

- **RESOLVED (2026-09-15) — ADR-0006.** `COHABIT_ALLOWED_HOSTS` is now mandatory for *every*
  non-local environment (test, staging, beta and production); a missing or mismatched allowlist is a
  `ConfigurationError` in `configuration/env.ts`, enforced by HEALTH-003 and documented in
  `documentation/decisions.md`. `local` remains the single documented exception (a wrong value there
  cannot reach a real system) and reports a mismatch as a warning rather than refusing.

## Open decision 4 — CI provider

- **Currently:** assumed to be GitHub Actions, explicitly recorded as an assumption not a decision
  in ADR-0001. The pipeline is provider-agnostic (`npm run ci` composes npm scripts) so switching is
  a thin wrapper, not a rewrite.
- **Why it is open:** the repository has no remote and no provider was chosen.
- **When it must be settled:** before the pipeline can run unattended against a real environment.

---

Date recorded: 2026-09-15. These are tracked in the Phase 2 foundation because the first real
Cohabit run makes each of them binding; settling them stays out of scope until that run is actually
possible.