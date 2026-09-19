# Health and readiness assertions

`HEALTH-001` and `HEALTH-002` are the only checks eligible to run against a real Cohabit
environment. This document audits **every** assertion they make and says honestly which of them the
QA Lab has actually verified, which are assumptions about an application nobody has seen, and which
are blocked until real integration inputs exist.

Nothing in this file adds a claim about Cohabit. Where a claim cannot be verified yet, it says so
rather than being left to read as health.

## How to read the status column

| Status | Meaning |
|---|---|
| **verified** | The QA Lab has a harness page on which this assertion *fails*. A check that has never failed is an assumption, so this is the only status that earns confidence. Proven by `INFRA-015` (probes) and the runs recorded in "Adversarial evidence" below. |
| **partially verified** | The assertion is proven for the failure shape the harness can produce, but at least one branch has never been exercised. |
| **unverified** | The QA Lab cannot make this assertion fail today, so a green result is not evidence about it. |
| **blocked** | The assertion cannot even be defined without an integration input that does not exist yet (a base URL, the sign-in flow, the role model). |

## HEALTH-001 — reachable and not a degenerate document

| # | Assertion | Status | How it is (or is not) proven |
|---|---|---|---|
| 1 | Navigation produced a response at all | **verified** | `HEALTH-001` fails against an unreachable origin (connection refused) |
| 2 | The response status is `200` | **verified** | `INFRA-015` navigates the harness server's own 404 (no second origin, no external host) and both probes report the non-200 status |
| 3 | The response URL is inside the target origin | **verified** | `INFRA-015` fulfils routes on second loopback ports, so the navigation carries a proven outside-origin response URL while no connection is attempted. Two bounds are pinned: a fully foreign port, and a port whose address merely *begins with* the allowed origin — the same-origin check must therefore be structural (scheme+host+port equality), not a string prefix |
| 4 | The document title is non-empty | **verified** | `INFRA-015` against `test-data/pages/degenerate.html` |
| 5 | Exactly one level-1 heading exists | **verified** | The *zero headings* branch is proven by `degenerate.html`; the *more than one* branch is proven by `test-data/pages/dual-heading.html`, healthy in every other respect |

## HEALTH-002 — usable, error-free read-only page

| # | Assertion | Status | How it is (or is not) proven |
|---|---|---|---|
| 6 | A visible `main` landmark exists | **verified** | `INFRA-015` against `degenerate.html` |
| 7 | At least one interactive control exists | **verified** | `INFRA-015` against `degenerate.html` |
| 8 | Traffic was actually observed (capture is not silently empty) | **verified** | `INFRA-015` runs the usability probe with a diagnostics instance attached after the load finished, so it observed nothing, and contrasts it with the capture that observed the same load |
| 9 | No console or page errors occurred | **verified** | `INFRA-015` against `test-data/pages/unhealthy.html` |
| 10 | No failed requests occurred | **verified** | `INFRA-015`, which aborts a request through Playwright so the failure is deterministic and needs no network |

`HEALTH-003` asserts the configuration contract with no browser, and every branch (missing
acknowledgement, missing allowlist, mismatched allowlist, each environment class) is asserted
directly. It is **verified** in full.

`HEALTH-001` and `HEALTH-002`'s response-level assertions are backed by four further controls in
`INFRA-015`: the non-200 branch (the harness server's own 404), the cross-origin branch (a route
fulfilled on a second loopback port, so the response URL is provably outside the target origin), the
confusable-origin branch (a second port whose address merely begins with the allowed origin, so the
same-origin check is structural rather than a string prefix), and the no-response branch (an aborted
navigation hands the probe `null`). None requires a second server process or any external host.

## Assumptions about the target (review at first connection)

Assertions 4–7 and 9–10 encode expectations about *a* web application: a title, a single `h1`, a
`main` landmark, a button, a clean console, no failed requests. Each is proven able to fail, so the
detector is sharp — but whether these are the right expectations for **Cohabit** is unknown. Two are
worth flagging explicitly:

- **A single `h1`**: legitimate applications sometimes use several, or none above a section that
  renders later. Recorded as an assumption in the `HEALTH-001` catalog notes; amend the catalog and
  the probe together if the real application differs.
- **Zero failed requests**: a real application may fail requests for reasons that are not defects
  (a blocked third-party script, an optional endpoint behind a network policy). This is the most
  likely source of a *false* health failure against a real target.

Neither can be settled from the QA Lab, and inventing an answer would fabricate a contract. They are
tracked in `documentation/open-decisions.md` (open decision 5) so that validating them is a recorded
act at connection time rather than an implicit one.

## Explicitly out of scope (would be invented behaviour)

These are recognised gaps, deliberately **not** implemented, because the QA Lab cannot distinguish
them from a healthy application without Cohabit's own definition of health:

- a maintenance or error page that returns `200` with a title and one `h1` and therefore passes
  `HEALTH-001` as written;
- whether a redirect to a sign-in page is expected or a defect;
- any assertion about an authenticated page (blocked on the sign-in flow and the role model).

## Adversarial evidence

The statuses above are not aspirational. The following were run against the repository's own
harness and recorded:

| What was attempted | Result |
|---|---|
| Document probe made blind, then `INFRA-015` re-run | `INFRA-015` **failed**, naming the missing finding — the negative control is not vacuous |
| `HEALTH-001` against an unreachable origin (rich policy) | Failed; the manifest recorded the failing test's evidence paths |
| `HEALTH-001` against an unreachable origin (restricted/production policy) | Failed; the A2 `error-context` DOM snapshot Playwright had written was removed by the reporter and named in the summary (`INFRA-016` pins the mechanism) |
