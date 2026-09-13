/**
 * Browser × viewport-profile test matrix.
 *
 * Tests contain no viewport logic. A logical test is written once and the matrix decides
 * which viewports and browsers it runs under, so adding a device is a configuration change
 * rather than a test change.
 *
 * Viewport profiles are declared as explicit viewports (not device emulation presets) so we
 * never overstate what was tested: a profile proves layout behaviour at a size, not that a
 * specific physical device works.
 */

export type BrowserName = 'chromium' | 'firefox' | 'webkit';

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
 * Phase 0/1 enablement.
 *
 * Chromium desktop is the only enabled project because it is the only combination whose
 * availability has been established on this machine. Everything else exists in the matrix
 * but stays off until a browser-launch verdict (or CI) supports it. Enabling a project
 * that cannot run would produce failures that describe the environment, not the product.
 */
const ENABLED_PROJECT_NAMES: readonly string[] = [projectName('chromium', 'desktop')];

function disabledReasonFor(browser: BrowserName, profile: ViewportProfileName): string | null {
  if (browser !== 'chromium') {
    return `browser verdict for "${browser}" not established on this machine; see documentation/environment-findings.md`;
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
        enabled,
        disabledReason: enabled ? null : disabledReasonFor(browser, profile),
      });
    }
  }
  return projects;
}

export function enabledProjects(): ProjectDefinition[] {
  return buildProjectMatrix().filter((project) => project.enabled);
}

export function disabledProjects(): ProjectDefinition[] {
  return buildProjectMatrix().filter((project) => !project.enabled);
}
