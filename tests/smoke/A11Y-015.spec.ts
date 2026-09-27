/**
 * A11Y-015 — the modal-dialog focus contract is honoured from open to dismissal.
 *
 * A dialog that a pointer user can operate must be operable by keyboard. That means five things
 * measured against real key presses, never against markup: opening the dialog moves focus into it;
 * Tab cannot walk out into the page behind; the traversal cycles within the dialog rather than
 * dead-ending on its last control; Escape dismisses it; and focus returns to the control that
 * opened it. Each is a sub-rule, and a dialog can break some without breaking others — which is
 * why the violated-rule decision is pinned as a pure function over measured contracts.
 *
 * This is deliberately the behavioural half of the dialog story (A11Y-014 owns the semantics), so
 * a dialog with flawless semantics but a broken focus contract is reported here and only here, and
 * a dialog with broken semantics but a correct focus contract is the reverse.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  checkDialogFocusContract,
  inspectDialogSemantics,
  violatedDialogFocusRules,
  DIALOG_FOCUS_CONTRACT_RULES,
  type DialogFocusContract,
} from '../../helpers/a11y-advanced.ts';

const contract = (overrides: Partial<DialogFocusContract>): DialogFocusContract => ({
  dialog: '#pinned',
  opened: true,
  enteredDialog: true,
  containedFocus: true,
  cycledWithinDialog: true,
  escapeDismissed: true,
  focusReturnedToOpener: true,
  stops: [],
  ...overrides,
});

test(
  'the modal-dialog focus contract is honoured from open to dismissal',
  { tag: ['@A11Y-015', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    // The rule core is pure: pinned in memory, with no page and no keyboard.
    expect(violatedDialogFocusRules(contract({}))).toEqual([]);
    expect(DIALOG_FOCUS_CONTRACT_RULES).toHaveLength(5);
    expect(violatedDialogFocusRules(contract({ enteredDialog: false }))).toEqual(['focus-enters-dialog']);
    expect(violatedDialogFocusRules(contract({ containedFocus: false }))).toEqual([
      'focus-contained-within-dialog',
    ]);
    expect(violatedDialogFocusRules(contract({ cycledWithinDialog: false }))).toEqual([
      'focus-cycles-within-dialog',
    ]);
    expect(violatedDialogFocusRules(contract({ escapeDismissed: false }))).toEqual([
      'escape-dismisses-dialog',
    ]);
    expect(violatedDialogFocusRules(contract({ focusReturnedToOpener: false }))).toEqual([
      'focus-returns-to-opener',
    ]);
    // A dialog that never opened cannot be credited with any part of the contract.
    expect(
      violatedDialogFocusRules(
        contract({
          opened: false,
          enteredDialog: false,
          containedFocus: false,
          cycledWithinDialog: false,
          escapeDismissed: false,
          focusReturnedToOpener: false,
        }),
      ),
    ).toEqual([...DIALOG_FOCUS_CONTRACT_RULES]);

    // The healthy placeholder exposes no dialog at all, so there is no focus contract for this
    // check to claim anything about: it cannot report a violation against a page with no dialog.
    await page.goto('/');
    expect(
      await inspectDialogSemantics(page),
      'healthy placeholder should expose no dialog for the focus contract to evaluate',
    ).toEqual([]);

    await page.goto('/a11y-dialog.html');

    // The correctly-behaving model dialog satisfies every sub-rule.
    const compliant = await checkDialogFocusContract(page, {
      opener: '#open-compliant',
      dialog: '#compliant-dialog',
    });
    expect(compliant.opened).toBe(true);
    expect(violatedDialogFocusRules(compliant), `stops: ${JSON.stringify(compliant.stops)}`).toEqual([]);

    // The A11Y-014 plant has broken semantics but a correct focus contract, so it is silent here.
    const incomplete = await checkDialogFocusContract(page, {
      opener: '#open-incomplete',
      dialog: '#incomplete-dialog',
    });
    expect(incomplete.opened).toBe(true);
    expect(
      violatedDialogFocusRules(incomplete),
      `stops: ${JSON.stringify(incomplete.stops)}`,
    ).toEqual([]);

    // The A11Y-015 plant has complete semantics but a broken focus contract, so it is reported.
    const leaky = await checkDialogFocusContract(page, {
      opener: '#open-leaky',
      dialog: '#leaky-dialog',
    });
    expect(leaky.opened).toBe(true);
    expect(violatedDialogFocusRules(leaky)).toEqual([...DIALOG_FOCUS_CONTRACT_RULES]);
    expect(
      leaky.stops.filter((stop) => !stop.insideDialog).map((stop) => stop.key),
      'the keyboard must be able to walk out into the page behind a leaky dialog',
    ).not.toEqual([]);
  },
);
