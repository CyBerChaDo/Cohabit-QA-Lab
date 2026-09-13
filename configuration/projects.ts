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
  /** Hosts where this project may run. Independent of whether it is enabled yet. */
  executionHosts: readonly ExecutionHost[];
  enabled: boolean;
  /** Always populated for disabled projects, so the reason is visible rather than guessed. */
  disabledReason: string | null;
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
 * Enablement.
 *
 * Chromium desktop is the only enabled project: it is the only combination whose availability has
 * been *established* on a machine we control (Phase 0 measured it — launch 1032 ms, 9/9 repeat runs
 * green). Firefox and WebKit are downloaded but their local dependency sets are deliberately
 * deferred, and enabling a browser before its launch verdict is recorded would produce failures
 * that describe the environment rather than the product.
 *
 * Viewport expansion is a Phase 3 concern and is orthogonal to browser choice.
 */
const ENABLED_PROJECT_NAMES: readonly string[] = [projectName('chromium', 'desktop')];

function disabledReasonFor(browser: BrowserName, profile: ViewportProfileName): string | null {
  if (browser !== 'chromium') {
    const packages = BROWSER_EXECUTION_DECISION.deferredLocalPackageCounts[browser];
    return (
      `assigned to the remote/CI execution environment by decision ADR-0001 ` +
      `(documentation/decisions.md)${packages === undefined ? '' : `; ${packages} extra system packages would be required locally`}` +
      '; enable only once that environment exists and a launch verdict has been recorded'
    );
  }
  if (profile !== 'desktop') {
    return 'viewport expansion is scheduled for Phase 3, once functional smoke coverage is stable';
  }
  return null;
}

export function buildProjectMatrix(): ProjectDefinition[] {
  const projects: ProjectDefinition[] = [];
  for (const browser of BROWSER_NAMES) {
    for (const profile of VIEWPORT_PROFILE_NAMES) {
      const name = projectName(browser, profile);
      const enabled = ENABLED_PROJECT_NAMES.includes(name);
      projects.push({
        name,
        browser,
        profile: VIEWPORT_PROFILES[profile],
        executionHosts: executionHostsFor(browser),
        enabled,
        disabledReason: enabled ? null : disabledReasonFor(browser, profile),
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
  return buildProjectMatrix().filter((project) => project.enabled && project.executionHosts.includes(host));
}

export function disabledProjects(host: ExecutionHost): ProjectDefinition[] {
  return buildProjectMatrix().filter((project) => !project.enabled || !project.executionHosts.includes(host));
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
 *   - a non-local browser with no recorded deferral cost (the decision's evidence goes missing).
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
