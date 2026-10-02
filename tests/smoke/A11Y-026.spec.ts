/**
 * A11Y-026 — autocomplete tokens are syntactically valid.
 *
 * Presence is never required; only a present value outside the WHATWG token
 * grammar (misspelled or empty) is a finding, because only then is autofill
 * deterministically broken. The healthy placeholder must stay silent; the
 * defective furniture plants misspelled and empty tokens while valid and
 * sectioned-token controls must stay silent. The grammar itself is pinned
 * in memory without a page.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  isValidAutocompleteTokenList,
  type A11yAdvancedKind,
} from '../../helpers/a11y-advanced.ts';

const AUTOCOMPLETE_KINDS: readonly A11yAdvancedKind[] = ['autocomplete-token-invalid'];

test(
  'autocomplete tokens are syntactically valid in both directions',
  { tag: ['@A11Y-026', '@accessibility', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      AUTOCOMPLETE_KINDS.includes(finding.kind),
    );
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      AUTOCOMPLETE_KINDS.includes(finding.kind),
    );
    const contexts = defective.map((finding) => finding.context).sort();
    expect(contexts, `unexpected findings: ${JSON.stringify(defective)}`).toEqual(
      ['#ac-empty', '#ac-invalid'],
    );
    for (const silent of ['#ac-valid', '#ac-complex']) {
      expect(
        contexts.includes(silent),
        `${silent} must stay silent; findings: ${JSON.stringify(defective)}`,
      ).toBe(false);
    }
  },
);

test(
  'autocomplete grammar pins valid, invalid, and malformed sequences without a page',
  { tag: ['@A11Y-026', '@accessibility', '@read-only'] },
  async () => {
    // Valid standalone and field tokens.
    for (const valid of ['on', 'off', 'ON', 'email', 'Username', 'new-password', 'cc-number']) {
      expect(isValidAutocompleteTokenList(valid), `${valid} should be valid`).toBe(true);
    }
    // Section prefix with shipping/billing.
    expect(isValidAutocompleteTokenList('section-billing shipping street-address')).toBe(true);
    expect(isValidAutocompleteTokenList('section-x billing cc-number')).toBe(true);
    expect(isValidAutocompleteTokenList('shipping email')).toBe(true);
    // Credential-scoped webauthn placement.
    expect(isValidAutocompleteTokenList('new-password webauthn')).toBe(true);
    expect(isValidAutocompleteTokenList('username webauthn')).toBe(true);
    expect(isValidAutocompleteTokenList('current-password webauthn')).toBe(true);
    // Invalid tokens, empty value, and malformed sequences.
    for (const invalid of ['', '   ', 'emial', 'user-name', 'webauthn', 'email webauthn', 'section- email']) {
      expect(isValidAutocompleteTokenList(invalid), `${invalid === '' ? '<empty>' : invalid} should be invalid`).toBe(
        false,
      );
    }
    expect(isValidAutocompleteTokenList('billing shipping email')).toBe(false);
    expect(isValidAutocompleteTokenList('email email')).toBe(false);
    expect(isValidAutocompleteTokenList('section-a section-b email')).toBe(false);
  },
);
