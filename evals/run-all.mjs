#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const evalsDir = import.meta.dirname;
const suites = readdirSync(evalsDir)
  .filter((name) => /^test-.*\.mjs$/.test(name))
  .sort();

if (suites.length === 0) {
  process.stderr.write('No test-*.mjs suites found in evals/\n');
  process.exit(1);
}

let failed = 0;
for (const suite of suites) {
  process.stdout.write(`\n=== ${suite} ===\n`);
  const res = spawnSync(process.execPath, ['--test', resolve(evalsDir, suite)], {
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    failed += 1;
  }
}

if (failed > 0) {
  process.stderr.write(`\n${failed}/${suites.length} planners-methods suites failed\n`);
  process.exit(1);
}

process.stdout.write(`\n${suites.length}/${suites.length} planners-methods suites passed\n`);
