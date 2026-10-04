/**
 * Controlled vocabulary for test IDs.
 *
 * IDs look like AUTH-001 and are stable forever: they are the identity that reports, traces,
 * triage notes and regression history all reference, so they must not move when files are
 * renamed or reorganised. Domains come from the project brief's own examples (AUTH, PROFILE,
 * MATCH, LISTING, MSG, SEC) plus the taxonomy categories that need their own identity.
 *
 * Adding a domain is a deliberate, reviewed change. Domains are never invented for features
 * we assume Cohabit has.
 */

export interface DomainDefinition {
  code: string;
  title: string;
  intent: string;
}

export const DOMAINS: readonly DomainDefinition[] = [
  { code: 'INFRA', title: 'Harness and infrastructure', intent: 'Health of the QA Lab itself: configuration, isolation, evidence collection.' },
  { code: 'AUTH', title: 'Authentication', intent: 'Sign-in, sign-out, session lifecycle, credential handling.' },
  { code: 'PROFILE', title: 'Profiles', intent: 'User and roommate profile content, editing and visibility.' },
  { code: 'MATCH', title: 'Matching and compatibility', intent: 'Compatibility scenarios and match results as the user experiences them.' },
  { code: 'LISTING', title: 'Listings', intent: 'Listing creation, discovery and presentation.' },
  { code: 'MSG', title: 'Messaging', intent: 'Message send, delivery, ordering and read state.' },
  { code: 'PAY', title: 'Payments and subscriptions', intent: 'Payment and subscription boundaries, including refusal paths.' },
  { code: 'SEC', title: 'Security', intent: 'Authorization, role separation, user isolation, object-level access (ASVS-aligned).' },
  { code: 'A11Y', title: 'Accessibility', intent: 'WCAG 2.2-aligned checks, automated and review-supporting.' },
  { code: 'RESP', title: 'Responsive behaviour', intent: 'Layout and interaction behaviour across viewport profiles.' },
  { code: 'API', title: 'API contracts', intent: 'HTTP/API-level verification of behaviour and authorization.' },
  { code: 'DATA', title: 'Test data', intent: 'Deterministic synthetic data generation and isolation.' },
  { code: 'HEALTH', title: 'Read-only environment health', intent: 'Reachability and hygiene checks for any environment, including a production-ready read-only health suite.' },
  { code: 'NETW', title: 'Network resilience', intent: 'Network behaviour under conditioned and degraded links, including the QA Lab\u2019s own conditioning harness.' },
  { code: 'OPS', title: 'Operations', intent: 'Run, trend, evidence-export and recovery operations of the QA Lab itself.' },
  { code: 'VISUAL', title: 'Visual regression', intent: 'Pixel-level layout stability across pages and viewports.' },
  { code: 'METRICS', title: 'Metrics and alerting', intent: 'Run telemetry, the metrics store, and alerting hooks of the QA Lab itself.' },
  { code: 'PERF', title: 'Performance', intent: 'Synthetic performance measurement of the QA Lab\u2019s own engines: wall-clock timing, scaling and regression verdicts over the harness itself.' },
  { code: 'AF', title: 'Failure clustering', intent: 'Deterministic grouping of failed test executions into explainable clusters based on normalized failure evidence from the QA Lab.' },
  { code: 'AG', title: 'Flake analytics and quarantine', intent: 'Deterministic flake analytics and advisory quarantine evidence for QA Lab test stability.' },
  { code: 'AH', title: 'SLO and defect-density analytics', intent: 'Deterministic SLO and observed defect-density proxy analytics for QA Lab execution evidence.' },
  { code: 'AI', title: 'Trend threshold and rollback-review policy', intent: 'Deterministic comparison thresholds and advisory rollback-review signals for QA Lab execution history.' },
  { code: 'REC', title: 'QA recommendations', intent: 'Deterministic QA recommendations and failure investigation assistance synthesized from existing QA evidence.' },
  { code: 'RISK', title: 'Test risk and anomaly detection', intent: 'Deterministic per-test risk scoring and trend/metrics anomaly detection from existing QA evidence.' },
  { code: 'OBS', title: 'Observatory read service', intent: 'Read-only HTTP projection of already-recorded QA Lab evidence (runs, catalog, metrics, baselines, quarantine, failure clusters) over the existing engines, with no new datastore and no write surface.' },
];

export const DOMAIN_CODES: readonly string[] = DOMAINS.map((domain) => domain.code);

export function isKnownDomain(code: string): boolean {
  return DOMAIN_CODES.includes(code);
}

export function describeDomain(code: string): string {
  const found = DOMAINS.find((domain) => domain.code === code);
  return found === undefined ? `unknown domain "${code}"` : `${found.code} — ${found.title}`;
}

/** Canonical ID shape: 2–8 uppercase alphanumerics, a hyphen, then 3+ digits. */
export const TEST_ID_PATTERN = /^[A-Z][A-Z0-9]{1,7}-\d{3,}$/;

/**
 * Matches catalog IDs as they appear inside tags or prose, e.g. "@INFRA-001".
 * The single canonical scan used by the verifier and by the guard/reporter helpers below.
 */
export const TEST_ID_TAG_SCAN = /@([A-Z][A-Z0-9]{1,7}-\d{3,})/g;

/** Predicate form of TEST_ID_PATTERN: true when the whole string is a canonical ID. */
export function isTestId(value: string): boolean {
  return TEST_ID_PATTERN.test(value);
}

/** Extracts the ID from a tag if the tag is exactly one catalog ID (optionally "@"-prefixed). */
export function testIdFromTag(tag: string): string | null {
  const candidate = tag.startsWith('@') ? tag.slice(1) : tag;
  return isTestId(candidate) ? candidate : null;
}

/** All distinct catalog IDs declared across a set of tags, in declaration order. */
export function testIdsInTags(tags: readonly string[]): string[] {
  const ids = tags.map(testIdFromTag).filter((id): id is string => id !== null);
  return [...new Set(ids)];
}
