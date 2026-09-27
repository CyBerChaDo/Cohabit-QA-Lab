/**
 * Catalog/spec drift discovery — `npm run discover`.
 *
 * Read-only pre-authoring aid. Scans tests/ recursively for *.spec.ts files,
 * extracts @ID bindings, and reports three categories of drift:
 *   - specs that bind no catalog ID
 *   - specs that bind IDs not in the catalog
 *   - catalog entries whose specPath does not exist
 *
 * Unlike `npm run verify`, this never fails the build. Exit code is always 0.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { TEST_CATALOG } from '../test-cases/index.ts';
import { isAutomated } from '../test-cases/types.ts';
import { TEST_ID_TAG_SCAN } from '../test-cases/domains.ts';

const TESTS_DIR = 'tests';
const PLAYWRIGHT_TEST_SOURCE_RE = /\.(spec|test)\.(c|m)?[jt]sx?$/;

interface SpecScan {
  path: string;
  boundIds: string[];
}

function discoverTestSourceFiles(dir: string = TESTS_DIR): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && PLAYWRIGHT_TEST_SOURCE_RE.test(entry.name))
    .map((entry) => posix.join(entry.parentPath.split('\\').join('/'), entry.name));
}

function isApprovedSpecFile(path: string): boolean {
  return path.endsWith('.spec.ts');
}

function scanSpec(path: string): SpecScan {
  const content = readFileSync(path, 'utf8');
  const boundIds = [...content.matchAll(TEST_ID_TAG_SCAN)]
    .map((match) => match[1])
    .filter((id): id is string => id !== undefined);
  return {
    path,
    boundIds: [...new Set(boundIds)],
  };
}

function main(): void {
  const testSources = discoverTestSourceFiles();
  const approvedSpecs = testSources.filter(isApprovedSpecFile);
  const specs = approvedSpecs.map(scanSpec);
  const specByPath = new Map(specs.map((spec) => [spec.path, spec]));
  const catalogByPath = new Map<string, string[]>();

  for (const entry of TEST_CATALOG) {
    if (entry.specPath !== null) {
      const existing = catalogByPath.get(entry.specPath) ?? [];
      existing.push(entry.id);
      catalogByPath.set(entry.specPath, existing);
    }
  }

  const issues: string[] = [];

  for (const spec of specs) {
    if (spec.boundIds.length === 0) {
      issues.push(`${spec.path}: binds no catalog ID; add a tag and a catalog entry`);
      continue;
    }
    if (spec.boundIds.length > 1) {
      issues.push(
        `${spec.path}: binds ${spec.boundIds.length} catalog IDs (${spec.boundIds.join(', ')}); this project's convention is one test case per spec file`,
      );
    }
    for (const id of spec.boundIds) {
      const entry = TEST_CATALOG.find((candidate) => candidate.id === id);
      if (entry === undefined) {
        issues.push(`${spec.path}: binds ${id}, which is not in the catalog`);
      } else if (!isAutomated(entry)) {
        issues.push(`${spec.path}: binds ${id}, whose catalog status is "${entry.status}"; non-automated entries must not have specs`);
      } else if (entry.specPath !== spec.path) {
        issues.push(`${spec.path}: binds ${id}, but the catalog points at ${String(entry.specPath)}`);
      }
    }
  }

  for (const [specPath, ids] of catalogByPath) {
    if (!existsSync(specPath)) {
      for (const id of ids) {
        issues.push(`${id}: declared spec ${specPath} does not exist`);
      }
    } else {
      const spec = specByPath.get(specPath);
      if (spec === undefined) {
        for (const id of ids) {
          issues.push(`${id}: declared spec ${specPath} does not exist`);
        }
      } else if (!ids.every((id) => spec.boundIds.includes(id))) {
        const missing = ids.filter((id) => !spec.boundIds.includes(id));
        for (const id of missing) {
          issues.push(`${id}: ${specPath} does not bind this ID (expected a tag such as "@${id}")`);
        }
      }
    }
  }

  if (issues.length === 0) {
    console.log(`Discovery complete: ${specs.length} spec(s), 0 drift detected.`);
  } else {
    console.log(`Discovery complete: ${specs.length} spec(s), ${issues.length} issue(s):`);
    for (const issue of issues) {
      console.log(`  ${issue}`);
    }
  }
}

main();
