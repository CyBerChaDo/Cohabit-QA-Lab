/**
 * Catalog entries for the NETW domain — network behaviour under conditioned and degraded links.
 *
 * NETW-001 pins the QA Lab's own network-conditioning harness: the named profiles that future
 * resilience suites will use to answer "what happens under a slow or offline link" are deterministic,
 * confined to the local placeholder origin, and observably applied. It is infrastructure today, by
 * the same reasoning as INFRA-017. The domain itself stays reserved for real degraded-link checks
 * against Cohabit once the product's network behaviour is supplied.
 */

import type { TestCaseDefinition } from '../types.ts';

export const networkCases: readonly TestCaseDefinition[] = [
  {
    id: 'NETW-001',
    title: 'Network conditioning shapes traffic deterministically and only against the local harness',
    feature: 'NETW',
    category: 'network',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The QA Lab placeholder server is running for the browser controls; the determinism and confinement checks are pure logic and start no browser.',
    ],
    dataRequirements: [
      'None. The routed requests are harness-owned URIs; no external host is contacted and no Cohabit traffic is shaped.',
    ],
    steps: [
      'Assert the network profile catalogue is non-empty and deterministically resolvable, with stable thumbprints, the declared profile numbers, and loud refusal of unknown names.',
      'Assert conditioning is refused for any origin other than the QA Lab placeholder origin, both at route-install time and per request, including structural equality for a confusable port.',
      'Apply the offline profile and assert the navigation fails deterministically, with the receipt recording the routed request.',
      'Apply the latency profile and assert the handler actually waited the profile delay, while the receipt records exactly what was applied.',
      'Apply the unconditioned control and assert no latency is introduced, proving the harness itself is inert.',
    ],
    expected:
      'Network conditioning is a proven, deterministic harness tool: a named profile always means the same numbers, an unknown name never silently drops the conditioning, and conditioning can never reach a real environment because the calibrated origin is checked when the route is installed and re-checked per request.',
    tags: ['network', 'read-only', 'fault-injection', 'phase3'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/NETW-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Latency is guarded the same way the whole project guards determinism: the assertion is a floor with generous headroom, never a ceiling, and the receipt — the record of what the handler actually did — is asserted exactly. Not productionSafe: it describes the QA Lab conditioning harness, not the product.',
  },
];