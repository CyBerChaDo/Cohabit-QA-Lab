/**
 * A11Y-014 — every modal dialog declares a complete set of semantics.
 *
 * A dialog a screen reader meets has to be described as something (a resolvable accessible name)
 * and as blocking (an explicit modality declaration). Without the first it is announced as an
 * unlabelled "dialog"; without the second, assistive technology keeps treating the page behind it
 * as reachable content. Both are pure attribute contracts, so the rule core is pinned in memory
 * and the DOM layer only gathers what each dialog declares.
 *
 * The check is deliberately the semantic half of the dialog story: the keyboard behaviour of the
 * same dialogs is A11Y-015's subject, so neither check can be satisfied by the other. The
 * a11y-dialog furniture plants one dialog of each kind — complete, semantics-incomplete, and
 * behaviourally broken but semantically complete.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  checkDialogSemantics,
  collectA11yAdvancedFindings,
  inspectDialogSemantics,
  missingDialogSemanticsRules,
  DIALOG_SEMANTICS_RULES,
  type DialogSemantics,
} from '../../helpers/a11y-advanced.ts';

const dialogOf = (dialogs: readonly DialogSemantics[], key: string): DialogSemantics | undefined =>
  dialogs.find((dialog) => dialog.key === key);

test(
  'every dialog declares an accessible name and a modality',
  { tag: ['@A11Y-014', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    // The rule core is pure: pinned in memory, with no page and no DOM at all.
    const complete: DialogSemantics = {
      key: '#pinned-complete',
      accessibleName: 'Delete the run record?',
      ariaModal: 'true',
    };
    expect(missingDialogSemanticsRules(complete)).toEqual([]);
    expect(missingDialogSemanticsRules({ key: '#pinned-unnamed', accessibleName: '', ariaModal: 'true' })).toEqual([
      'accessible-name',
    ]);
    expect(missingDialogSemanticsRules({ key: '#pinned-unmodelled', accessibleName: 'Export', ariaModal: null })).toEqual([
      'modality',
    ]);
    expect(missingDialogSemanticsRules({ key: '#pinned-bare', accessibleName: '', ariaModal: '   ' })).toEqual([
      ...DIALOG_SEMANTICS_RULES,
    ]);

    await page.goto('/');
    expect(
      await inspectDialogSemantics(page),
      'healthy placeholder should expose no dialog at all',
    ).toEqual([]);
    expect(
      await checkDialogSemantics(page),
      'healthy placeholder should have no incomplete dialog',
    ).toEqual([]);
    const healthy = await collectA11yAdvancedFindings(page);
    expect(
      healthy.filter((finding) => finding.kind === 'dialog-semantics-incomplete'),
      `placeholder must be clean, got: ${JSON.stringify(healthy)}`,
    ).toEqual([]);

    await page.goto('/a11y-dialog.html');
    const dialogs = await inspectDialogSemantics(page);
    expect(dialogs.map((dialog) => dialog.key), 'three model dialogs, none opened yet').toEqual([
      '#compliant-dialog',
      '#incomplete-dialog',
      '#leaky-dialog',
    ]);
    // Every dialog is inspected whether closed or open: a closed dialog still has to be correctly
    // described the moment it is revealed.
    const compliant = dialogOf(dialogs, '#compliant-dialog');
    const incompleteDialog = dialogOf(dialogs, '#incomplete-dialog');
    const leaky = dialogOf(dialogs, '#leaky-dialog');
    expect(compliant, `inspected dialogs: ${JSON.stringify(dialogs)}`).toBeDefined();
    expect(incompleteDialog).toBeDefined();
    expect(leaky).toBeDefined();
    if (compliant === undefined || incompleteDialog === undefined || leaky === undefined) return;
    expect(compliant.ariaModal).toBe('true');
    expect(missingDialogSemanticsRules(compliant)).toEqual([]);
    expect(missingDialogSemanticsRules(leaky)).toEqual([]);
    expect(missingDialogSemanticsRules(incompleteDialog)).toEqual(['accessible-name', 'modality']);

    const incomplete = await checkDialogSemantics(page);
    expect(incomplete, `incomplete dialogs: ${JSON.stringify(incomplete)}`).toEqual(['#incomplete-dialog']);

    const findings = await collectA11yAdvancedFindings(page);
    const semanticsFindings = findings.filter((finding) => finding.kind === 'dialog-semantics-incomplete');
    expect(semanticsFindings.map((finding) => finding.context)).toEqual(['#incomplete-dialog']);
  },
);
