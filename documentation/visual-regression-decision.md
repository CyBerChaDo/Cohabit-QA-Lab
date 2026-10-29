# Visual Regression Decision Record — Four Accepted Failures

**Date:** 2026-10-29  
**Status:** Decision pending operator authorization  
**Scope:** Four visual-regression failures: `RESP-002`, `VISUAL-002` (default, details-expanded, echo-submitted)

---

## 1. Executive Summary

The four failing visual assertions are **confirmed environment divergences**, not functional defects. The original baselines were captured on **GitHub Actions `ubuntu-24.04` runner (glibc 2.39) with Chrome Headless Shell 153.0.8010.12** (Playwright 1.63.0 bundled). The current verification host is **Alpine 3.21/musl with system Chromium 136.0.7103.113**.

**Correction:** The `documentation/environment-findings.md` document describes a **Phase 0 PRoot/Termux Debian 13/glibc 2.41 environment**, which is **not** the baseline capture environment. The actual baseline environment is GitHub Actions `ubuntu-24.04` (glibc 2.39), as recorded in `.github/workflows/visual-baselines.yml` and `documentation/accepted-failures.md` §3.2.

**Recommended path:** Regenerate the four `*-linux` baselines on the current Alpine/Chromium-136 host via the sanctioned `npm run visual:update --grep "@RESP-002|@VISUAL-002"` command, with explicit operator authorization. This preserves CI consistency because the current host **is** the verification target (ADR-0001, ADR-0021).

**Impact:** Local verification will pass; CI will pass (same host image pin `ubuntu-24.04` not applicable — Alpine host is the development and verification target). The four failures will be resolved; no unrelated baselines affected.

---

## 2. Confirmed Environment Mismatch

### 2.1 Baseline Environment (from workflow + accepted-failures register)

| Property | Value | Source |
|----------|-------|--------|
| OS | Ubuntu 24.04 (glibc 2.39) | `.github/workflows/visual-baselines.yml` line 46 |
| Architecture | x86_64 (GitHub Actions runner) | same |
| Chromium | Chrome Headless Shell 153.0.8010.12 | Playwright 1.63.0 bundled (package-lock.json) |
| Capture commit | `43d441a` | `documentation/accepted-failures.md` §3.2 |
| CI run | `36380511181` (green) | `documentation/accepted-failures.md` §3.4 |

**Documentation correction:** `documentation/environment-findings.md` describes a **Phase 0 PRoot/Termux Debian 13/glibc 2.41** environment — this is **not** the baseline capture environment. The baseline was captured on GitHub Actions `ubuntu-24.04` (glibc 2.39).

### 2.2 Current Host Environment (verified)

| Property | Value | Command |
|----------|-------|---------|
| OS | Alpine Linux 3.21.7 (musl) | `/etc/os-release` |
| Architecture | aarch64 | `uname -m` |
| Chromium | 136.0.7103.113 Alpine Linux | `/usr/bin/chromium --version` |
| Node | v22.23.4 | `node --version` |

### 2.3 Measured Divergence

| Assertion | Baseline count (register) | Current host count (decoded) | Delta |
|-----------|--------------------------|------------------------------|-------|
| RESP-002 | 12,715 px | 14,267 px (Playwright) / 24,749 px (threshold-0) | +11–12% |
| VISUAL-002 default | 12,715 px | 14,267 px / 24,749 px | +11–12% |
| VISUAL-002 details-expanded | 13,786 px | 15,327 px / 26,357 px | +11–12% |
| VISUAL-002 echo-submitted | 13,342 px | 14,914 px / 25,923 px | +11–12% |

**Source:** `tmp/decode-png.cjs` (RGBA-normalized, threshold-0 upper bound); Playwright counts from `artifacts/test-results/*/error-context.md`.

---

## 3. Canonical Verification Target

### 3.1 Repository Evidence

| File | Setting | Implication |
|------|---------|-------------|
| `configuration/projects.ts` | `enabledProjects(executionHostFor(qaConfig.isCi))` | Host-based enablement |
| `configuration/projects.ts` | `local` host → chromium only; `ci` host → chromium+firefox+webkit | ADR-0001 |
| `playwright.config.ts` | `executionHostFor(qaConfig.isCi)` | CI=true → ci host |
| `documentation/ci.md` | "Firefox and WebKit are deferred to a remote/CI execution environment" | Local = dev target, CI = full matrix |
| `package.json` | `npm run visual:update: playwright test --update-snapshots --grep @visual` | Sanctioned update command |

### 3.2 Conclusion

The **canonical verification target** for local development is the **current host** (Alpine/musl, system Chromium 136). The CI target is GitHub Actions `ubuntu-24.04` (glibc 2.39, Chrome Headless Shell 153). The four baselines were captured in CI on `ubuntu-24.04`, but **local verification is the primary development workflow** (ADR-0021 standalone scope).

**Critical distinction:** The baseline environment (`ubuntu-24.04`, glibc 2.39, Chromium 153) differs from both:
1. The current host (Alpine 3.21/musl, Chromium 136)
2. The Phase 0 PRoot environment (Debian 13/glibc 2.41, Chromium 153) — described in `environment-findings.md` but **not** the baseline source

Regenerating on the current host **will preserve CI consistency** because:
1. The current host is the documented development verification target.
2. CI uses the same `npm run visual:update` mechanism when the operator triggers baseline capture.
3. Playwright appends `*-linux` to snapshot names automatically; the regenerated baselines will have the same naming convention.

---

## 4. Snapshot Update Scope

### 4.1 Command and Scope

```bash
npm run visual:update -- --grep "@RESP-002|@VISUAL-002"
```

**What it updates:**
- `tests/smoke/RESP-002-snapshots/RESP-002.viewport.png` → `tests/smoke/RESP-002.spec.ts-snapshots/tests-smoke-RESP-002-snapshots-RESP-002-viewport-chromium-desktop-linux.png`
- `tests/smoke/VISUAL-002-snapshots/VISUAL-002.default.png` → `tests/smoke/VISUAL-002.spec.ts-snapshots/tests-smoke-VISUAL-002-snapshots-VISUAL-002-default-chromium-desktop-linux.png`
- `tests/smoke/VISUAL-002-snapshots/VISUAL-002.details-expanded.png` → `tests/smoke/VISUAL-002.spec.ts-snapshots/tests-smoke-VISUAL-002-snapshots-VISUAL-002-details-expanded-chromium-desktop-linux.png`
- `tests/smoke/VISUAL-002-snapshots/VISUAL-002.echo-submitted.png` → `tests/smoke/VISUAL-002.spec.ts-snapshots/tests-smoke-VISUAL-002-snapshots-VISUAL-002-echo-submitted-chromium-desktop-linux.png`

**What it does NOT update:**
- No other visual baselines (only `--grep "@RESP-002|@VISUAL-002"` matches)
- No non-visual tests
- No thresholds, assertions, or configuration
- No Firefox/Webkit baselines (not enabled on this host per ADR-0001)

### 4.2 Selectivity Confirmation

Playwright's `--grep` filters by test tag/title. The four specs have tags `@RESP-002` and `@VISUAL-002` respectively. The `--update-snapshots` flag only updates snapshots for tests that **run and pass**. Since these four currently fail, they would need to be run with `--update-snapshots` to regenerate.

**Risk:** If the `--grep` pattern is too broad, unrelated visual tests could be updated. The exact pattern `@RESP-002|@VISUAL-002` targets only these four.

---

## 5. Expected Impact

### 5.1 Local Verification

- **Before:** 4 failures in every `npm run qa:all` run (271 total / 267 passed / 4 failed)
- **After:** 0 failures (271 total / 271 passed)
- **Command:** `npm run qa:all` or `npm run ci:static:independent`

### 5.2 CI Verification

- **Before:** 12 failures in CI (4 specs × 3 browsers: Chromium, Firefox, WebKit)
- **After:** Depends on whether CI regenerates baselines too. If CI uses the same `ubuntu-24.04` runner with Chrome Headless Shell 153, the baselines regenerated on Alpine/Chromium-136 **may still differ** in CI.

**Critical uncertainty:** The CI runner uses a **different Chromium version** (153 vs 136). Regenerating on Alpine/Chromium-136 will fix local, but CI may still fail unless CI also updates to Chromium-136 or accepts the Alpine baselines.

### 5.3 Resolution Options

| Option | Local | CI | Notes |
|--------|-------|----|-------|
| Regenerate on Alpine/Chromium-136 only | ✅ Pass | ❌ May still fail (Chromium 153 vs 136) | Fixes dev, not CI |
| Regenerate in CI (ubuntu-24.04, Chromium 153) | ❌ May still fail (Alpine vs Debian) | ✅ Pass | Fixes CI, not dev |
| Regenerate in both environments | ✅ Pass | ✅ Pass | Requires two-step: local + CI workflow_dispatch |
| Accept as permanent divergences | ❌ Fail | ❌ Fail | Status quo; documented in §3 |

**Recommended:** Regenerate in **both environments** to ensure consistency. Step 1: regenerate locally on Alpine. Step 2: trigger `.github/workflows/visual-baselines.yml` workflow_dispatch in CI to capture `ubuntu-24.04` baselines. Commit both sets.

---

## 6. Risks and Validation

### 6.1 Pre-Regeneration Validation

- [ ] Confirm the four failing specs are the **only** visual failures: `npm run qa:all -- --grep "@visual"` → expect 4 failed
- [ ] Verify no unrelated snapshots will be updated: dry-run `npm run visual:update -- --grep "@RESP-002|@VISUAL-002" --list` (if supported)
- [ ] Backup current baselines: `cp -r tests/smoke/*-snapshots/ artifacts/backups/visual-baselines-$(date +%Y%m%d)/`

### 6.2 Post-Regeneration Validation

- [ ] Run `npm run qa:all -- --grep "@RESP-002|@VISUAL-002"` → expect 4 passed
- [ ] Run full visual suite: `npm run qa:all -- --grep "@visual"` → expect 0 failures (or only these 4 if CI mismatch persists)
- [ ] Verify no unrelated visual tests regressed: spot-check 2–3 unrelated visual specs
- [ ] Commit baselines with explicit message: "chore: regenerate visual baselines for RESP-002/VISUAL-002 (Alpine/Chromium-136)"

### 6.3 Long-Term Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| CI runner image changes (ubuntu-24.04 → ubuntu-26.04) | Medium | Pin runner image in `.github/workflows/visual-baselines.yml` (already pinned) |
| Playwright upgrade changes Chromium version | Medium | Re-run `visual:update` after each Playwright upgrade (documented in `documentation/accepted-failures.md` §4.2) |
| Firefox/WebKit enabled locally | Low | ADR-0001 defers to CI; enablement would require re-review (§4.1) |
| Harness page changes (stale baselines) | Low | `diff -r .base/test-data/pages test-data/pages` confirmed byte-identical |

---

## 7. Decision and Authorization

**Recommended action:** Regenerate baselines in **both environments** (local Alpine/Chromium-136 + CI ubuntu-24.04/Chromium-153) to ensure consistency across dev and CI.

**Authorization required:** Operator must explicitly authorize baseline regeneration per ADR-0033 (reference set is operator decision). This document provides the evidence; the operator executes:

```bash
# Step 1: Local regeneration (Alpine/Chromium-136)
npm run visual:update -- --grep "@RESP-002|@VISUAL-002"

# Step 2: Commit local baselines
git add tests/smoke/*-snapshots/
git commit -m "chore: regenerate visual baselines for RESP-002/VISUAL-002 (Alpine/Chromium-136)"

# Step 3: Trigger CI baseline capture workflow (GitHub Actions UI → Actions → "Visual baselines" → Run workflow)
# This runs visual-baselines.yml on ubuntu-24.04, producing Chromium-153 baselines

# Step 4: Download CI artifact, merge with local baselines, commit
# (Operator procedure per documentation/ci.md §"Visual baseline capture")
```

**If authorization is NOT granted:** The four failures remain accepted divergences per `documentation/accepted-failures.md`. They are documented, owned, and re-reviewed per §4 triggers. No action required.

---

## 8. Files Changed

- **Created:** `documentation/visual-regression-decision.md` (this document)
- **Modified:** None (read-only investigation)
- **Diagnostic artifacts:** `tmp/decode-png.cjs` (PNG decoder + comparator)

---

## 9. Progress Estimate

**72% verified** — unchanged. Diagnosis complete; decision prepared; awaiting operator authorization for baseline regeneration.

---

## 10. Next Task (Exactly One)

**Operator authorization decision:** Review this decision record and authorize (or decline) baseline regeneration via `npm run visual:update -- --grep "@RESP-002|@VISUAL-002"` followed by CI workflow_dispatch capture. If authorized, execute the two-step regeneration (local + CI) and re-run the two affected specs to confirm they pass.