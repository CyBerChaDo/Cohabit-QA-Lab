/**
 * Browser × viewport-profile test matrix.
 *
 * Tests contain no viewport logic. A logical test is written once and the matrix decides
 * which viewports and browsers it runs under, so adding a device is a configuration change
 * rather than a test change.
 *
 * Two independent axes are deliberately modelled separately:
 *
 *   - EXECUTION HOST — where a project is permitted to run (this tablet, or a remote/CI
 *     execution environment). This is a portability question.
 *   - ENABLEMENT — whether a project runs at all yet. This is a phasing question.
 *
 * Collapsing them into one flag is how a project ends up either running a browser the local
 * machine cannot start, or silently never running a browser that CI could have covered.
 *
 * Viewport profiles are declared as explicit viewports (not device emulation presets) so we
 * never overstate what was tested: a profile proves layout behaviour at a size, not that a
 * specific physical device works.
 */

export type BrowserName = 'chromium' | 'firefox' | 'webkit';

/** Where a run is taking place. `ci` covers any headless remote runner. */
export type ExecutionHost = 'local' | 'ci';

export type ViewportProfileName =
  | 'phone-portrait'
  | 'phone-landscape'
  | 'tablet-portrait'
  | 'tablet-landscape'
  | 'laptop'
  | 'desktop'
  | 'large-desktop';

export interface ViewportProfile {
  name: ViewportProfileName;
  width: number;
  height: number;
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
  /** Why this size is in the matrix. */
  rationale: string;
}

export const VIEWPORT_PROFILES: Readonly<Record<ViewportProfileName, ViewportProfile>> = {
  'phone-portrait': {
    name: 'phone-portrait',
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    rationale: 'Common small-screen portrait; primary mobile layout.',
  },
  'phone-landscape': {
    name: 'phone-landscape',
    width: 844,
    height: 390,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    rationale: 'Shortest usable viewport height; catches vertical clipping.',
  },
  'tablet-portrait': {
    name: 'tablet-portrait',
    width: 820,
    height: 1180,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    rationale: 'Tablet portrait; layout between phone and desktop breakpoints.',
  },
  'tablet-landscape': {
    name: 'tablet-landscape',
    width: 1180,
    height: 820,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    rationale: 'Tablet landscape; the size the development tablet itself is often used at.',
  },
  laptop: {
    name: 'laptop',
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    rationale: 'Most common small desktop viewport.',
  },
  desktop: {
    name: 'desktop',
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    rationale: 'Standard desktop reference size.',
  },
  'large-desktop': {
    name: 'large-desktop',
    width: 2560,
    height: 1440,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    rationale: 'Large desktop; catches over-stretched or unbounded layouts.',
  },
};

export interface ProjectDefinition {
  /** Stable project name; appears in reports and in --project flags. */
  name: string;
  browser: BrowserName;
  profile: ViewportProfile;
  /** Hosts where this project is PERMITTED to run. A portability question, decided by ADR-0001. */
  executionHosts: readonly ExecutionHost[];
  /**
   * Hosts where this project is ENABLED, i.e. where it actually runs. A subset of `executionHosts`,
   * and a phasing question. Modelled per host rather than as one boolean because the CI runner can
   * start browsers this development machine cannot, which is the whole point of ADR-0001.
   */
  enabledOn: readonly ExecutionHost[];
}

export const BROWSER_NAMES: readonly BrowserName[] = ['chromium', 'firefox', 'webkit'];
export const VIEWPORT_PROFILE_NAMES = Object.keys(VIEWPORT_PROFILES) as ViewportProfileName[];

export function projectName(browser: BrowserName, profile: ViewportProfileName): string {
  return `${browser}-${profile}`;
}

/**
 * Recorded decision — see documentation/decisions.md (ADR-0001).
 *
 * Local execution is limited to chromium. Firefox and WebKit are assigned to the remote/CI
 * execution environment, NOT dropped: cross-browser coverage matters for a mobile-heavy product,
 * but it belongs on a runner where it is native rather than on this tablet, where the dependency
 * sets are 84 and 267 system packages respectively.
 */
export interface BrowserExecutionDecision {
  decidedOn: string;
  /** Browsers permitted to run on this development machine. */
  localBrowsers: readonly BrowserName[];
  /** Every classified browser, including those deferred to the remote host. */
  remoteBrowsers: readonly BrowserName[];
  /**
   * Measured with `playwright install-deps --dry-run` (see documentation/environment-findings.md).
   * Typed as a partial record so a browser excluded from local execution must state its cost.
   */
  deferredLocalPackageCounts: Partial<Record<BrowserName, number>>;
}

export const BROWSER_EXECUTION_DECISION: BrowserExecutionDecision = {
  decidedOn: '2026-09-13',
  localBrowsers: ['chromium'],
  remoteBrowsers: ['chromium', 'firefox', 'webkit'],
  deferredLocalPackageCounts: { firefox: 84, webkit: 267 },
};

function executionHostsFor(browser: BrowserName): readonly ExecutionHost[] {
  return BROWSER_EXECUTION_DECISION.localBrowsers.includes(browser) ? ['local', 'ci'] : ['ci'];
}

/**
 * Enablement, per host.
 *
 * Why it differs by host:
 *
 *  - **local** — the full chromium viewport matrix (Phase 3, decision 6): all seven viewport
 *    profiles under chromium. The desktop profile was established in Phase 0; the other profiles
 *    are viewport-only and need no new browser, whose availability ADR-0001 reserved for CI.
 *    Firefox and WebKit still need 84 and 267 additional system packages on this machine, so those
 *    browsers stay assigned to the CI host.
 *  - **ci** — chromium, Firefox and WebKit at the desktop profile. A Linux x64 runner supports them
 *    natively with `playwright install --with-deps`, and CI records its own launch verdicts before
 *    the suite runs, satisfying the ADR's condition that a browser is enabled only where a verdict
 *    exists.
 *
 * Viewport projects are scoped to responsive-only specs (see playwright.config.ts), so enabling the
 * matrix multiplies the full suite by nothing: `qa:all` stays bounded while layout behaviour is
 * pinned across every profile. CI stays at the desktop reference; extending the viewport matrix to
 * the CI host is a separate, later decision.
 */
const ENABLED_PROJECT_NAMES_BY_HOST: Readonly<Record<ExecutionHost, readonly string[]>> = {
  local: VIEWPORT_PROFILE_NAMES.map((profile) => projectName('chromium', profile)),
  ci: [projectName('chromium', 'desktop'), projectName('firefox', 'desktop'), projectName('webkit', 'desktop')],
};

function enabledOnHosts(name: string): readonly ExecutionHost[] {
  return (['local', 'ci'] as const).filter((host) => ENABLED_PROJECT_NAMES_BY_HOST[host].includes(name));
}

/**
 * Why a project does not run on a given host. Returned per host so the answer is never stale: the same
 * project is disabled locally and enabled in CI, and a single stored string could not express that.
 */
export function disabledReasonFor(project: ProjectDefinition, host: ExecutionHost): string | null {
  if (project.enabledOn.includes(host)) return null;

  if (!project.executionHosts.includes(host)) {
    const permitted = project.executionHosts.join('/');
    const packages = BROWSER_EXECUTION_DECISION.deferredLocalPackageCounts[project.browser];
    return (
      `assigned to the ${permitted} execution environment by ADR-0001 (documentation/decisions.md)` +
      `${packages === undefined ? '' : `; ${packages} extra system packages would be needed here`}`
    );
  }
  return 'the viewport matrix is enabled for local chromium only (Phase 3, decision 6); on this host only the desktop reference is enabled';
}

export function buildProjectMatrix(): ProjectDefinition[] {
  const projects: ProjectDefinition[] = [];
  for (const browser of BROWSER_NAMES) {
    for (const profile of VIEWPORT_PROFILE_NAMES) {
      const name = projectName(browser, profile);
      projects.push({
        name,
        browser,
        profile: VIEWPORT_PROFILES[profile],
        executionHosts: executionHostsFor(browser),
        enabledOn: enabledOnHosts(name),
      });
    }
  }
  return projects;
}

/** Projects that may run on this host, regardless of whether they are enabled yet. */
export function projectsForHost(host: ExecutionHost): ProjectDefinition[] {
  return buildProjectMatrix().filter((project) => project.executionHosts.includes(host));
}

/** Projects that will actually run on this host. */
export function enabledProjects(host: ExecutionHost): ProjectDefinition[] {
  return buildProjectMatrix().filter((project) => project.enabledOn.includes(host));
}

/**
 * Disabled projects on a host, grouped by reason. Used by preflight so that what will NOT run, and
 * why, is reported rather than discovered by absence.
 */
export function summariseDisabledProjects(host: ExecutionHost): { reason: string; projects: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const project of buildProjectMatrix()) {
    const reason = disabledReasonFor(project, host);
    if (reason === null) continue;
    const projects = groups.get(reason) ?? [];
    projects.push(project.name);
    groups.set(reason, projects);
  }
  return [...groups.entries()].map(([reason, projects]) => ({ reason, projects }));
}

export function executionHostFor(isCi: boolean): ExecutionHost {
  return isCi ? 'ci' : 'local';
}

/**
 * Structural invariants for the matrix. Called from the run planner, so every preflight and every
 * run checks them.
 *
 * These are deliberately checks that CAN fail. An earlier version compared execution hosts against
 * the same constant that derives them, which made it tautological — it could never fire. Each check
 * below fails on a plausible editing mistake instead:
 *
 *   - a browser added to BROWSER_NAMES but never classified in the decision (silently uncovered);
 *   - a project assigned to no host at all (silently never runs anywhere);
 *   - a non-local browser with no recorded deferral cost (the decision's evidence goes missing);
 *   - a project enabled on a host the decision never permitted it on.
 *
 * Whether a browser *actually launches* locally is a measured question, not a structural one, and is
 * enforced separately against the probe report in helpers/browser-verdicts.ts.
 */
export function assertProjectMatrixCoherent(): void {
  const remote = BROWSER_EXECUTION_DECISION.remoteBrowsers;
  const unclassified = BROWSER_NAMES.filter((browser) => !remote.includes(browser));
  if (unclassified.length > 0) {
    throw new Error(
      `browser(s) ${unclassified.join(', ')} are in the matrix but not classified by ADR-0001; ` +
        'every browser must be explicitly assigned to a host so it cannot be covered by accident',
    );
  }

  const hostless = buildProjectMatrix().filter((project) => project.executionHosts.length === 0);
  if (hostless.length > 0) {
    throw new Error(`project(s) ${hostless.map((project) => project.name).join(', ')} are assigned to no execution host`);
  }

  // Enablement must be a subset of permission. A project enabled for a host that ADR-0001 never
  // assigned it to would run a browser somewhere the decision did not allow — caught here at
  // configuration time rather than as a confusing failure during a run.
  const misassigned = buildProjectMatrix().filter((project) =>
    project.enabledOn.some((host) => !project.executionHosts.includes(host)),
  );
  if (misassigned.length > 0) {
    throw new Error(
      `project(s) ${misassigned.map((project) => project.name).join(', ')} are enabled on a host that ADR-0001 does not ` +
        'permit them on; enabledOn must be a subset of executionHosts',
    );
  }

  const localBrowsers = BROWSER_EXECUTION_DECISION.localBrowsers;
  const unexplained = BROWSER_NAMES.filter(
    (browser) => !localBrowsers.includes(browser) && BROWSER_EXECUTION_DECISION.deferredLocalPackageCounts[browser] === undefined,
  );
  if (unexplained.length > 0) {
    throw new Error(
      `browser(s) ${unexplained.join(', ')} are excluded from local execution without a recorded package cost; ` +
        'ADR-0001 must state what deferring them saves',
    );
  }
}
