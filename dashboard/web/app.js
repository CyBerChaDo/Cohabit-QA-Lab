/**
 * QA Lab dashboard client.
 *
 * Renders /api/state and, for last-run detail, /api/run/*. Everything is built with
 * DOM APIs and textContent, so nothing from the artifacts is ever injected as HTML.
 *
 * The interface is bilingual (English / French). Only interface copy is translated;
 * QA identifiers, runs, URLs, filenames, commands and service-provided strings are
 * shown unchanged.
 */

(function () {
  'use strict';

  var STORAGE_KEY = 'cohabit-qa-lang';
  var state = null;

  function emitDashboardObservatoryState() {
    var detail = {
      latest: state && state.latest ? state.latest : null,
      catalog: state && state.catalog ? state.catalog : null,
      quality: null,
      failures: null,
      target: state && state.current ? state.current : null
    };
    window.__qaObservatoryState = detail;
    window.dispatchEvent(new CustomEvent('qa-observatory-state', { detail: detail }));
  }

  var currentLang = 'en';
  var qiAnomaliesCache = null;
  var qiCache = null;
  var qiStatePromise = null;
  var qiStateError = null;

  /* ------------------------------------------------------------ translations */

  var TRANSLATIONS = {
    en: {
      'doc.title': 'Cohabit QA Lab — Dashboard',
      skip: 'Skip to content',
      'brand.kicker': 'Independent quality assurance',
      'brand.sub': 'Tests Cohabit from the outside. The application under test lives in a separate repository.',
      'status.loading': 'Loading status…',
      'loading.text': 'Loading the QA Lab dashboard…',
      noscript: 'Enable JavaScript to view the QA Lab dashboard.',
      'lang.group': 'Language / Langue',

      'sec.status.title': 'Status',
      'sec.status.desc': 'At a glance — is the QA Lab healthy, what ran last, how much is automated, and against what.',
      'sec.run.title': 'Latest run',
      'sec.run.desc': 'The most recent suite execution, its result and recorded evidence.',
      'sec.failures.title': 'Failures and interruptions',
      'sec.failures.desc': 'What needs attention from the latest run, with the evidence recorded for it.',
      'sec.tests.title': 'Run detail',
      'sec.tests.desc': 'Every recorded entry of the selected run.',
      'sec.coverage.title': 'Coverage',
      'sec.coverage.desc': 'How much of the tracked QA catalogue actually executes, and where the gaps are.',
      'sec.history.title': 'History',
      'sec.history.desc': 'Every recorded run, newest first. Select any row to inspect it.',
      'sec.browsers.title': 'Browsers',
      'sec.browsers.desc': 'Which browsers can actually start on this machine, as measured by the probe.',
      'sec.environment.title': 'Environment',
      'sec.environment.desc': 'The machine the QA Lab runs on, recorded by the environment report.',
      'sec.config.title': 'Next run configuration',
      'sec.config.desc': 'What the QA Lab is configured to target for the next run.',

      'sections.label': 'Sections',
      'sections.scrollAria': 'Sections — scroll horizontally for more',

      'status.noRun': 'No run yet',
      'status.passing': 'Latest run passing',
      'status.attention': 'Latest run needs attention',

      'banner.placeholder.title': 'NOT COHABIT — placeholder target',
      'banner.placeholder.body':
        'The current target is the QA Lab’s own test page ({origin}). There is no real Cohabit connection yet, so every result on this page describes the harness and the placeholder, not the partner application.',
      'banner.configured.title': 'Configured target: {baseUrl}',
      'banner.configured.body':
        'Target environment “{environment}” — this is NOT the QA Lab placeholder. The dashboard itself has connected to nothing; running the suite must be done deliberately from the terminal.',
      'banner.recorded.title': 'Recorded target: {host} ({environment})',
      'banner.recorded.body': 'This is the most recent recorded run. The dashboard itself has not connected to Cohabit.',
      'banner.none.title': 'No run recorded yet',
      'banner.none.body': 'The QA Lab’s own scaffolding is shown until a real Cohabit URL is supplied. Nothing on this page is a Cohabit result.',

      'overview.qaStatus.label': 'QA Lab status',
      'overview.qaStatus.noteOk': 'Harness, catalogue and evidence store are readable.',
      'overview.qaStatus.noteBad': 'See the sections below.',
      'overview.latestRun.label': 'Latest run',
      'overview.latestRun.valueInvocation': '0 tests (invocation)',
      'overview.latestRun.valueNoRun': 'No run yet',
      'overview.latestRun.valuePassed': '{passed} of {total} passed',
      'overview.latestRun.noteRun': 'run {runId}',
      'overview.latestRun.noteNone': 'nothing recorded yet',
      'overview.coverage.label': 'Automation coverage',
      'overview.coverage.value': '{auto} of {nonRetired} automated',
      'overview.coverage.note': '{pct} of QA coverage executes',
      'overview.target.label': 'Current target',
      'overview.target.value': '{name} · {host}',
      'overview.target.notePlaceholder': 'QA Lab placeholder — NOT Cohabit',
      'overview.target.noteEnv': 'environment {name}',

      'run.unavailable': 'Latest run unavailable.',
      'run.passing': 'Run passing',
      'run.attention': 'Run needs attention',
      'run.flagged': 'Run complete, but flagged',
      'run.sub': '{passed} of {total} tests passed · suite completed as “{status}”',
      'run.rawLink': 'Raw report (JSON)',
      'run.started': 'Started',
      'run.duration': 'duration {duration}',
      'run.target': 'Target',
      'run.productionSuffix': ' · PRODUCTION',
      'run.projects': 'Projects',
      'run.noneConfigured': 'none configured',
      'run.setup': 'Setup',
      'run.setupValue': '{passed}/{total} passed',
      'run.setupNote': 'authentication and pre-run projects',
      'run.meta.runId': 'Run id',
      'run.meta.suiteStatus': 'Suite status',
      'run.meta.baseUrlHost': 'Base URL host',
      'run.meta.gitCommit': 'Git commit',
      'run.meta.policyViolations': 'Policy violations',
      'run.meta.planned': 'Planned vs executed',
      'run.meta.plannedValue': '{executed} of {eligible} planned checks executed',
      'run.policyViolationsAlert':
        'Policy violations recorded: {count}. A check tried to run where the environment policy forbids it.',
      'run.complete': 'The run is complete: every intended test reported, and coverage reconciles with the plan.',

      'totals.legend.passed': 'passed',
      'totals.legend.failed': 'failed',
      'totals.legend.timedOut': 'timed out',
      'totals.legend.skipped': 'skipped',
      'totals.legend.interrupted': 'interrupted',
      'totals.legend.flaky': 'flaky (passed after retry)',
      'totals.aria':
        '{passed} passed, {failed} failed, {timedOut} timed out, {skipped} skipped, {interrupted} interrupted, {flaky} flaky after retry',

      'outcome.passed': 'passed',
      'outcome.failed': 'failed',
      'outcome.timedOut': 'timed out',
      'outcome.interrupted': 'interrupted',
      'outcome.skipped': 'skipped',
      'outcome.running': 'running',
      'outcome.invocation': 'invocation',

      'workflow.summary': 'Operator workflow',
      'workflow.hint': 'the safe smoke run is available from this page',
      'workflow.note':
        'The dashboard is local-first and safety-scoped. It can launch the single approved safe local Chromium smoke run. Full/manual suite execution still uses the npm scripts in your terminal.',
      'workflow.cmd.qaAll': 'run the full suite configured for this machine',
      'workflow.cmd.qaSmoke': 'quick chromium smoke suite',
      'workflow.cmd.report': 'print the latest run report in the terminal',
      'workflow.cmd.preflight': 'preview what a run would do, without running it',
      'workflow.cmd.dashboard': 're-open this dashboard',
      'workflow.cmd.history': 'search recorded history',

      'failure.noEvidence': 'no recorded evidence for this failure',
      'failure.untagged': 'untagged test',
      'failure.summary': '{count} failed or timed-out check(s) in the latest run, with the evidence recorded for each.',

      'tests.title': 'Every recorded entry of the selected run.',
      'tests.titleHistory': 'Every recorded entry of the selected run. Evidence links are only active for the latest run.',
      'tests.statusLine': '{runId} — {count} recorded tests. Click any row in History to inspect another run.',
      'tests.statusLineHistory': '{runId} — {count} recorded tests.',
      'tests.statusLineTail': ' Evidence links are only active for the latest run.',
      'tests.loading': 'Loading run {runId}…',
      'tests.loadError': 'Could not load run detail: {message}',
      'tests.loadRunError': 'Could not load {runId}: {message}',
      'tests.announce': 'Showing run {runId}',
      'tests.setupSuffix': ' setup',
      'tests.retry': 'retry {n}',
      'th.outcome': 'outcome',
      'th.catalogId': 'catalog id',
      'th.title': 'title',
      'th.project': 'project',
      'th.browser': 'browser',
      'th.duration': 'duration',
      'th.retry': 'retry',
      'th.failureEvidence': 'failure / evidence',

      'coverage.automatedExec': ' automated checks actually execute',
      'coverage.gap': ' manual, planned or blocked — the automation gap',
      'coverage.donutCap': 'automated',
      'coverage.donutAria': '{pct} percent automated',
      'coverage.totalCoverage.label': 'Total QA coverage',
      'coverage.totalCoverage.value': '{n} entries',
      'coverage.totalCoverage.note': 'everything the QA Lab tracks, including manual, planned and blocked',
      'coverage.automated.label': 'Automated',
      'coverage.automated.note': '{pct} of QA coverage actually executes',
      'coverage.notAuto.label': 'Not yet automated',
      'coverage.notAuto.note': 'a coverage gap, not a policy decision',
      'coverage.catalogTotal.label': 'Catalog total',
      'coverage.catalogTotal.note': '{retired} retired',
      'coverage.byStatus': 'By status',
      'coverage.byDomain': 'By domain',
      'coverage.byRisk': 'By mutation risk',
      'th.status': 'status',
      'th.entries': 'entries',
      'th.domain': 'domain',
      'th.meaning': 'meaning',
      'th.automatedTotal': 'automated / total',
      'th.automation': 'automation',
      'th.class': 'class',
      'th.checks': 'checks',
      'th.productionNote': 'production note',
      'risk.readOnly': 'these can be permitted to run against production',
      'risk.never': 'never production-eligible',
      'coverage.disclaimer':
        'Automated coverage is coverage the QA system can execute now. It is not a statement about what Cohabit actually does.',
      'catalogStatus.automated': 'automated',
      'catalogStatus.manual': 'manual',
      'catalogStatus.planned': 'planned',
      'catalogStatus.blocked': 'blocked',
      'catalogStatus.retired': 'retired',

      'history.unavailable': 'History is unavailable.',
      'history.repairHint':
        'Run "npm run history:repair -- --apply" if the store reports corruption you expect to clear.',
      'history.recorded.label': 'Recorded entries',
      'history.recorded.note': '{executions} execution runs · {invocations} zero-test invocations',
      'history.cumulative.label': 'Cumulative (execution runs)',
      'history.cumulative.value': '{runs} runs, {tests} tests',
      'history.cumulative.note': '{passed} passed · {failed} failed · {timedOut} timed out',
      'history.invocationsAlert':
        '{count} zero-test invocation(s) are kept as evidence but are not runs and cannot be evidence of a passing run.',
      'history.none': 'No runs recorded yet.',
      'history.viewRun': 'View run {runId}',
      'th.runId': 'run id',
      'th.started': 'started',
      'th.target': 'target',
      'th.passedTotal': 'passed/total',
      'th.failedTimeout': 'failed/timeout',
      'th.notes': 'notes',
      'history.footer':
        'Older entries are kept in artifacts/history/ and searchable with "npm run history:report -- --since=<date>".',
      'history.note.policy': 'policy violations: {n}',
      'history.note.invocation': 'zero-test invocation',

      'sec.trend.title': 'Trend',
      'sec.trend.desc': 'How the suite is moving run over run, and what changed since the previous execution run.',
      'trend.loading': 'Loading trend…',
      'trend.unavailable': 'Trend is unavailable: {message}',
      'trend.none': 'No execution runs recorded yet. Run the suite to start a trend.',
      'trend.summary.runs.label': 'Execution runs',
      'trend.summary.runs.note': '{greens} green · {consecutive} in the current green streak',
      'trend.summary.latest.label': 'Latest pass rate',
      'trend.summary.latest.note': 'run {runId}',
      'trend.summary.average.label': 'Average pass rate',
      'trend.summary.average.note': 'across {runs} runs',
      'trend.summary.flaky.label': 'Flaky checks',
      'trend.summary.flaky.note': 'passed only after a retry',
      'trend.change.title': 'Change since {basis}',
      'trend.change.none': 'There is no previous execution run to compare against yet.',
      'trend.change.ok': 'No regressions against the previous execution run.',
      'trend.change.regressionSection': 'Regressions ({count})',
      'trend.change.fixedSection': 'Fixed ({count})',
      'trend.change.stillFailingSection': 'Still failing ({count})',
      'trend.change.introducedSection': 'Introduced ({count})',
      'trend.change.droppedSection': 'Dropped from the run ({count})',
      'trend.change.delta': '{id}: {baseline} → {current}',
      'trend.change.deltaIntroduced': '{id}: not run → {current}',
      'trend.change.deltaDropped': '{id}: {baseline} → not run',
      'trend.chart.title': 'Pass rate by run (oldest to newest)',
      'trend.table.title': 'Runs',
      'th.trendPassRate': 'pass rate',
      'th.trendGreen': 'green',
      'th.trendFlaky': 'flaky',
      'trend.green.yes': 'green',
      'trend.green.no': 'not green',
      'trend.footer':
        'The comparison here is against the previous execution run, not a pinned baseline. For a pinned comparison, use "npm run trend:report -- --baseline=<runId>".',

      'sec.qualityIntelligence.title': 'Quality Intelligence',
      'sec.qualityIntelligence.desc': 'Deterministic trend-policy signals — baseline vs current pass rate, threshold status, and rollback-review state.',
      'quality.loading': 'Loading quality intelligence…',
      'quality.unavailable': 'Quality intelligence is unavailable: {message}',
      'quality.nodata': 'No execution runs recorded yet. Run the suite to generate trend-policy signals.',
      'quality.insufficient.title': 'More execution history needed',
      'quality.insufficient.body':
        'Trend-policy signals require at least two recorded execution runs. Run the suite twice (for example npm run qa:all), then reload this page.',
      'quality.slo.label': 'SLO',
      'quality.slo.target': 'SLO target',
      'quality.slo.current': 'Current pass rate',
      'quality.slo.currentNote': 'run {runId} · {drop}pp vs baseline',
      'quality.slo.met': 'SLO met',
      'quality.slo.notMet': 'SLO not met',
      'quality.policy.label': 'Policy report',
      'quality.policy.schemaVersion': 'Policy schema v{version}',
      'quality.policy.baseline': 'Baseline run',
      'quality.policy.baselineValue': '{runId} ({date})',
      'quality.policy.current': 'Current run',
      'quality.policy.currentValue': '{runId} ({date})',
      'quality.policy.passRate': 'Pass rate change',
      'quality.policy.passRateValue': '{drop}pp drop',
      'quality.policy.passRateStable': 'No significant pass-rate change',
      'quality.policy.thresholds': 'Thresholds',
      'quality.policy.thresholdSlo': 'SLO: {percent}% pass rate',
      'quality.policy.thresholdDrop': 'Max {max}pp pass-rate drop',
      'quality.policy.thresholdRegressions': 'Zero regressions',
      'quality.policy.thresholdIntroduced': 'Zero introduced failures',
      'quality.policy.thresholdDropped': 'Zero dropped checks',
      'quality.policy.breach': 'Threshold breach',
      'quality.policy.breachNone': 'No threshold breaches',
      'quality.policy.breaches': '{count} threshold breach(es)',
      'quality.policy.rollbackReview': 'Rollback review',
      'quality.policy.rollbackReviewRequired': 'Required',
      'quality.policy.rollbackReviewNotRequired': 'Not required',
      'quality.policy.comparison': 'Catalog comparison',
      'quality.policy.regressions': 'Regressions',
      'quality.policy.introduced': 'Introduced',
      'quality.policy.fixed': 'Fixed',
      'quality.policy.stillFailing': 'Still failing',
      'quality.policy.dropped': 'Dropped',
      'quality.policy.unchanged': 'Unchanged',
      'quality.failureGate.label': 'Latest run failure gate',
      'quality.failureGate.failed': 'Latest execution run has failures',
      'quality.failureGate.passing': 'Latest execution run is clean',
      'quality.failureGate.runId': 'Run {runId}',
      'quality.failureGate.failedCount': '{n} failed',
      'quality.failureGate.timedOutCount': '{n} timed out',
      'quality.failureGate.incomplete': 'Incomplete: {defect}',
      'quality.failureGate.coverageGap': 'Coverage gap: {gap}',
      'quality.policy.healthy': 'Policy healthy — no threshold breaches',
      'quality.policy.unhealthy': 'Policy unhealthy — threshold breach detected',
      'quality.verdict.label': 'Quality verdict',
      'quality.verdict.ok': 'Healthy — policies holding',
      'quality.verdict.bad': 'Needs attention',
      'quality.verdict.warn': 'Watch — no hard breach yet',
      'quality.supporting.label': 'Supporting signals',
      'quality.errorBudget.label': 'Error Budget',
      'quality.errorBudget.consumed': '{value}% consumed',
      'quality.errorBudget.remaining': '{value}% remaining',
      'quality.defectDensity.label': 'Defect Density',
      'quality.defectDensity.value': '{value} per 100 tests',
      'quality.defectDensity.clusterValue': '{value} cluster obs. per 100 tests',
      'quality.flake.label': 'Flake Analytics',
      'quality.flake.rate': '{value}% flake rate',
      'quality.flake.quarantined': '{count} quarantined',
      'quality.clusters.label': 'Top Failure Clusters',
      'quality.clusters.none': 'No failure clusters recorded.',
      'quality.clusters.occurrences': '{count} occurrence(s)',
      'quality.clusters.affectedTests': 'Affected tests',
      'quality.recurrence.label': 'Failure Recurrence',
      'quality.recurrence.empty': 'No failure clusters recorded yet — cross-run recurrence needs at least one clustered run.',
      'quality.recurrence.runsAnalysed': 'Runs analysed: {count}',
      'quality.recurrence.latestRun': 'Latest run: {runId}',
      'quality.recurrence.clusterCount': '{count} distinct cluster(s)',
      'quality.recurrence.classificationNew': 'new',
      'quality.recurrence.classificationRecurring': 'recurring',
      'quality.recurrence.classificationRecovered': 'recovered',
      'quality.recurrence.firstSeen': 'First seen',
      'quality.recurrence.lastSeen': 'Last seen',
      'quality.recurrence.runs': 'Runs',
      'quality.recurrence.occurrences': 'Occurrences',
      'qi.recurrence.th.id': 'cluster id',
      'qi.recurrence.th.class': 'classification',
      'qi.recurrence.th.catalog': 'catalog id',
      'qi.recurrence.th.runs': 'runs',
      'qi.recurrence.th.occurrences': 'occurrences',
      'qi.recurrence.th.firstSeen': 'first seen',
      'qi.recurrence.th.lastSeen': 'last seen',
      'quality.alerts.label': 'Alert Rules',
      'quality.alerts.passed': 'All rules passing',
      'quality.alerts.fired': '{count} rule(s) fired',
      'quality.metrics.label': 'Metrics History',
      'quality.metrics.empty': 'No metrics recorded yet — run "npm run metrics:record" to seed the store.',
      'quality.metrics.evaluated': 'Evaluated',
      'quality.metrics.passed': 'Passed',
      'quality.metrics.failed': 'Failed',
      'quality.recommendations.label': 'QA Recommendations',
      'quality.recommendations.empty': 'No recommendations — quality is stable or not enough history yet.',
      'quality.recommendations.fact': 'Observed facts',
      'quality.recommendations.interpretation': 'Interpretation',
      'quality.recommendations.cost': 'Cost',
      'quality.recommendations.aiOff': 'Deterministic (AI off, cost 0)',
      'quality.risk.label': 'Top Risks',
      'quality.risk.empty': 'No risks — not enough history yet.',
      'quality.risk.score': 'Risk {score}',
      'quality.risk.heatmap': 'Risk by Domain',
      'quality.risk.levelLow': 'Low risk',
      'quality.risk.levelMedium': 'Medium risk',
      'quality.risk.levelHigh': 'High risk',
      'quality.risk.legend': 'Risk level',
      'quality.risk.heatmapTitle': 'Domain {code}: average risk score {avg}/100 over {count} tests',
      'quality.anomaly.label': 'Anomalies',
      'quality.anomaly.empty': 'No anomalies detected.',
      'quality.anomaly.badge': 'anomaly',
      'quality.anomaly.kind': 'kind',
      'quality.anomaly.observed': 'observed',
      'quality.anomaly.expected': 'expected',
      'quality.gate.incomplete': 'Incomplete',
      'quality.gate.coverageGap': 'Coverage gap',
      'quality.risk.tests': '{count} tests',
      'qi.clusters.th.id': 'cluster id',
      'qi.clusters.th.class': 'failure class',
      'qi.clusters.th.occurrences': 'occurrences',
      'qi.clusters.th.sample': 'sample summary',
      'quality.metrics.sparklineLabel': 'Metrics sparkline (evaluated)',
      'quality.trend.sparklineLabel': 'Trend sparkline (pass rate)',
      'quality.section.slo': 'A. SLO / Error Budget',
      'quality.section.policy': 'B. Policy / Rollback',

      'sec.observatory.title': 'Observatory',
      'sec.observatory.desc':
        'Read-only projections of recorded QA evidence — runs, catalog, metrics, baseline, quarantine, and failure clusters.',
      'observatory.loading': 'Loading observatory…',
      'observatory.unavailable': 'Observatory data is unavailable: {message}',
      'observatory.empty': 'No evidence recorded yet.',
      'observatory.runs.label': 'Runs',
      'observatory.runs.recentNote': 'Showing the latest {shown} of {total} recorded runs.',
      'observatory.runs.indexLabel': 'All recorded run IDs',
      'observatory.catalog.label': 'Catalog',
      'observatory.metrics.label': 'Metrics history',
      'observatory.baseline.label': 'Baseline',
      'observatory.quarantine.label': 'Quarantine',
      'observatory.clusters.label': 'Failure clusters',
      'observatory.catalog.total': 'Catalog total',
      'observatory.catalog.automated': 'Automated',
      'observatory.catalog.nonRetired': 'Non-retired',
      'observatory.catalog.byStatus': 'Entries by status',
      'observatory.quarantine.th.id': 'quarantine id',
      'observatory.quarantine.th.reason': 'reason',
      'observatory.quarantine.th.evidence': 'evidence runs',

      'browsers.none':
        'No browser-launch verdict recorded yet. Run "npm run probe:browsers" to establish which browsers can start on this machine.',
      'th.browser': 'browser',
      'th.verdict': 'measured verdict',
      'th.failureSignature': 'failure signature',
      'browsers.footer':
        'Local runs are limited to chromium by ADR-0001; firefox and webkit are assigned to the CI/remote host, where their system dependencies are installed. See documentation/decisions.md.',

      'environment.none': 'No environment report recorded yet. Run "npm run inspect:env".',
      'env.recordedAt': 'Recorded at',
      'env.distro': 'Distro',
      'env.arch': 'Architecture',
      'env.cpus': 'CPUs',
      'env.node': 'Node',
      'env.playwright': 'Playwright',
      'env.browsersPath': 'Browsers path',
      'env.warnings': 'Environment warnings:',

      'config.unavailable': 'Run configuration is unavailable right now: {reason}',
      'config.unknownReason': 'unknown reason',
      'config.hint':
        'Check TEST_ENVIRONMENT, COHABIT_BASE_URL and the other variables documented in .env.example, then restart the dashboard with "npm run dashboard".',
      'config.environment': 'Environment',
      'config.baseUrl': 'Base URL',
      'config.baseUrlSource': 'Base URL source',
      'config.hostAllowlist': 'Host allowlist',
      'config.none': 'none',
      'config.placeholder': 'Placeholder target',
      'config.placeholderYes': 'yes — this is the QA Lab’s own page, NOT Cohabit',
      'config.placeholderNo': 'no',
      'config.mutation': 'Mutation permitted',
      'config.ci': 'Automated pipeline run',
      'config.runSeed': 'Run seed',
      'config.artifactPolicy': 'Artifact policy',
      'config.artifactPolicyValue': '{name} (trace={trace}, screenshot={screenshot}, video={video}, storageState={storageState})',
      'config.warnings': 'Configuration warnings:',
      'config.planTitle': 'What a run would do right now',
      'th.attribute': 'attribute',
      'th.value': 'value',
      'plan.executionHost': 'Execution host',
      'plan.eligible': 'Eligible automated checks',
      'plan.excluded': 'Excluded by policy',
      'plan.notAutomated': 'Not automated (coverage gap)',
      'plan.projects': 'Projects',
      'plan.browsers': 'Browsers',
      'plan.estimated': 'Estimated executions',
      'plan.estimatedValue': '{n} (matrix-based estimate)',
      'plan.noneEnabled': 'NONE ENABLED',

      'guidance.noRun':
        'No run has been recorded yet. Start with a quick smoke run: npm run qa:smoke in your terminal, then npm run qa:all.',
      'guidance.failed': 'The latest run needs attention. Review the failures below, fix the cause, then re-run npm run qa:all.',
      'guidance.incomplete':
        'The latest run is incomplete or has a coverage gap. Read the notes in Latest run, then re-run npm run qa:all.',
      'guidance.policy': 'The latest run recorded policy violations. Correct the configuration before re-running.',
      'guidance.placeholder':
        'Every recorded check is passing against the QA Lab placeholder, not Cohabit. The next step is wiring up a real Cohabit URL when integration is ready.',
      'guidance.ok':
        'All recorded checks are passing against {target}. No action needed — re-run npm run qa:all whenever you want fresh results.',

      'fatal.title': 'Dashboard could not be loaded',
      'fatal.offline': 'Dashboard offline',

      // Phase 16.1: First-Run UI
       'firstrun.title': 'First Run',
       'firstrun.desc': 'Guided smoke run against the QA Lab placeholder. Safe, atomic, and traceable.',
       'firstrun.ready': 'Ready to run',
       'firstrun.notReady': 'Not ready',
       'firstrun.checkPlaceholder': 'Placeholder server reachable',
       'firstrun.checkLock': 'No concurrent run',
       'firstrun.checkBrowser': 'Chromium available',
       'firstrun.checkPlan': 'Run plan valid',
       'firstrun.trigger': 'Run smoke suite',
       'firstrun.cancel': 'Cancel smoke run',
       'firstrun.triggered': 'Smoke run triggered',
       'firstrun.running': 'Running…',
       'firstrun.complete': 'Run complete',
       'firstrun.failed': 'Run failed',
       'firstrun.cancelled': 'Run cancelled',
       'firstrun.status': 'Status',
       'firstrun.phase': 'Phase',
       'firstrun.startTime': 'Started',
       'firstrun.endTime': 'Ended',
       'firstrun.lockOwner': 'Lock owner',
       'firstrun.lockHeld': 'Lock held',
       'firstrun.noRun': 'No run recorded yet',

      'footer.part1': "Every figure on this page is read live from the QA Lab's own artifacts and code: the catalogue (",
      'footer.part2': '), the latest run (',
      'footer.part3': '), the evidence history (',
      'footer.part4': '), the browser probe and environment report (',
      'footer.part5':
        '), and the resolved configuration. Nothing is stored or invented here, the dashboard is read-only, and evidence files are only served when the latest run manifest explicitly records them.',
      'footer.refreshed': 'Refreshed {date} — reload the page to pull fresh results.',
      'backToTop': 'Back to top',
      'returnToLaunch': 'Return to Launch',

      'common.na': 'n/a',
      'common.unknown': 'unknown',
      'common.failed': 'failed',
      'common.timedOut': 'timed out',
      'th.check': 'check',
      'tables.scrollAria': 'Scroll the table horizontally — Tab to reach it, arrow keys to scroll.',
      'th.value': 'value',
      'th.threshold': 'threshold',
      'th.status': 'status',
    },

    fr: {
      'doc.title': 'Cohabit QA Lab — Tableau de bord',
      skip: 'Aller au contenu',
      'brand.kicker': 'Assurance qualité indépendante',
      'brand.sub': 'Teste Cohabit de l’extérieur. L’application testée réside dans un dépôt distinct.',
      'status.loading': 'Chargement du statut…',
      'loading.text': 'Chargement du tableau de bord QA Lab…',
      noscript: 'Activez JavaScript pour afficher le tableau de bord QA Lab.',
      'lang.group': 'Language / Langue',

      'sec.status.title': 'État',
      'sec.status.desc':
        'En un coup d’œil — le QA Lab est-il sain, qu’est-ce qui a tourné en dernier, quelle part est automatisée, et sur quoi.',
      'sec.run.title': 'Dernière exécution',
      'sec.run.desc': 'L’exécution la plus récente de la suite, son résultat et les preuves enregistrées.',
      'sec.failures.title': 'Échecs et interruptions',
      'sec.failures.desc': 'Ce qui demande attention dans la dernière exécution, avec les preuves enregistrées.',
      'sec.tests.title': 'Détail de l’exécution',
      'sec.tests.desc': 'Chaque entrée enregistrée de l’exécution sélectionnée.',
      'sec.coverage.title': 'Couverture',
      'sec.coverage.desc': 'Quelle part du catalogue QA suivi s’exécute réellement, et où sont les lacunes.',
      'sec.history.title': 'Historique',
      'sec.history.desc':
        'Chaque exécution enregistrée, de la plus récente à la plus ancienne. Sélectionnez une ligne pour l’inspecter.',
      'sec.browsers.title': 'Navigateurs',
      'sec.browsers.desc': 'Quels navigateurs peuvent réellement démarrer sur cette machine, selon la sonde.',
      'sec.environment.title': 'Environnement',
      'sec.environment.desc': 'La machine sur laquelle tourne le QA Lab, enregistrée par le rapport d’environnement.',
       'sec.config.title': 'Configuration de la prochaine exécution',
       'sec.config.desc': 'Ce que le QA Lab est configuré pour cibler lors de la prochaine exécution.',

       'firstrun.title': 'Premier lancement',
       'firstrun.desc': 'Lancement de smoke test guidé contre la page de remplacement du QA Lab. Sûr, atomique et traçable.',
       'firstrun.ready': 'Prêt à lancer',
       'firstrun.notReady': 'Pas prêt',
       'firstrun.checkPlaceholder': 'Serveur de remplacement accessible',
       'firstrun.checkLock': 'Pas de lancement concurrent',
       'firstrun.checkBrowser': 'Chromium disponible',
       'firstrun.checkPlan': 'Plan de lancement valide',
       'firstrun.trigger': 'Lancer le smoke test',
       'firstrun.cancel': 'Annuler le smoke test',
       'firstrun.triggered': 'Smoke test lancé',
       'firstrun.running': 'En cours…',
       'firstrun.complete': 'Lancement terminé',
       'firstrun.failed': 'Lancement échoué',
       'firstrun.cancelled': 'Lancement annulé',
       'firstrun.status': 'Statut',
       'firstrun.phase': 'Phase',
       'firstrun.startTime': 'Début',
       'firstrun.endTime': 'Fin',
       'firstrun.lockOwner': 'Propriétaire du verrou',
       'firstrun.lockHeld': 'Verrou actif',
       'firstrun.noRun': 'Pas de lancement enregistré',

       'sections.label': 'Sections',
      'sections.scrollAria': 'Sections — faites défiler horizontalement pour en voir plus',

      'status.noRun': 'Aucune exécution pour l’instant',
      'status.passing': 'Dernière exécution réussie',
      'status.attention': 'La dernière exécution nécessite une intervention',

      'banner.placeholder.title': 'PAS COHABIT — cible de remplacement',
      'banner.placeholder.body':
        'La cible actuelle est la page de test du QA Lab (« {origin} »). Il n’y a pas encore de connexion réelle à Cohabit, donc chaque résultat de cette page décrit le banc d’essai et la page de remplacement, pas l’application partenaire.',
      'banner.configured.title': 'Cible configurée : {baseUrl}',
      'banner.configured.body':
        'Environnement cible « {environment} » — ce n’est PAS la page de remplacement du QA Lab. Le tableau de bord lui-même ne s’est connecté à rien ; lancer la suite doit se faire délibérément depuis le terminal.',
      'banner.recorded.title': 'Cible enregistrée : {host} ({environment})',
      'banner.recorded.body':
        'Il s’agit de l’exécution enregistrée la plus récente. Le tableau de bord lui-même ne s’est pas connecté à Cohabit.',
      'banner.none.title': 'Aucune exécution enregistrée',
      'banner.none.body':
        'L’échafaudage du QA Lab est affiché tant qu’une URL Cohabit réelle n’est pas fournie. Rien sur cette page n’est un résultat Cohabit.',

      'overview.qaStatus.label': 'État du QA Lab',
      'overview.qaStatus.noteOk': 'Le banc d’essai, le catalogue et le stockage de preuves sont lisibles.',
      'overview.qaStatus.noteBad': 'Voir les sections ci-dessous.',
      'overview.latestRun.label': 'Dernière exécution',
      'overview.latestRun.valueInvocation': '0 test (invocation)',
      'overview.latestRun.valueNoRun': 'Pas encore d’exécution',
      'overview.latestRun.valuePassed': '{passed} sur {total} réussis',
      'overview.latestRun.noteRun': 'exécution {runId}',
      'overview.latestRun.noteNone': 'rien d’enregistré pour l’instant',
      'overview.coverage.label': 'Couverture d’automatisation',
      'overview.coverage.value': '{auto} sur {nonRetired} automatisés',
      'overview.coverage.note': '{pct} de la couverture QA s’exécute',
      'overview.target.label': 'Cible actuelle',
      'overview.target.value': '{name} · {host}',
      'overview.target.notePlaceholder': 'Page de remplacement du QA Lab — PAS Cohabit',
      'overview.target.noteEnv': 'environnement {name}',

      'run.unavailable': 'Dernière exécution indisponible.',
      'run.passing': 'Exécution réussie',
      'run.attention': 'L’exécution nécessite une intervention',
      'run.flagged': 'Exécution terminée, mais signalée',
      'run.sub': '{passed} sur {total} tests réussis · suite terminée avec le statut « {status} »',
      'run.rawLink': 'Rapport brut (JSON)',
      'run.started': 'Commencée',
      'run.duration': 'durée {duration}',
      'run.target': 'Cible',
      'run.productionSuffix': ' · PRODUCTION',
      'run.projects': 'Projets',
      'run.noneConfigured': 'aucun configuré',
      'run.setup': 'Préparation',
      'run.setupValue': '{passed}/{total} réussis',
      'run.setupNote': 'projets d’authentification et de pré-exécution',
      'run.meta.runId': 'ID d’exécution',
      'run.meta.suiteStatus': 'Statut de la suite',
      'run.meta.baseUrlHost': 'Hôte de l’URL de base',
      'run.meta.gitCommit': 'Commit Git',
      'run.meta.policyViolations': 'Violations de politique',
      'run.meta.planned': 'Prévu vs exécuté',
      'run.meta.plannedValue': '{executed} sur {eligible} vérifications prévues exécutées',
      'run.policyViolationsAlert':
        'Violations de politique enregistrées : {count}. Une vérification a tenté de s’exécuter là où la politique d’environnement l’interdit.',
      'run.complete':
        'L’exécution est complète : chaque test prévu a été rapporté et la couverture correspond au plan.',

      'totals.legend.passed': 'réussis',
      'totals.legend.failed': 'échoués',
      'totals.legend.timedOut': 'expirés',
      'totals.legend.skipped': 'ignorés',
      'totals.legend.interrupted': 'interrompus',
      'totals.legend.flaky': 'instables (réussis après nouvelle tentative)',
      'totals.aria':
        '{passed} réussis, {failed} échoués, {timedOut} expirés, {skipped} ignorés, {interrupted} interrompus, {flaky} instables après nouvelle tentative',

      'outcome.passed': 'réussi',
      'outcome.failed': 'échoué',
      'outcome.timedOut': 'expiré',
      'outcome.interrupted': 'interrompu',
      'outcome.skipped': 'ignoré',
      'outcome.running': 'en cours',
      'outcome.invocation': 'invocation',

      'workflow.summary': 'Flux de travail opérateur',
      'workflow.hint': 'l\'exécution de la fumée de sécurité est disponible depuis cette page',
      'workflow.note':
        'Le tableau de bord est local-first et safety-scoped. Il peut lancer la seule exécution de fumée chromium locale approuvée. L\'exécution complète/manuelle de la suite utilise toujours les scripts npm dans votre terminal.',
      'workflow.cmd.qaAll': 'lancer la suite complète configurée pour cette machine',
      'workflow.cmd.qaSmoke': 'suite de fumée chromium rapide',
      'workflow.cmd.report': 'afficher le dernier rapport d’exécution dans le terminal',
      'workflow.cmd.preflight': 'prévisualiser ce qu’une exécution ferait, sans l’exécuter',
      'workflow.cmd.dashboard': 'rouvrir ce tableau de bord',
      'workflow.cmd.history': 'rechercher dans l’historique enregistré',

      'failure.noEvidence': 'aucune preuve enregistrée pour cet échec',
      'failure.untagged': 'test sans étiquette',
      'failure.summary':
        '{count} vérification(s) échouée(s) ou expirée(s) dans la dernière exécution, avec les preuves enregistrées pour chacune.',

      'tests.title': 'Chaque entrée enregistrée de l’exécution sélectionnée.',
      'tests.titleHistory':
        'Chaque entrée enregistrée de l’exécution sélectionnée. Les liens de preuve ne sont actifs que pour la dernière exécution.',
      'tests.statusLine':
        '{runId} — {count} tests enregistrés. Cliquez sur une ligne dans l’Historique pour inspecter une autre exécution.',
      'tests.statusLineHistory': '{runId} — {count} tests enregistrés.',
      'tests.statusLineTail': ' Les liens de preuve ne sont actifs que pour la dernière exécution.',
      'tests.loading': 'Chargement de l’exécution {runId}…',
      'tests.loadError': 'Impossible de charger le détail de l’exécution : {message}',
      'tests.loadRunError': 'Impossible de charger {runId} : {message}',
      'tests.announce': 'Affichage de l’exécution {runId}',
      'tests.setupSuffix': ' préparation',
      'tests.retry': 'nouvelle tentative {n}',
      'th.outcome': 'résultat',
      'th.catalogId': 'id catalogue',
      'th.title': 'titre',
      'th.project': 'projet',
      'th.browser': 'navigateur',
      'th.duration': 'durée',
      'th.retry': 'nouvelle tentative',
      'th.failureEvidence': 'échec / preuve',

      'coverage.automatedExec': ' vérifications automatisées s’exécutent réellement',
      'coverage.gap': ' manuelles, prévues ou bloquées — la lacune d’automatisation',
      'coverage.donutCap': 'automatisé',
      'coverage.donutAria': '{pct} pour cent automatisé',
      'coverage.totalCoverage.label': 'Couverture QA totale',
      'coverage.totalCoverage.value': '{n} entrées',
      'coverage.totalCoverage.note': 'tout ce que le QA Lab suit, y compris manuel, prévu et bloqué',
      'coverage.automated.label': 'Automatisé',
      'coverage.automated.note': '{pct} de la couverture QA s’exécute réellement',
      'coverage.notAuto.label': 'Pas encore automatisé',
      'coverage.notAuto.note': 'une lacune de couverture, pas une décision de politique',
      'coverage.catalogTotal.label': 'Total du catalogue',
      'coverage.catalogTotal.note': '{retired} retirés',
      'coverage.byStatus': 'Par statut',
      'coverage.byDomain': 'Par domaine',
      'coverage.byRisk': 'Par risque de mutation',
      'th.status': 'statut',
      'th.entries': 'entrées',
      'th.domain': 'domaine',
      'th.meaning': 'signification',
      'th.automatedTotal': 'automatisé / total',
      'th.automation': 'automatisation',
      'th.class': 'classe',
      'th.checks': 'vérifications',
      'th.productionNote': 'note production',
      'risk.readOnly': 'ceux-ci peuvent être autorisés à s’exécuter en production',
      'risk.never': 'jamais éligibles à la production',
      'coverage.disclaimer':
        'La couverture automatisée est la couverture que le système QA peut exécuter maintenant. Ce n’est pas une affirmation sur ce que fait réellement Cohabit.',
      'catalogStatus.automated': 'automatisé',
      'catalogStatus.manual': 'manuel',
      'catalogStatus.planned': 'prévu',
      'catalogStatus.blocked': 'bloqué',
      'catalogStatus.retired': 'retiré',

      'history.unavailable': 'L’historique est indisponible.',
      'history.repairHint':
        'Exécutez « npm run history:repair -- --apply » si le stockage signale une corruption que vous pensez pouvoir corriger.',
      'history.recorded.label': 'Entrées enregistrées',
      'history.recorded.note': '{executions} exécutions · {invocations} invocations sans test',
      'history.cumulative.label': 'Cumul (exécutions)',
      'history.cumulative.value': '{runs} exécutions, {tests} tests',
      'history.cumulative.note': '{passed} réussis · {failed} échoués · {timedOut} expirés',
      'history.invocationsAlert':
        '{count} invocation(s) sans test sont conservées comme preuves mais ne sont pas des exécutions et ne peuvent pas prouver une exécution réussie.',
      'history.none': 'Aucune exécution enregistrée pour l’instant.',
      'history.viewRun': 'Voir l’exécution {runId}',
      'th.runId': 'id d’exécution',
      'th.started': 'commencée',
      'th.target': 'cible',
      'th.passedTotal': 'réussis/total',
      'th.failedTimeout': 'échoués/expirés',
      'th.notes': 'notes',
      'history.footer':
        'Les entrées plus anciennes sont conservées dans artifacts/history/ et consultables avec « npm run history:report -- --since=<date> ».',
      'history.note.policy': 'violations de politique : {n}',
      'history.note.invocation': 'invocation sans test',

      'sec.trend.title': 'Tendance',
      'sec.trend.desc':
        'Comment la suite évolue d’une exécution à l’autre, et ce qui a changé depuis l’exécution précédente.',
      'trend.loading': 'Chargement de la tendance…',
      'trend.unavailable': 'La tendance est indisponible : {message}',
      'trend.none': 'Aucune exécution enregistrée pour l’instant. Lancez la suite pour commencer une tendance.',
      'trend.summary.runs.label': 'Exécutions',
      'trend.summary.runs.note': '{greens} vertes · {consecutive} dans la série verte actuelle',
      'trend.summary.latest.label': 'Taux de réussite le plus récent',
      'trend.summary.latest.note': 'exécution {runId}',
      'trend.summary.average.label': 'Taux de réussite moyen',
      'trend.summary.average.note': 'sur {runs} exécutions',
      'trend.summary.flaky.label': 'Vérifications instables',
      'trend.summary.flaky.note': 'réussies seulement après une nouvelle tentative',
      'trend.change.title': 'Changement depuis {basis}',
      'trend.change.none': 'Il n’y a pas encore d’exécution précédente à comparer.',
      'trend.change.ok': 'Aucune régression par rapport à l’exécution précédente.',
      'trend.change.regressionSection': 'Régressions ({count})',
      'trend.change.fixedSection': 'Corrigées ({count})',
      'trend.change.stillFailingSection': 'Toujours en échec ({count})',
      'trend.change.introducedSection': 'Apparues ({count})',
      'trend.change.droppedSection': 'Disparues de l’exécution ({count})',
      'trend.change.delta': '{id} : {baseline} → {current}',
      'trend.change.deltaIntroduced': '{id} : non exécuté → {current}',
      'trend.change.deltaDropped': '{id} : {baseline} → non exécuté',
      'trend.chart.title': 'Taux de réussite par exécution (du plus ancien au plus récent)',
      'trend.table.title': 'Exécutions',
      'th.trendPassRate': 'taux de réussite',
      'th.trendGreen': 'verte',
      'th.trendFlaky': 'instables',
      'trend.green.yes': 'verte',
      'trend.green.no': 'non verte',
      'sec.qualityIntelligence.title': 'Intelligence qualit\u00e9',
      'sec.qualityIntelligence.desc':
        'Signaux d\u00e9terministes de politique de tendance \u2014 taux de r\u00e9ussite de base vs courant, \u00e9tat des seuils, et \u00e9tat de la r\u00e9vision de repli.',
      'quality.loading': 'Chargement de l\u2019intelligence qualit\u00e9\u2026',
      'quality.unavailable': 'L\u2019intelligence qualit\u00e9 est indisponible : {message}',
      'quality.nodata':
        'Aucune ex\u00e9cution enregistr\u00e9e pour l\u2019instant. Lancez la suite pour g\u00e9n\u00e9rer les signaux de politique de tendance.',
      'quality.insufficient.title': 'Historique d\u2019ex\u00e9cution insuffisant',
      'quality.insufficient.body':
        'Les signaux de politique de tendance exigent au moins deux ex\u00e9cutions enregistr\u00e9es. Lancez la suite deux fois (par exemple npm run qa:all), puis rechargez cette page.',
      'quality.slo.label': 'SLO',
      'quality.slo.target': 'Objectif SLO',
      'quality.slo.current': 'Taux de r\u00e9ussite actuel',
      'quality.slo.currentNote': 'ex\u00e9cution {runId} \u00b7 {drop}pp vs base',
      'quality.slo.met': 'SLO atteint',
      'quality.slo.notMet': 'SLO non atteint',
      'quality.policy.label': 'Rapport de politique',
      'quality.policy.schemaVersion': 'Version du sch\u00e9ma de politique v{version}',
      'quality.policy.baseline': 'Ex\u00e9cution de base',
      'quality.policy.baselineValue': '{runId} ({date})',
      'quality.policy.current': 'Ex\u00e9cution courante',
      'quality.policy.currentValue': '{runId} ({date})',
      'quality.policy.passRate': 'Variation du taux de r\u00e9ussite',
      'quality.policy.passRateValue': 'Baisse de {drop}pp',
      'quality.policy.passRateStable': 'Variation insignifiante du taux de r\u00e9ussite',
      'quality.policy.thresholds': 'Seuils',
      'quality.policy.thresholdSlo': 'SLO : {percent}% de taux de r\u00e9ussite',
      'quality.policy.thresholdDrop': 'Baisse max de {max}pp du taux de r\u00e9ussite',
      'quality.policy.thresholdRegressions': 'Z\u00e9ro r\u00e9gression',
      'quality.policy.thresholdIntroduced': 'Z\u00e9ro \u00e9chec introduit',
      'quality.policy.thresholdDropped': 'Z\u00e9ro v\u00e9rification supprim\u00e9e',
      'quality.policy.breach': 'Violation de seuil',
      'quality.policy.breachNone': 'Aucune violation de seuil',
      'quality.policy.breaches': '{count} violation(s) de seuil',
      'quality.policy.rollbackReview': 'R\u00e9vision de repli',
      'quality.policy.rollbackReviewRequired': 'Requise',
      'quality.policy.rollbackReviewNotRequired': 'Non requise',
      'quality.policy.comparison': 'Comparaison du catalogue',
      'quality.policy.regressions': 'R\u00e9gressions',
      'quality.policy.introduced': 'Introduites',
      'quality.policy.fixed': 'Corrig\u00e9es',
      'quality.policy.stillFailing': 'Toujours en \u00e9chec',
      'quality.policy.dropped': 'Supprim\u00e9es',
      'quality.policy.unchanged': 'Inchang\u00e9es',
      'quality.failureGate.label': 'Porte d\u2019\u00e9chec de la derni\u00e8re ex\u00e9cution',
      'quality.failureGate.failed': 'La derni\u00e8re ex\u00e9cution comporte des \u00e9checs',
      'quality.failureGate.passing': 'La derni\u00e8re ex\u00e9cution est propre',
      'quality.failureGate.runId': 'Ex\u00e9cution {runId}',
      'quality.failureGate.failedCount': '{n} \u00e9chou\u00e9(s)',
      'quality.failureGate.timedOutCount': '{n} expir\u00e9(s)',
      'quality.failureGate.incomplete': 'Incomplet : {defect}',
      'quality.failureGate.coverageGap': 'Lacune de couverture : {gap}',
      'quality.policy.healthy': 'Politique saine \u2014 aucune violation de seuil',
      'quality.policy.unhealthy': 'Politique insalubre \u2014 violation de seuil d\u00e9tect\u00e9e',
      'quality.verdict.label': 'Verdict qualit\u00e9',
      'quality.verdict.ok': 'Sain \u2014 politiques respect\u00e9es',
      'quality.verdict.bad': '\u00c0 examiner',
      'quality.verdict.warn': '\u00c0 surveiller \u2014 aucune violation nette',
      'quality.supporting.label': 'Signaux compl\u00e9mentaires',
      'quality.errorBudget.label': 'Budget d\u2019erreur',
      'quality.errorBudget.consumed': '{value}% consomm\u00e9',
      'quality.errorBudget.remaining': '{value}% restant',
      'quality.defectDensity.label': 'Densit\u00e9 de d\u00e9fauts',
      'quality.defectDensity.value': '{value} pour 100 tests',
      'quality.defectDensity.clusterValue': '{value} obs. de clusters pour 100 tests',
      'quality.flake.label': 'Analyse de la fiabilit\u00e9',
      'quality.flake.rate': '{value}% de taux d\u2019instabilit\u00e9',
      'quality.flake.quarantined': '{count} en quarantaine',
      'quality.clusters.label': 'Principaux clusters d\u2019\u00e9checs',
      'quality.clusters.none': 'Aucun cluster d\u2019\u00e9chec enregistr\u00e9.',
      'quality.clusters.occurrences': '{count} occurrence(s)',
      'quality.clusters.affectedTests': 'Tests affect\u00e9s',
      'quality.recurrence.label': 'R\u00e9currence des \u00e9checs',
      'quality.recurrence.empty': 'Aucun cluster d\u2019\u00e9chec enregistr\u00e9 — la r\u00e9currence inter-ex\u00e9cutions n\u00e9cessite au moins une ex\u00e9cution de clusters.',
      'quality.recurrence.runsAnalysed': 'Ex\u00e9cutions analys\u00e9es : {count}',
      'quality.recurrence.latestRun': 'Derni\u00e8re ex\u00e9cution : {runId}',
      'quality.recurrence.clusterCount': '{count} cluster(s) distinct(s)',
      'quality.recurrence.classificationNew': 'nouveau',
      'quality.recurrence.classificationRecurring': 'r\u00e9current',
      'quality.recurrence.classificationRecovered': 'r\u00e9tabli',
      'quality.recurrence.firstSeen': 'Premi\u00e8re observation',
      'quality.recurrence.lastSeen': 'Derni\u00e8re observation',
      'quality.recurrence.runs': 'Ex\u00e9cutions',
      'quality.recurrence.occurrences': 'Occurrences',
      'qi.recurrence.th.id': 'id cluster',
      'qi.recurrence.th.class': 'classification',
      'qi.recurrence.th.catalog': 'id catalogue',
      'qi.recurrence.th.runs': 'ex\u00e9cutions',
      'qi.recurrence.th.occurrences': 'occurrences',
      'qi.recurrence.th.firstSeen': 'premi\u00e8re observation',
      'qi.recurrence.th.lastSeen': 'derni\u00e8re observation',
      'quality.alerts.label': 'R\u00e8gles d\u2019alerte',
      'quality.alerts.passed': 'Toutes les r\u00e8gles sont satisfaites',
      'quality.alerts.fired': '{count} r\u00e8gle(s) d\u00e9clench\u00e9e(s)',
      'quality.metrics.label': 'Historique des métriques',
      'quality.metrics.empty': 'Aucune métrique enregistrée — exécutez « npm run metrics:record » pour initialiser le stockage.',
      'quality.metrics.evaluated': 'Évalués',
      'quality.metrics.passed': 'Réussis',
      'quality.metrics.failed': 'Échoués',
      'quality.recommendations.label': 'Recommandations QA',
      'quality.recommendations.empty': 'Aucune recommandation — qualité stable ou historique insuffisant.',
      'quality.recommendations.fact': 'Faits observés',
      'quality.recommendations.interpretation': 'Interprétation',
      'quality.recommendations.cost': 'Coût',
      'quality.recommendations.aiOff': 'Déterministe (IA désactivée, coût 0)',
      'quality.risk.label': 'Risques principaux',
      'quality.risk.empty': 'Aucun risque — historique insuffisant.',
      'quality.risk.score': 'Risque {score}',
      'quality.risk.heatmap': 'Risque par domaine',
      'quality.risk.levelLow': 'Risque faible',
      'quality.risk.levelMedium': 'Risque moyen',
      'quality.risk.levelHigh': 'Risque élevé',
      'quality.risk.legend': 'Niveau de risque',
      'quality.risk.heatmapTitle': 'Domaine {code} : score de risque moyen {avg}/100 sur {count} tests',
      'quality.anomaly.label': 'Anomalies',
      'quality.anomaly.empty': 'Aucune anomalie détectée.',
      'quality.anomaly.badge': 'anomalie',
      'quality.anomaly.kind': 'type',
      'quality.anomaly.observed': 'observé',
      'quality.anomaly.expected': 'attendu',
      'quality.gate.incomplete': 'Incomplet',
      'quality.gate.coverageGap': 'Lacune de couverture',
      'quality.risk.tests': '{count} tests',
      'qi.clusters.th.id': 'id cluster',
      'qi.clusters.th.class': 'classe d’échec',
      'qi.clusters.th.occurrences': 'occurrences',
      'qi.clusters.th.sample': 'résumé de l’échantillon',
      'quality.metrics.sparklineLabel': 'Mini-graphique métriques (évalués)',
      'quality.trend.sparklineLabel': 'Mini-graphique tendance (taux de réussite)',
      'quality.section.slo': 'A. SLO / Budget d\u2019erreur',
      'quality.section.policy': 'B. Politique / Repli',

      'sec.observatory.title': 'Observatoire',
      'sec.observatory.desc':
        'Projections en lecture seule des preuves QA enregistr\u00e9es — ex\u00e9cutions, catalogue, m\u00e9triques, base, quarantaine et clusters d\u2019\u00e9checs.',
      'observatory.loading': 'Chargement de l\u2019observatoire…',
      'observatory.unavailable': 'Donn\u00e9es de l\u2019observatoire indisponibles : {message}',
      'observatory.empty': 'Aucune preuve enregistr\u00e9e pour l\u2019instant.',
      'observatory.runs.label': 'Ex\u00e9cutions',
      'observatory.runs.recentNote': 'Affichage des {shown} dernières exécutions sur {total}.',
      'observatory.runs.indexLabel': 'Tous les identifiants d’exécution enregistrés',
      'observatory.catalog.label': 'Catalogue',
      'observatory.metrics.label': 'Historique des m\u00e9triques',
      'observatory.baseline.label': 'Base',
      'observatory.quarantine.label': 'Quarantaine',
      'observatory.clusters.label': 'Clusters d\u2019\u00e9checs',
      'observatory.catalog.total': 'Total du catalogue',
      'observatory.catalog.automated': 'Automatis\u00e9es',
      'observatory.catalog.nonRetired': 'Non retir\u00e9es',
      'observatory.catalog.byStatus': 'Entr\u00e9es par statut',
      'observatory.quarantine.th.id': 'id de quarantaine',
      'observatory.quarantine.th.reason': 'motif',
      'observatory.quarantine.th.evidence': 'ex\u00e9cutions de preuve',
      'trend.footer':
        'La comparaison ici porte sur l’exécution précédente, pas sur une base figée. Pour une comparaison figée, utilisez « npm run trend:report -- --baseline=<runId> ».',

      'browsers.none':
        'Aucun verdict de lancement de navigateur enregistré. Exécutez « npm run probe:browsers » pour déterminer quels navigateurs peuvent démarrer sur cette machine.',
      'th.browser': 'navigateur',
      'th.verdict': 'verdict mesuré',
      'th.failureSignature': 'signature d’échec',
      'browsers.footer':
        'Les exécutions locales sont limitées à chromium par l’ADR-0001 ; firefox et webkit sont affectés à l’hôte CI/distant, où leurs dépendances système sont installées. Voir documentation/decisions.md.',

      'environment.none': 'Aucun rapport d’environnement enregistré. Exécutez « npm run inspect:env ».',
      'env.recordedAt': 'Enregistré le',
      'env.distro': 'Distribution',
      'env.arch': 'Architecture',
      'env.cpus': 'CPU',
      'env.node': 'Node',
      'env.playwright': 'Playwright',
      'env.browsersPath': 'Chemin des navigateurs',
      'env.warnings': 'Avertissements d’environnement :',

      'config.unavailable': 'La configuration d’exécution est indisponible pour le moment : {reason}',
      'config.unknownReason': 'raison inconnue',
      'config.hint':
        'Vérifiez TEST_ENVIRONMENT, COHABIT_BASE_URL et les autres variables documentées dans .env.example, puis redémarrez le tableau de bord avec « npm run dashboard ».',
      'config.environment': 'Environnement',
      'config.baseUrl': 'URL de base',
      'config.baseUrlSource': 'Source de l’URL de base',
      'config.hostAllowlist': 'Liste d’hôtes autorisés',
      'config.none': 'aucun',
      'config.placeholder': 'Cible de remplacement',
      'config.placeholderYes': 'oui — c’est la propre page du QA Lab, PAS Cohabit',
      'config.placeholderNo': 'non',
      'config.mutation': 'Mutation autorisée',
      'config.ci': 'Exécution du pipeline automatisé',
      'config.runSeed': 'Graine d’exécution',
      'config.artifactPolicy': 'Politique d’artefacts',
      'config.artifactPolicyValue':
        '{name} (trace={trace}, screenshot={screenshot}, video={video}, storageState={storageState})',
      'config.warnings': 'Avertissements de configuration :',
      'config.planTitle': 'Ce qu’une exécution ferait maintenant',
      'th.attribute': 'attribut',
      'th.value': 'valeur',
      'plan.executionHost': 'Hôte d’exécution',
      'plan.eligible': 'Vérifications automatisées éligibles',
      'plan.excluded': 'Exclues par la politique',
      'plan.notAutomated': 'Non automatisées (lacune de couverture)',
      'plan.projects': 'Projets',
      'plan.browsers': 'Navigateurs',
      'plan.estimated': 'Exécutions estimées',
      'plan.estimatedValue': '{n} (estimation basée sur la matrice)',
      'plan.noneEnabled': 'AUCUN ACTIVÉ',

      'guidance.noRun':
        'Aucune exécution n’a encore été enregistrée. Commencez par une exécution de fumée rapide : npm run qa:smoke dans votre terminal, puis npm run qa:all.',
      'guidance.failed':
        'La dernière exécution nécessite une intervention. Examinez les échecs ci-dessous, corrigez la cause, puis relancez npm run qa:all.',
      'guidance.incomplete':
        'La dernière exécution est incomplète ou présente une lacune de couverture. Lisez les notes dans Dernière exécution, puis relancez npm run qa:all.',
      'guidance.policy':
        'La dernière exécution a enregistré des violations de politique. Corrigez la configuration avant de relancer.',
      'guidance.placeholder':
        'Toutes les vérifications enregistrées réussissent contre la page de remplacement du QA Lab, pas Cohabit. La prochaine étape est de connecter une véritable URL Cohabit lorsque l’intégration sera prête.',
      'guidance.ok':
        'Toutes les vérifications enregistrées réussissent contre {target}. Aucune action nécessaire — relancez npm run qa:all quand vous voulez des résultats frais.',

      'fatal.title': 'Le tableau de bord n’a pas pu être chargé',
      'fatal.offline': 'Tableau de bord hors ligne',

      'footer.part1':
        'Chaque chiffre de cette page est lu en direct depuis les propres artefacts et le code du QA Lab : le catalogue (',
      'footer.part2': '), la dernière exécution (',
      'footer.part3': '), l’historique des preuves (',
      'footer.part4': '), la sonde de navigateurs et le rapport d’environnement (',
      'footer.part5':
        '), et la configuration résolue. Rien n’est stocké ni inventé ici, le tableau de bord est en lecture seule, et les fichiers de preuve ne sont servis que lorsque le manifeste de la dernière exécution les enregistre explicitement.',
      'footer.refreshed': 'Actualisé {date} — rechargez la page pour obtenir des résultats frais.',
      'backToTop': 'Haut de page',
      'returnToLaunch': 'Retour au lancement',

      'common.na': 'n/d',
      'common.unknown': 'inconnu',
      'common.failed': 'échoué',
      'common.timedOut': 'expiré',
      'th.check': 'vérification',
      'tables.scrollAria': 'Faites défiler le tableau horizontalement — Tab pour y accéder, flèches pour défiler.',
      'th.value': 'valeur',
      'th.threshold': 'seuil',
      'th.status': 'état',
    },
  };

  function t(key, params) {
    var langTable = TRANSLATIONS[currentLang] || TRANSLATIONS.en;
    var entry = langTable[key];
    if (entry === undefined) entry = TRANSLATIONS.en[key];
    if (entry === undefined) return key;
    if (typeof entry === 'function') return entry(params || {});
    if (typeof entry === 'string') {
      return entry.replace(/\{(\w+)\}/g, function (match, name) {
        return params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match;
      });
    }
    return String(entry);
  }

  function locale() {
    return currentLang === 'fr' ? 'fr-FR' : 'en-US';
  }

  function detectLanguage() {
    try {
      var stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === 'en' || stored === 'fr') return stored;
    } catch (error) {
      /* localStorage may be unavailable; fall through to the browser language */
    }
    var nav = (navigator.language || (navigator.languages && navigator.languages[0]) || 'en').toLowerCase();
    return nav.indexOf('fr') === 0 ? 'fr' : 'en';
  }

  function applyStaticTranslations() {
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-i18n');
      nodes[i].textContent = t(key);
    }
    document.title = t('doc.title');
  }

  function updateLangSwitcher() {
    var buttons = document.querySelectorAll('.lang-btn');
    for (var i = 0; i < buttons.length; i++) {
      var active = buttons[i].getAttribute('data-lang') === currentLang;
      buttons[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function setLanguage(lang) {
    if (lang !== 'en' && lang !== 'fr') return;
    currentLang = lang;
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch (error) {
      /* persistence is best-effort */
    }
    document.documentElement.lang = lang;
    updateLangSwitcher();
    applyStaticTranslations();
    if (state) renderAll();
    // Observatory renders independently from the aggregate state API, so it also needs its
    // headings/panel content refreshed explicitly when the language changes.
    renderObservatory();
  }

  function initLanguage() {
    currentLang = detectLanguage();
    document.documentElement.lang = currentLang;
    var buttons = document.querySelectorAll('.lang-btn');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', function () {
        setLanguage(this.getAttribute('data-lang'));
      });
    }
    updateLangSwitcher();
    applyStaticTranslations();
  }

  /* ------------------------------------------------------------- DOM helpers */

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    attrs = attrs || {};
    children = children || [];
    for (var key in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, key)) {
        var value = attrs[key];
        if (value === null || value === undefined || value === false) continue;
        if (key === 'class') {
          node.className = value;
        } else if (key === 'text') {
          node.textContent = String(value);
        } else if (key === 'hidden') {
          node.hidden = true;
        } else if (key.startsWith('on')) {
          node.addEventListener(key.slice(2), value);
        } else {
          node.setAttribute(key, String(value));
        }
      }
    }
    for (var i = 0; i < children.length; i++) {
      if (children[i] !== null && children[i] !== undefined) node.appendChild(children[i]);
    }
    return node;
  }

  function clear(section) {
    section.textContent = '';
  }

  function renderInto(section, builder) {
    clear(section);
    section.appendChild(builder());
  }

  /* ------------------------------------------------------------ small helpers */

  function fmtDate(iso) {
    if (!iso) return '—';
    var date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(locale());
  }

  function fmtDuration(ms) {
    if (ms === null || ms === undefined || ms < 0) return '—';
    var seconds = Math.round(ms / 1000);
    if (seconds < 60) return seconds + 's';
    var minutes = Math.floor(seconds / 60);
    var rest = seconds % 60;
    return minutes + 'm ' + rest + 's';
  }

  function fmtPercent(part, total) {
    if (!total) return t('common.na');
    return ((part / total) * 100).toFixed(0) + '%';
  }

  var CHIP_GLYPHS = {
    ok: '\u2713',
    warn: '!',
    bad: '\u2715',
    info: 'i',
    passed: '\u2713',
    failed: '\u2715',
    timedOut: '\u25f7',
    running: '\u21bb',
    skipped: '\u2013',
    interrupted: '\u25a0',
    setup: 'i',
  };

  function chip(label, cls) {
    return el('span', { class: 'chip chip-' + cls }, [
      el('span', { class: 'chip-glyph', 'aria-hidden': 'true', text: CHIP_GLYPHS[cls] || '\u2022' }),
      el('span', { text: label }),
    ]);
  }

  var OUTCOME_CHIPS = {
    passed: { glyph: '\u2713', cls: 'passed', key: 'outcome.passed' },
    failed: { glyph: '\u2715', cls: 'failed', key: 'outcome.failed' },
    timedOut: { glyph: '\u25f7', cls: 'timedOut', key: 'outcome.timedOut' },
    timedout: { glyph: '\u25f7', cls: 'timedOut', key: 'outcome.timedOut' },
    interrupted: { glyph: '\u25a0', cls: 'interrupted', key: 'outcome.interrupted' },
    skipped: { glyph: '\u2013', cls: 'skipped', key: 'outcome.skipped' },
    running: { glyph: '\u21bb', cls: 'running', key: 'outcome.running' },
    invocation: { glyph: '\u25cb', cls: 'skipped', key: 'outcome.invocation' },
  };

  function outcomeChip(outcome) {
    var cfg = OUTCOME_CHIPS[outcome];
    if (!cfg) {
      return el('span', { class: 'chip chip-warn', title: String(outcome) }, [
        el('span', { class: 'chip-glyph', 'aria-hidden': 'true', text: '\u2022' }),
        el('span', { text: String(outcome) }),
      ]);
    }
    return el('span', { class: 'chip chip-' + cfg.cls, title: String(outcome) }, [
      el('span', { class: 'chip-glyph', 'aria-hidden': 'true', text: cfg.glyph }),
      el('span', { text: t(cfg.key) }),
    ]);
  }

  function metaRow(label, value) {
    return el('li', {}, [
      el('span', { class: 'k', text: label + ': ' }),
      el('span', { text: value === null || value === undefined || value === '' ? '—' : String(value) }),
    ]);
  }

  function hasData(obj) {
    return obj !== null && obj !== undefined && 'available' in obj && obj.available === true;
  }

  function hasAnomaly(runId) {
    if (!qiAnomaliesCache || !runId) return false;
    for (var i = 0; i < qiAnomaliesCache.length; i++) {
      if (qiAnomaliesCache[i].runId === runId) return true;
    }
    return false;
  }

  function anomalyBadge() {
    return chip(t('quality.anomaly.badge'), 'warn');
  }

  function refreshAnomalyBadges() {
    if (!qiAnomaliesCache) return;
    var histRows = document.querySelectorAll('#history tr[data-run]');
    for (var i = 0; i < histRows.length; i++) {
      var runId = histRows[i].getAttribute('data-run');
      if (hasAnomaly(runId) && !histRows[i].querySelector('.chip')) {
        var firstCell = histRows[i].querySelector('td.mono');
        if (firstCell) {
          var badge = anomalyBadge();
          badge.style.marginLeft = '6px';
          firstCell.appendChild(badge);
        }
      }
    }
  }

  function announceLive(message) {
    var announcer = document.getElementById('sr-announcer');
    if (!announcer) return;
    announcer.textContent = '';
    announcer.textContent = message;
  }

  function flashFocus(node) {
    if (!node) return;
    if (node._flashTimer) clearTimeout(node._flashTimer);
    node.classList.add('section-flash');
    node._flashTimer = setTimeout(function () {
      node.classList.remove('section-flash');
      node._flashTimer = null;
    }, 1200);
  }

  /**
   * Single source of truth for resolved quality-intelligence data.
   *
   * History and trend must badge against the SAME anomaly set. History renders synchronously
   * from /api/state, so it is patched by refreshAnomalyBadges() once this promise resolves. Trend,
   * in contrast, waits on this promise before building rows, so its badges are correct at build
   * time. Either way, qiAnomaliesCache is set the moment the shared payload resolves, which removes
   * the fetch-order race between /api/trend and /api/quality-intelligence.
   */
  function qualityIntelligenceData() {
    if (!qiStatePromise) {
      qiStatePromise = fetch('/api/quality-intelligence')
        .then(function (res) {
          if (!res.ok) throw new Error('quality-intelligence API returned ' + res.status);
          return res.json();
        })
        .then(function (qi) {
          qiStateError = null;
          // Phase 18.3 (F7): `anomalies` is a Signal envelope, so unwrap it here. Reading the
          // envelope object itself would be truthy even when unresolved and would badge history rows
          // against an anomaly set that was never actually computed.
          qiAnomaliesCache = qi && qi.anomalies.available ? qi.anomalies.data : null;
          return qi;
        })
        .catch(function (error) {
          qiStateError = error;
          qiAnomaliesCache = null;
          return null;
        });
    }
    return qiStatePromise;
  }

  function tableWrap(tableEl, wide) {
    return el(
      'div',
      {
        class: wide ? 'table-wrap table-wrap--wide' : 'table-wrap',
        tabindex: '0',
        role: 'region',
        'aria-label': t('tables.scrollAria'),
      },
      [tableEl],
    );
  }

  function legendItem(label, count, tone) {
    return el('li', {}, [
      el('span', { class: 'swatch swatch-' + tone, 'aria-hidden': 'true' }),
      el('span', { text: label }),
      el('span', { class: 'legend-count', text: String(count) }),
    ]);
  }

  function catalogStatusLabel(status) {
    var key = 'catalogStatus.' + status;
    var translated = t(key);
    return translated === key ? status : translated;
  }

  function renderFooterNote() {
    var node = document.getElementById('footer-note');
    if (!node) return;
    node.textContent = '';
    node.appendChild(document.createTextNode(t('footer.part1')));
    node.appendChild(el('code', { text: 'test-cases/' }));
    node.appendChild(document.createTextNode(t('footer.part2')));
    node.appendChild(el('code', { text: 'artifacts/run-manifest.json' }));
    node.appendChild(document.createTextNode(t('footer.part3')));
    node.appendChild(el('code', { text: 'artifacts/history/' }));
    node.appendChild(document.createTextNode(t('footer.part4')));
    node.appendChild(el('code', { text: 'artifacts/env/' }));
    node.appendChild(document.createTextNode(t('footer.part5')));
  }

  /* ----------------------------------------------------------- overall status */

  /* Phase 18.4 (S6): the single source for the latest-run verdict. Every section below
     maps this reason to its own labels and classes, so the verdict is computed once and
     only presentation differs. Reasons: 'none' (nothing recorded), 'failed' (failures or
     timeouts), 'incomplete' (missing tests or coverage gap), 'policy' (violations only),
     'ok' (clean). Client-local by design: the inputs are latest-run fields, and each
     mapping preserves the exact labels and classes the section rendered before. */
  function latestRunVerdict() {
    var latest = state.latest;
    if (!latest || !latest.available) return 'none';
    var totals = latest.totals;
    if (totals.failed > 0 || totals.timedOut > 0) return 'failed';
    if (latest.completeness || latest.coverageGap) return 'incomplete';
    if (latest.policyViolations > 0) return 'policy';
    return 'ok';
  }

  function overallStatus() {
    var verdict = latestRunVerdict();
    if (verdict === 'none') return { label: t('status.noRun'), cls: 'note' };
    if (verdict === 'failed' || verdict === 'incomplete') return { label: t('status.attention'), cls: 'bad' };
    return { label: t('status.passing'), cls: 'ok' };
  }

  function bannerNode() {
    var title;
    var body;
    var tone = 'warn';
    var mark = '!';
    var cur = state.current;
    if (cur && cur.available && cur.isPlaceholderTarget) {
      title = t('banner.placeholder.title');
      body = t('banner.placeholder.body', { origin: cur.baseUrl || state.placeholderOrigin });
      tone = 'note';
      mark = '\u25c7';
    } else if (cur && cur.available) {
      title = t('banner.configured.title', { baseUrl: cur.baseUrl || t('common.unknown') });
      body = t('banner.configured.body', { environment: cur.environment });
      tone = 'info';
      mark = 'i';
    } else if (state.latest && state.latest.available) {
      title = t('banner.recorded.title', { host: state.latest.baseUrlHost, environment: state.latest.environment });
      body = t('banner.recorded.body');
      tone = 'info';
      mark = 'i';
    } else {
      title = t('banner.none.title');
      body = t('banner.none.body');
      tone = 'note';
      mark = '\u25c7';
    }
    var node = document.getElementById('banner');
    node.className = 'banner banner-' + tone;
    node.hidden = false;
    var glyph = node.querySelector('.banner-glyph');
    if (glyph) glyph.textContent = mark;
    var copy = node.querySelector('.banner-copy');
    copy.textContent = '';
    copy.appendChild(el('p', { class: 'banner-title', text: title }));
    copy.appendChild(el('p', { class: 'banner-body', text: body }));
  }

  function topStatusNode() {
    var status = overallStatus();
    var node = document.getElementById('top-status');
    node.hidden = false;
    node.textContent = '';
    node.appendChild(el('span', { class: 'dot dot-' + status.cls, 'aria-hidden': 'true' }));
    node.appendChild(el('span', { text: status.label }));
  }

  /* ---------------------------------------------------------------- overview */

  function renderOverview() {
    var section = document.getElementById('overview');
    var latest = state.latest;
    var totals = latest && latest.totals ? latest.totals : null;
    var passed = totals ? totals.passed : 0;
    var total = totals ? totals.total : 0;
    var cur = state.current;
    var targetName = cur && cur.available ? cur.environment : latest && latest.environment ? latest.environment : '—';
    var targetHost = cur && cur.available ? cur.baseUrlHost : latest && latest.baseUrlHost ? latest.baseUrlHost : '—';

    renderInto(section, function () {
      var cards = [];
      var status = overallStatus();
      var verdictMark =
        status.cls === 'ok' ? '\u2713' : status.cls === 'bad' ? '\u2715' : status.cls === 'note' ? '\u25c7' : '!';
      var verdictSub;
      if (total > 0) {
        verdictSub =
          t('overview.latestRun.valuePassed', { passed: passed, total: total }) +
          ' \u00b7 ' +
          (latest && latest.available
            ? t('overview.latestRun.noteRun', { runId: latest.runId })
            : t('overview.latestRun.noteNone'));
      } else if (latest && latest.available) {
        verdictSub =
          t('overview.latestRun.valueInvocation') +
          ' \u00b7 ' +
          t('overview.latestRun.noteRun', { runId: latest.runId });
      } else {
        verdictSub = t('overview.latestRun.noteNone');
      }
      var latestState = latest && latest.available ? 'ok' : 'note';
      if (total > 0 && (totals ? totals.failed > 0 || totals.timedOut > 0 : false)) latestState = 'bad';
      cards.push(
        card(
          t('overview.qaStatus.label'),
          status.label,
          status.cls === 'ok' ? t('overview.qaStatus.noteOk') : t('overview.qaStatus.noteBad'),
          status.cls === 'ok' ? 'ok' : status.cls === 'bad' ? 'bad' : 'note',
        ),
      );
      cards.push(
        card(
          t('overview.latestRun.label'),
          total === 0
            ? latest && latest.available
              ? t('overview.latestRun.valueInvocation')
              : t('overview.latestRun.valueNoRun')
            : t('overview.latestRun.valuePassed', { passed: passed, total: total }),
          latest && latest.available
            ? t('overview.latestRun.noteRun', { runId: latest.runId })
            : t('overview.latestRun.noteNone'),
          latestState,
          total > 0 ? passed / total : null,
        ),
      );
      cards.push(
        card(
          t('overview.coverage.label'),
          t('overview.coverage.value', {
            auto: state.catalog.automatedTotal,
            nonRetired: state.catalog.nonRetiredTotal,
          }),
          t('overview.coverage.note', {
            pct: fmtPercent(state.catalog.automatedTotal, state.catalog.nonRetiredTotal),
          }),
          'info',
          state.catalog.nonRetiredTotal > 0
            ? state.catalog.automatedTotal / state.catalog.nonRetiredTotal
            : null,
        ),
      );
      cards.push(
        card(
          t('overview.target.label'),
          t('overview.target.value', { name: targetName, host: targetHost }),
          cur && cur.isPlaceholderTarget
            ? t('overview.target.notePlaceholder')
            : t('overview.target.noteEnv', { name: targetName }),
          cur && cur.isPlaceholderTarget ? 'note' : 'info',
        ),
      );
      return el('div', {}, [
        el('div', { class: 'verdict verdict-' + status.cls, role: 'status' }, [
          el('span', { class: 'verdict-mark', 'aria-hidden': 'true', text: verdictMark }),
          el('div', {}, [
            el('div', { class: 'verdict-label', text: status.label }),
            el('div', { class: 'verdict-sub', text: verdictSub }),
          ]),
        ]),
        el('div', { class: 'grid' }, cards),
      ]);
    });
  }

  function card(label, value, note, tone, ratio) {
    var cls = tone ? ' card card-tone-' + tone : ' card';
    var children = [
      el('div', { class: 'card-label-row' }, [
        el('span', { class: 'card-signal-dot', 'aria-hidden': 'true' }),
        el('div', { class: 'label', text: label }),
      ]),
      el('div', { class: 'card-value-row' }, [
        el('div', { class: 'value', text: value }),
      ]),
      el('div', { class: 'note', text: note }),
    ];
    if (typeof ratio === 'number' && Number.isFinite(ratio)) {
      var clamped = Math.max(0, Math.min(1, ratio));
      children.splice(2, 0, el('div', {
        class: 'card-progress',
        role: 'img',
        'aria-label': Math.round(clamped * 100) + '%',
      }, [
        el('span', {
          class: 'card-progress-fill',
          style: 'width:' + Math.round(clamped * 100) + '%',
          'aria-hidden': 'true',
        }),
      ]));
    }
    return el('div', { class: cls }, children);
  }

  /* ------------------------------------------------------------ latest run --- */

  function renderRun() {
    var section = document.getElementById('run');
    var latest = state.latest;

    renderInto(section, function () {
      var parts = [];
      if (!hasData(latest)) {
        parts.push(el('div', { class: 'alert alert-warn', text: latest.error || t('run.unavailable') }));
        parts.push(workflowNode());
        return el('div', {}, parts);
      }
      var totals = latest.totals;
      var verdict = latestRunVerdict();
      var tone = 'ok';
      var label = t('run.passing');
      if (verdict === 'failed') {
        tone = 'bad';
        label = t('run.attention');
      } else if (verdict === 'incomplete' || verdict === 'policy') {
        tone = 'warn';
        label = t('run.flagged');
      }
      var mark = tone === 'ok' ? '\u2713' : tone === 'bad' ? '\u2715' : '\u26a0';
      parts.push(
        el('div', { class: 'run-head' }, [
          el('div', { class: 'run-outcome ' + (tone === 'ok' ? 'ok' : tone === 'bad' ? 'bad' : 'warn'), role: 'status' }, [
            el('span', { class: 'run-outcome-mark', 'aria-hidden': 'true', text: mark }),
            el('div', {}, [
              el('div', { class: 'run-outcome-label', text: label }),
              el('div', {
                class: 'run-outcome-sub',
                text: t('run.sub', { passed: totals.passed, total: totals.total, status: latest.status }),
              }),
            ]),
          ]),
          el('a', { class: 'raw-link', href: '/api/run/latest', target: '_blank', text: t('run.rawLink') }),
        ]),
      );

      parts.push(
        el('div', { class: 'grid' }, [
          card(t('run.started'), fmtDate(latest.startedAt), t('run.duration', { duration: fmtDuration(latest.durationMs) })),
          card(
            t('run.target'),
            latest.environment + ' \u00b7 ' + latest.baseUrlHost,
            latest.safetyClass + (latest.isProductionTarget ? t('run.productionSuffix') : ''),
          ),
          card(
            t('run.projects'),
            String(latest.projects.length),
            latest.projects.length ? latest.projects.join(', ') : t('run.noneConfigured'),
          ),
          card(
            t('run.setup'),
            latest.setupTotals
              ? t('run.setupValue', { passed: latest.setupTotals.passed, total: latest.setupTotals.total })
              : '\u2014',
            t('run.setupNote'),
          ),
        ]),
      );

      var meta = el('ul', { class: 'meta' }, [
        metaRow(t('run.meta.runId'), latest.runId),
        metaRow(t('run.meta.suiteStatus'), latest.status),
        metaRow(t('run.meta.baseUrlHost'), latest.baseUrlHost),
        metaRow(t('run.meta.gitCommit'), latest.gitCommit),
        metaRow(t('run.meta.policyViolations'), String(latest.policyViolations)),
        metaRow(
          t('run.meta.planned'),
          latest.coverage
            ? t('run.meta.plannedValue', {
                executed: latest.coverage.plannedExecuted,
                eligible: latest.coverage.plannedEligible,
              })
            : '\u2014',
        ),
      ]);
      parts.push(meta);

      parts.push(totalsBar(totals));

      var issues = [];
      if (latest.policyViolations > 0) {
        issues.push(t('run.policyViolationsAlert', { count: latest.policyViolations }));
      }
      if (latest.completeness) {
        issues.push(latest.completeness);
      }
      if (latest.coverageGap) {
        issues.push(latest.coverageGap);
      }
      if (issues.length) {
        parts.push(
          el(
            'div',
            { class: 'issue-rail' },
            issues.map(function (message) {
              return el('div', { class: 'issue-item issue-item--warn' }, [
                el('span', { class: 'issue-mark', 'aria-hidden': 'true', text: '!' }),
                el('span', { text: message }),
              ]);
            }),
          ),
        );
      }
      if (!latest.completeness && !latest.coverageGap && latest.policyViolations === 0) {
        parts.push(el('div', { class: 'alert alert-ok', text: t('run.complete') }));
      }

      parts.push(workflowNode());
      return el('div', {}, parts);
    });
  }

  function totalsBar(totals) {
    var seg = [];
    if (totals.passed)
      seg.push(el('span', { class: 'seg-passed', text: '', style: 'width:' + fmtPercent(totals.passed, totals.total || 1) }));
    if (totals.failed)
      seg.push(el('span', { class: 'seg-failed', text: '', style: 'width:' + fmtPercent(totals.failed, totals.total || 1) }));
    if (totals.timedOut)
      seg.push(
        el('span', { class: 'seg-timedOut', text: '', style: 'width:' + fmtPercent(totals.timedOut, totals.total || 1) }),
      );
    if (totals.skipped)
      seg.push(el('span', { class: 'seg-skipped', text: '', style: 'width:' + fmtPercent(totals.skipped, totals.total || 1) }));
    if (seg.length === 0) seg.push(el('span', { class: 'seg-passed', text: '', style: 'width:100%' }));

    var aria = t('totals.aria', {
      passed: totals.passed,
      failed: totals.failed,
      timedOut: totals.timedOut,
      skipped: totals.skipped,
      interrupted: totals.interrupted,
      flaky: totals.flaky,
    });

    var legend = [];
    if (totals.passed > 0) legend.push(legendItem(t('totals.legend.passed'), totals.passed, 'passed'));
    if (totals.failed > 0) legend.push(legendItem(t('totals.legend.failed'), totals.failed, 'failed'));
    if (totals.timedOut > 0) legend.push(legendItem(t('totals.legend.timedOut'), totals.timedOut, 'timedOut'));
    if (totals.skipped > 0) legend.push(legendItem(t('totals.legend.skipped'), totals.skipped, 'skipped'));
    if (totals.interrupted > 0) legend.push(legendItem(t('totals.legend.interrupted'), totals.interrupted, 'interrupted'));
    if (totals.flaky > 0) legend.push(legendItem(t('totals.legend.flaky'), totals.flaky, 'flaky'));

    return el('div', { class: 'totals' }, [
      el('div', { class: 'bar bar-lg', role: 'img', 'aria-label': aria }, seg),
      el('ul', { class: 'bar-legend' }, legend),
    ]);
  }

  function workflowNode() {
    var commands = [
      ['npm run qa:all', t('workflow.cmd.qaAll')],
      ['npm run qa:smoke', t('workflow.cmd.qaSmoke')],
      ['npm run report', t('workflow.cmd.report')],
      ['npm run preflight', t('workflow.cmd.preflight')],
      ['npm run dashboard', t('workflow.cmd.dashboard')],
      ['npm run history:report -- --since=<date>', t('workflow.cmd.history')],
    ];
    var items = commands.map(function (entry) {
      return el('div', { class: 'workflow-item' }, [el('code', { text: entry[0] }), el('p', { text: entry[1] })]);
    });
    return el('details', { class: 'workflow' }, [
      el('summary', {}, [
        el('span', { text: t('workflow.summary') }),
        el('span', { class: 'workflow-hint', text: t('workflow.hint') }),
      ]),
      el('div', { class: 'workflow-body' }, [
        el('p', { class: 'workflow-note', text: t('workflow.note') }),
        el('div', { class: 'workflow-grid' }, items),
      ]),
    ]);
  }

  /* ---------------------------------------------------------------- failures */

  function renderFailures() {
    var section = document.getElementById('failures');
    var wrapper = document.getElementById('failures-wrap');
    var latest = state.latest;
    if (!hasData(latest) || latest.failedTests.length === 0) {
      wrapper.hidden = true;
      return;
    }
    wrapper.hidden = false;
    renderInto(section, function () {
      var items = latest.failedTests.map(function (failure) {
        var classes = failure.failureClass ? ' \u00b7 ' + failure.failureClass : '';
        var evidence = [];
        if (failure.evidencePaths && failure.evidencePaths.length) {
          evidence = failure.evidencePaths.map(function (path) {
            return el('li', {}, [el('a', { href: '/evidence/' + encodeURI(path), target: '_blank', text: path })]);
          });
          evidence = [el('ul', { class: 'evidence', text: '' }, evidence)];
        } else {
          evidence = [el('div', { class: 'muted', text: t('failure.noEvidence') })];
        }
        return el('div', { class: 'failure-item' }, [
          el('div', {}, [
            outcomeChip(failure.outcome),
            el('span', { text: '  ' + (failure.catalogId || t('failure.untagged')) + ' \u00b7 ' + failure.title }),
          ]),
          el('div', { class: 'muted', text: failure.project + classes }),
          failure.failureSummary ? el('p', { class: 'mono', text: failure.failureSummary }) : null,
        ].concat(evidence));
      });
      return el('div', {}, [
        el('p', { class: 'section-summary' }, [
          el('span', { class: 'failure-count', text: t('failure.summary', { count: latest.failedTests.length }) }),
        ]),
        el('div', {}, items),
      ]);
    });
  }

  /* ------------------------------------------------------------- run detail --- */

  function testsTable(manifest, isLatest) {
    var rows = manifest.tests.map(function (record) {
      var evidenceLinks = [];
      if (isLatest && record.evidencePaths && record.evidencePaths.length) {
        evidenceLinks = record.evidencePaths.map(function (path) {
          return el('a', { href: '/evidence/' + encodeURI(path), target: '_blank', text: path + '\u00a0' });
        });
      }
      var lastCell = [];
      if (record.failureSummary) lastCell.push(el('div', { class: 'mono', text: record.failureSummary }));
      if (evidenceLinks.length) lastCell.push(el('div', { class: 'evidence' }, evidenceLinks));
      return el('tr', {}, [
        el('td', {}, [
          outcomeChip(record.outcome),
          record.kind === 'setup' ? el('span', { text: t('tests.setupSuffix') }) : null,
        ]),
        el('td', { class: 'mono', text: record.catalogId || '—' }),
        el('td', { text: record.title }),
        el('td', { text: record.project }),
        el('td', { text: record.browser || '—' }),
        el('td', { text: fmtDuration(record.durationMs) }),
        el('td', { text: record.retry > 0 ? t('tests.retry', { n: record.retry }) : '' }),
        el('td', {}, lastCell.length ? lastCell : [el('span', { class: 'muted', text: '—' })]),
      ]);
    });
    return tableWrap(
      el('table', {}, [
        el('thead', {}, [
          el('tr', {}, [
            'th.outcome',
            'th.catalogId',
            'th.title',
            'th.project',
            'th.browser',
            'th.duration',
            'th.retry',
            'th.failureEvidence',
          ].map(function (head) {
            return el('th', { scope: 'col', text: t(head) });
          })),
        ]),
        el('tbody', {}, rows),
      ]),
      true,
    );
  }

  function renderTests() {
    var section = document.getElementById('tests');
    var wrapper = document.getElementById('tests-wrap');
    var title = document.getElementById('tests-title');
    var latest = state.latest;
    var targetRun = latest && hasData(latest) ? latest.runId : null;
    if (!targetRun) {
      wrapper.hidden = true;
      return;
    }
    wrapper.hidden = false;
    title.textContent = t('tests.title');

    fetch('/api/run/latest')
      .then(function (res) {
        if (!res.ok) throw new Error('runs API returned ' + res.status);
        return res.json();
      })
      .then(function (manifest) {
        renderInto(section, function () {
          return el('div', {}, [
            el('div', {
              class: 'status-line',
              text: t('tests.statusLine', { runId: targetRun, count: manifest.tests.length }),
            }),
            testsTable(manifest, true),
          ]);
        });
      })
      .catch(function (error) {
        renderInto(section, function () {
          return el('div', { class: 'alert alert-warn', text: t('tests.loadError', { message: error.message }) });
        });
      });
  }

  /* ---------------------------------------------------------------- coverage */

  function renderCoverage() {
    var section = document.getElementById('coverage');
    var catalog = state.catalog;
    renderInto(section, function () {
      var parts = [];
      var auto = catalog.automatedTotal;
      var live = catalog.nonRetiredTotal;
      parts.push(
        el('div', { class: 'coverage-hero' }, [
          donut(auto, live),
          el('div', { class: 'donut-legend' }, [
            el('div', {}, [
              el('span', { class: 'swatch swatch-passed', 'aria-hidden': 'true' }),
              el('span', {}, [
                el('b', { text: String(auto) }),
                el('span', { text: t('coverage.automatedExec') }),
              ]),
            ]),
            el('div', {}, [
              el('span', { class: 'swatch swatch-gap', 'aria-hidden': 'true' }),
              el('span', {}, [
                el('b', { text: String(live - auto) }),
                el('span', { text: t('coverage.gap') }),
              ]),
            ]),
          ]),
        ]),
      );

      parts.push(
        el('div', { class: 'grid' }, [
          card(
            t('coverage.totalCoverage.label'),
            t('coverage.totalCoverage.value', { n: live }),
            t('coverage.totalCoverage.note'),
          ),
          card(
            t('coverage.automated.label'),
            t('coverage.totalCoverage.value', { n: auto }),
            t('coverage.automated.note', { pct: fmtPercent(auto, live) }),
          ),
          card(
            t('coverage.notAuto.label'),
            t('coverage.totalCoverage.value', { n: live - auto }),
            t('coverage.notAuto.note'),
          ),
          card(
            t('coverage.catalogTotal.label'),
            t('coverage.totalCoverage.value', { n: catalog.catalogTotal }),
            t('coverage.catalogTotal.note', { retired: catalog.byStatus.retired || 0 }),
          ),
        ]),
      );

      var statusRows = ['automated', 'manual', 'planned', 'blocked', 'retired'].map(function (status) {
        return el('tr', {}, [
          el('td', { text: catalogStatusLabel(status) }),
          el('td', { text: String(catalog.byStatus[status] || 0) }),
        ]);
      });
      parts.push(el('h3', { class: 'section-subtitle', text: t('coverage.byStatus') }));
      parts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [
              el('tr', {}, ['th.status', 'th.entries'].map(function (head) {
                return el('th', { scope: 'col', text: t(head) });
              })),
            ]),
            el('tbody', {}, statusRows),
          ]),
        ),
      );

      var domainRows = catalog.byDomain.map(function (domain) {
        return el('tr', {}, [
          el('td', { class: 'mono', text: domain.code }),
          el('td', { text: domain.title }),
          el('td', { class: 'mono', text: domain.automated + ' / ' + domain.total }),
          el('td', {}, domain.total > 0 ? bar(domain.automated, domain.total, domain.total - domain.automated) : el('span', { class: 'muted', text: '\u2014' })),
        ]);
      });
      parts.push(el('h3', { class: 'section-subtitle', text: t('coverage.byDomain') }));
      parts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [
              el('tr', {}, ['th.domain', 'th.meaning', 'th.automatedTotal', 'th.automation'].map(function (head) {
                return el('th', { scope: 'col', text: t(head) });
              })),
            ]),
            el('tbody', {}, domainRows),
          ]),
          true,
        ),
      );

      var riskRows = catalog.byRisk.map(function (entry) {
        return el('tr', {}, [
          el('td', { text: entry.risk }),
          el('td', { text: String(entry.count) }),
          el('td', { class: 'muted', text: entry.risk === 'read-only' ? t('risk.readOnly') : t('risk.never') }),
        ]);
      });
      parts.push(el('h3', { class: 'section-subtitle', text: t('coverage.byRisk') }));
      parts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [
              el('tr', {}, ['th.class', 'th.checks', 'th.productionNote'].map(function (head) {
                return el('th', { scope: 'col', text: t(head) });
              })),
            ]),
            el('tbody', {}, riskRows),
          ]),
        ),
      );

      parts.push(el('p', { class: 'status-line', text: t('coverage.disclaimer') }));
      return el('div', {}, parts);
    });
  }

  function donut(part, total) {
    var pct = total ? Math.round((part / total) * 100) : 0;
    var root = el('div', { class: 'donut', role: 'img', 'aria-label': t('coverage.donutAria', { pct: pct }) });
    root.style.setProperty('--p', pct + '%');
    root.appendChild(
      el('div', { class: 'donut-center' }, [
        el('span', { class: 'donut-pct', text: pct + '%' }),
        el('span', { class: 'donut-cap', text: t('coverage.donutCap') }),
      ]),
    );
    return root;
  }

  function bar(good, total, bad) {
    var goodW = good ? fmtPercent(good, total) : '0%';
    var badW = bad ? fmtPercent(bad, total) : '0%';
    return el('div', { class: 'bar' }, [
      good > 0 ? el('span', { class: 'seg-passed', style: 'width:' + goodW }) : null,
      bad > 0 ? el('span', { class: 'seg-skipped', style: 'width:' + badW }) : null,
    ]);
  }

  /* ----------------------------------------------------------------- history --- */

  function renderHistory() {
    var section = document.getElementById('history');
    var history = state.history;
    renderInto(section, function () {
      var parts = [];
      if (!hasData(history)) {
        parts.push(el('div', { class: 'alert alert-warn', text: history.error || t('history.unavailable') }));
        parts.push(el('div', { class: 'muted', text: t('history.repairHint') }));
        return el('div', {}, parts);
      }
      parts.push(
        el('div', { class: 'grid' }, [
          card(
            t('history.recorded.label'),
            String(history.totalEntries),
            t('history.recorded.note', { executions: history.executions, invocations: history.invocations }),
          ),
          card(
            t('history.cumulative.label'),
            t('history.cumulative.value', { runs: history.cumulative.runs, tests: history.cumulative.tests }),
            t('history.cumulative.note', {
              passed: history.cumulative.passed,
              failed: history.cumulative.failed,
              timedOut: history.cumulative.timedOut,
            }),
          ),
        ]),
      );
      if (history.invocations > 0) {
        parts.push(
          el('div', { class: 'alert alert-warn', text: t('history.invocationsAlert', { count: history.invocations }) }),
        );
      }
      if (history.recent.length === 0) {
        parts.push(el('p', { class: 'muted', text: t('history.none') }));
        return el('div', {}, parts);
      }
      var tbody = el('tbody');
      function activateRow(row) {
        if (row) showRun(row.getAttribute('data-run'), row.getAttribute('data-startedat'));
      }
      tbody.addEventListener('click', function (event) {
        if (event.target.closest('button')) return;
        activateRow(event.target.closest('tr[data-run]'));
      });
      history.recent.forEach(function (entry) {
        var row = el(
          'tr',
          {
            class: 'clickable',
            'data-run': entry.runId,
            'data-startedat': entry.startedAt,
          },
          [
            el('td', { class: 'mono' }, [
              el('button', {
                class: 'row-open',
                type: 'button',
                'aria-label': t('history.viewRun', { runId: entry.runId }),
                text: entry.runId,
              }),
              hasAnomaly(entry.runId) ? el('span', { style: 'margin-left:6px;vertical-align:middle;', 'aria-label': t('quality.anomaly.badge') }, [anomalyBadge()]) : null,
            ]),
            el('td', { text: fmtDate(entry.startedAt) }),
            el('td', { text: entry.environment + ' \u00b7 ' + entry.baseUrlHost }),
            el('td', {}, [outcomeChip(entry.kind === 'invocation' ? 'invocation' : entry.status)]),
            el('td', { class: 'mono', text: entry.totals.passed + '/' + entry.totals.total }),
            el('td', { class: 'mono', text: entry.totals.failed + '/' + entry.totals.timedOut }),
            el('td', {}, displayDefects(entry)),
          ],
        );
        tbody.appendChild(row);
      });
      parts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [
              el('tr', {}, ['th.runId', 'th.started', 'th.target', 'th.outcome', 'th.passedTotal', 'th.failedTimeout', 'th.notes'].map(function (head) {
                return el('th', { scope: 'col', text: t(head) });
              })),
            ]),
            tbody,
          ]),
          true,
        ),
      );
      parts.push(el('p', { class: 'status-line', text: t('history.footer') }));
      return el('div', {}, parts);
    });
  }

  function displayDefects(entry) {
    var notes = [];
    if (entry.completeness) notes.push(entry.completeness);
    if (entry.coverageGap) notes.push(entry.coverageGap);
    if (entry.policyViolations > 0) notes.push(t('history.note.policy', { n: entry.policyViolations }));
    if (entry.kind === 'invocation') notes.push(t('history.note.invocation'));
    return el('span', { class: 'muted', text: notes.length ? notes.join('; ') : '' });
  }

  function showRun(runId) {
    var section = document.getElementById('tests');
    var wrapper = document.getElementById('tests-wrap');
    var title = document.getElementById('tests-title');
    wrapper.hidden = false;
    title.textContent = t('tests.titleHistory');
    announceLive(t('tests.announce', { runId: runId }));
    flashFocus(wrapper);
    wrapper.scrollIntoView({ block: 'start' });
    renderInto(section, function () {
      return el('div', { class: 'muted', text: t('tests.loading', { runId: runId }) });
    });
    fetch('/api/run/' + encodeURIComponent(runId))
      .then(function (res) {
        if (!res.ok) throw new Error('runs API returned ' + res.status);
        return res.json();
      })
      .then(function (manifest) {
        var isLatest = state.latest && hasData(state.latest) && state.latest.runId === runId;
        renderInto(section, function () {
          return el('div', {}, [
            el('div', {
              class: 'status-line',
              text:
                t('tests.statusLineHistory', { runId: runId, count: manifest.tests.length }) +
                (isLatest ? '' : t('tests.statusLineTail')),
            }),
            testsTable(manifest, isLatest),
          ]);
        });
      })
      .catch(function (error) {
        renderInto(section, function () {
          return el('div', { class: 'alert alert-warn', text: t('tests.loadRunError', { runId: runId, message: error.message }) });
        });
      });
  }

  /* ----------------------------------------------------------------- trend --- */

  function renderTrend() {
    var section = document.getElementById('trend');
    renderInto(section, function () {
      return el('div', { class: 'muted', text: t('trend.loading') });
    });
    fetch('/api/trend')
      .then(function (res) {
        if (!res.ok) throw new Error('trend API returned ' + res.status);
        return res.json();
      })
      .then(function (trend) {
        return qualityIntelligenceData().then(function () {
          renderInto(section, function () {
            return trendNode(trend);
          });
        });
      })
      .catch(function (error) {
        renderInto(section, function () {
          return el('div', { class: 'alert alert-warn', text: t('trend.unavailable', { message: error.message }) });
        });
      });
  }

  function trendNode(trend) {
    if (!trend.available) {
      return el('div', {
        class: 'alert alert-warn',
        text: t('trend.unavailable', { message: trend.error || t('common.unknown') }),
      });
    }
    if (!trend.points || trend.points.length === 0) {
      return el('p', { class: 'muted', text: t('trend.none') });
    }
    var summary = trend.summary;
    // Phase 18.4 (S6): the latest-rate card tone projects the latest trend point's engine
    // verdict (see trendSegmentTone), never a re-thresholded pass rate.
    var latestPoint = trend.points.length > 0 ? trend.points[trend.points.length - 1] : null;
    var latestSegment = latestPoint === null ? null : trendSegmentTone(latestPoint);
    var latestTone =
      latestSegment === null ? 'info' : latestSegment === 'seg-passed' ? 'ok' : latestSegment === 'seg-timedOut' ? 'warn' : 'bad';
    return el('div', {}, [
      el('div', { class: 'grid' }, [
        card(
          t('trend.summary.runs.label'),
          String(summary.runs),
          t('trend.summary.runs.note', { greens: summary.greenRuns, consecutive: summary.consecutiveGreen }),
          summary.consecutiveGreen > 0 ? 'ok' : 'warn',
        ),
        card(
          t('trend.summary.latest.label'),
          rateLabel(summary.latestPassRate),
          summary.lastRunId ? t('trend.summary.latest.note', { runId: summary.lastRunId }) : t('common.na'),
          latestTone,
        ),
        card(
          t('trend.summary.average.label'),
          rateLabel(summary.averagePassRate),
          t('trend.summary.average.note', { runs: summary.runs }),
          'info',
        ),
        card(
          t('trend.summary.flaky.label'),
          String(summary.totalFlaky),
          t('trend.summary.flaky.note'),
          summary.totalFlaky > 0 ? 'warn' : 'ok',
        ),
      ]),
      trendChart(trend.points),
      changeNode(trend),
      trendTable(trend.points),
      el('p', { class: 'status-line', text: t('trend.footer') }),
    ]);
  }

  function rateLabel(rate) {
    return rate === null || rate === undefined ? t('common.na') : rate + '%';
  }

  /* Phase 18.4 (S6): trend segment tone comes from the engine's own outcome verdicts. A green
     run renders passed-toned; a non-green run whose only non-passing outcomes are timeouts
     renders timeout-toned; anything failing renders failed-toned. Previously this branched on
     the pass rate, which painted failing runs timeout-yellow whenever anything had passed. */
  function trendSegmentTone(point) {
    if (point.green) return 'seg-passed';
    if (point.timedOut > 0 && point.failed === 0 && point.interrupted === 0) return 'seg-timedOut';
    return 'seg-failed';
  }

  function trendChart(points) {
    var rows = points.map(function (point) {
      var pct = Math.max(0, Math.min(100, point.passRate));
      var tone = trendSegmentTone(point);
      return el('div', { class: 'trend-row' }, [
        el('span', { class: 'trend-run mono' }, [
          el('span', { text: point.runId }),
          hasAnomaly(point.runId) ? el('span', { style: 'margin-left:6px;vertical-align:middle;', 'aria-label': t('quality.anomaly.badge') }, [anomalyBadge()]) : null,
        ]),
        el('div', { class: 'bar', role: 'img', 'aria-label': point.passed + '/' + point.total }, [
          el('span', { class: tone, style: 'width:' + pct + '%' }),
        ]),
        el('span', { class: 'trend-rate mono', text: point.passed + '/' + point.total }),
      ]);
    });
    return el('div', {}, [
      el('h3', { class: 'section-subtitle', text: t('trend.chart.title') }),
      el('div', { class: 'trend-chart' }, rows),
    ]);
  }

  function changeNode(trend) {
    var parts = [el('h3', { class: 'section-subtitle', text: t('trend.change.title', { basis: trend.baselineBasis }) })];
    var comparison = trend.comparison;
    if (!comparison) {
      parts.push(el('p', { class: 'muted', text: t('trend.change.none') }));
      return el('div', {}, parts);
    }
    var groups = [
      ['trend.change.regressionSection', comparison.regressions, 'delta', 'bad'],
      ['trend.change.introducedSection', comparison.introduced, 'deltaIntroduced', 'bad'],
      ['trend.change.stillFailingSection', comparison.stillFailing, 'delta', 'warn'],
      ['trend.change.fixedSection', comparison.fixed, 'delta', 'ok'],
      ['trend.change.droppedSection', comparison.dropped, 'deltaDropped', 'info'],
    ];
    var rendered = 0;
    groups.forEach(function (group) {
      var deltas = group[1];
      if (!deltas || deltas.length === 0) return;
      rendered++;
      parts.push(
        el('div', { class: 'trend-change-group' }, [
          el('div', { class: 'trend-change-head' }, [chip(t(group[0], { count: deltas.length }), group[3])]),
          el(
            'ul',
            { class: 'meta' },
            deltas.map(function (delta) {
              return el('li', {
                class: 'mono',
                text: t('trend.change.' + group[2], {
                  id: delta.catalogId,
                  baseline: delta.baseline || t('common.na'),
                  current: delta.current || t('common.na'),
                }),
              });
            }),
          ),
        ]),
      );
    });
    if (rendered === 0) parts.push(el('div', { class: 'alert alert-ok', text: t('trend.change.ok') }));
    return el('div', {}, parts);
  }

  function trendTable(points) {
    var rows = points
      .slice()
      .reverse()
      .map(function (point) {
        return el('tr', {}, [
          el('td', { class: 'mono' }, [
            el('span', { text: point.runId }),
            hasAnomaly(point.runId) ? el('span', { style: 'margin-left:6px;vertical-align:middle;', 'aria-label': t('quality.anomaly.badge') }, [anomalyBadge()]) : null,
          ]),
          el('td', { text: fmtDate(point.startedAt) }),
          el('td', { class: 'mono', text: point.passed + '/' + point.total }),
          el('td', { class: 'mono', text: point.passRate + '%' }),
          el('td', {}, [chip(point.green ? t('trend.green.yes') : t('trend.green.no'), point.green ? 'passed' : 'failed')]),
          el('td', { class: 'mono', text: String(point.flaky) }),
        ]);
      });
    return el('div', {}, [
      el('h3', { class: 'section-subtitle', text: t('trend.table.title') }),
      tableWrap(
        el('table', {}, [
          el('thead', {}, [
            el('tr', {}, ['th.runId', 'th.started', 'th.passedTotal', 'th.trendPassRate', 'th.trendGreen', 'th.trendFlaky'].map(function (head) {
              return el('th', { scope: 'col', text: t(head) });
            })),
          ]),
          el('tbody', {}, rows),
        ]),
        true,
      ),
    ]);
  }

  /* ---------------------------------------------------------------- quality-intelligence --- */

  function renderQualityIntelligence() {
    var section = document.getElementById('quality-intelligence');
    renderInto(section, function () {
      return el('div', { class: 'muted', text: t('quality.loading') });
    });
    qualityIntelligenceData().then(function (qi) {
      if (qi === null) {
        renderInto(section, function () {
          return el('div', {
            class: 'alert alert-warn',
            text: t('quality.unavailable', { message: qiStateError ? qiStateError.message : t('common.unknown') }),
          });
        });
        return;
      }
      renderInto(section, function () {
        return qualityIntelligenceNode(qi);
      });
    });
  }

function qualityIntelligenceNode(qiPayload) {
    qiCache = qiPayload;
    qiAnomaliesCache = qiPayload.anomalies.available ? qiPayload.anomalies.data : null;
    if (!qiPayload.available) {
      return el('div', {
        class: 'alert alert-warn',
        text: t('quality.unavailable', { message: qiPayload.error || t('common.unknown') }),
      });
    }

    // Phase 18.3 (F7): unwrap the per-signal envelopes once, here, into the plain shape this
    // function has always read. Everything below is unchanged, so `null` now means "unresolved"
    // with a reason recorded on the envelope rather than an unexplained blank panel.
    //
    // A resolved signal with empty content stays a real object: an empty array renders as an empty
    // panel, which is correct. Only an unresolved or unseeded signal becomes null.
    var unwrap = function (signal) { return signal.available ? signal.data : null; };
    var qi = {
      available: true,
      error: null,
      generatedAt: qiPayload.generatedAt,
      degraded: qiPayload.degraded || [],
      policy: unwrap(qiPayload.policy),
      failureGate: unwrap(qiPayload.failureGate),
      slo: unwrap(qiPayload.slo),
      failureClusters: unwrap(qiPayload.failureClusters),
      recurrence: unwrap(qiPayload.recurrence),
      alerts: unwrap(qiPayload.alerts),
      metrics: unwrap(qiPayload.metrics),
      recommendations: unwrap(qiPayload.recommendations),
      risks: unwrap(qiPayload.risks),
      anomalies: unwrap(qiPayload.anomalies),
      trend: unwrap(qiPayload.trend),
    };

    // Advisory signals that could not be read. This is the difference Phase 18.3 adds: before, a
    // corrupt store produced the same empty panel as a clean checkout and said nothing. Now the
    // reason is on the record, and required-signal failures have already returned above.
    var degradedBanner = qi.degraded.length > 0
      ? el('div', {
          class: 'alert alert-warn',
          text: t('quality.unavailable', { message: qi.degraded.join(', ') }),
        })
      : null;

    if (!qi.policy && !qi.slo) {
      var historyParts = failureGateNode(qi);
      historyParts.push(
        el('div', { class: 'alert alert-info' }, [
          el('strong', { text: t('quality.insufficient.title') }),
          el('div', { text: t('quality.insufficient.body') }),
        ]),
      );
      return el('div', {}, historyParts);
    }

    var parts = [];
    var supportParts = [];
    if (degradedBanner !== null) parts.push(degradedBanner);

    /* Phase 18.4 (S6): the panel verdict projects engine booleans — a failed gate or a
       breached policy renders 'bad', a sub-target SLO renders 'warn', otherwise 'ok'. No
       thresholds are invented here; gateFailed/policyBad/sloBelow come verbatim from the
       Quality Intelligence payload, and the reasons below render each engine verdict as is. */
    var gateFailed = !!(qi.failureGate && qi.failureGate.failed);
    var policyBad = !!(qi.policy && (qi.policy.rollbackReviewRequired || (qi.policy.thresholdBreaches && qi.policy.thresholdBreaches.length > 0)));
    var sloBelow = !!(qi.slo && qi.slo.currentPassRate !== null && qi.slo.currentPassRate !== undefined && !qi.slo.met);
    var qiTone = gateFailed || policyBad ? 'bad' : sloBelow ? 'warn' : 'ok';
    var qiToneMark = qiTone === 'ok' ? '✓' : qiTone === 'bad' ? '✕' : '!';
    var qiToneNotes = [];
    if (qi.failureGate) qiToneNotes.push(qi.failureGate.failed ? t('quality.failureGate.failed') : t('quality.failureGate.passing'));
    if (qi.slo) qiToneNotes.push(qi.slo.met ? t('quality.slo.met') : t('quality.slo.notMet'));
    if (qi.policy) qiToneNotes.push(qi.policy.rollbackReviewRequired ? t('quality.policy.rollbackReviewRequired') : t('quality.policy.rollbackReviewNotRequired'));
    parts.push(el('div', { class: 'verdict verdict-' + qiTone, role: 'status' }, [
      el('span', { class: 'verdict-mark', 'aria-hidden': 'true', text: qiToneMark }),
      el('div', {}, [
        el('div', { class: 'verdict-label', text: t('quality.verdict.' + qiTone) }),
        el('div', { class: 'verdict-sub', text: t('quality.verdict.label') + ' \u00b7 ' + qiToneNotes.join(' \u00b7 ') }),
      ]),
    ]));

    // A. SLO / Error Budget
    if (qi.slo) {
      parts.push(el('h3', { class: 'section-subhead', text: t('quality.section.slo') }));
      var sloTone = qi.slo.met ? 'ok' : qi.slo.currentPassRate !== null ? 'warn' : 'info';
      parts.push(el('div', { class: 'grid' }, [
        card(
          t('quality.slo.label'),
          qi.slo.met ? t('quality.slo.met') : t('quality.slo.notMet'),
          t('quality.policy.thresholdSlo', { percent: String(qi.slo.targetPassRatePercent) }),
          sloTone,
        ),
        card(
          t('quality.slo.current'),
          qi.slo.currentPassRate !== null && qi.slo.currentPassRate !== undefined
            ? String(qi.slo.currentPassRate) + '%'
            : t('common.na'),
          qi.policy
            ? t('quality.slo.currentNote', {
                runId: qi.policy.currentRunId,
                drop: String(qi.policy.passRateDropPercentPoints),
              })
            : t('common.na'),
          sloTone,
        ),
      ]));

      // Error budget progress bar. Values come from the engine (reporting/slo.ts via the
      // server payload); the tone is structural, never a re-thresholded number: an exhausted
      // budget renders 'bad', a touched one renders 'warn', an untouched one renders 'ok'.
      // (Phase 18.4 S1 guarantees errorBudgetRemainingPercent is non-null here.)
      if (qi.slo.errorBudgetConsumedPercent !== null) {
        var consumed = qi.slo.errorBudgetConsumedPercent;
        var remaining = qi.slo.errorBudgetRemainingPercent;
        var barTone = remaining <= 0 ? 'bad' : consumed > 0 ? 'warn' : 'ok';
        parts.push(el('div', { class: 'qi-panel' }, [
          el('div', { class: 'card-label-sm', text: t('quality.errorBudget.label') }),
          el('div', { class: 'progress-bar', role: 'img', 'aria-label': t('quality.errorBudget.consumed', { value: String(consumed) }) }, [
            el('div', { class: 'progress-fill progress-fill-' + barTone, style: 'width:' + Math.min(100, consumed) + '%' }),
          ]),
          el('div', { class: 'progress-legend' }, [
            el('span', { class: 'progress-legend-item', text: t('quality.errorBudget.consumed', { value: String(consumed) }) }),
            el('span', { class: 'progress-legend-item', text: t('quality.errorBudget.remaining', { value: String(remaining) }) }),
          ]),
        ]));
      }

      // Defect density and flake summary cards
      if (qi.slo.defectDensity || qi.slo.flake) {
        var intelCards = [];
        if (qi.slo.defectDensity) {
          var dd = qi.slo.defectDensity;
          intelCards.push(card(
            t('quality.defectDensity.label'),
            dd.observedDefectDensityProxyPer100Tests !== null
              ? t('quality.defectDensity.value', { value: String(dd.observedDefectDensityProxyPer100Tests) })
              : t('common.na'),
            dd.failureClusterDensityPer100Tests !== null
              ? t('quality.defectDensity.clusterValue', { value: String(dd.failureClusterDensityPer100Tests) })
              : '',
            // Phase 18.4 (S6): presence alone drives the tone — a reported observation renders
            // 'warn', absence renders 'ok'. Engine rates are non-negative, so truthiness matches
            // the previous "> 0" outcome exactly while inventing no threshold.
            dd.observedDefectDensityProxyPer100Tests ? 'warn' : 'ok',
          ));
        }
        if (qi.slo.flake) {
          var fl = qi.slo.flake;
          var flakeTone = fl.flakeRatePercent ? 'warn' : 'ok';
          intelCards.push(card(
            t('quality.flake.label'),
            fl.flakeRatePercent !== null
              ? t('quality.flake.rate', { value: String(fl.flakeRatePercent) })
              : t('common.na'),
            fl.quarantinedIds.length > 0
              ? t('quality.flake.quarantined', { count: String(fl.quarantinedIds.length) })
              : '',
            flakeTone,
          ));
        }
        if (intelCards.length > 0) {
          supportParts.push(el('div', { class: 'grid' }, intelCards));
        }
      }
    }

    // B. Policy / Rollback
    if (qi.policy) {
      parts.push(el('h3', { class: 'section-subhead', text: t('quality.section.policy') }));
      var policyTone = qi.policy.rollbackReviewRequired ? 'bad' : 'ok';
      var gateNodes = failureGateNode(qi);
      var policyCards = [
        card(
          t('quality.policy.rollbackReview'),
          qi.policy.rollbackReviewRequired ? t('quality.policy.rollbackReviewRequired') : t('quality.policy.rollbackReviewNotRequired'),
          qi.policy.thresholdBreaches.length > 0 ? t('quality.policy.breaches', { count: String(qi.policy.thresholdBreaches.length) }) : t('quality.policy.breachNone'),
          policyTone,
        ),
      ];
      if (gateNodes.length > 0) policyCards.push(gateNodes[0]);
      parts.push(el('div', { class: 'grid' }, policyCards));

      // Health banner
      parts.push(
        qi.policy.rollbackReviewRequired
          ? el('div', { class: 'alert alert-bad', text: t('quality.policy.unhealthy') })
          : el('div', { class: 'alert alert-ok', text: t('quality.policy.healthy') }),
      );

      // Policy details table
      var policyRows = [];
      policyRows.push([t('quality.policy.schemaVersion', { version: String(qi.policy.schemaVersion) }), String(qi.policy.schemaVersion)]);
      policyRows.push([t('quality.policy.baseline') + ':', qi.policy.baselineRunId]);
      policyRows.push([t('quality.policy.current') + ':', qi.policy.currentRunId]);
      policyRows.push([t('quality.policy.passRate'), String(qi.policy.baselinePassRate) + '% → ' + String(qi.policy.currentPassRate) + '% (' + String(qi.policy.passRateDropPercentPoints) + 'pp)']);
      parts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [el('tr', {}, ['th.check', 'th.value'].map(function (h) { return el('th', { scope: 'col', text: t(h) }); }))]),
            el('tbody', {}, policyRows.map(function (row) {
              return el('tr', {}, [el('td', { text: row[0] }), el('td', { class: 'mono', text: row[1] })]);
            })),
          ]),
          true,
        ),
      );
      if (gateNodes.length > 1) parts.push(gateNodes[1]);

      // Comparison stats
      if (qi.policy.comparison) {
        var c = qi.policy.comparison;
        supportParts.push(
          el('div', { class: 'grid grid--thirds' }, [
            card(t('quality.policy.regressions'), String(c.regressions), '', c.regressions > 0 ? 'bad' : 'ok'),
            card(t('quality.policy.introduced'), String(c.introduced), '', c.introduced > 0 ? 'bad' : 'ok'),
            card(t('quality.policy.fixed'), String(c.fixed), '', c.fixed > 0 ? 'ok' : 'info'),
            card(t('quality.policy.stillFailing'), String(c.stillFailing), '', c.stillFailing > 0 ? 'warn' : 'ok'),
            card(t('quality.policy.dropped'), String(c.dropped), '', c.dropped > 0 ? 'warn' : 'ok'),
            card(t('quality.policy.unchanged'), String(c.unchanged), '', 'info'),
          ]),
        );
      }
    }

    // Failure gate
    if (!qi.policy) parts = parts.concat(failureGateNode(qi));

    // Thresholds
    if (qi.policy && qi.policy.thresholds) {
      var th = qi.policy.thresholds;
      parts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [el('tr', {}, ['th.threshold', 'th.value'].map(function (h) { return el('th', { scope: 'col', text: t(h) }); }))]),
            el('tbody', {}, [
              [t('quality.policy.thresholdSlo'), String(th.targetPassRatePercent) + '%'],
              [t('quality.policy.thresholdDrop'), String(th.maxPassRateDropPercentPoints) + 'pp'],
              [t('quality.policy.thresholdRegressions'), String(th.maxRegressions)],
              [t('quality.policy.thresholdIntroduced'), String(th.maxIntroducedFailures)],
              [t('quality.policy.thresholdDropped'), String(th.maxDroppedChecks)],
            ].map(function (row) {
              return el('tr', {}, [el('td', { text: row[0] }), el('td', { class: 'mono', text: row[1] })]);
            })),
          ]),
          true,
        ),
      );
    }

    // Threshold breaches
    if (qi.policy && qi.policy.thresholdBreaches) {
      if (qi.policy.thresholdBreaches.length > 0) {
        parts.push(
          el('div', { class: 'alert alert-bad' }, [
            el('strong', { text: t('quality.policy.breaches', { count: String(qi.policy.thresholdBreaches.length) }) }),
            el('ul', {}, qi.policy.thresholdBreaches.map(function (breach) {
              return el('li', { text: breach });
            })),
          ]),
        );
      } else {
        parts.push(el('div', { class: 'alert alert-ok', text: t('quality.policy.breachNone') }));
      }
    }

    // Failure clusters
    if (qi.failureClusters && qi.failureClusters.length > 0) {
      var clusterRows = qi.failureClusters.map(function (c) {
        return el('tr', {}, [
          el('td', { class: 'mono', text: c.clusterId }),
          el('td', { text: c.catalogId || '\u2014' }),
          el('td', { text: c.failureClass || '\u2014' }),
          el('td', { class: 'mono', text: String(c.occurrenceCount) }),
          el('td', { class: 'mono muted', text: c.sampleFailureSummary ? c.sampleFailureSummary.slice(0, 80) : '\u2014' }),
        ]);
      });
      supportParts.push(el('h3', { class: 'section-subhead', text: t('quality.clusters.label') }));
      supportParts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [el('tr', {}, [
              'qi.clusters.th.id',
              'th.catalogId',
              'qi.clusters.th.class',
              'qi.clusters.th.occurrences',
              'qi.clusters.th.sample',
            ].map(function (h) {
              return el('th', { scope: 'col', text: t(h) });
            }))]),
            el('tbody', {}, clusterRows),
          ]),
          true,
        ),
      );
    } else if (qi.policy) {
      supportParts.push(el('p', { class: 'muted', text: t('quality.clusters.none') }));
    }

    // Failure recurrence (BUILD 8.1 — derived from the immutable cluster records, deterministic)
    if (qi.recurrence && qi.recurrence.entries && qi.recurrence.entries.length > 0) {
      supportParts.push(el('h3', { class: 'section-subhead', text: t('quality.recurrence.label') }));
      var recurrenceMeta = t('quality.recurrence.runsAnalysed', { count: String(qi.recurrence.runCount) });
      if (qi.recurrence.latestRunId) {
        recurrenceMeta += ' \u00b7 ' + t('quality.recurrence.latestRun', { runId: qi.recurrence.latestRunId });
      }
      supportParts.push(el('p', { class: 'muted', text: recurrenceMeta }));
      var recurrenceTone = { NEW: 'info', RECURRING: 'warn', RECOVERED: 'ok' };
      var recurrenceLabel = {
        NEW: 'quality.recurrence.classificationNew',
        RECURRING: 'quality.recurrence.classificationRecurring',
        RECOVERED: 'quality.recurrence.classificationRecovered',
      };
      var recurrenceRows = qi.recurrence.entries.map(function (e) {
        return el('tr', {}, [
          el('td', { class: 'mono', text: e.clusterId }),
          el('td', {}, [chip(t(recurrenceLabel[e.classification] || e.classification), recurrenceTone[e.classification] || 'info')]),
          el('td', { text: e.catalogId || '\u2014' }),
          el('td', { class: 'mono', text: String(e.recurrenceCount) }),
          el('td', { class: 'mono', text: String(e.occurrenceTotal) }),
          el('td', { class: 'mono', text: fmtDate(e.firstSeen) }),
          el('td', { class: 'mono', text: fmtDate(e.lastSeen) }),
        ]);
      });
      supportParts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [el('tr', {}, [
              'qi.recurrence.th.id',
              'qi.recurrence.th.class',
              'qi.recurrence.th.catalog',
              'qi.recurrence.th.runs',
              'qi.recurrence.th.occurrences',
              'qi.recurrence.th.firstSeen',
              'qi.recurrence.th.lastSeen',
            ].map(function (h) {
              return el('th', { scope: 'col', text: t(h) });
            }))]),
            el('tbody', {}, recurrenceRows),
          ]),
          true,
        ),
      );
    } else if (qi.recurrence && qi.recurrence.entries) {
      supportParts.push(el('p', { class: 'muted', text: t('quality.recurrence.empty') }));
    }

    // Alert rules — `fired` holds the pure engine's records verbatim, already evaluated and
    // ordered by reporting/metrics-alerts.ts. This module renders; it never compares a rule.
    if (qi.alerts && qi.alerts.checked > 0 && qi.alerts.fired) {
      var firedAlerts = qi.alerts.fired;
      var firedCount = firedAlerts.length;
      var alertCards = [];
      alertCards.push(card(
        t('quality.alerts.label'),
        firedCount > 0 ? t('quality.alerts.fired', { count: String(firedCount) }) : t('quality.alerts.passed'),
        '',
        firedCount > 0 ? 'bad' : 'ok',
      ));
      for (var ai = 0; ai < firedAlerts.length; ai++) {
        var alert = firedAlerts[ai];
        alertCards.push(card(
          alert.ruleId,
          '\u26a0 ' + alert.severity,
          alert.rule + ' (' + alert.field + ' ' + alert.op + ' ' + alert.threshold + ', actual ' + alert.value + ')',
          'bad',
        ));
      }
      supportParts.push(el('div', { class: 'grid grid--thirds' }, alertCards));
    }

    // Metrics history (BUILD 6.2 — reuse existing MetricsStore, fail-closed if unseeded)
    supportParts.push(el('h3', { class: 'section-subhead', text: t('quality.metrics.label') }));
    if (qi.metrics && qi.metrics.points && qi.metrics.points.length > 0) {
      // Sparklines (BUILD 6.5 — compact inline, last 10 points, accessible, no library)
      (function () {
        var valsM = qi.metrics.points.slice(-10).map(function (p) { return p.evaluated; });
        var valsT = (qi.trend && qi.trend.points) ? qi.trend.points.slice(-10).map(function (p) { return p.passRate; }) : [];
        function sparkline(vals, label) {
          if (!vals || vals.length < 2) return null;
          var min = Math.min.apply(null, vals);
          var max = Math.max.apply(null, vals);
          var range = max - min || 1;
          var bars = vals.map(function (v) {
            var h = 4 + ((v - min) / range) * 28;
            return el('span', { class: 'sparkline-bar', style: 'height:' + h + 'px;', 'aria-hidden': 'true' });
          });
          return el('div', { class: 'sparkline' }, [
            el('div', { class: 'card-label-sm', text: label }),
            el('div', { class: 'sparkline-track', role: 'img', 'aria-label': label + ' ' + vals.join('→') }, bars),
          ]);
        }
        var ms = sparkline(valsM, t('quality.metrics.sparklineLabel'));
        if (ms) supportParts.push(ms);
        var ts = sparkline(valsT, t('quality.trend.sparklineLabel'));
        if (ts) supportParts.push(ts);
      })();
      var recentMetrics = qi.metrics.points.slice(-10).reverse();
      var metricRows = recentMetrics.map(function (p) {
        return el('tr', {}, [
          el('td', { class: 'mono', text: p.runId }),
          el('td', { class: 'mono', text: String(p.evaluated) }),
          el('td', { class: 'mono', text: String(p.passed) }),
          el('td', { class: 'mono', text: String(p.failed) }),
        ]);
      });
      supportParts.push(tableWrap(
        el('table', {}, [
          el('thead', {}, [el('tr', {}, [
            el('th', { scope: 'col', text: t('th.runId') }),
            el('th', { scope: 'col', text: t('quality.metrics.evaluated') }),
            el('th', { scope: 'col', text: t('quality.metrics.passed') }),
            el('th', { scope: 'col', text: t('quality.metrics.failed') }),
          ])]),
          el('tbody', {}, metricRows),
        ]),
        true,
      ));
    } else {
      supportParts.push(el('p', { class: 'muted', text: t('quality.metrics.empty') }));
    }

    // Recommendations (BUILD 6.3 — deterministic, evidence-backed, AI-ready)
    supportParts.push(el('h3', { class: 'section-subhead', text: t('quality.recommendations.label') }));
    if (qi.recommendations && qi.recommendations.length > 0) {
      var recCards = qi.recommendations.map(function (r) {
        var tone = r.severity === 'critical' ? 'bad' : r.severity === 'warn' ? 'warn' : 'info';
        var factText = t('quality.recommendations.fact') + ': ' + JSON.stringify(r.observedFacts).slice(0, 140);
        var interpText = t('quality.recommendations.interpretation') + ': ' + r.interpretation;
        var costText = t('quality.recommendations.cost') + ': ' + String(r.costCents) + ' | ' + (r.aiAssisted ? 'AI' : t('quality.recommendations.aiOff'));
        return el('div', { class: 'card card-tone-' + tone }, [
          el('div', { class: 'label', text: r.kind + ' · ' + r.severity }),
          el('div', { class: 'value', text: r.title }),
          el('div', { class: 'note', text: r.description }),
          el('div', { class: 'muted', text: factText }),
          el('div', { class: 'muted', text: interpText }),
          el('div', { class: 'muted', text: costText }),
        ]);
      });
      supportParts.push(el('div', { class: 'grid grid--thirds' }, recCards));
    } else {
      supportParts.push(el('p', { class: 'muted', text: t('quality.recommendations.empty') }));
    }

    // Risks — top 3 (BUILD 6.4 — per-test risk scoring, reuse cards).
    // Phase 18.4 (S6): the first-3 window is display-only and stays. The authoritative risk
    // selection is the server's top-20 ordering (dashboard/server.ts); this renders the first
    // three of exactly that order, and the heatmap below aggregates everything received — so
    // no second selection truth exists here to remove without changing the layout.
    supportParts.push(el('h3', { class: 'section-subhead', text: t('quality.risk.label') }));
    if (qi.risks && qi.risks.length > 0) {
      var topRisks = qi.risks.slice(0, 3);
      var riskCards = topRisks.map(function (r) {
        var tone = r.severity === 'high' ? 'bad' : r.severity === 'medium' ? 'warn' : 'info';
        return el('div', { class: 'card card-tone-' + tone }, [
          el('div', { class: 'label', text: r.catalogId + ' · ' + t('quality.risk.score', { score: String(r.riskScore) }) }),
          el('div', { class: 'value', text: r.severity }),
          el('div', { class: 'note', text: r.interpretation }),
          el('div', { class: 'muted', text: t('quality.recommendations.fact') + ': ' + JSON.stringify(r.observedFacts).slice(0, 120) }),
        ]);
      });
      supportParts.push(el('div', { class: 'grid grid--thirds' }, riskCards));
    } else {
      supportParts.push(el('p', { class: 'muted', text: t('quality.risk.empty') }));
    }

    // Domain risk heatmap (BUILD 6.5 — Risk by Domain, deterministic avg).
    // Phase 18.4 (S6): the average, sort, width and labels are presentation of engine scores,
    // but the tone comes from the worst ENGINE severity among member risks — never from
    // re-thresholding the average. severityForScore owns the 70/40 cut points
    // (reporting/risk.ts); a domain hit by any high risk reads high even when its average
    // sits below 70, which the old average thresholds understated.
    supportParts.push(el('h3', { class: 'section-subhead', text: t('quality.risk.heatmap') }));
    if (qi.risks && qi.risks.length > 0) {
      var domainMap = {};
      for (var ri = 0; ri < qi.risks.length; ri++) {
        var rr = qi.risks[ri];
        var code = (rr.catalogId || '').split('-')[0] || 'UNK';
        if (!domainMap[code]) domainMap[code] = { code: code, total: 0, count: 0, worst: 'low' };
        domainMap[code].total += rr.riskScore;
        domainMap[code].count += 1;
        if (rr.severity === 'high') domainMap[code].worst = 'high';
        else if (rr.severity === 'medium' && domainMap[code].worst !== 'high') domainMap[code].worst = 'medium';
      }
      var domainEntries = Object.keys(domainMap).map(function (code) {
        var e = domainMap[code];
        var avg = Math.round(e.total / e.count);
        var title = code;
        if (state && state.catalog && state.catalog.byDomain) {
          for (var di = 0; di < state.catalog.byDomain.length; di++) {
            if (state.catalog.byDomain[di].code === code) { title = state.catalog.byDomain[di].title; break; }
          }
        }
        return { code: code, title: title, avg: avg, count: e.count, worst: e.worst };
      }).sort(function (a, b) { return b.avg - a.avg; });
      var heatmapCards = domainEntries.map(function (d) {
        var tone = d.worst === 'high' ? 'bad' : d.worst === 'medium' ? 'warn' : 'info';
        var levelKey = d.worst === 'high' ? 'quality.risk.levelHigh' : d.worst === 'medium' ? 'quality.risk.levelMedium' : 'quality.risk.levelLow';
        var tip = t('quality.risk.heatmapTitle', { code: d.code, avg: String(d.avg), count: String(d.count) });
        return el('div', { class: 'card card-tone-' + tone + ' heatmap-card', title: tip }, [
          el('div', { class: 'label heatmap-label heatmap-label-' + tone, text: t(levelKey) }),
          el('div', { class: 'value heatmap-value', text: String(d.avg) + '%' }),
          el('div', { class: 'note', text: d.code + ' \u00b7 ' + d.title }),
          el('div', { class: 'note heatmap-count', text: t('quality.risk.tests', { count: String(d.count) }) }),
          el('div', { class: 'heatmap-meter', role: 'img', 'aria-label': tip }, [
            el('span', { class: 'heatmap-fill heatmap-fill-' + tone, style: 'width:' + Math.min(100, d.avg) + '%' }),
          ]),
        ]);
      });
      supportParts.push(el('div', { class: 'grid grid--thirds' }, heatmapCards));
      supportParts.push(el('div', { class: 'heatmap-legend' }, [
        el('span', { class: 'heatmap-legend-label', text: t('quality.risk.legend') }),
        el('span', { class: 'heatmap-swatch heatmap-swatch-low', 'aria-hidden': 'true' }),
        el('span', { text: t('quality.risk.levelLow') }),
        el('span', { class: 'heatmap-swatch heatmap-swatch-medium', 'aria-hidden': 'true' }),
        el('span', { text: t('quality.risk.levelMedium') }),
        el('span', { class: 'heatmap-swatch heatmap-swatch-high', 'aria-hidden': 'true' }),
        el('span', { text: t('quality.risk.levelHigh') }),
      ]));
    } else {
      supportParts.push(el('p', { class: 'muted', text: t('quality.risk.empty') }));
    }

    // Anomalies (BUILD 6.4 — deterministic, reuse existing trend/metrics)
    supportParts.push(el('h3', { class: 'section-subhead', text: t('quality.anomaly.label') }));
    if (qi.anomalies && qi.anomalies.length > 0) {
      var anomalyRows = qi.anomalies.map(function (a) {
        return el('tr', {}, [
          el('td', { class: 'mono', text: a.kind }),
          el('td', { class: 'mono', text: a.runId }),
          el('td', { class: 'mono', text: String(a.observedValue) }),
          el('td', { class: 'mono', text: a.expectedRange[0] + '–' + a.expectedRange[1] }),
        ]);
      });
      supportParts.push(tableWrap(
        el('table', {}, [
          el('thead', {}, [el('tr', {}, [
            el('th', { scope: 'col', text: t('quality.anomaly.kind') }),
            el('th', { scope: 'col', text: t('th.runId') }),
            el('th', { scope: 'col', text: t('quality.anomaly.observed') }),
            el('th', { scope: 'col', text: t('quality.anomaly.expected') }),
          ])]),
          el('tbody', {}, anomalyRows),
        ]),
        true,
      ));
    } else {
      supportParts.push(el('p', { class: 'muted', text: t('quality.anomaly.empty') }));
    }

    setTimeout(refreshAnomalyBadges, 0);

    if (supportParts.length > 0) {
      parts.push(el('div', { class: 'qi-supporting' }, [el('div', { class: 'supporting-title', text: t('quality.supporting.label') })].concat(supportParts)));
    }

    return el('div', {}, parts);
  }

  /**
   * Failure-gate card plus its detail table. Shared by the two-run-plus path and the
   * insufficient-history state, where the gate is the only meaningful signal.
   */
  function failureGateNode(qi) {
    var nodes = [];
    if (!qi.failureGate) return nodes;
    var gateTone = qi.failureGate.failed ? 'bad' : 'ok';
    nodes.push(
      card(
        t('quality.failureGate.label'),
        qi.failureGate.failed ? t('quality.failureGate.failed') : t('quality.failureGate.passing'),
        qi.failureGate.runId ? t('quality.failureGate.runId', { runId: qi.failureGate.runId }) : t('common.na'),
        gateTone,
      ),
    );
    var gateDetails = [];
    gateDetails.push([t('common.failed'), String(qi.failureGate.failedCount)]);
    gateDetails.push([t('common.timedOut'), String(qi.failureGate.timedOutCount)]);
    if (qi.failureGate.incomplete) {
      gateDetails.push([t('quality.gate.incomplete'), qi.failureGate.incomplete]);
    }
    if (qi.failureGate.coverageGap) {
      gateDetails.push([t('quality.gate.coverageGap'), qi.failureGate.coverageGap]);
    }
    if (gateDetails.length > 0) {
      nodes.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [el('tr', {}, ['th.check', 'th.value'].map(function (h) { return el('th', { scope: 'col', text: t(h) }); }))]),
            el('tbody', {}, gateDetails.map(function (row) {
              return el('tr', {}, [el('td', { text: row[0] }), el('td', { class: 'mono', text: row[1] })]);
            })),
          ]),
          true,
        ),
      );
    }
    return nodes;
  }

  /* ---------------------------------------------------------------- browsers --- */

  function renderBrowsers() {
    var section = document.getElementById('browsers');
    var browsers = state.browsers;
    renderInto(section, function () {
      var parts = [];
      if (!hasData(browsers) || browsers.results.length === 0) {
        parts.push(el('p', { class: 'muted', text: t('browsers.none') }));
        return el('div', {}, parts);
      }
      var rows = browsers.results.map(function (result) {
        var verdictCls =
          result.verdict === 'runs' || result.verdict === 'runs-with-args' ? 'passed' : result.verdict === 'fails' ? 'failed' : 'timedOut';
        return el('tr', {}, [
          el('td', { class: 'mono', text: result.browser }),
          el('td', {}, [chip(result.verdict, verdictCls)]),
          el('td', { class: 'mono muted', text: result.errorSignature || '\u2014' }),
        ]);
      });
      parts.push(
        tableWrap(
          el('table', {}, [
            el('thead', {}, [
              el('tr', {}, ['th.browser', 'th.verdict', 'th.failureSignature'].map(function (head) {
                return el('th', { scope: 'col', text: t(head) });
              })),
            ]),
            el('tbody', {}, rows),
          ]),
          true,
        ),
      );
      parts.push(el('p', { class: 'status-line', text: t('browsers.footer') }));
      return el('div', {}, parts);
    });
  }

  /* ------------------------------------------------------------ environment --- */

  function renderEnvironment() {
    var section = document.getElementById('environment');
    var env = state.environmentReport;
    renderInto(section, function () {
      var parts = [];
      if (!hasData(env)) {
        parts.push(el('p', { class: 'muted', text: t('environment.none') }));
        return el('div', {}, parts);
      }
      parts.push(
        el('ul', { class: 'meta' }, [
          metaRow(t('env.recordedAt'), fmtDate(env.generatedAt)),
          metaRow(t('env.distro'), env.distro),
          metaRow(t('env.arch'), env.arch),
          metaRow(t('env.cpus'), String(env.cpuCount)),
          metaRow(t('env.node'), env.nodeVersion),
          metaRow(t('env.playwright'), env.playwrightVersion),
          metaRow(t('env.browsersPath'), env.browsersPath),
        ]),
      );
      if (env.warnings && env.warnings.length) {
        var items = env.warnings.map(function (warning) {
          return el('li', { text: warning });
        });
        parts.push(
          el('div', { class: 'alert alert-warn' }, [
            el('div', { text: t('env.warnings') }),
            el('ul', { class: 'warning-list' }, items),
          ]),
        );
      }
      return el('div', {}, parts);
    });
  }

  /* ------------------------------------------------------ next run config --- */

  function renderConfig() {
    var section = document.getElementById('config');
    var current = state.current;
    renderInto(section, function () {
      var parts = [];
      if (!current || !current.available) {
        parts.push(
          el('div', {
            class: 'alert alert-warn',
            text: t('config.unavailable', {
              reason: current && current.error ? current.error : t('config.unknownReason'),
            }),
          }),
        );
        parts.push(el('div', { class: 'muted', text: t('config.hint') }));
        parts.push(workflowNode());
        return el('div', {}, parts);
      }
      var policy = current.artifactPolicy;
      var plan = current.plan;
      parts.push(
        el('ul', { class: 'meta' }, [
          metaRow(t('config.environment'), current.environment + ' (' + current.safetyClass + ')'),
          metaRow(t('config.baseUrl'), current.baseUrl),
          metaRow(t('config.baseUrlSource'), current.baseUrlSource),
          metaRow(
            t('config.hostAllowlist'),
            current.allowedHosts && current.allowedHosts.length ? current.allowedHosts.join(', ') : t('config.none'),
          ),
          metaRow(t('config.placeholder'), current.isPlaceholderTarget ? t('config.placeholderYes') : t('config.placeholderNo')),
          metaRow(t('config.mutation'), String(current.permitsMutation)),
          metaRow(t('config.ci'), String(current.isCi)),
          metaRow(t('config.runSeed'), current.runSeed),
          metaRow(
            t('config.artifactPolicy'),
            policy
              ? t('config.artifactPolicyValue', {
                  name: policy.name,
                  trace: policy.trace,
                  screenshot: policy.screenshot,
                  video: policy.video,
                  storageState: policy.storageState,
                })
              : '—',
          ),
        ]),
      );
      if (current.warnings && current.warnings.length) {
        var items = current.warnings.map(function (warning) {
          return el('li', { text: warning });
        });
        parts.push(
          el('div', { class: 'alert alert-warn' }, [
            el('div', { text: t('config.warnings') }),
            el('ul', { class: 'warning-list' }, items),
          ]),
        );
      }
      if (plan) {
        parts.push(el('h3', { class: 'section-subtitle', text: t('config.planTitle') }));
        parts.push(
          tableWrap(
            el('table', {}, [
              el('thead', {}, [
                el('tr', {}, ['th.attribute', 'th.value'].map(function (head) {
                  return el('th', { scope: 'col', text: t(head) });
                })),
              ]),
              el('tbody', {}, [
                planRow(t('plan.executionHost'), plan.executionHost),
                planRow(t('plan.eligible'), String(plan.plannedEligible)),
                planRow(t('plan.excluded'), String(plan.excludedByPolicy)),
                planRow(t('plan.notAutomated'), String(plan.nonAutomated)),
                planRow(t('plan.projects'), plan.projects.join(', ') || t('plan.noneEnabled')),
                planRow(t('plan.browsers'), plan.browsers.join(', ') || t('config.none')),
                planRow(t('plan.estimated'), t('plan.estimatedValue', { n: plan.estimatedTestExecutions })),
              ]),
            ]),
          ),
        );
      }
      parts.push(workflowNode());
      return el('div', {}, parts);
    });
  }

  function planRow(key, value) {
    return el('tr', {}, [el('td', { class: 'muted', text: key }), el('td', { text: value })]);
  }

  /* ---------------------------------------------------------------- guidance --- */

function renderGuidance() {
     var node = document.getElementById('guidance');
     node.textContent = '';
     var latest = state.latest;
     var msg = '';
     var toneClass = 'info';
     var mark = 'i';
     var verdict = latestRunVerdict();
     if (verdict === 'none') {
       toneClass = 'note';
       mark = '◇';
       msg = t('guidance.noRun');
     } else if (verdict === 'failed') {
       toneClass = 'bad';
       mark = '✕';
       msg = t('guidance.failed');
     } else if (verdict === 'incomplete') {
       toneClass = 'bad';
       mark = '✕';
       msg = t('guidance.incomplete');
     } else if (verdict === 'policy') {
       toneClass = 'bad';
       mark = '✕';
       msg = t('guidance.policy');
     } else if (state.current && state.current.available && state.current.isPlaceholderTarget) {
       toneClass = 'note';
       mark = '\u25c7';
       msg = t('guidance.placeholder');
     } else {
       toneClass = 'ok';
       mark = '\u2713';
       var target = state.current && state.current.available ? state.current.environment : latest.environment;
       msg = t('guidance.ok', { target: target });
     }
     node.appendChild(
       el('div', { class: 'guidance guidance-' + toneClass, role: 'status' }, [
         el('span', { class: 'guidance-mark', 'aria-hidden': 'true', text: mark }),
         el('span', { text: msg }),
       ]),
     );
   }

   function renderFirstRun() {
     var node = document.getElementById('firstrun');
     if (!node) return;
     node.textContent = '';

     var readiness = state && state.readiness;
     if (!readiness) return;

     var checks = [
       { label: t('firstrun.checkPlaceholder'), ok: readiness.placeholderServer },
       { label: t('firstrun.checkLock'), ok: !readiness.lockHeld || readiness.lockStale },
       { label: t('firstrun.checkBrowser'), ok: readiness.browserAvailable },
       { label: t('firstrun.checkPlan'), ok: readiness.plan !== null },
     ];

     var allOk = checks.every(function (c) { return c.ok; });
     var toneClass = allOk ? 'ok' : 'warn';
     var mark = allOk ? '\u2713' : '\u25c7';

     var section = el('section', { class: 'section section-info', ariaLabelledBy: 'h-firstrun' });
     var head = el('div', { class: 'section-head' }, [
       el('h2', { class: 'section-title', id: 'h-firstrun', text: t('firstrun.title') }),
       el('p', { class: 'section-desc', text: t('firstrun.desc') }),
     ]);
     section.appendChild(head);

     var verdict = el('div', { class: 'verdict verdict-' + toneClass, role: 'status' }, [
       el('span', { class: 'verdict-mark', 'aria-hidden': 'true', text: mark }),
       el('div', {}, [
         el('div', { class: 'verdict-label', text: allOk ? t('firstrun.ready') : t('firstrun.notReady') }),
         el('div', { class: 'verdict-sub', text: t('firstrun.status') }),
       ]),
     ]);
     section.appendChild(verdict);

     var checkList = el('ul', { class: 'bar-legend', style: 'margin-top:12px' });
      for (var i = 0; i < checks.length; i++) {
        var c = checks[i];
        checkList.appendChild(
          el('li', {}, [
            el('span', { class: 'swatch ' + (c.ok ? 'swatch-passed' : 'swatch-failed'), 'aria-hidden': 'true' }),
            el('span', { text: c.label }),
            el('span', { class: 'sr-only', text: c.ok ? t('outcome.passed') : t('outcome.failed') }),
          ]),
        );
      }
     section.appendChild(checkList);

     var trigger = el('button', {
       class: 'chip chip-ok',
       style: 'margin-top:14px;cursor:pointer',
       disabled: !allOk,
       text: allOk ? t('firstrun.trigger') : t('firstrun.notReady'),
     });
     trigger.addEventListener('click', function () {
       triggerSmokeRun(node);
     });
     section.appendChild(trigger);

      var statusNode = el('div', { id: 'firstrun-status', class: 'status-line', role: 'status', tabindex: '-1', style: 'margin-top:12px' });
     section.appendChild(statusNode);

     node.appendChild(section);
   }

    function triggerSmokeRun(container) {
      var statusNode = document.getElementById('firstrun-status');
      if (!statusNode) return;
      statusNode.textContent = t('firstrun.running');

      fetch('/api/run/smoke', { method: 'POST' })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (data.error) {
            statusNode.textContent = data.error;
            return;
          }
          statusNode.textContent = t('firstrun.triggered') + ' ' + data.runId;
          renderCancelButton(statusNode);
          pollRunStatus(data.runId, statusNode);
        })
        .catch(function (err) {
          statusNode.textContent = err.message || String(err);
        });
    }

    /**
     * Remove the cancel button at a terminal state without stranding keyboard
     * focus on the page body. Focus moves to the live status node only when it
     * would otherwise be lost (the removed button held focus), and only after
     * the caller has updated the status text — never yanked from elsewhere.
     */
    function removeCancelButton(statusNode) {
      var button = document.getElementById('firstrun-cancel');
      var hadFocus = button !== null && document.activeElement === button;
      if (button) button.remove();
      if (hadFocus && statusNode && typeof statusNode.focus === 'function') {
        statusNode.focus();
      }
    }

    function renderCancelButton(statusNode) {
      var existing = document.getElementById('firstrun-cancel');
      if (existing) existing.remove();
      var button = el('button', {
        id: 'firstrun-cancel',
        class: 'chip chip-bad',
        style: 'margin-top:14px;cursor:pointer',
        text: t('firstrun.cancel'),
      });
      button.addEventListener('click', function () {
        cancelSmokeRun(statusNode);
      });
      statusNode.parentNode.insertBefore(button, statusNode.nextSibling);
    }

    function cancelSmokeRun(statusNode) {
      fetch('/api/run/smoke/cancel', { method: 'POST' })
        .then(function (res) {
          return res.json().then(function (data) {
            if (!res.ok) {
              throw new Error(data.error || ('cancel API returned ' + res.status));
            }
            return data;
          });
        })
        .then(function () {
          statusNode.textContent = t('firstrun.cancelled');
          removeCancelButton(statusNode);
        })
        .catch(function (error) {
          statusNode.textContent = t('firstrun.failed') + ': ' + (error.message || String(error));
        });
    }

    function pollRunStatus(runId, statusNode) {
      var attempts = 0;
      var maxAttempts = 155;
      var interval = setInterval(function () {
        attempts++;
        fetch('/api/run/status')
          .then(function (res) { return res.json(); })
          .then(function (data) {
            if (!data.running) {
              clearInterval(interval);
              var msg;
              if (data.status === 'cancelled') {
                msg = t('firstrun.cancelled');
              } else if (data.status === 'failed') {
                msg = t('firstrun.failed');
              } else if (data.status === 'passed') {
                msg = t('firstrun.complete');
              } else {
                msg = t('firstrun.complete') + ' — ' + (data.status || 'unknown');
              }

              if (data.error) {
                msg += ': ' + data.error;
              }
              statusNode.textContent = msg;
              removeCancelButton(statusNode);
              return;
            }
            if (attempts >= maxAttempts) {
              clearInterval(interval);
              statusNode.textContent = t('firstrun.failed') + ': timeout';
              removeCancelButton(statusNode);
            }
          })
          .catch(function () {
            clearInterval(interval);
            removeCancelButton(statusNode);
          });
      }, 2000);
    }

  /* ---------------------------------------------------------------- scan chrome --- */

  var spyLinks = [];
  var spyActiveId = null;
  var backToTopButton = null;
  var scanPending = false;
  var SCROLL_OFFSET_PADDING = 6;
  var BACK_TO_TOP_THRESHOLD = 320;

  var VALID_SECTIONS = [
    'h-overview',
    'h-run',
    'h-coverage',
    'h-history',
    'h-trend',
    'h-quality-intelligence',
    'h-observatory',
    'h-browsers',
    'h-firstrun',
    'h-failures',
    'h-environment',
    'h-config'
  ];

  function showSection(sectionId) {
    var targetId = sectionId;
    if (targetId && targetId.charAt(0) === '#') {
      targetId = targetId.slice(1);
    }
    if (VALID_SECTIONS.indexOf(targetId) === -1) {
      targetId = 'h-overview';
    }

    var sections = document.querySelectorAll('main > section.section');
    for (var i = 0; i < sections.length; i++) {
      var section = sections[i];
      var labelledBy = section.getAttribute('aria-labelledby');
      if (VALID_SECTIONS.indexOf(labelledBy) !== -1) {
        if (labelledBy === targetId) {
          section.hidden = false;
        } else {
          section.hidden = true;
        }
      }
    }

    var conditionalElements = document.querySelectorAll('#guidance, #firstrun, #failures-wrap, #tests-wrap');
    for (var k = 0; k < conditionalElements.length; k++) {
      var conditional = conditionalElements[k];
      conditional.hidden = true;
    }
    if (targetId === 'h-firstrun') {
      var firstRunSection = document.getElementById('firstrun');
      if (firstRunSection) firstRunSection.hidden = false;
    }
    if (targetId === 'h-failures') {
      var failuresSection = document.getElementById('failures-wrap');
      if (failuresSection) failuresSection.hidden = false;
    }

    var navLinks = document.querySelectorAll('.sections-nav-list .sections-nav-link');
    for (var j = 0; j < navLinks.length; j++) {
      var link = navLinks[j];
      var href = link.getAttribute('href');
      var linkTarget = href && href.charAt(0) === '#' ? href.slice(1) : '';
      if (linkTarget === targetId) {
        link.classList.add('is-active');
        link.setAttribute('aria-current', 'true');
      } else {
        link.classList.remove('is-active');
        link.removeAttribute('aria-current');
      }
    }

    spyActiveId = '#' + targetId;
  }

  function raf(callback) {
    return window.requestAnimationFrame
      ? window.requestAnimationFrame(callback)
      : window.setTimeout(function () {
          callback();
        }, 16);
  }

  function preferReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function sectionTargetHidden(anchor) {
    var target = document.querySelector(anchor);
    if (!target) return true;
    while (target) {
      if (target.hidden) return true;
      target = target.parentElement;
    }
    return false;
  }

  function initBackToTop() {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'back-to-top';
    button.appendChild(el('span', { class: 'back-to-top-glyph', 'aria-hidden': 'true', text: '\u2191' }));
    button.appendChild(el('span', { 'data-i18n': 'backToTop', text: t('backToTop') }));
    button.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: preferReducedMotion() ? 'auto' : 'smooth' });
    });
    document.body.appendChild(button);
    backToTopButton = button;
  }

  function updateBackToTop() {
    if (!backToTopButton) return;
    if (window.scrollY > BACK_TO_TOP_THRESHOLD) {
      backToTopButton.classList.add('is-visible');
    } else {
      backToTopButton.classList.remove('is-visible');
    }
  }

  function initNavigation() {
    var navList = document.querySelector('.sections-nav-list');
    if (navList) {
      navList.setAttribute('tabindex', '0');
      navList.setAttribute('aria-label', t('sections.scrollAria'));
    }

    var navLinks = document.querySelectorAll('.sections-nav-list .sections-nav-link');
    for (var i = 0; i < navLinks.length; i++) {
      var link = navLinks[i];
      link.addEventListener('click', function (event) {
        var href = this.getAttribute('href');
        if (href && href.charAt(0) === '#') {
          event.preventDefault();
          window.location.hash = href;
        }
      });
    }

    window.addEventListener('hashchange', function () {
      var hash = window.location.hash;
      if (hash && hash.charAt(0) === '#') {
        showSection(hash);
      }
    });

    var initialHash = window.location.hash;
    if (initialHash && initialHash.charAt(0) === '#') {
      showSection(initialHash);
    } else {
      showSection('h-overview');
    }

    initBackToTop();
    window.addEventListener('scroll', function () {
      raf(updateBackToTop);
    }, { passive: true });
    window.addEventListener('resize', function () {
      raf(updateBackToTop);
    });
    updateBackToTop();
  }

  /* ------------------------------------------------------------- observatory --- */

  // Phase 20 (ADR-0043): read-only projection of the six existing
  // /api/observatory/* endpoints. This module renders; it never recomputes catalog math,
  // SLO math, thresholds, risk, flake, verdicts, sorting, or pass rates. Every value below
  // is read field-for-field from the endpoint payload, and every Signal<T> state keeps its
  // meaning: available renders data, unseeded renders a muted empty state, failed renders
  // the server error text verbatim (never a stack trace).
  var OBSERVATORY_PANELS = [
    { key: 'runs', url: '/api/observatory/runs', titleKey: 'observatory.runs.label', occupied: observatoryRunsContent },
    { key: 'catalog', url: '/api/observatory/catalog', titleKey: 'observatory.catalog.label', occupied: observatoryCatalogContent },
    { key: 'metrics', url: '/api/observatory/metrics', titleKey: 'observatory.metrics.label', occupied: observatoryMetricsContent },
    { key: 'baseline', url: '/api/observatory/baseline', titleKey: 'observatory.baseline.label', occupied: observatoryBaselineContent },
    { key: 'quarantine', url: '/api/observatory/quarantine', titleKey: 'observatory.quarantine.label', occupied: observatoryQuarantineContent },
    { key: 'failure-clusters', url: '/api/observatory/failure-clusters', titleKey: 'observatory.clusters.label', occupied: observatoryClustersContent }
  ];

  function fetchObservatoryPanel(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('observatory API returned ' + res.status);
      return res.json();
    });
  }

  function renderObservatory() {
    var section = document.getElementById('observatory');
    if (!section) return;

    // This projection has independent asynchronous panel requests. Re-rendering the section
    // while those requests are in flight would detach their hosts and leave the visible DOM
    // permanently on "Loading". Keep one live shell and only refresh its headings on later calls
    // (for example after a language change).
    if (section._observatoryReady) {
      section.querySelectorAll('[data-observatory-title-key]').forEach(function (heading) {
        heading.textContent = t(heading.getAttribute('data-observatory-title-key'));
      });
      if (section._observatorySignals) {
        OBSERVATORY_PANELS.forEach(function (panel) {
          var signal = section._observatorySignals[panel.key];
          if (signal) {
            var host = section._observatoryHosts && section._observatoryHosts[panel.key];
            if (host) renderInto(host, function () { return observatorySignalNode(signal, panel.occupied); });
          }
        });
      }
      return;
    }

    // Render the observable structure immediately. Endpoint latency must never make the
    // dashboard look broken or leave the section stuck on "Loading observatory…".
    var hosts = {};
    renderInto(section, function () {
      return el('div', {}, OBSERVATORY_PANELS.map(function (panel) {
        var contentHost = el('div', {}, [
          el('p', { class: 'muted', text: t('observatory.loading') })
        ]);
        var host = el('div', {}, [
          el('h3', { class: 'section-subhead', 'data-observatory-title-key': panel.titleKey, text: t(panel.titleKey) }),
          contentHost
        ]);
        hosts[panel.key] = contentHost;
        return host;
      }));
    });
    section._observatoryHosts = hosts;
    section._observatorySignals = {};
    section._observatoryReady = true;

    function renderPanelSignal(panel, signal) {
      section._observatorySignals[panel.key] = signal;
      var host = hosts[panel.key];
      if (!host) return;
      host.className = signal && signal.unseeded
        ? 'muted'
        : signal && signal.available === false
          ? 'alert alert-warn'
          : '';
      renderInto(host, function () {
        return observatorySignalNode(signal, panel.occupied);
      });
      if (host.firstElementChild && host.firstElementChild.classList.contains('muted')) {
        host.className = 'muted';
      }
    }

    function loadPanel(panel) {
      return fetchObservatoryPanel(panel.url).then(function (signal) {
        renderPanelSignal(panel, signal);
      }).catch(function (error) {
        // Per-panel failure: a transport fault on one endpoint must not blank the other five.
        var signal = { available: false, unseeded: false, error: error.message || String(error), data: null };
        renderPanelSignal(panel, signal);
      });
    }

    // The runs projection is the operator's anchor and can be the slowest local evidence read.
    // Give it the first browser connection, then fan out the remaining five panels after that
    // response resolves. This prevents six concurrent local API reads from starving the primary
    // execution signal and leaving the Observatory visibly stuck on "Loading".
    var priority = ['runs', 'metrics', 'baseline', 'quarantine', 'failure-clusters', 'catalog'];
    var firstPanel = OBSERVATORY_PANELS.find(function (entry) { return entry.key === priority[0]; });
    var remainingPanels = priority.slice(1).map(function (key) {
      return OBSERVATORY_PANELS.find(function (entry) { return entry.key === key; });
    }).filter(Boolean);
    if (firstPanel) {
      // Prioritize the Runs request without serializing the whole Observatory. A slow Runs
      // projection must never keep another panel on its initial "Loading" state long enough to
      // look broken or make an otherwise independent endpoint unverifiable.
      loadPanel(firstPanel);
      remainingPanels.forEach(function (panel, index) {
        window.setTimeout(function () { loadPanel(panel); }, 50 + (index * 50));
      });
    }
  }

  // Shared Signal<T> branch. `occupied(data)` renders resolved content and returns null when the
  // resolved payload is legitimately empty (an empty array is a valid resolution, not a failure).
  function observatorySignalNode(signal, occupied) {
    if (!signal || typeof signal !== 'object') {
      return el('div', { class: 'alert alert-warn', text: t('observatory.unavailable', { message: t('common.unknown') }) });
    }
    if (signal.available) {
      var content = occupied(signal.data);
      return content === null
        ? el('p', { class: 'muted', text: t('observatory.empty') })
        : content;
    }
    if (signal.unseeded) {
      return el('p', { class: 'muted', text: t('observatory.empty') });
    }
    return el('div', { class: 'alert alert-warn', text: t('observatory.unavailable', { message: signal.error || t('common.unknown') }) });
  }

  function observatoryPanel(titleKey, signal, occupied) {
    return el('div', {}, [
      el('h3', { class: 'section-subhead', text: t(titleKey) }),
      observatorySignalNode(signal, occupied)
    ]);
  }

  function observatoryNode(results) {
    var byKey = {};
    results.forEach(function (entry) {
      byKey[entry.key] = entry.signal;
    });
    return el('div', {}, [
      observatoryPanel('observatory.runs.label', byKey.runs, observatoryRunsContent),
      observatoryPanel('observatory.catalog.label', byKey.catalog, observatoryCatalogContent),
      observatoryPanel('observatory.metrics.label', byKey.metrics, observatoryMetricsContent),
      observatoryPanel('observatory.baseline.label', byKey.baseline, observatoryBaselineContent),
      observatoryPanel('observatory.quarantine.label', byKey.quarantine, observatoryQuarantineContent),
      observatoryPanel('observatory.clusters.label', byKey['failure-clusters'], observatoryClustersContent)
    ]);
  }

  function observatoryRunsContent(data) {
    if (!data || !data.summary || !data.points || data.points.length === 0) return null;
    var summary = data.summary;
    var points = data.points.slice(-20);
    var rows = points.map(function (point) {
      return el('tr', {}, [
        el('td', { class: 'mono', text: point.runId }),
        el('td', { class: 'mono', text: point.passed + '/' + point.total }),
        el('td', { class: 'mono', text: point.passRate + '%' }),
        el('td', {}, [chip(point.green ? t('trend.green.yes') : t('trend.green.no'), point.green ? 'passed' : 'failed')]),
        el('td', { class: 'mono', text: String(point.flaky) })
      ]);
    });
    return el('div', {}, [
      data.points.length > points.length
        ? el('p', { class: 'muted observatory-history-note', text: t('observatory.runs.recentNote', { shown: points.length, total: data.points.length }) })
        : null,
      data.points.length > points.length
        ? el('details', { class: 'observatory-run-index' }, [
            el('summary', { text: t('observatory.runs.indexLabel') }),
            el('p', { class: 'mono muted', text: data.points.map(function (point) { return point.runId; }).join(' · ') })
          ])
        : null,
      el('div', { class: 'grid' }, [
        card(t('trend.summary.runs.label'), String(summary.runs), t('trend.summary.runs.note', { greens: summary.greenRuns, consecutive: summary.consecutiveGreen }), 'info'),
        card(t('trend.summary.latest.label'), rateLabel(summary.latestPassRate), summary.lastRunId ? t('trend.summary.latest.note', { runId: summary.lastRunId }) : t('common.na'), 'info'),
        card(t('trend.summary.average.label'), rateLabel(summary.averagePassRate), t('trend.summary.average.note', { runs: summary.runs }), 'info'),
        card(t('trend.summary.flaky.label'), String(summary.totalFlaky), t('trend.summary.flaky.note'), 'info')
      ]),
      tableWrap(
        el('table', {}, [
          el('thead', {}, [el('tr', {}, ['th.runId', 'th.passedTotal', 'th.trendPassRate', 'th.trendGreen', 'th.trendFlaky'].map(function (head) {
            return el('th', { scope: 'col', text: t(head) });
          }))]),
          el('tbody', {}, rows)
        ]),
        true
      )
    ]);
  }

  function observatoryCatalogContent(data) {
    if (!data) return null;
    var statusNames = Object.keys(data.byStatus || {}).sort();
    var statusRows = statusNames.map(function (name) {
      return el('tr', {}, [
        el('td', { text: name }),
        el('td', { class: 'mono', text: String(data.byStatus[name]) })
      ]);
    });
    return el('div', {}, [
      el('div', { class: 'grid' }, [
        card(t('observatory.catalog.total'), String(data.catalogTotal), t('coverage.catalogTotal.note', { retired: data.retiredTotal }), 'info'),
        card(t('observatory.catalog.automated'), String(data.automatedTotal), '', 'info'),
        card(t('observatory.catalog.nonRetired'), String(data.nonRetiredTotal), '', 'info')
      ]),
      el('h3', { class: 'section-subhead', text: t('observatory.catalog.byStatus') }),
      tableWrap(
        el('table', {}, [
          el('thead', {}, [el('tr', {}, ['th.status', 'th.value'].map(function (head) {
            return el('th', { scope: 'col', text: t(head) });
          }))]),
          el('tbody', {}, statusRows)
        ]),
        true
      )
    ]);
  }

  function observatoryMetricsContent(data) {
    if (!data || !data.points || data.points.length === 0) return null;
    var rows = data.points.map(function (point) {
      return el('tr', {}, [
        el('td', { class: 'mono', text: point.runId }),
        el('td', { class: 'mono', text: String(point.passed) }),
        el('td', { class: 'mono', text: String(point.failed) }),
        el('td', { class: 'mono', text: String(point.evaluated) })
      ]);
    });
    return tableWrap(
      el('table', {}, [
        el('thead', {}, [el('tr', {}, ['th.runId', 'quality.metrics.passed', 'quality.metrics.failed', 'quality.metrics.evaluated'].map(function (head) {
          return el('th', { scope: 'col', text: t(head) });
        }))]),
        el('tbody', {}, rows)
      ]),
      true
    );
  }

  function observatoryBaselineContent(data) {
    if (!data) return null;
    var verdict = data.met === null || data.met === undefined
      ? t('common.na')
      : data.met ? t('quality.slo.met') : t('quality.slo.notMet');
    return el('ul', { class: 'meta' }, [
      metaRow(t('quality.slo.current'), data.currentPassRate === null || data.currentPassRate === undefined ? t('common.na') : data.currentPassRate + '%'),
      metaRow(t('quality.verdict.label'), verdict),
      metaRow(t('quality.errorBudget.consumed'), data.errorBudgetConsumedPercent === null || data.errorBudgetConsumedPercent === undefined ? t('common.na') : t('quality.errorBudget.consumed', { value: data.errorBudgetConsumedPercent })),
      metaRow(t('quality.errorBudget.remaining'), data.errorBudgetRemainingPercent === null || data.errorBudgetRemainingPercent === undefined ? t('common.na') : t('quality.errorBudget.remaining', { value: data.errorBudgetRemainingPercent }))
    ]);
  }

  function observatoryQuarantineContent(data) {
    if (!data || !data.entries || data.entries.length === 0) return null;
    var rows = data.entries.map(function (entry) {
      return el('tr', {}, [
        el('td', { class: 'mono', text: entry.id }),
        el('td', { text: entry.reason || '\u2014' }),
        el('td', { class: 'mono', text: (entry.evidenceRunIds || []).join(', ') || '\u2014' })
      ]);
    });
    return tableWrap(
      el('table', {}, [
        el('thead', {}, [el('tr', {}, ['observatory.quarantine.th.id', 'observatory.quarantine.th.reason', 'observatory.quarantine.th.evidence'].map(function (head) {
          return el('th', { scope: 'col', text: t(head) });
        }))]),
        el('tbody', {}, rows)
      ]),
      true
    );
  }

  function observatoryClustersContent(data) {
    if (!data || data.length === 0) return null;
    var rows = data.map(function (cluster) {
      return el('tr', {}, [
        el('td', { class: 'mono', text: cluster.clusterId }),
        el('td', { text: cluster.catalogId || '\u2014' }),
        el('td', { text: cluster.failureClass || '\u2014' }),
        el('td', { class: 'mono', text: String(cluster.occurrenceCount) }),
        el('td', { class: 'mono muted', text: cluster.sampleFailureSummary ? cluster.sampleFailureSummary.slice(0, 80) : '\u2014' })
      ]);
    });
    return tableWrap(
      el('table', {}, [
        el('thead', {}, [el('tr', {}, [
          'qi.clusters.th.id',
          'th.catalogId',
          'qi.clusters.th.class',
          'qi.clusters.th.occurrences',
          'qi.clusters.th.sample'
        ].map(function (head) {
          return el('th', { scope: 'col', text: t(head) });
        }))]),
        el('tbody', {}, rows)
      ]),
      true
    );
  }

  /* --------------------------------------------------------------- launch screen */

  function initLaunchScreen() {
    var screen = document.getElementById('launch-screen');
    var enter = document.getElementById('launch-enter');
    var explore = document.getElementById('launch-explore');
    var immersiveEnter = document.getElementById('immersive-enter');
    var immersiveReturn = document.getElementById('immersive-return');
    var returnToLaunchButton = document.getElementById('return-to-launch');
    var immersiveUi = document.querySelector('.launch-immersive-ui');
    var immersiveCopy = immersiveUi ? immersiveUi.querySelector('.immersive-copy') : null;
    var observatoryCameraButtons = document.querySelectorAll('.observatory-camera-btn');
    if (!screen || !enter || !explore || !immersiveEnter || !immersiveReturn) return;

    var root = document.documentElement;
    var opened = false;
    var immersive = false;
    var observatoryMap = document.getElementById('observatory-map');
    var observatoryCard = document.getElementById('observatory-card');
    var observatoryCardClose = document.getElementById('observatory-card-close');
    var observatoryTitle = document.getElementById('observatory-card-title');
    var observatoryCopy = document.getElementById('observatory-card-copy');
    var observatoryMetric = document.getElementById('observatory-card-metric');
    var observatoryVectorValue = document.getElementById('observatory-vector-value');
    var observatoryTelemetryPrimary = document.getElementById('observatory-telemetry-primary');
    var observatoryTelemetryHealth = document.getElementById('observatory-telemetry-health');
    var observatoryTelemetryEvidence = document.getElementById('observatory-telemetry-evidence');
    var observatoryTraceRange = document.getElementById('observatory-trace-range');
    var observatorySparklinePath = document.getElementById('observatory-sparkline-path');
    var observatorySparklinePoint = document.getElementById('observatory-sparkline-point');
    var observatoryCardPath = document.getElementById('observatory-card-path');
    var observatoryPrev = document.getElementById('observatory-prev');
    var observatoryFollow = document.getElementById('observatory-follow');
    var observatoryLaunch = document.getElementById('observatory-launch');
    var observatoryNext = document.getElementById('observatory-next');
    var selectedNodeId = null;
    var observatoryOrder = [
      'status', 'run', 'coverage', 'history', 'trend', 'intelligence',
      'observatory', 'browsers', 'environment', 'config', 'failures', 'first-run'
    ];
    var observatoryTargets = {
      status: 'h-overview',
      run: 'h-run',
      coverage: 'h-coverage',
      history: 'h-history',
      trend: 'h-trend',
      intelligence: 'h-quality-intelligence',
      observatory: 'h-observatory',
      browsers: 'h-browsers',
      environment: 'h-environment',
      config: 'h-config',
      failures: 'h-failures',
      'first-run': 'h-firstrun'
    };
    var observatoryLive = {
      runs: null,
      intelligence: null,
      failures: null
    };
    var observatoryLiveLoading = false;
    var observatoryCameraMode = 'god-eye';
    var nodeInfo = {
      status: ['Status', 'The Lab health signal: overall verdict, latest state, and the first things an operator should know.'],
      run: ['Latest Run', 'The most recent suite execution, its verdict, evidence, duration, and recorded run metadata.'],
      coverage: ['Coverage', 'The automated and non-retired test surface: how much of the Lab is actually exercised.'],
      history: ['History', 'The memory of previous runs: outcomes, recurrence, recovery, and evidence over time.'],
      trend: ['Trend', 'The direction of quality across runs — not a test result itself, but the signal around change.'],
      intelligence: ['Quality Intelligence', 'Deterministic analysis of failures, recurrence, quarantine, flake behavior, and quality signals.'],
      observatory: ['Observatory', 'The Lab\'s read-only visual and operational view: a place to see the system without changing it.'],
      browsers: ['Browsers', 'The browser execution boundary: Chromium locally, with Firefox and WebKit reserved for CI/remote verification.'],
      environment: ['Environment', 'The execution context: target boundary, runtime, browser, platform, and other conditions that shape a run.'],
      config: ['Next Run Configuration', 'The safe configuration surface for the next run: what is allowed, what is fixed, and what remains intentionally constrained.'],
      failures: ['Failures', 'Where the Lab makes failure visible: clusters, evidence, recurrence, and the distinction between new and known problems.'],
      'first-run': ['First Run', 'The guided entry point for a safe local smoke run against the QA Lab placeholder.']
    };
    if (window.initLaunchSpace) window.initLaunchSpace(screen);

    function setObservatoryCameraMode(mode) {
      var allowed = ['god-eye', 'orbit', 'dive'];
      if (allowed.indexOf(mode) < 0) mode = 'god-eye';
      observatoryCameraMode = mode;
      if (observatoryMap) {
        observatoryMap.dataset.camera = mode;
        observatoryMap.classList.toggle('is-zoomed', mode === 'dive' && !!selectedNodeId);
        observatoryMap.classList.toggle('is-traveling', mode === 'dive' && !!selectedNodeId);
        observatoryMap.classList.toggle('is-dive-transition', mode === 'dive');
        if (mode === 'god-eye') {
          observatoryMap.dataset.zoom = '1';
          observatoryMap.style.removeProperty('--observatory-wheel-zoom');
        } else if (mode === 'orbit') {
          observatoryMap.dataset.zoom = '1';
          observatoryMap.style.setProperty('--observatory-wheel-zoom', '1');
        } else {
          observatoryMap.dataset.zoom = '1';
          observatoryMap.style.setProperty('--observatory-wheel-zoom', '1');
          observatoryMap.style.setProperty('--observatory-dive-depth', '520px');
        }
        if (mode !== 'dive') {
          observatoryMap.style.removeProperty('--observatory-dive-depth');
          observatoryMap.style.removeProperty('--observatory-pan-x');
          observatoryMap.style.removeProperty('--observatory-pan-y');
        }
        if (mode === 'dive' && selectedNodeId) {
          var selectedNode = observatoryMap.querySelector('.observatory-node[data-node="' + selectedNodeId + '"]');
          if (selectedNode) {
            var focusX = selectedNode.offsetLeft / Math.max(1, observatoryMap.clientWidth);
            var focusY = selectedNode.offsetTop / Math.max(1, observatoryMap.clientHeight);
            observatoryMap.style.setProperty('--observatory-pan-x', ((0.5 - focusX) * 420) + 'px');
            observatoryMap.style.setProperty('--observatory-pan-y', ((0.5 - focusY) * 300) + 'px');
          }
        }
      }
      observatoryCameraButtons.forEach(function (button) {
        var active = button.dataset.cameraMode === mode;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (immersiveCopy) {
        immersiveCopy.textContent = mode === 'god-eye'
          ? 'Stable overview — every world stays in context. Move the pointer to shift the field.'
          : mode === 'orbit'
            ? 'Independent orbital motion — each world follows its own path. Drag to change attitude.'
            : 'Dive — the selected world becomes the focus while the rest recede. Press GOD-EYE to return.';
      }
      if (observatoryCard && mode === 'dive') {
        // The information card belongs to selection, not to the dive view.
        // Hide it so Dive reads as a spatial state rather than a card zoom.
        observatoryCard.hidden = true;
      }
      window.dispatchEvent(new CustomEvent('qa-observatory-camera', { detail: { mode: mode } }));
      if (mode === 'dive' && !selectedNodeId && observatoryMap) {
        var coreNode = observatoryMap.querySelector('.observatory-node[data-node="observatory"]');
        if (coreNode) {
          selectNode(coreNode);
          if (observatoryCard) observatoryCard.hidden = true;
        }
      }
    }

    observatoryCameraButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        setObservatoryCameraMode(button.dataset.cameraMode);
      });
    });

    function loadObservatoryLiveData() {
      if (observatoryLiveLoading) return;
      observatoryLiveLoading = true;
      var requests = [
        fetch('/api/observatory/runs').then(function (res) { return res.ok ? res.json() : null; }).catch(function () { return null; }),
        fetch('/api/quality-intelligence').then(function (res) { return res.ok ? res.json() : null; }).catch(function () { return null; }),
        fetch('/api/observatory/failure-clusters').then(function (res) { return res.ok ? res.json() : null; }).catch(function () { return null; })
      ];
      Promise.all(requests).then(function (values) {
        observatoryLive.runs = values[0] && values[0].data ? values[0].data : null;
        observatoryLive.intelligence = values[1] || null;
        observatoryLive.failures = values[2] && values[2].data ? values[2].data : null;
        observatoryLiveLoading = false;
        window.dispatchEvent(new CustomEvent('qa-observatory-state', {
          detail: {
            latest: state && state.latest ? state.latest : null,
            catalog: state && state.catalog ? state.catalog : null,
            quality: observatoryLive.intelligence,
            failures: observatoryLive.failures,
            target: state && state.current ? state.current : null
          }
        }));
        if (selectedNodeId && observatoryMetric) observatoryMetric.textContent = nodeMetric(selectedNodeId);
        if (selectedNodeId) updateTelemetry(selectedNodeId);
      });
    }

    function renderSignalTrace(id) {
      if (!observatorySparklinePath || !observatorySparklinePoint || !observatoryTraceRange) return;
      var points = observatoryLive.runs && Array.isArray(observatoryLive.runs.points)
        ? observatoryLive.runs.points
        : [];
      if (!points.length) {
        observatorySparklinePath.setAttribute('d', '');
        observatorySparklinePoint.setAttribute('cx', '0');
        observatorySparklinePoint.setAttribute('cy', '0');
        observatoryTraceRange.textContent = 'NO TRACE';
        return;
      }

      var windowed = points.slice(-12).filter(function (point) {
        return point && typeof point.passRate === 'number' && Number.isFinite(point.passRate);
      });
      if (!windowed.length) {
        observatorySparklinePath.setAttribute('d', '');
        observatoryTraceRange.textContent = 'NO TRACE';
        return;
      }

      var left = 8;
      var right = 312;
      var top = 8;
      var bottom = 50;
      var span = Math.max(1, windowed.length - 1);
      var coords = windowed.map(function (point, index) {
        var rate = Math.max(0, Math.min(100, point.passRate));
        return {
          x: left + (right - left) * (index / span),
          y: bottom - (bottom - top) * (rate / 100),
          rate: rate
        };
      });
      var d = coords.map(function (point, index) {
        return (index === 0 ? 'M' : 'L') + point.x.toFixed(1) + ' ' + point.y.toFixed(1);
      }).join(' ');
      observatorySparklinePath.setAttribute('d', d);
      var lastPoint = coords[coords.length - 1];
      observatorySparklinePoint.setAttribute('cx', lastPoint.x.toFixed(1));
      observatorySparklinePoint.setAttribute('cy', lastPoint.y.toFixed(1));
      observatorySparklinePoint.dataset.rate = String(lastPoint.rate);
      observatoryTraceRange.textContent = 'LAST ' + String(windowed.length) + ' RUNS · ' + String(lastPoint.rate) + '%';

      var label = id === 'trend' ? 'Recent pass-rate trend' : 'Recent QA pass-rate trace';
      var sparkline = document.getElementById('observatory-card-sparkline');
      if (sparkline) sparkline.setAttribute('aria-label', label);
    }

    function updateTelemetry(id) {
      var primary = '—';
      var health = 'QUIET';
      var evidence = 'LOCAL / READ ONLY';
      var healthClass = 'quiet';
      var latest = state && state.latest && state.latest.available ? state.latest : null;
      var catalog = state && state.catalog ? state.catalog : {};
      var history = state && state.history ? state.history : {};
      var current = state && state.current ? state.current : null;
      var runs = observatoryLive.runs;
      var summary = runs && runs.summary ? runs.summary : null;
      var qi = observatoryLive.intelligence;
      var policy = qi && qi.policy && qi.policy.data ? qi.policy.data : null;
      var clusters = Array.isArray(observatoryLive.failures) ? observatoryLive.failures.length : 0;

      if (id === 'status') {
        primary = latest ? String(latest.totals.passed || 0) + '/' + String(latest.totals.total || 0) : 'NO RUN';
        health = latest ? (Number(latest.totals.failed || 0) + Number(latest.totals.timedOut || 0) > 0 ? 'ATTENTION' : 'OPERATIONAL') : 'NO EVIDENCE';
        healthClass = health === 'ATTENTION' ? 'alert' : latest ? 'ok' : 'quiet';
        evidence = latest ? String(latest.status || 'VERDICT RECORDED') : 'NO EXECUTION EVIDENCE';
      } else if (id === 'run') {
        primary = latest ? String(latest.totals.passed || 0) + '/' + String(latest.totals.total || 0) : '—';
        health = latest ? (Number(latest.totals.failed || 0) + Number(latest.totals.timedOut || 0) > 0 ? 'FAILED SIGNALS' : 'CLEAN') : 'NO RUN';
        healthClass = health === 'FAILED SIGNALS' ? 'alert' : latest ? 'ok' : 'quiet';
        evidence = latest && latest.durationMs ? Math.round(latest.durationMs / 1000) + 's · RECORDED' : 'RUN METADATA';
      } else if (id === 'coverage') {
        primary = String(catalog.automatedTotal || 0) + '/' + String(catalog.nonRetiredTotal || 0);
        health = Number(catalog.nonAutomated || catalog.nonAutomatedTotal || 0) > 0 ? 'GAP PRESENT' : 'COMPLETE';
        healthClass = health === 'GAP PRESENT' ? 'warn' : 'ok';
        evidence = String(catalog.nonAutomated || catalog.nonAutomatedTotal || 0) + ' NOT AUTOMATED';
      } else if (id === 'history') {
        primary = String(history.executions || 0);
        health = history.executions ? 'MEMORY ONLINE' : 'NO HISTORY';
        healthClass = history.executions ? 'ok' : 'quiet';
        evidence = String(history.totalEntries || 0) + ' RECORDED ENTRIES';
      } else if (id === 'trend') {
        primary = summary ? String(summary.latestPassRate) + '%' : 'n/a';
        health = summary ? 'TREND AVAILABLE' : 'WAITING FOR RUNS';
        healthClass = summary ? 'ok' : 'quiet';
        evidence = summary ? String(summary.runs || 0) + ' RUNS · AVG ' + String(summary.averagePassRate) + '%' : 'COMPARE OVER TIME';
      } else if (id === 'intelligence') {
        var breachCount = policy && Array.isArray(policy.thresholdBreaches) ? policy.thresholdBreaches.length : 0;
        primary = String(breachCount);
        health = breachCount || (policy && policy.rollbackReviewRequired === true) ? 'REVIEW' : 'POLICY HEALTHY';
        healthClass = health === 'REVIEW' ? 'alert' : policy ? 'ok' : 'quiet';
        evidence = 'DETERMINISTIC SIGNALS';
      } else if (id === 'observatory') {
        primary = '6';
        health = 'LIVE';
        healthClass = 'ok';
        evidence = 'READ-ONLY PROJECTIONS';
      } else if (id === 'browsers') {
        primary = '1 LOCAL';
        health = 'CHROMIUM READY';
        healthClass = 'ok';
        evidence = 'FIREFOX + WEBKIT · CI';
      } else if (id === 'environment') {
        primary = latest ? String(latest.environment || 'LOCAL') : 'LOCAL';
        health = current && current.available ? 'TARGET RESOLVED' : 'TARGET BOUNDARY';
        healthClass = 'ok';
        evidence = latest && latest.baseUrlHost ? latest.baseUrlHost : '127.0.0.1:4173';
      } else if (id === 'config') {
        primary = current && current.available ? String(current.environment || 'LOCAL') : 'LOCAL';
        health = 'SAFE CONFIG';
        healthClass = 'ok';
        evidence = current && current.baseUrlHost ? current.baseUrlHost : 'PLACEHOLDER TARGET';
      } else if (id === 'failures') {
        primary = String(clusters);
        health = clusters ? 'ATTENTION' : 'CLEAR';
        healthClass = clusters ? 'alert' : 'ok';
        evidence = clusters ? 'ACTIVE CLUSTER(S)' : 'NO ACTIVE CLUSTERS';
      } else if (id === 'first-run') {
        primary = 'LOCAL';
        health = state && state.readiness && state.readiness.ready ? 'READY' : 'SAFE ENTRY';
        healthClass = 'ok';
        evidence = 'CHROMIUM · PLACEHOLDER';
      }

      renderSignalTrace(id);
      if (observatoryTelemetryPrimary) observatoryTelemetryPrimary.textContent = primary;
      if (observatoryTelemetryHealth) {
        observatoryTelemetryHealth.textContent = health;
        observatoryTelemetryHealth.dataset.health = healthClass;
      }
      if (observatoryTelemetryEvidence) observatoryTelemetryEvidence.textContent = evidence;
    }

    var observatoryFlightTimer = null;

    function selectNode(node) {
      if (!node || !nodeInfo[node.dataset.node]) return;
      loadObservatoryLiveData();
      var previousNodeId = selectedNodeId;
      var id = node.dataset.node;
      var info = nodeInfo[id];
      selectedNodeId = id;
      document.querySelectorAll('.observatory-node.is-selected').forEach(function (el) {
        el.classList.remove('is-selected');
      });
      node.classList.add('is-selected');
      if (observatoryMap) {
        observatoryMap.classList.toggle('is-traveling', observatoryCameraMode === 'dive' && !!selectedNodeId);
      }
      if (observatoryTitle) observatoryTitle.textContent = info[0];
      if (observatoryCopy) observatoryCopy.textContent = info[1];
      if (observatoryMetric) observatoryMetric.textContent = nodeMetric(id);
      if (observatoryVectorValue) {
        var orbitIndex = observatoryOrder.indexOf(id);
        var depthBand = node && node.style.getPropertyValue('--depth-band');
        observatoryVectorValue.textContent = String(Math.max(1, orbitIndex + 1)).padStart(2, '0') + '  ·  ' + (depthBand || 'DEEP FIELD');
      }
      updateTelemetry(id);
      if (observatoryCard) observatoryCard.hidden = false;
      if (observatoryMap) observatoryMap.classList.add('has-selection');
      root.style.setProperty('--observatory-focus-x', node.offsetLeft + 'px');
      root.style.setProperty('--observatory-focus-y', node.offsetTop + 'px');
      if (observatoryMap) {
        var nx = node.offsetLeft / Math.max(1, observatoryMap.clientWidth);
        var ny = node.offsetTop / Math.max(1, observatoryMap.clientHeight);
        var panXStrength = observatoryCameraMode === 'dive' ? 420 : 0;
        var panYStrength = observatoryCameraMode === 'dive' ? 300 : 0;
        observatoryMap.style.setProperty('--observatory-pan-x', ((0.5 - nx) * panXStrength) + 'px');
        observatoryMap.style.setProperty('--observatory-pan-y', ((0.5 - ny) * panYStrength) + 'px');
        observatoryMap.classList.toggle('is-zoomed', observatoryCameraMode === 'dive' || previousNodeId === id);

        if (observatoryFlightTimer) window.clearTimeout(observatoryFlightTimer);
        observatoryMap.classList.remove('is-flying');
        if (previousNodeId !== id) {
          void observatoryMap.offsetWidth;
          observatoryMap.classList.add('is-flying');
          observatoryFlightTimer = window.setTimeout(function () {
            observatoryMap.classList.remove('is-flying');
          }, 2500);
        }
      }
      if (observatoryPrev) {
        observatoryPrev.disabled = false;
        observatoryPrev.setAttribute('aria-label', 'Previous component: ' + info[0]);
      }
      if (observatoryNext) {
        observatoryNext.disabled = false;
        observatoryNext.setAttribute('aria-label', 'Next component: ' + info[0]);
      }
      if (observatoryLaunch) {
        observatoryLaunch.disabled = !observatoryTargets[id];
      }
      window.dispatchEvent(new CustomEvent('qa-observatory-selection', { detail: { id: id } }));
      updateFollowControl(id);
    }

    function nodeMetric(id) {
      var profiles = {
        status: 'THE CORE · SYSTEM STATE',
        run: 'ORBIT · RECENT EXECUTION MEMORY',
        coverage: 'FIELD · TEST SURFACE',
        history: 'ARCHIVE · TEMPORAL MEMORY',
        trend: 'VECTOR · DIRECTION OF CHANGE',
        intelligence: 'MIND · PATTERN SIGNALS',
        observatory: 'EYE · GLOBAL VIEW',
        browsers: 'PORTALS · EXECUTION WORLDS',
        environment: 'TERRAIN · RUNTIME SPACE',
        config: 'NAVIGATION · NEXT COURSE',
        failures: 'ANOMALY · DISTURBANCE FIELD',
        'first-run': 'GATEWAY · SAFE ENTRY'
      };
      return profiles[id] || 'UNMAPPED SIGNAL';
    }

    function followTargetFor(id) {
      if (id === 'status') return 'run';
      if (id === 'run') {
        var latest = state && state.latest;
        if (latest && (latest.failedTests && latest.failedTests.length || latest.timedOutTests > 0)) return 'failures';
        if (latest && latest.coverageGap) return 'coverage';
        return 'trend';
      }
      if (id === 'coverage') return 'intelligence';
      if (id === 'history') return 'trend';
      if (id === 'trend') return 'intelligence';
      if (id === 'intelligence') {
        return observatoryLive.failures && observatoryLive.failures.length ? 'failures' : 'trend';
      }
      if (id === 'observatory') return 'status';
      if (id === 'browsers') return 'environment';
      if (id === 'environment') return 'config';
      if (id === 'config') return 'run';
      if (id === 'failures') return 'intelligence';
      if (id === 'first-run') return 'run';
      return 'status';
    }

    function updateFollowControl(id) {
      var nextId = followTargetFor(id);
      var nextInfo = nodeInfo[nextId];
      if (observatoryFollow) {
        observatoryFollow.disabled = !nextId || !nextInfo;
        observatoryFollow.textContent = nextInfo ? 'Follow → ' + nextInfo[0] : 'Follow Signal';
        observatoryFollow.setAttribute(
          'aria-label',
          nextInfo ? 'Follow signal to ' + nextInfo[0] : 'Follow signal'
        );
      }
      if (observatoryMetric) observatoryMetric.textContent = nodeMetric(id);
      var nextLabel = nextInfo ? nextInfo[0] : 'END';
      if (observatoryCardPath) {
        observatoryCardPath.textContent = 'SIGNAL PATH  ·  LAB  →  ' + nodeInfo[id][0].toUpperCase() + '  →  ' + nextLabel.toUpperCase();
      }
    }

    function selectByOffset(offset) {
      if (!selectedNodeId) {
        selectNode(observatoryMap && observatoryMap.querySelector('.observatory-node'));
        return;
      }
      var current = observatoryOrder.indexOf(selectedNodeId);
      if (current < 0) current = 0;
      var nextIndex = (current + offset + observatoryOrder.length) % observatoryOrder.length;
      var nextId = observatoryOrder[nextIndex];
      var nextNode = observatoryMap && observatoryMap.querySelector('.observatory-node[data-node="' + nextId + '"]');
      if (nextNode) {
        selectNode(nextNode);
        nextNode.focus({ preventScroll: true });
      }
    }

    if (observatoryCardClose) {
      observatoryCardClose.addEventListener('click', function () {
        if (observatoryCard) observatoryCard.hidden = true;
        if (observatoryMap) {
          observatoryMap.classList.remove('has-selection', 'is-zoomed', 'is-traveling');
          observatoryMap.style.removeProperty('--observatory-pan-x');
          observatoryMap.style.removeProperty('--observatory-pan-y');
        }
        document.querySelectorAll('.observatory-node.is-selected').forEach(function (el) {
          el.classList.remove('is-selected');
        });
        selectedNodeId = null;
        window.dispatchEvent(new CustomEvent('qa-observatory-selection', { detail: { id: null } }));
        if (observatoryPrev) observatoryPrev.disabled = true;
        if (observatoryFollow) observatoryFollow.disabled = true;
        if (observatoryLaunch) observatoryLaunch.disabled = true;
        if (observatoryNext) observatoryNext.disabled = true;
        if (observatoryCardPath) observatoryCardPath.textContent = '';
        if (observatorySparklinePath) observatorySparklinePath.setAttribute('d', '');
        if (observatoryTraceRange) observatoryTraceRange.textContent = 'RECENT RUNS';
      });
    }

    if (observatoryPrev) {
      observatoryPrev.disabled = true;
      observatoryPrev.addEventListener('click', function () { selectByOffset(-1); });
    }
    if (observatoryNext) {
      observatoryNext.disabled = true;
      observatoryNext.addEventListener('click', function () { selectByOffset(1); });
    }
    if (observatoryFollow) {
      observatoryFollow.disabled = true;
      observatoryFollow.addEventListener('click', function () {
        if (!selectedNodeId) return;
        var nextId = followTargetFor(selectedNodeId);
        var nextNode = observatoryMap && observatoryMap.querySelector('.observatory-node[data-node="' + nextId + '"]');
        if (nextNode) {
          selectNode(nextNode);
          nextNode.focus({ preventScroll: true });
        }
      });
    }
    if (observatoryLaunch) {
      observatoryLaunch.disabled = true;
      observatoryLaunch.addEventListener('click', function () {
        if (selectedNodeId) {
          // Direct launch is an explicit second entry point after Explore has already opened the
          // immersive Lab. Re-arm the launch transition so the selected destination is actually
          // routed and the launch surface exits instead of being blocked by the one-shot guard.
          opened = false;
          enterDashboard(observatoryTargets[selectedNodeId]);
        }
      });
    }

    if (observatoryMap) {
      observatoryMap.querySelectorAll('.observatory-node').forEach(function (node) {
        node.addEventListener('click', function () {
          // Selection stays a selection. Dive is an explicit camera mode, not a hidden
          // second-click side effect, so repeated activation remains predictable.
          selectNode(node);
        });
        node.addEventListener('dblclick', function () {
          selectNode(node);
        });
        node.addEventListener('keydown', function (event) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selectNode(node);
          }
        });
      });

      var dragging = false;
      var dragX = 0;
      var dragY = 0;
      var panX = 0;
      var panY = 0;
      var orbitX = 0;
      var orbitY = 0;
      observatoryMap.addEventListener('pointerdown', function (event) {
        if (!immersive || event.target.closest('.observatory-node')) return;
        dragging = true;
        dragX = event.clientX;
        dragY = event.clientY;
        panX = parseFloat(getComputedStyle(observatoryMap).getPropertyValue('--observatory-pan-x')) || 0;
        panY = parseFloat(getComputedStyle(observatoryMap).getPropertyValue('--observatory-pan-y')) || 0;
        observatoryMap.setPointerCapture(event.pointerId);
        observatoryMap.classList.add('is-dragging');
        event.preventDefault();
      });
      observatoryMap.addEventListener('pointermove', function (event) {
        if (!dragging) return;
        var dx = event.clientX - dragX;
        var dy = event.clientY - dragY;
        panX = Math.max(-180, Math.min(180, panX + dx * 0.52));
        panY = Math.max(-120, Math.min(120, panY + dy * 0.52));
        dragX = event.clientX;
        dragY = event.clientY;
        orbitX = Math.max(-16, Math.min(16, orbitX + dx * 0.075));
        orbitY = Math.max(-12, Math.min(12, orbitY + dy * 0.055));
        observatoryMap.style.setProperty('--observatory-pan-x', panX.toFixed(2) + 'px');
        observatoryMap.style.setProperty('--observatory-pan-y', panY.toFixed(2) + 'px');
        observatoryMap.style.setProperty('--observatory-orbit-x', orbitX.toFixed(2) + 'deg');
        observatoryMap.style.setProperty('--observatory-orbit-y', (-orbitY).toFixed(2) + 'deg');
      });
      observatoryMap.addEventListener('pointerup', function (event) {
        dragging = false;
        observatoryMap.releasePointerCapture(event.pointerId);
        observatoryMap.classList.remove('is-dragging');
      });
      observatoryMap.addEventListener('pointercancel', function () {
        dragging = false;
        observatoryMap.classList.remove('is-dragging');
      });
      window.addEventListener('wheel', function (event) {
        if (!immersive) return;
        event.preventDefault();
        if (observatoryCameraMode === 'dive') {
          var depth = parseFloat(observatoryMap.style.getPropertyValue('--observatory-dive-depth')) || 520;
          depth += event.deltaY < 0 ? 55 : -55;
          depth = Math.max(260, Math.min(1000, depth));
          observatoryMap.style.setProperty('--observatory-dive-depth', depth.toFixed(0) + 'px');
          return;
        }
        var current = parseFloat(observatoryMap.dataset.zoom || '1');
        current += event.deltaY < 0 ? 0.08 : -0.08;
        current = Math.max(0.82, Math.min(1.8, current));
        observatoryMap.dataset.zoom = current.toFixed(2);
        observatoryMap.style.setProperty('--observatory-wheel-zoom', current.toFixed(2));
      }, { passive: false });
    }

    function pointerMove(event) {
      if (opened) return;
      var width = window.innerWidth || 1;
      var height = window.innerHeight || 1;
      var x = (event.clientX / width - 0.5) * 2;
      var y = (event.clientY / height - 0.5) * 2;
      root.style.setProperty('--launch-x', x.toFixed(3));
      root.style.setProperty('--launch-y', y.toFixed(3));
    }

    function enterDashboard(targetId) {
      if (opened) return;
      var destinationId = targetId || null;
      if (destinationId) {
        var destination = document.getElementById(destinationId);
        if (destination) {
          history.replaceState(null, '', '#' + destinationId);
          showSection(destinationId);
          destination.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      }
      opened = true;
      screen.classList.remove(
        'launch-immersive',
        'launch-opening',
        'launch-phase-compress',
        'launch-phase-accelerate',
        'launch-phase-jump',
        'launch-phase-arrive',
        'launch-exit',
        'launch-hidden'
      );
      screen.classList.add('launch-warp', 'launch-cinematic');
      document.body.classList.remove('dashboard-landing');
      var main = document.getElementById('main');
      if (main) main.classList.remove('dashboard-arrived');
      screen.setAttribute('aria-hidden', 'true');
      if (immersiveUi) immersiveUi.setAttribute('aria-hidden', 'true');
      enter.disabled = true;
      explore.disabled = true;
      immersiveEnter.disabled = true;
      immersiveReturn.disabled = true;
      window.setTimeout(function () {
        document.body.classList.add('dashboard-landing');
        if (main) main.classList.remove('dashboard-arrived');
        window.dispatchEvent(new CustomEvent('qa-arrival-start'));
      }, 900);
      window.setTimeout(function () {
        document.body.classList.add('dashboard-arrived');
        if (main) main.classList.add('dashboard-arrived');
      }, 1250);
      window.setTimeout(function () {
        screen.classList.add('launch-exit');
      }, 1300);
      window.setTimeout(function () {
        screen.classList.add('launch-hidden');
        screen.dispatchEvent(new CustomEvent('launchclose'));
      }, 2200);
      window.setTimeout(function () {
        document.body.classList.remove('dashboard-landing', 'dashboard-arrived');
        if (main) {
          main.classList.remove('dashboard-arrived');
          main.focus({ preventScroll: true });
        }
        window.dispatchEvent(new CustomEvent('qa-arrival-reset'));
      }, 3900);
    }

    function startImmersive() {
      if (opened || immersive) return;
      immersive = true;
      setObservatoryCameraMode('god-eye');
      if (observatoryMap) observatoryMap.dataset.zoom = '1';
      screen.classList.add('launch-immersive');
      screen.setAttribute('aria-hidden', 'false');
      if (immersiveUi) immersiveUi.setAttribute('aria-hidden', 'false');
      immersiveReturn.disabled = false;
      immersiveEnter.disabled = false;
      immersiveEnter.focus();
    }

    function returnToLaunch() {
      if (opened) return;
      immersive = false;
      screen.classList.remove('launch-immersive');
      screen.setAttribute('aria-hidden', 'false');
      if (immersiveUi) immersiveUi.setAttribute('aria-hidden', 'true');
      if (observatoryMap) {
        observatoryMap.classList.remove('is-zoomed', 'has-selection');
        observatoryMap.dataset.zoom = '1';
        observatoryMap.style.removeProperty('--observatory-wheel-zoom');
        observatoryMap.style.removeProperty('--observatory-pan-x');
        observatoryMap.style.removeProperty('--observatory-pan-y');
        observatoryMap.style.removeProperty('--observatory-orbit-x');
        observatoryMap.style.removeProperty('--observatory-orbit-y');
      }
      if (observatoryCard) observatoryCard.hidden = true;
      document.querySelectorAll('.observatory-node.is-selected').forEach(function (el) {
        el.classList.remove('is-selected');
      });
      selectedNodeId = null;
      window.dispatchEvent(new CustomEvent('qa-observatory-selection', { detail: { id: null } }));
      if (observatoryPrev) observatoryPrev.disabled = true;
      if (observatoryLaunch) observatoryLaunch.disabled = true;
      if (observatoryNext) observatoryNext.disabled = true;
      explore.focus();
    }

    function returnFromDashboard() {
      opened = false;
      immersive = false;
      screen.classList.remove(
        'launch-immersive',
        'launch-opening',
        'launch-warp',
        'launch-cinematic',
        'launch-phase-compress',
        'launch-phase-accelerate',
        'launch-phase-jump',
        'launch-phase-arrive',
        'launch-exit',
        'launch-hidden'
      );
      screen.setAttribute('aria-hidden', 'false');
      if (immersiveUi) immersiveUi.setAttribute('aria-hidden', 'true');
      enter.disabled = false;
      explore.disabled = false;
      immersiveEnter.disabled = false;
      immersiveReturn.disabled = false;
      document.body.classList.remove('dashboard-landing', 'dashboard-arrived');
      var main = document.getElementById('main');
      if (main) main.classList.remove('dashboard-arrived');
      history.replaceState(null, '', '#h-overview');
      showSection('h-overview');
      window.scrollTo({ top: 0, behavior: 'auto' });
      if (window.restartLaunchSpace) window.restartLaunchSpace();
      enter.focus();
    }

    screen.addEventListener('pointermove', pointerMove);
    explore.addEventListener('click', startImmersive);
    enter.addEventListener('click', enterDashboard);
    immersiveEnter.addEventListener('click', enterDashboard);
    immersiveReturn.addEventListener('click', returnToLaunch);
    if (returnToLaunchButton) returnToLaunchButton.addEventListener('click', returnFromDashboard);

    screen.addEventListener('keydown', function (event) {
      if (immersive && observatoryCard && !observatoryCard.hidden) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          selectByOffset(-1);
          return;
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          selectByOffset(1);
          return;
        }
      }
      if (event.key === 'Escape') {
        if (immersive) returnToLaunch();
        else enterDashboard();
      }
    });

    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      screen.classList.add('launch-reduced-motion');
    }

    /* Do not visually pre-select either primary launch action. Both controls share the same resting state. */
  }

  /* ---------------------------------------------------------------- bootstrap --- */

  function renderAll() {
    bannerNode();
    topStatusNode();
    renderOverview();
    renderGuidance();
    renderFirstRun();
    renderRun();
    renderFailures();
    renderCoverage();
    renderHistory();
    renderTrend();
    renderQualityIntelligence();
    renderBrowsers();
    renderEnvironment();
    renderConfig();
    renderFooterNote();
    var refreshed = document.getElementById('refreshed-at');
    if (refreshed && state.generatedAt) {
      refreshed.textContent = t('footer.refreshed', { date: fmtDate(state.generatedAt) });
    }
  }

  function reportFatal(message) {
    var loading = document.getElementById('loading');
    if (loading) loading.remove();
    var banner = document.getElementById('banner');
    banner.className = 'banner banner-bad';
    banner.hidden = false;
    var copy = banner.querySelector('.banner-copy');
    copy.textContent = '';
    copy.appendChild(el('p', { class: 'banner-title', text: t('fatal.title') }));
    copy.appendChild(el('p', { class: 'banner-body', text: String(message) }));
    var status = document.getElementById('top-status');
    status.textContent = '';
    status.appendChild(el('span', { class: 'dot dot-bad', 'aria-hidden': 'true' }));
    status.appendChild(el('span', { text: t('fatal.offline') }));
    // Ensure the page is not blank when the main state fails — always clear placeholders before injecting
    var overview = document.getElementById('overview');
    if (overview) {
      overview.textContent = '';
      overview.appendChild(el('div', { class: 'alert alert-bad', text: t('fatal.title') + ': ' + String(message) }));
    }
    var runSection = document.getElementById('run');
    if (runSection) {
      runSection.textContent = '';
      runSection.appendChild(el('div', { class: 'alert alert-warn', text: String(message) }));
    }
    // Clear other dashboard section placeholders as appropriate
    // Observatory owns its own asynchronous panel lifecycle and must not be cleared by the
    // aggregate-state fallback. Otherwise a slow /api/state response detaches its live hosts.
    var extraSections = ['coverage', 'history', 'trend', 'quality-intelligence', 'browsers', 'environment', 'config'];
    for (var i = 0; i < extraSections.length; i++) {
      var sec = document.getElementById(extraSections[i]);
      if (sec && sec.querySelector('p.muted')) sec.textContent = '';
    }
  }

function bootstrap() {
      initLaunchScreen();
      try {
        initLanguage();
      } catch (error) {
        console.error('initLanguage failed', error);
      }
      initNavigation();
      // Observatory is an independent read-only projection. Render its shell and begin its
      // endpoint reads immediately instead of making it wait for the heavier aggregate state API.
      // This keeps the operator-facing Observatory usable even when the main state projection is slow.
      renderObservatory();
     var controller = new AbortController();
     var timeoutId = setTimeout(function () {
       controller.abort();
     }, 8000);
     fetch('/api/state', { signal: controller.signal })
       .then(function (res) {
         clearTimeout(timeoutId);
         if (!res.ok) throw new Error('state API returned ' + res.status);
         return res.json();
       })
       .then(function (data) {
         clearTimeout(timeoutId);
         state = data;
         emitDashboardObservatoryState();
         var loading = document.getElementById('loading');
         if (loading) loading.remove();
         try {
           renderAll();
         } catch (error) {
           reportFatal(error.message || String(error));
         }
       })
       .catch(function (error) {
         clearTimeout(timeoutId);
         if (error && error.name === 'AbortError') {
           reportFatal('Dashboard state request timed out');
         } else {
           reportFatal(error.message || String(error));
         }
       });

     // Fetch readiness state separately
     fetch('/api/readiness', { signal: controller.signal })
       .then(function (res) {
         if (!res.ok) throw new Error('readiness API returned ' + res.status);
         return res.json();
       })
       .then(function (data) {
         if (state) state.readiness = data;
         renderFirstRun();
       })
       .catch(function () {
         // Readiness unavailable, render without it
         renderFirstRun();
       });
   }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
