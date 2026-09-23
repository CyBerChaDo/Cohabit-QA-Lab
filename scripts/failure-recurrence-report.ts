#!/usr/bin/env node
/**
 * failures:recurrence — cross-run failure recurrence report (read-only).
 *
 * Reads the immutable per-run cluster records in reporting/failures/records/
 * and prints a deterministic recurrence report to stdout classifying every
 * distinct cluster as NEW, RECURRING or RECOVERED against the latest recorded
 * run (see reporting/failure-recurrence.ts and ADR-0032).
 *
 * Read-only: validates the store first (clustering's own fail-closed rules),
 * writes nothing, touches no immutable record and no cluster index, and exits
 * 0 even on an empty/unseeded store. Corrupt or structurally invalid records
 * cause exit 1 with the reason on stderr. No external services, no LLM, no
 * new dependencies.
 *
 * Usage: npm run failures:recurrence
 * Exit: 0 on success (including an empty store), 1 on a corrupt store or error.
 */

import { join } from 'node:path';
import { FailuresStore } from '../reporting/failures.ts';
import {
  buildFailureRecurrence,
  RecurrenceStoreError,
  renderRecurrenceReportText,
} from '../reporting/failure-recurrence.ts';

const FAILURES_DIR = join(process.cwd(), 'reporting', 'failures');

function die(msg: string): never {
  process.stderr.write(`failures:recurrence failed — ${msg}\n`);
  process.exit(1);
}

const store = new FailuresStore(FAILURES_DIR);

const failures = store.validateStore();
if (failures.length > 0) {
  die(`corrupt failures store:\n${failures.join('\n')}`);
}

let report;
try {
  report = buildFailureRecurrence(store.loadAllRecords());
} catch (error) {
  if (error instanceof RecurrenceStoreError) {
    die(error.message);
  }
  throw error;
}

process.stdout.write(renderRecurrenceReportText(report) + '\n');
process.exit(0);