# Accepted failures — register

**Phase 17.2 governance documentation.** This register exists so that a small, precisely bounded
set of known environment divergences is recorded, owned and re-reviewed deliberately, instead of
being rediscovered on every run and re-explained from scratch. It is documentation only: it changes
no test, no snapshot, no configuration and no gate.

Creating this register is Phase 17.2. It began no later phase. Phase 17.3 has since been executed as a
**separate documentation-only** reconciliation of the frozen-tree CI record; it changed nothing in
this register's four entries, and it began no further work.

---

## 1. Purpose and scope

**Purpose.** To record, for each accepted failure: what it is, how large it is, what scope it has,
what causes it, who owns it, and what would force it to be re-reviewed. The goal is that a reader can
tell the difference between a *known, accepted, owned* divergence and a *new* failure without
reading a phase record.

**Scope.** Exactly four entries, all of them visual-baseline divergences in the QA Lab's own
deterministic harness states. Nothing else is accepted. Any other failing test is a real failure and
is not covered by this register.

**What this register does not do.**

- It does **not** suppress, skip, quarantine, or otherwise change the behaviour of any test.
- It does **not** grant a pass. Every one of the four still executes and still fails wherever it runs
  — locally and in CI.
- It does **not** modify any snapshot or any visual test.
- It does **not** extend the standalone scope, and it does not create any target-dependent coverage.

---

## 2. Acceptance status and review procedure

### 2.1 What "accepted" means here

An accepted failure is one whose cause is **outside the code under test**, understood well enough to
own, and stable enough to re-review against named triggers. It is accepted on the strength of that
explanation, not on the grounds that it is inconvenient. Where the cause is only partly settled — as
§3.2 is for these four — that is stated explicitly rather than glossed, and the unresolved part is
itself a re-review item. If the explanation ever stops holding, the acceptance stops with it: see the
triggers in §4.

Acceptance here is a **documentation and ownership** status. It has no mechanical effect: the Lab
has no mechanism that converts an accepted failure into a pass, and none is being added.

### 2.2 Review procedure

| Step | Action |
|---|---|
| 1 | A local or CI run reports one or more of the four IDs in §3. Confirm the failing spec ID, the state name, and the differing-pixel count against this register. |
| 2 | If the spec ID is **not** in §3, this is **not** an accepted failure. Treat it as a new failure and investigate it as one. |
| 3 | If the spec ID is in §3 but the differing-pixel count differs materially from the recorded amount, treat it as a **changed** divergence: re-review before assuming acceptance still applies. |
| 4 | Confirm the environment against §4. If a re-review trigger has fired since the last review, the acceptance is **suspended** until the owner completes a re-review. |
| 5 | Record the outcome in `documentation/phase-status.md`, the durable record of verification. Do not edit this register silently; a change here is itself a reviewable event. |

**Owner.** The **QA Lab operator** — the role defined in `documentation/operator-guide.md` as "the
person who runs the QA Lab and reads its results". This is the same role that owns the visual
reference set: under **ADR-0033** the reference set is an operator decision, and
`documentation/ci.md` §"Operator procedure" assigns the baseline review and commit to a human
operator performing it deliberately. The re-review in step 4 is therefore the operator's, in the same
way a baseline commit is.

*No individual is named anywhere in this repository's governance, and there is no `CODEOWNERS` file.
Naming a person here would be an invention, so the owner is recorded as the role that existing
documentation already assigns this responsibility to.*

---

## 3. The register

All four entries share the same scope, root cause, owner and review triggers. They are listed
separately because each is a distinct spec/state pair with its own measured magnitude.

**Scope of all four: reproduced both locally and in CI** (see §3.1). None of them is local-only.

| # | Spec ID | State / case | Divergence | Scope | Status |
|---|---|---|---|---|---|
| 1 | `RESP-002` | canonical placeholder state | **12,715 px** | local + CI | Accepted |
| 2 | `VISUAL-002` | `default` | **12,715 px** | local + CI | Accepted |
| 3 | `VISUAL-002` | `details-expanded` | **13,786 px** | local + CI | Accepted |
| 4 | `VISUAL-002` | `echo-submitted` | **13,342 px** | local + CI | Accepted |

**Accepted here means: a known divergence with a recorded owner and re-review triggers.** It does
**not** mean any green CI result. The run that exists on the v1.0.0 line — run `36979733180` — is
recorded **not green** (§3.1, §5), and it did not run against the tagged commit, so **no CI-green
claim is valid for the tagged commit either**.

Catalog titles, for precision:

- `RESP-002` — "The canonical placeholder state renders consistently across every viewport profile"
  (`test-cases/catalog/resp.ts`, spec `tests/smoke/RESP-002.spec.ts`).
- `VISUAL-002` — "Deterministic visual states of the QA Lab are stable across runs"
  (`test-cases/catalog/visual.ts`, spec `tests/smoke/VISUAL-002.spec.ts`), whose three states are
  `default`, `details-expanded` and `echo-submitted`.

### 3.1 Scope, stated precisely

The divergence is **not** a functional defect. Every one of these states is a
repository-owned, deterministic harness state, and no Cohabit page, external service or real product
surface is involved.

**Current scope: the four are reproduced both locally and in CI.** They are not a local-only
condition.

- **Locally:** `documentation/phase-status.md` (Phase 15 Builds 15.1–15.9 and Phase 16 close-out)
  records the four failing in every local `qa:all` — at Phase 16, 271 total / 267 passed / 4 failed.
  Those phase records describe the scope as local-only, which was accurate when written.
- **In CI:** `CHANGELOG.md` records GitHub Actions run **`36979733180`** on commit
  `efd6c67235bd5fd0b31aaa1c512344d46fb1c432` as **747 passed, 12 failed**, where the 12
  failures are *these same four* specs failing **across Chromium, Firefox and WebKit** (4 × 3). That
  run's recorded verdict is **CI is NOT green**.

The earlier "local only" framing is therefore **superseded** by the newer CHANGELOG evidence. It is
retained above as history rather than deleted: the Phase 15 and Phase 16 phase records say
local-only, and this register does not rewrite them.

### 3.1a Which commit the CI run actually covered (Phase 17.3)

Read directly from this repository's `.git` directory:

- `.git/refs/tags/v1.0.0` → **`f36e57b2e04f58da450b7a151c7133abaac82074`** (a lightweight tag: the ref
  holds a commit SHA directly, with no annotated tag object, no `packed-refs` and no `logs/refs/tags/`).
- `.git/logs/refs/heads/master` and `.git/logs/HEAD` record `efd6c67235bd5fd0b31aaa1c512344d46fb1c432`
  on `master`, three commits behind `HEAD` `9d288c1adde32d4d3a9d672d6a8baf893c5be63b`, with subject
  *"test: serialize OPS-004 across CI browsers"*.

`efd6c672…` and `f36e57b2…` are **different commits**. Run `36979733180` therefore **did not execute
against the commit `v1.0.0` points at**, and the CHANGELOG's description of `efd6c672…` as "the freeze
commit" is **not supported by the tag ref**. Consequently there is **no recorded CI verdict for the
tagged commit at all** — neither green nor red.

The **ancestry** between `f36e57b2…` and `efd6c672…` is **undetermined**. The tagged commit appears in
no entry of either reflog, and its commit object could not be decompressed to read its message, date or
parent. This register therefore makes **no claim** about whether the run precedes or follows the tagged
commit, and none about whether the Phase 16 "NOT YET RUN" wording was stale. See §6.

### 3.2 Root cause

**What repository evidence supports.** The committed reference snapshots were captured in the
**CI/Linux environment at commit `43d441a`**, and local rendering differs from that environment. A
local Chromium capture is not a substitute for the CI-generated `*-linux` baselines, because
Playwright names a snapshot by project *and* platform (`documentation/ci.md`,
`.github/workflows/visual-baselines.yml`).

**What repository evidence does not settle.** A local-vs-CI environment difference does **not** by
itself explain run `36979733180`, where the same four specs fail on the CI runner across all three
engines. **No definitive root cause is claimed here.** One candidate explanation is that the harness
page's rendering changed after the baselines were committed at `43d441a`, which would make the
committed baselines **stale in every environment** rather than merely mismatched across environments.
`CHANGELOG.md` does list "First-Run live-region fixes" among the `v1.0.0` contents, which is
consistent with a placeholder-page change after `43d441a`. **This is recorded explicitly as a
hypothesis, not a finding** — no repository document records a diff of the harness page between
`43d441a` and `efd6c672`, and this register does not invent one. Settling it is owner re-review work
under trigger §4.1.

### 3.3 What is explicitly not being done

- **Snapshots are not being edited.** No file under `tests/**/*-snapshots/` is regenerated,
  re-captured, or replaced to make these four pass. `npm run visual:update` was not run for this
  purpose and must not be run to hide these divergences.
- **Tests are not being modified to hide the divergences.** No threshold was loosened, no
  `maxDiffPixels` or `threshold` value was raised, no assertion was weakened, no test was skipped,
  quarantined or deleted. `VISUAL-002` still asserts at its catalogued measured thresholds
  (`threshold 0.005`, `maxDiffPixels 1`).
- This is recorded consistently across the repository: Phase 15.2 through 15.9 and Phase 16 each
  record that snapshots were not updated and visual tests were not modified to hide these failures.

### 3.4 CI evidence

**Evidence that the committed Linux baselines were valid in their own environment.** GitHub Actions
run **`36380511181`**, on commit **`43d441a`**, is the recorded **serial three-browser CI run at
`workers: 1`, and it is green** — including the full visual set. It is the gate R2 baseline recorded
in `documentation/phase-status.md` (Phase 14 · Build 4.2) and in `documentation/ci.md` §"Verification
record · Build 4.2". It is cited here as proof that the `*-linux` baselines committed at `43d441a`
did match a CI environment when they were committed — not as a claim that CI is green today, which
§3.1 shows it is not.

Supporting CI evidence for the same period: run `36384075174` and run `36384612149` on `0b9e1d6`,
687/687 each, projections identical (`documentation/ci.md`).

**Ordering, verified in Phase 17.3.** `.git/logs/refs/heads/master` places `43d441a` (entry 50) and
`0b9e1d6` (entry 51) **before** `efd6c672` (entry 86). So the green baseline commit genuinely
precedes the not-green run's commit, and the divergence developed across that span of `master`. This
ordering is evidence; it is **not** by itself a root cause, and it says nothing about where the tag
sits (§3.1a).

### 3.5 Nature of the finding

These four are an **accepted known environment divergence, not a newly discovered functional
regression.** The repository states this independently in Phase 15.5, 15.6, 15.7, 15.8, 15.9 and
Phase 16 close-out — each says the failures are "not Phase 15.x regressions" / "not new regressions"
— and `CHANGELOG.md` states "no new functional regression was found".

No functional capability of the Lab is affected. The affected checks are pixel comparisons of the
Lab's **own** placeholder states, and the engine behind them is independently proven to work in both
directions by `VISUAL-001` (captures byte-stable, drift reported, corrupt baseline refused).

---

## 4. Re-review triggers

Acceptance is suspended and the owner must re-review if **any** of the following occurs.

### 4.1 Any Linux baseline or environment change

- The pinned runner image changes. Both workflows currently pin `runs-on: ubuntu-24.04`; the image
  version observed on the runner was `20260920.314.1` (`documentation/ci.md` §"Runner image").
  `documentation/ci.md` states the reason for the pin directly: "a baseline captured on one image and
  asserted against on another would be a pixel difference mistaken for a regression."
- Any `*-linux` reference snapshot is added, replaced or re-captured.
- A baseline capture workflow run (`workflow_dispatch` on `visual-baselines.yml`) produces a
  different PNG set than what is committed.
- Firefox or WebKit is enabled or disabled on a host, or a browser is added to or removed from the
  `ci` host matrix in `configuration/projects.ts`.
- The harness page's rendering changes in any way that could alter a captured state.

### 4.2 Any new Chromium version

- A Playwright upgrade that changes the bundled Chromium build. Baselines are pixel output of a
  specific engine build, so an engine change is a baseline-invalidating event by definition.
- Any change to `package-lock.json` that moves the Playwright version.

### 4.3 Also re-review when

- The differing-pixel count for any entry in §3 changes materially from the recorded amount.
- A fifth visual divergence appears, or one of the four stops failing — either way the register's
  contents are no longer accurate.
- The ancestry question between `f36e57b2` and `efd6c672` described in §6 is resolved.

A re-review ends in one of two outcomes, both recorded in `documentation/phase-status.md`: the
acceptance is **upheld** (with the environment difference re-explained), or it is **withdrawn** and
the entry becomes a normal failing test to be fixed properly.

---

## 5. Relationship to the `v1.0.0` release

**Acceptance of these four failures does not alter the `v1.0.0` tag in any way.** And acceptance is
**not** a green CI result (§3.1). Specifically:

- The `v1.0.0` tag is **not** moved, re-created, re-pointed or deleted. Its target commit remains
  `f36e57b2e04f58da450b7a151c7133abaac82074`, as read from `.git/refs/tags/v1.0.0`.
- No commit on the `v1.0.0` release is amended or rewritten.
- No snapshot, test, configuration, workflow or package file on the release is changed. This register is
  a **documentation file**, and Phase 17.3 changed documentation only; neither touches anything the
  release contains.
- The known-limitations record already carried by the release is unchanged: `CHANGELOG.md` states
  the release "remains on v1.0.0 freeze with documented known limitations".

The tag's freeze procedure is likewise untouched. `documentation/phase-status.md` records it as:
"candidate commit → push → successful Actions run → close-out run-id record", and states that the
v1.0.0 release-candidate gate is **locally verified** while, at the time of that record, GitHub
Actions had **not yet run on the frozen tree**. Phase 17.3 established that this procedure's "run"
step is **not satisfied by run `36979733180`**, because that run targeted a different commit from the
one the tag points at (§3.1a). This register neither advances nor completes that procedure, and it
makes no CI-green claim.

---

## 6. Open item

**Resolved in Phase 17.3 (documentation only): the two records are not in conflict.**

| Source | Statement |
|---|---|
| `documentation/phase-status.md`, Phase 16 final close-out | "GitHub Actions: NOT YET RUN on the frozen tree — no CI green is claimed." |
| `CHANGELOG.md`, `[1.0.0]` | Run `36979733180` on the freeze commit: 747 passed, 12 failed; "CI is NOT green — the release remains on v1.0.0 freeze with documented known limitations". |

These were long read as two mutually exclusive claims about the same commit. They are not. The
`v1.0.0` tag points at `f36e57b2e04f58da450b7a151c7133abaac82074`; run `36979733180` ran against
`efd6c67235bd5fd0b31aaa1c512344d46fb1c432` (§3.1a). A run existing and a run not existing are not
competing facts about one revision. Neither record is retracted or edited: the Phase 16 bullet is
preserved verbatim in `documentation/phase-status.md`, and `CHANGELOG.md` is untouched.

**Still open: the ancestry between the two commits.** Whether `f36e57b2…` is an ancestor or a
descendant of `efd6c672…` could not be established in this session — the tagged commit is in no reflog
and its object could not be decompressed without a shell. Until that is known, it cannot be said
whether the Phase 16 "NOT YET RUN on the frozen tree" wording was stale, and no CI verdict — green or
red — is known for the tagged commit. This is owner re-review work and is deliberately left open
rather than answered by inference. The commands that close it are listed in
`documentation/phase-status.md` §"Phase 17.3".

---

## 7. Provenance

Every factual claim in this register is drawn from existing repository records. No evidence was
generated, measured or invented for it.

| Claim | Source |
|---|---|
| The four spec IDs and their names | `documentation/phase-status.md` (Phase 15.2-15.9, Phase 16), `CHANGELOG.md` |
| Pixel counts 12,715 / 12,715 / 13,786 / 13,342 | `documentation/phase-status.md` Phase 15 Builds 15.5-15.9; `documentation/ci.md` Build 15.5-15.9 records |
| Baselines captured in CI/Linux at `43d441a` | `documentation/phase-status.md` Phase 14 Build 4.1; `documentation/ci.md` §"Visual baseline capture" |
| CI run `36380511181` green, three-browser serial | `documentation/phase-status.md` Phase 14 gate table; `documentation/ci.md` §Build 4.2 |
| CI run `36979733180`, 12 failures, CI not green | `CHANGELOG.md` `[1.0.0]` |
| Operator owns the reference set | ADR-0033; `.github/workflows/visual-baselines.yml` header; `documentation/ci.md` §"Operator procedure" |
| Pinned runner image and version | `documentation/ci.md` §"Runner image"; ADR-0040 |
| Snapshots/tests not modified | `documentation/phase-status.md` Phase 15.2-15.9 and Phase 16; `CHANGELOG.md` |
| Catalog titles, thresholds, spec paths | `test-cases/catalog/resp.ts`, `test-cases/catalog/visual.ts` |
| Freeze procedure and no-CI-green status | `documentation/phase-status.md` Phase 16 §"Final release / freeze status" |
| `v1.0.0` → `f36e57b2e04f58da450b7a151c7133abaac82074` | `.git/refs/tags/v1.0.0` (read directly) |
| Tag is lightweight; tagged commit exists | `.git/refs/tags/v1.0.0` holds a bare SHA; `.git/packed-refs` absent; `.git/logs/refs/` has no tag reflog; `.git/objects/f3/6e57b2e04f58da450b7a151c7133abaac82074` |
| `efd6c672…` on master, 3 commits behind `HEAD`, subject "test: serialize OPS-004 across CI browsers" | `.git/logs/refs/heads/master`; `.git/logs/HEAD` |
| `master` = `origin/master` = `9d288c1adde32d4d3a9d672d6a8baf893c5be63b` | `.git/refs/heads/master`; `.git/refs/remotes/origin/master` |
| `f36e57b2` absent from all reflog entries | `.git/logs/HEAD`; `.git/logs/refs/heads/master` |
| `43d441a` (entry 50) and `0b9e1d6` (entry 51) precede `efd6c672` (entry 86) on master | `.git/logs/refs/heads/master` |
| Most recent local run commit `fb9f243e…`, 252 expected, `status: "failed"` | `artifacts/run-manifest.json` |

**Register contents as of Phase 17.2, unchanged by Phase 17.3:** 4 accepted failures, 0 changes to any
test, snapshot, configuration, workflow, package file or tag. Phase 17.3 added documentation only:
`documentation/phase-status.md`, `documentation/qa-lab-capability-matrix.md` and this file.