/**
 * INFRA-015 — the production read-only health checks detect a broken target, not just a blank one.
 *
 * HEALTH-001 and HEALTH-002 are the only checks this project will ever run against a real Cohabit
 * environment. Until this spec existed they had never been shown to fail: a healthy placeholder
 * made them green, and nothing demonstrated that a maintenance page, an empty application shell or
 * a page throwing console errors would be caught. "The health suite is green" therefore rested on an
 * assumption — the exact false-confidence failure mode this project treats as the worst outcome.
 *
 * This is the adversarial counterpart, in the same shape as INFRA-008 and A11Y-001: the same probe
 * code the real health checks use is run against deliberately broken harness pages and must report
 * every planted defect, while staying clean on the healthy page they pass against.
 *
 *   - positive control — the healthy placeholder produces zero findings from both probes;
 *   - structural negative control — test-data/pages/degenerate.html answers HTTP 200 but is a blank
 *     stub (empty title, no level-1 heading, no main landmark, no control), so both probes report it;
 *   - diagnostics negative control — test-data/pages/unhealthy.html is structurally healthy but
 *     emits a console error and carries a request the test aborts, so only the console/network
 *     findings fire. Nothing imitates Cohabit, and no external host is contacted.
 *   - branch controls — the branches documentation/health-readiness.md records as never exercised
 *     are pinned as well: a non-200 response (the harness server's own 404), a response from
 *     outside the target origin (a route fulfilled on a second loopback port, so no connection is
 *     ever attempted), a response served from a port whose address merely *begins with* the
 *     allowed origin (a confusable origin, so the same-origin check must be structural rather than
 *     a string prefix), a navigation that produced no response (an aborted route hands the probe
 *     null), more than one level-1 heading (test-data/pages/dual-heading.html, healthy in every
 *     other respect), and a capture layer that observed no traffic (a second capture attached
 *     after the load).
 *
 * Pure harness logic — no Cohabit knowledge, no production claim.
 */

import { test, expect } from '../../fixtures/test.ts';
import { findDocumentHealthViolations, findUsablePageViolations } from '../../helpers/health-probe.ts';
import { attachDiagnostics } from '../../fixtures/diagnostics.ts';
import { retentionFor } from '../../reporting/evidence.ts';

/**
 * The probe's real wait budget exists to tolerate a late-rendering application. On a page that will
 * never render the element, that would cost the full budget twice, so the negative controls use a
 * short one: the finding, not the tolerance, is what is under test here.
 */
const NEGATIVE_CONTROL_SETTLE_MS = 250;

test(
  'health probes are sharp in both directions: clean when the target is healthy, complete when it is a stub',
  { tag: ['@INFRA-015', '@smoke', '@read-only', '@health', '@error-handling'] },
  async ({ page, diagnostics, baseURL }) => {
    // Positive control: the same page HEALTH-001/HEALTH-002 pass against.
    const healthyResponse = await page.goto('/');
    const healthyDocument = await findDocumentHealthViolations(page, healthyResponse, baseURL);
    const healthyUsability = await findUsablePageViolations(page, diagnostics, healthyResponse);
    expect(
      healthyDocument,
      `the healthy page must produce no document findings: ${healthyDocument.join(' | ')}`,
    ).toEqual([]);
    expect(
      healthyUsability,
      `the healthy page must produce no usability findings: ${healthyUsability.join(' | ')}`,
    ).toEqual([]);

    // Negative control: a successful response that is nevertheless a blank stub.
    const degenerateResponse = await page.goto('/degenerate.html');
    expect(
      degenerateResponse?.status(),
      'the degenerate page is served successfully — only its structure is wrong',
    ).toBe(200);

    const documentFindings = await findDocumentHealthViolations(
      page,
      degenerateResponse,
      baseURL,
      NEGATIVE_CONTROL_SETTLE_MS,
    );
    const usabilityFindings = await findUsablePageViolations(
      page,
      diagnostics,
      degenerateResponse,
      NEGATIVE_CONTROL_SETTLE_MS,
    );

    const documentText = documentFindings.join(' | ');
    expect(documentText, `expected the empty title to be reported: ${documentText}`).toContain('title is empty');
    expect(documentText, `expected the missing heading to be reported: ${documentText}`).toContain(
      'exactly one level-1 heading',
    );

    const usabilityText = usabilityFindings.join(' | ');
    expect(usabilityText, `expected the missing landmark to be reported: ${usabilityText}`).toContain(
      'no visible main landmark',
    );
    expect(usabilityText, `expected the missing control to be reported: ${usabilityText}`).toContain(
      'no interactive button control',
    );
  },
);

test(
  'health probes hear a console error and a failed request on a structurally healthy page',
  { tag: ['@INFRA-015', '@smoke', '@read-only', '@health', '@error-handling'] },
  async ({ page, diagnostics }) => {
    // The failure is produced without touching the network: Playwright aborts the request itself,
    // so a requestfailed event is guaranteed rather than dependent on a host being unreachable.
    await page.route('**/qa-lab-deliberate-failure.js', (route) => route.abort());

    const response = await page.goto('/unhealthy.html');
    const findings = await findUsablePageViolations(page, diagnostics, response);
    const text = findings.join(' | ');

    expect(text, `expected the console error to be reported: ${text}`).toContain('unexpected console errors');
    expect(text, `expected the failed request to be reported: ${text}`).toContain('unexpected failed requests');
    expect(
      diagnostics.failedRequests.length,
      'the capture layer itself must have observed the aborted request',
    ).toBeGreaterThan(0);

    // The page is structurally sound, so the diagnostics findings above are the only reason it is
    // reported — the two halves of HEALTH-002 are genuinely independent.
    expect(text, `structural checks must stay clean on this page: ${text}`).not.toContain('main landmark');
    expect(text, `structural checks must stay clean on this page: ${text}`).not.toContain('button control');
    expect(text, `the page was served with HTTP 200: ${text}`).not.toContain('expected HTTP 200');
  },
);

test(
  'health probes report a non-200 response, a foreign-origin response, and a navigation that produced none',
  { tag: ['@INFRA-015', '@smoke', '@read-only', '@health', '@error-handling'] },
  async ({ page, diagnostics, baseURL }) => {
    // Non-200: the harness server answers a missing path with 404, so the status branch of both
    // probes fires with no second origin and no external host. The short settle budget is the
    // same trade as the stub above: the finding under test is the status, not the wait.
    const notFound = await page.goto('/qa-lab-not-found.html');
    expect(notFound?.status(), 'the harness server answers a missing path with 404').toBe(404);

    const notFoundDocument = await findDocumentHealthViolations(
      page,
      notFound,
      baseURL,
      NEGATIVE_CONTROL_SETTLE_MS,
    );
    const notFoundUsability = await findUsablePageViolations(
      page,
      diagnostics,
      notFound,
      NEGATIVE_CONTROL_SETTLE_MS,
    );
    expect(notFoundDocument.join(' | ')).toContain('expected HTTP 200');
    expect(notFoundUsability.join(' | ')).toContain('expected HTTP 200');

    // Foreign origin: the route is fulfilled on a second loopback port, so the navigation really
    // carries a response URL outside the target origin while no connection is ever attempted.
    // The fulfilled document is healthy in every other respect, so the origin violation is the
    // only reason it is reported — the same shape isolation the unhealthy page uses.
    await page.route('http://127.0.0.1:4179/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body:
          '<!doctype html><html lang="en"><head><title>QA Lab foreign-origin control</title></head>' +
          '<body><main><h1>QA Lab foreign-origin control</h1>' +
          '<button type="button">A control that works</button></main></body></html>',
      }),
    );
    const foreign = await page.goto('http://127.0.0.1:4179/qa-lab-foreign-origin.html');
    expect(foreign?.status(), 'the fulfilled route answers 200').toBe(200);

    const foreignDocument = await findDocumentHealthViolations(page, foreign, baseURL);
    const foreignText = foreignDocument.join(' | ');
    expect(foreignText, `expected the foreign origin to be reported: ${foreignText}`).toContain(
      'outside the target origin',
    );
    expect(foreignText, `the document is otherwise healthy on purpose: ${foreignText}`).not.toContain(
      'title is empty',
    );
    expect(foreignText, `the document is otherwise healthy on purpose: ${foreignText}`).not.toContain(
      'exactly one level-1 heading',
    );

    // Confusable origin: a second port (41730) whose address merely *begins with* the allowed
    // origin (4173). A `startsWith` origin check would accept it silently, because the response URL
    // is a string, not a structural origin — this control proves the same-origin guarantee is
    // scheme + host + port equality rather than a prefix match.
    await page.route('http://127.0.0.1:41730/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body:
          '<!doctype html><html lang="en"><head><title>QA Lab confusable-origin control</title></head>' +
          '<body><main><h1>QA Lab confusable-origin control</h1>' +
          '<button type="button">A control that works</button></main></body></html>',
      }),
    );
    const confusable = await page.goto('http://127.0.0.1:41730/qa-lab-confusable-origin.html');
    expect(confusable?.status(), 'the fulfilled route answers 200').toBe(200);

    const confusableDocument = await findDocumentHealthViolations(page, confusable, baseURL);
    const confusableText = confusableDocument.join(' | ');
    expect(confusableText, `expected the confusable origin to be reported: ${confusableText}`).toContain(
      'outside the target origin',
    );
    expect(
      confusableText,
      `the document is otherwise healthy on purpose: ${confusableText}`,
    ).not.toContain('title is empty');
    expect(
      confusableText,
      `the document is otherwise healthy on purpose: ${confusableText}`,
    ).not.toContain('exactly one level-1 heading');

    // No response at all: an aborted navigation throws, so the probe is handed null — the branch
    // that guards against reading silence as health when the target never answers. Both probes
    // early-return the same single finding for it.
    await page.route('**/qa-lab-null-response.html', (route) => route.abort());
    let navigationFailed = false;
    const noResponse = await page.goto('/qa-lab-null-response.html').catch(() => {
      navigationFailed = true;
      return null;
    });
    expect(navigationFailed, 'an aborted navigation throws rather than resolving').toBe(true);
    expect(noResponse).toBeNull();

    expect(
      await findDocumentHealthViolations(page, noResponse, baseURL, NEGATIVE_CONTROL_SETTLE_MS),
    ).toEqual(['navigation produced no response; the target may be unreachable']);
    expect(
      await findUsablePageViolations(page, diagnostics, noResponse, NEGATIVE_CONTROL_SETTLE_MS),
    ).toEqual(['navigation produced no response; the target may be unreachable']);
  },
);

test(
  'health probes report two level-1 headings and a capture layer that observed nothing',
  { tag: ['@INFRA-015', '@smoke', '@read-only', '@health', '@error-handling'] },
  async ({ page, diagnostics, baseURL, qaConfig }) => {
    // Multi-heading: every other assertion holds on this page on purpose, so the heading-count
    // branch is the only reason the document probe reports it.
    const dual = await page.goto('/dual-heading.html');
    expect(dual?.status(), 'the dual-heading page is served successfully').toBe(200);

    const dualDocument = await findDocumentHealthViolations(page, dual, baseURL);
    const dualText = dualDocument.join(' | ');
    expect(dualText, `expected the second level-1 heading to be reported: ${dualText}`).toContain(
      'exactly one level-1 heading',
    );
    expect(dualText, `the title is healthy on purpose: ${dualText}`).not.toContain('title is empty');

    const dualUsability = await findUsablePageViolations(page, diagnostics, dual);
    expect(
      dualUsability,
      `structural checks must stay clean on this page: ${dualUsability.join(' | ')}`,
    ).toEqual([]);

    // Silent capture: a diagnostics instance attached after the load finished heard no traffic at
    // all. An empty capture must be reported rather than read as a clean page — that guard is why
    // the probe takes the capture as an argument instead of trusting silence.
    const late = attachDiagnostics(page, retentionFor(qaConfig.artifactPolicy));
    const silent = await findUsablePageViolations(page, late, dual);
    const silentText = silent.join(' | ');
    expect(silentText, `expected the empty capture to be reported: ${silentText}`).toContain(
      'no requests were observed at all',
    );
    expect(silentText).not.toContain('main landmark');
    expect(silentText).not.toContain('button control');
    expect(silentText).not.toContain('unexpected console errors');

    // Contrast on the same page: the capture attached before navigation did observe the load, so
    // the difference above is the capture, not the page.
    expect(diagnostics.observedRequests.length).toBeGreaterThan(0);
  },
);

test(
  'health probes tolerate a document title that is assigned shortly after load',
  { tag: ['@INFRA-015', '@smoke', '@read-only', '@health', '@error-handling'] },
  async ({ page, baseURL }) => {
    // The title element is empty until a script assigns it roughly 300ms after load. A probe that
    // read the title at navigation time would report "the title is empty" against a structurally
    // healthy, late-rendering target — the exact false alarm the bounded structural settle exists
    // to prevent. The budget used here is comfortably above the assignment delay.
    const LATE_TITLE_SETTLE_MS = 2_000;

    const response = await page.goto('/late-title.html');
    expect(response?.status(), 'the late-title page is served successfully').toBe(200);

    const findings = await findDocumentHealthViolations(page, response, baseURL, LATE_TITLE_SETTLE_MS);
    expect(
      findings,
      `a late-assigned title must not be reported as a blank stub: ${findings.join(' | ')}`,
    ).toEqual([]);
  },
);

test(
  'health probes report an empty title in isolation from the structural checks',
  { tag: ['@INFRA-015', '@smoke', '@read-only', '@health', '@error-handling'] },
  async ({ page, diagnostics, baseURL }) => {
    // The page is healthy in every structural respect — one level-1 heading, a main landmark, a
    // control — and only the title is genuinely empty. The title finding must fire on its own, and
    // no structurally healthy check may be blamed for it.
    const response = await page.goto('/empty-title.html');
    expect(response?.status(), 'the empty-title page is served successfully').toBe(200);

    const documentFindings = await findDocumentHealthViolations(
      page,
      response,
      baseURL,
      NEGATIVE_CONTROL_SETTLE_MS,
    );
    const documentText = documentFindings.join(' | ');
    expect(documentText, `expected the empty title to be reported: ${documentText}`).toContain('title is empty');
    expect(documentText, `the heading is structurally healthy on purpose: ${documentText}`).not.toContain(
      'exactly one level-1 heading',
    );

    const usabilityFindings = await findUsablePageViolations(
      page,
      diagnostics,
      response,
      NEGATIVE_CONTROL_SETTLE_MS,
    );
    const usabilityText = usabilityFindings.join(' | ');
    expect(usabilityText, `the page is structurally healthy on purpose: ${usabilityText}`).not.toContain(
      'main landmark',
    );
    expect(usabilityText, `the page is structurally healthy on purpose: ${usabilityText}`).not.toContain(
      'button control',
    );
  },
);

test(
  'health probes tolerate interactive controls that are attached shortly after load',
  { tag: ['@INFRA-015', '@smoke', '@read-only', '@health', '@error-handling'] },
  async ({ page, diagnostics }) => {
    // The page paints its main landmark immediately but attaches its only button roughly 300ms after
    // load. A probe that counted controls at landmark-settle time would report "no interactive button
    // control" against a structurally healthy, late-rendering target — the exact false alarm the
    // bounded structural settle exists to prevent. The budget used here is comfortably above the
    // attachment delay.
    const LATE_CONTROLS_SETTLE_MS = 2_000;

    const response = await page.goto('/late-controls.html');
    expect(response?.status(), 'the late-controls page is served successfully').toBe(200);

    const findings = await findUsablePageViolations(page, diagnostics, response, LATE_CONTROLS_SETTLE_MS);
    expect(
      findings,
      `late-attached controls must not be reported as a static stub: ${findings.join(' | ')}`,
    ).toEqual([]);
  },
);

test(
  'health probes report missing interactive controls in isolation from the structural checks',
  { tag: ['@INFRA-015', '@smoke', '@read-only', '@health', '@error-handling'] },
  async ({ page, diagnostics }) => {
    // The page is healthy in every respect HEALTH-002 checks — a visible main landmark, a clean
    // console and network — and only the interactive control is genuinely absent. The control finding
    // must fire on its own, and no structurally healthy check may be blamed for it.
    const response = await page.goto('/no-controls.html');
    expect(response?.status(), 'the no-controls page is served successfully').toBe(200);

    const findings = await findUsablePageViolations(page, diagnostics, response, NEGATIVE_CONTROL_SETTLE_MS);
    const text = findings.join(' | ');
    expect(text, `expected the missing control to be reported: ${text}`).toContain('no interactive button control');
    expect(text, `the main landmark is present on purpose: ${text}`).not.toContain('main landmark');
    expect(text, `the page was served with HTTP 200 on purpose: ${text}`).not.toContain('expected HTTP 200');
  },
);
