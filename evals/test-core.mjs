import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import * as bundleLib from '../scripts/lib/bundle.mjs';

const SKILL_ROOT = resolve(import.meta.dirname, '..');
const CLI_PATH = join(SKILL_ROOT, 'scripts', 'methods.mjs');

function makeSandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'pm-test-'));
  const configPath = join(dir, 'isolated-config.json');
  return {
    dir,
    configPath,
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function runCli(args, { env = {}, configPath = null, cwd = SKILL_ROOT } = {}) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.PLANNERS_METHODS_DIR;
  delete cleanEnv.PLANNERS_METHODS_CONFIG;
  if (configPath) {
    cleanEnv.PLANNERS_METHODS_CONFIG = configPath;
  }
  Object.assign(cleanEnv, env);

  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    env: cleanEnv,
    encoding: 'utf8',
  });
  let json = null;
  if (res.stdout && res.stdout.trim().startsWith('{')) {
    try {
      json = JSON.parse(res.stdout);
    } catch {
      json = null;
    }
  }
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    json,
  };
}

test('CLI --help and per-subcommand --help exit 0; unknown flags exit 2', () => {
  const sb = makeSandbox();
  try {
    const topHelp = runCli(['--help'], { configPath: sb.configPath });
    assert.equal(topHelp.status, 0);
    assert.match(topHelp.stdout, /init/);
    assert.match(topHelp.stdout, /use/);
    assert.match(topHelp.stdout, /config/);
    assert.match(topHelp.stdout, /check/);

    const checkHelp = runCli(['check', '--help'], { configPath: sb.configPath });
    assert.equal(checkHelp.status, 0);
    assert.match(checkHelp.stdout, /--wiki-dir/);

    const unknownSub = runCli(['bogus-cmd'], { configPath: sb.configPath });
    assert.equal(unknownSub.status, 2);
    assert.ok(unknownSub.stderr.length > 0);

    const unknownFlag = runCli(['config', '--totally-unknown-flag'], { configPath: sb.configPath });
    assert.equal(unknownFlag.status, 2);
    assert.ok(unknownFlag.stderr.length > 0);
  } finally {
    sb.cleanup();
  }
});

test('init creates standard bundle skeleton, blocks overwrite without --force, and binds with --use & --source-root', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = join(sb.dir, 'my-bundle');
    const srcA = join(sb.dir, 'src-a');
    const srcB = join(sb.dir, 'src-b');

    const initRes = runCli(
      ['init', bundleDir, '--name', 'Demo Methods', '--use', '--source-root', srcA, '--source-root', srcB],
      { configPath: sb.configPath },
    );
    assert.equal(initRes.status, 0, initRes.stderr);
    assert.equal(initRes.json?.ok, true);
    assert.equal(initRes.json?.bound, true);
    assert.equal(initRes.json?.wiki_dir, bundleDir);

    for (const rel of ['SCHEMA.md', 'index.md', 'archive-index.md', 'log.md', 'cases', 'wiki', 'inbox']) {
      assert.ok(existsSync(join(bundleDir, rel)), `Expected ${rel} to exist`);
    }

    const schemaText = readFileSync(join(bundleDir, 'SCHEMA.md'), 'utf8');
    for (const token of [
      'method',
      'recipe',
      'expression',
      'platform',
      'category',
      'domain',
      'stale_after',
      'De-contextualized',
      'Practitioner Delta',
      'Canonical Naming',
      'Falsifiable Hypothesis',
      'Counterexample Synthesis',
      'Argumentative Progression',
    ]) {
      assert.ok(schemaText.includes(token), `Initialized SCHEMA.md missing "${token}"`);
    }

    // Verify isolated config was written (not real ~/.config)
    const cfgRaw = JSON.parse(readFileSync(sb.configPath, 'utf8'));
    assert.equal(cfgRaw.active_bundle, bundleDir);
    assert.deepEqual(cfgRaw.source_roots, [srcA, srcB]);

    // Second init without --force must fail with exit 2
    const dupRes = runCli(['init', bundleDir], { configPath: sb.configPath });
    assert.equal(dupRes.status, 2);
    assert.match(dupRes.stderr, /--force/);

    // With --force succeeds
    const forceRes = runCli(['init', bundleDir, '--force', '--name', 'Demo Methods v2'], { configPath: sb.configPath });
    assert.equal(forceRes.status, 0, forceRes.stderr);
    assert.match(readFileSync(join(bundleDir, 'index.md'), 'utf8'), /Demo Methods v2/);
  } finally {
    sb.cleanup();
  }
});

test('three-layer discovery precedence: --wiki-dir > PLANNERS_METHODS_DIR > config > unconfigured (--optional)', () => {
  const sb = makeSandbox();
  try {
    // 0. Unconfigured state
    const uncfg = runCli(['config'], { configPath: sb.configPath });
    assert.equal(uncfg.status, 0, uncfg.stderr);
    assert.equal(uncfg.json?.configured, false);
    assert.equal(uncfg.json?.source, 'unconfigured');
    assert.ok(uncfg.json?.hint, 'Unconfigured config should provide an init hint');

    // Optional check & optional query return exit 0 gracefully when unconfigured
    const optCheck = runCli(['check', '--optional'], { configPath: sb.configPath });
    assert.equal(optCheck.status, 0, optCheck.stderr);
    assert.equal(optCheck.json?.configured, false);

    const optQuery = runCli(['query', '定位', '--optional'], { configPath: sb.configPath });
    assert.equal(optQuery.status, 0, optQuery.stderr);
    assert.equal(optQuery.json?.configured, false);
    assert.deepEqual(optQuery.json?.results, []);

    // Non-optional check fails cleanly with exit 2 when unconfigured
    const reqCheck = runCli(['check'], { configPath: sb.configPath });
    assert.equal(reqCheck.status, 2);
    assert.ok(reqCheck.stderr.length > 0);

    // Create three distinct bundles
    const bundleCfg = join(sb.dir, 'bundle-cfg');
    const bundleEnv = join(sb.dir, 'bundle-env');
    const bundleFlag = join(sb.dir, 'bundle-flag');
    assert.equal(runCli(['init', bundleCfg], { configPath: sb.configPath }).status, 0);
    assert.equal(runCli(['init', bundleEnv], { configPath: sb.configPath }).status, 0);
    assert.equal(runCli(['init', bundleFlag], { configPath: sb.configPath }).status, 0);

    // Bind bundleCfg via `use` (passing --config-path explicitly as CLI flag)
    const useRes = runCli(['use', bundleCfg, '--config-path', sb.configPath]);
    assert.equal(useRes.status, 0, useRes.stderr);
    assert.equal(useRes.json?.active_bundle, bundleCfg);

    // Layer 3: config
    const fromCfg = runCli(['config'], { configPath: sb.configPath });
    assert.equal(fromCfg.status, 0);
    assert.equal(fromCfg.json?.configured, true);
    assert.equal(fromCfg.json?.source, 'config');
    assert.equal(fromCfg.json?.wiki_dir, bundleCfg);

    // Layer 2: env overrides config
    const fromEnv = runCli(['config'], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_DIR: bundleEnv },
    });
    assert.equal(fromEnv.status, 0);
    assert.equal(fromEnv.json?.source, 'env');
    assert.equal(fromEnv.json?.wiki_dir, bundleEnv);

    // Layer 1: --wiki-dir overrides env and config
    const fromFlag = runCli(['config', '--wiki-dir', bundleFlag], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_DIR: bundleEnv },
    });
    assert.equal(fromFlag.status, 0);
    assert.equal(fromFlag.json?.source, 'flag');
    assert.equal(fromFlag.json?.wiki_dir, bundleFlag);

    // `use` rejects invalid bundle directory with exit 2
    const badUse = runCli(['use', join(sb.dir, 'not-a-bundle')], { configPath: sb.configPath });
    assert.equal(badUse.status, 2);
  } finally {
    sb.cleanup();
  }
});

function writeRel(root, relPath, content) {
  const full = join(root, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf8');
}

function createValidMiniBundle(sb, name = 'mini-bundle') {
  const bundleDir = join(sb.dir, name);
  const res = runCli(['init', bundleDir, '--name', 'Mini Bundle'], { configPath: sb.configPath });
  assert.equal(res.status, 0, res.stderr);

  writeRel(
    bundleDir,
    'cases/case-alpha.md',
    `---
type: case
title: 案例 Alpha 解码
status: active
authority: synthesized
raw_sources:
  - alpha-deck.pdf
---

# 案例 Alpha 解码

用于测试的案例底稿。
`,
  );

  writeRel(
    bundleDir,
    'wiki/page-a.md',
    `---
type: method
title: 方法 A
status: active
authority: human
applies_to: [proposal]
sources:
  - cases/case-alpha.md
last_verified: 2026-12-01
stale_after: 2099-12-31
custom_rating: 5
custom_flags: [fast, repeatable]
custom_nested:
  owner: team-x
  tier: core
---

# 方法 A

## 误用红线
不要在缺少证据时套用。

关联：[方法 B](page-b.md)
`,
  );

  writeRel(
    bundleDir,
    'wiki/page-b.md',
    `---
type: platform
domain: [小红书]
title: 平台打法 B
status: draft
authority: synthesized
applies_to: [proposal, bypage]
sources:
  - cases/case-alpha.md
stale_after: 2099-12-31
---

# 平台打法 B

关联：[方法 A](page-a.md)
`,
  );

  writeRel(
    bundleDir,
    'index.md',
    `# Mini Bundle · 活页目录

> 归档见 [archive-index.md](archive-index.md)，日志见 [log.md](log.md)。

- [方法 A](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
`,
  );

  return bundleDir;
}

test('check passes (exit 0) on freshly initialized empty bundle and on valid bundle with custom extension fields', () => {
  const sb = makeSandbox();
  try {
    const emptyDir = join(sb.dir, 'empty-bundle');
    assert.equal(runCli(['init', emptyDir], { configPath: sb.configPath }).status, 0);
    const emptyCheck = runCli(['check', '--wiki-dir', emptyDir], { configPath: sb.configPath });
    assert.equal(emptyCheck.status, 0, emptyCheck.stdout + emptyCheck.stderr);
    assert.equal(emptyCheck.json?.ok, true);
    assert.deepEqual(emptyCheck.json?.errors, []);

    const validDir = createValidMiniBundle(sb);
    const validCheck = runCli(['check', '--wiki-dir', validDir], { configPath: sb.configPath });
    assert.equal(validCheck.status, 0, validCheck.stdout + validCheck.stderr);
    assert.equal(validCheck.json?.ok, true);
    assert.equal(validCheck.json?.stats?.wiki_pages, 2);
    assert.equal(validCheck.json?.stats?.case_pages, 1);
    assert.deepEqual(validCheck.json?.errors, []);
  } finally {
    sb.cleanup();
  }
});

test('check exits 1 when any core bundle file or directory (including inbox/) is missing', () => {
  const requiredItems = [
    ['SCHEMA.md', 'missing_core_file'],
    ['index.md', 'missing_core_file'],
    ['archive-index.md', 'missing_core_file'],
    ['log.md', 'missing_core_file'],
    ['wiki', 'missing_core_dir'],
    ['cases', 'missing_core_dir'],
    ['inbox', 'missing_core_dir'],
  ];
  for (const [item, expectedCode] of requiredItems) {
    const sb = makeSandbox();
    try {
      const bundleDir = join(sb.dir, `missing-${item.replace(/\W+/g, '_')}`);
      assert.equal(runCli(['init', bundleDir], { configPath: sb.configPath }).status, 0);
      rmSync(join(bundleDir, item), { recursive: true, force: true });

      const res = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
      assert.equal(res.status, 1, `Expected exit 1 when missing ${item}`);
      assert.equal(res.json?.ok, false);
      assert.ok(
        res.json?.errors?.some((e) => e.code === expectedCode && String(e.file || e.message).includes(item)),
        `Expected ${expectedCode} error mentioning ${item}, got: ${JSON.stringify(res.json?.errors)}`,
      );
    } finally {
      sb.cleanup();
    }
  }
});

test('check exits 1 on frontmatter/schema violations: missing frontmatter, missing type, invalid status/authority, duplicate conceptId, case in wiki, non-case in cases', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = createValidMiniBundle(sb, 'schema-errors');

    writeRel(bundleDir, 'wiki/no-fm.md', '# 没有 Frontmatter\n\n正文。\n');
    writeRel(bundleDir, 'wiki/no-type.md', '---\ntitle: 缺类型\nstatus: active\n---\n\n# 缺类型\n');
    writeRel(bundleDir, 'wiki/bad-status.md', '---\ntype: method\ntitle: 非法状态\nstatus: published\n---\n\n# 非法状态\n');
    writeRel(bundleDir, 'wiki/bad-auth.md', '---\ntype: method\ntitle: 非法权威\nauthority: bot\n---\n\n# 非法权威\n');
    writeRel(bundleDir, 'wiki/case-in-wiki.md', '---\ntype: case\ntitle: 误放案例\n---\n\n# 误放案例\n');
    writeRel(bundleDir, 'cases/method-in-cases.md', '---\ntype: method\ntitle: 误放方法页\n---\n\n# 误放方法页\n');
    writeRel(bundleDir, 'wiki/dup-1.md', '---\nid: shared-id\ntype: method\ntitle: 重复 1\n---\n\n# 重复 1\n');
    writeRel(bundleDir, 'wiki/dup-2.md', '---\nid: shared-id\ntype: method\ntitle: 重复 2\n---\n\n# 重复 2\n');

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [方法 A](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
- [没有 Frontmatter](wiki/no-fm.md)
- [缺类型](wiki/no-type.md)
- [非法状态](wiki/bad-status.md)
- [非法权威](wiki/bad-auth.md)
- [误放案例](wiki/case-in-wiki.md)
- [重复 1](wiki/dup-1.md)
- [重复 2](wiki/dup-2.md)
`,
    );

    const res = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(res.status, 1);
    assert.equal(res.json?.ok, false);

    const errors = res.json?.errors || [];
    const codes = new Set(errors.map((e) => e.code));
    for (const expected of [
      'missing_frontmatter',
      'missing_type',
      'invalid_status',
      'invalid_authority',
      'case_in_wiki',
      'non_case_in_cases',
      'duplicate_concept_id',
    ]) {
      assert.ok(codes.has(expected), `Expected error code "${expected}", got: ${[...codes].join(', ')}`);
    }
    const nonCaseErrors = errors.filter((e) => e.code === 'non_case_in_cases');
    assert.equal(nonCaseErrors.length, 1);
    assert.equal(nonCaseErrors[0].file, 'cases/method-in-cases.md');
  } finally {
    sb.cleanup();
  }
});

test('check exits 1 on broken internal links (wiki/cases/index/archive-index/escape) and broken cases/ sources', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = createValidMiniBundle(sb, 'link-errors');
    // Create a real file OUTSIDE bundleDir to verify relative escape links are rejected
    writeFileSync(join(sb.dir, 'outside-secret.md'), '# Outside\n', 'utf8');

    writeRel(
      bundleDir,
      'wiki/page-a.md',
      `---
type: method
title: 方法 A
status: active
authority: human
sources:
  - cases/case-alpha.md
  - cases/nonexistent-case.md
  - 2026-industry-interview-notes
---

# 方法 A

- [正常链接](page-b.md)
- [断链目标](does-not-exist.md)
- [越界链接](../../outside-secret.md)
`,
    );

    writeRel(
      bundleDir,
      'cases/case-alpha.md',
      `---
type: case
title: 案例 Alpha 解码
status: active
authority: synthesized
---

# 案例 Alpha 解码

[断裂引用](../wiki/missing-wiki.md)
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [方法 A](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
- [索引断链](wiki/ghost.md)
`,
    );

    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index

- [归档断链](wiki/ghost-archived.md)
`,
    );

    const res = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(res.status, 1);
    const errors = res.json?.errors || [];

    const brokenLinkFiles = new Set(errors.filter((e) => e.code === 'broken_link').map((e) => e.file));
    for (const f of ['wiki/page-a.md', 'cases/case-alpha.md', 'index.md', 'archive-index.md']) {
      assert.ok(brokenLinkFiles.has(f), `Expected broken_link for ${f}, got: ${JSON.stringify(errors)}`);
    }
    // Both missing local target and out-of-bundle escape link must be caught in wiki/page-a.md
    const pageABroken = errors.filter((e) => e.code === 'broken_link' && e.file === 'wiki/page-a.md');
    assert.equal(pageABroken.length, 2, `Expected 2 broken links in wiki/page-a.md, got: ${JSON.stringify(pageABroken)}`);

    const brokenSources = errors.filter((e) => e.code === 'broken_source');
    assert.equal(brokenSources.length, 1, `Expected exactly 1 broken_source, got: ${JSON.stringify(brokenSources)}`);
    assert.equal(brokenSources[0].file, 'wiki/page-a.md');
    assert.equal(brokenSources[0].source, 'cases/nonexistent-case.md');
  } finally {
    sb.cleanup();
  }
});

test('check enforces dual-index alignment, orphan detection, and duplicate index links', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = createValidMiniBundle(sb, 'dual-index');

    // Add an orphan active page, an archived page wrongly left in index.md, and a superseded page missing from archive-index.md
    writeRel(
      bundleDir,
      'wiki/orphan-draft.md',
      `---
type: heuristic
title: 孤儿草稿
status: draft
sources:
  - cases/case-alpha.md
---

# 孤儿草稿

[方法 A](page-a.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/old-archived.md',
      `---
type: method
title: 已归档旧法
status: archived
sources:
  - cases/case-alpha.md
---

# 已归档旧法
`,
    );
    writeRel(
      bundleDir,
      'wiki/old-superseded.md',
      `---
type: platform
title: 已被取代旧法
status: superseded
sources:
  - cases/case-alpha.md
---

# 已被取代旧法
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [方法 A](wiki/page-a.md)
- [方法 A 重复](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
- [已归档旧法](wiki/old-archived.md)
`,
    );
    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index

- [已归档旧法](wiki/old-archived.md)
- [已归档旧法重复](wiki/old-archived.md)
- [误入归档的现行页](wiki/page-a.md)
- [误入归档的草稿页](wiki/page-b.md)
`,
    );

    const badRes = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(badRes.status, 1);
    const errors = badRes.json?.errors || [];
    const hasErr = (code, file) => errors.some((e) => e.code === code && (!file || e.file === file));

    assert.ok(hasErr('orphan_wiki_page', 'wiki/orphan-draft.md'), `Missing orphan_wiki_page: ${JSON.stringify(errors)}`);
    assert.ok(hasErr('archived_in_active_index', 'wiki/old-archived.md'), `Missing archived_in_active_index: ${JSON.stringify(errors)}`);
    assert.ok(
      hasErr('archived_missing_from_archive_index', 'wiki/old-superseded.md'),
      `Missing archived_missing_from_archive_index: ${JSON.stringify(errors)}`,
    );
    assert.ok(hasErr('active_in_archive_index', 'wiki/page-a.md'), `Missing active_in_archive_index for active page: ${JSON.stringify(errors)}`);
    assert.ok(hasErr('active_in_archive_index', 'wiki/page-b.md'), `Missing active_in_archive_index for draft page: ${JSON.stringify(errors)}`);
    assert.ok(hasErr('duplicate_index_link', 'index.md'), `Missing duplicate_index_link in index.md: ${JSON.stringify(errors)}`);
    assert.ok(
      hasErr('duplicate_index_link', 'archive-index.md'),
      `Missing duplicate_index_link in archive-index.md: ${JSON.stringify(errors)}`,
    );

    // Fix dual index properly -> must pass with exit 0
    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [方法 A](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
- [孤儿草稿](wiki/orphan-draft.md)
`,
    );
    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index

- [已归档旧法](wiki/old-archived.md)
- [已被取代旧法](wiki/old-superseded.md)
`,
    );

    const okRes = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(okRes.status, 0, okRes.stdout + okRes.stderr);
    assert.equal(okRes.json?.ok, true);
    assert.equal(okRes.json?.stats?.archived_wiki_pages, 2);
  } finally {
    sb.cleanup();
  }
});

test('check reports soft warnings & structured governance summary without failing (exit 0)', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = createValidMiniBundle(sb, 'soft-governance');

    // 1. Overdue human page -> dedicated stale_human_page warning + human_review_due
    writeRel(
      bundleDir,
      'wiki/stale-human.md',
      `---
type: category
domain: [大健康-骨关节]
title: 过期人类权威页
status: active
authority: human
sources:
  - cases/case-alpha.md
last_verified: 2020-01-01
stale_after: 2021-01-01
---

# 过期人类权威页

关联：[方法 A](page-a.md)
`,
    );

    // 2. Overdue synthesized page + missing sources -> stale_page + missing_sources
    writeRel(
      bundleDir,
      'wiki/stale-synth.md',
      `---
type: method
title: 过期模型草稿
status: draft
authority: synthesized
stale_after: 2021-06-01
---

# 过期模型草稿

关联：[方法 A](page-a.md)
`,
    );

    // 3. Isolated graph node + singleton custom type + oversized (>180 lines)
    const longLines = Array.from({ length: 190 }, (_, i) => `内容行 ${i + 1}`).join('\n');
    writeRel(
      bundleDir,
      'wiki/isolated-custom.md',
      `---
type: ritual
title: 孤立超长自定义页型
status: active
authority: synthesized
sources:
  - cases/case-alpha.md
---

# 孤立超长自定义页型

${longLines}
`,
    );

    // 4. Two pages sharing an emerging custom type `cadence` -> should NOT be flagged as singleton
    writeRel(
      bundleDir,
      'wiki/cadence-1.md',
      `---
type: cadence
title: 节奏法 1
status: active
sources:
  - cases/case-alpha.md
---

# 节奏法 1

关联：[节奏法 2](cadence-2.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/cadence-2.md',
      `---
type: cadence
title: 节奏法 2
status: active
sources:
  - cases/case-alpha.md
---

# 节奏法 2

关联：[节奏法 1](cadence-1.md)
`,
    );

    // 5. Pending inbox reflection
    writeRel(
      bundleDir,
      'inbox/2026-12-02-note.md',
      `---
title: 新发现的反例
date: 2026-12-02
---

# 新发现的反例

记录一条待吸收反思。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [方法 A](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
- [过期人类权威页](wiki/stale-human.md)
- [过期模型草稿](wiki/stale-synth.md)
- [孤立超长自定义页型](wiki/isolated-custom.md)
- [节奏法 1](wiki/cadence-1.md)
- [节奏法 2](wiki/cadence-2.md)
`,
    );

    const res = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(res.status, 0, `Soft warnings must NOT fail exit code; stderr=${res.stderr}`);
    assert.equal(res.json?.ok, true);
    assert.deepEqual(res.json?.errors, []);

    const warnings = res.json?.warnings || [];
    const hasWarn = (code, file) => warnings.some((w) => w.code === code && (!file || w.file === file));

    assert.ok(hasWarn('stale_human_page', 'wiki/stale-human.md'), `Missing stale_human_page: ${JSON.stringify(warnings)}`);
    assert.ok(hasWarn('stale_page', 'wiki/stale-synth.md'), `Missing stale_page: ${JSON.stringify(warnings)}`);
    assert.ok(hasWarn('missing_sources', 'wiki/stale-synth.md'), `Missing missing_sources: ${JSON.stringify(warnings)}`);
    assert.ok(hasWarn('isolated_graph_node', 'wiki/isolated-custom.md'), `Missing isolated_graph_node: ${JSON.stringify(warnings)}`);
    assert.ok(hasWarn('oversized_page', 'wiki/isolated-custom.md'), `Missing oversized_page: ${JSON.stringify(warnings)}`);

    const gov = res.json?.governance;
    assert.ok(gov, 'Expected structured governance summary');

    // human_review_due must contain stale-human.md (and NOT stale-synth.md)
    assert.equal(gov.human_review_due.length, 1);
    assert.equal(gov.human_review_due[0].rel_path, 'wiki/stale-human.md');

    // human_locked_pages: page-a.md + stale-human.md
    assert.equal(gov.human_locked_count, 2);
    assert.deepEqual(
      gov.human_locked_pages.map((p) => p.rel_path).sort(),
      ['wiki/page-a.md', 'wiki/stale-human.md'],
    );

    // type_distribution & singleton_custom_types:
    // platform & category are STARTER_TYPES (NOT singleton custom types); cadence appears twice (NOT singleton); ritual appears once (IS singleton!)
    assert.equal(gov.type_distribution.method, 2);
    assert.equal(gov.type_distribution.platform, 1);
    assert.equal(gov.type_distribution.category, 1);
    assert.equal(gov.type_distribution.cadence, 2);
    assert.equal(gov.type_distribution.ritual, 1);
    assert.deepEqual(gov.singleton_custom_types, ['ritual']);

    // pending_inbox
    assert.equal(gov.pending_inbox_count, 1);
    assert.equal(gov.pending_inbox[0].rel_path, 'inbox/2026-12-02-note.md');

    // --text mode should also render human review due clearly
    const textRes = runCli(['check', '--wiki-dir', bundleDir, '--text'], { configPath: sb.configPath });
    assert.equal(textRes.status, 0);
    assert.match(textRes.stdout, /PASS/);
    assert.match(textRes.stdout, /stale_human_page/);
    assert.match(textRes.stdout, /wiki\/stale-human\.md/);
  } finally {
    sb.cleanup();
  }
});

function walkAllFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkAllFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

test('examples/starter-bundle passes check with zero hard errors, healthy graph, and zero private paths', () => {
  const sb = makeSandbox();
  try {
    const starterDir = join(SKILL_ROOT, 'examples', 'starter-bundle');
    assert.ok(existsSync(starterDir), 'examples/starter-bundle must exist');

    const res = runCli(['check', '--wiki-dir', starterDir], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.json?.ok, true);
    assert.deepEqual(res.json?.errors, []);
    assert.equal(res.json?.stats?.wiki_pages, 3);
    assert.equal(res.json?.stats?.case_pages, 1);
    assert.equal(res.json?.stats?.inbox_items, 1);

    const disallowedWarnings = new Set([
      'stale_page',
      'stale_human_page',
      'missing_sources',
      'missing_domain',
      'isolated_graph_node',
      'oversized_page',
      'singleton_custom_type',
    ]);
    for (const w of res.json?.warnings || []) {
      assert.ok(!disallowedWarnings.has(w.code), `Starter bundle should not trigger ${w.code}: ${JSON.stringify(w)}`);
    }

    const gov = res.json?.governance;
    assert.deepEqual(gov.type_distribution, { expression: 1, method: 1, platform: 1 });
    assert.deepEqual(gov.singleton_custom_types, []);
    assert.equal(gov.human_locked_count, 2);
    assert.equal(gov.pending_inbox_count, 1);

    const textRes = runCli(['check', '--wiki-dir', starterDir, '--text'], { configPath: sb.configPath });
    assert.equal(textRes.status, 0, textRes.stderr);
    assert.match(textRes.stdout, /^PASS /);

    // Hygiene: zero personal host paths or cloud-sync root leaks
    const privatePathRe = /(\/Users\/[a-z0-9_-]+|C:\\Users\\|\/home\/[a-z0-9_-]+\/|OneDrive)/i;
    for (const file of walkAllFiles(starterDir)) {
      const content = readFileSync(file, 'utf8');
      assert.ok(!privatePathRe.test(content), `Private path leak found in ${file}`);
    }
  } finally {
    sb.cleanup();
  }
});

test('bundle.mjs exports shared normalizeRelativeRef, normalizeCaseSource, calendar-checked isValidIsoDate, and isRetiredStatus; check rejects impossible stale_after dates consistently with query', () => {
  assert.equal(typeof bundleLib.normalizeRelativeRef, 'function');
  assert.equal(typeof bundleLib.normalizeCaseSource, 'function');
  assert.equal(typeof bundleLib.isValidIsoDate, 'function');
  assert.equal(typeof bundleLib.isRetiredStatus, 'function');

  assert.equal(bundleLib.normalizeRelativeRef('../cases/foo.md'), 'cases/foo.md');
  assert.equal(bundleLib.normalizeRelativeRef('./wiki/bar.md'), 'wiki/bar.md');
  assert.equal(bundleLib.normalizeCaseSource('../cases/alpha.md'), 'cases/alpha.md');
  assert.equal(bundleLib.normalizeCaseSource('wiki/not-a-case.md'), null);
  assert.equal(bundleLib.isValidIsoDate('2026-02-28'), true);
  assert.equal(bundleLib.isValidIsoDate('2026-02-30'), false);
  assert.equal(bundleLib.isValidIsoDate('2024-02-29'), true);
  assert.equal(bundleLib.isValidIsoDate('2025-02-29'), false);
  assert.equal(bundleLib.isRetiredStatus('archived'), true);
  assert.equal(bundleLib.isRetiredStatus('superseded'), true);
  assert.equal(bundleLib.isRetiredStatus('active'), false);
  assert.equal(bundleLib.isRetiredStatus('draft'), false);

  const sb = makeSandbox();
  try {
    const bundleDir = createValidMiniBundle(sb, 'calendar-date-check');
    writeRel(
      bundleDir,
      'wiki/impossible-date.md',
      `---
type: method
title: 非法日历日期页
status: active
authority: human
sources:
  - cases/case-alpha.md
stale_after: 2020-02-30
---

# 非法日历日期页

关联：[方法 A](page-a.md)
`,
    );
    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [方法 A](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
- [非法日历日期页](wiki/impossible-date.md)
`,
    );
    const res = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(
      res.json?.governance?.stale_pages?.some((p) => p.rel_path === 'wiki/impossible-date.md'),
      false,
      'Impossible calendar date 2020-02-30 must not be treated as a valid ISO stale_after date',
    );
  } finally {
    sb.cleanup();
  }
});

test('graph links strictly follow standard relative Markdown links and ignore [[wikilink]] syntax', () => {
  const links = bundleLib.extractMarkdownLinks('参考 [方法 B](page-b.md) 与 [[page-b]] 和 [[ghost-note|别名]]。');
  assert.deepEqual(links, [{ kind: 'markdown', label: '方法 B', href: 'page-b.md' }]);

  const sb = makeSandbox();
  try {
    const bundleDir = createValidMiniBundle(sb, 'no-wikilink-bundle');
    writeRel(
      bundleDir,
      'wiki/bracket-only.md',
      `---
type: heuristic
title: 仅含双括号文本
status: active
authority: synthesized
sources:
  - cases/case-alpha.md
---

# 仅含双括号文本

这里出现 [[page-a]] 和 [[does-not-exist]] 仅应视为普通文本，而非图谱链接或断链。
`,
    );
    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [方法 A](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
- [仅含双括号文本](wiki/bracket-only.md)
`,
    );

    const bundle = bundleLib.loadBundle(bundleDir);
    const bracketPage = bundle.pageMap.get('wiki/bracket-only.md');
    assert.deepEqual(bracketPage.outgoing, []);
    assert.deepEqual(bracketPage.brokenLinks, []);

    const res = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.json?.ok, true);
    assert.ok(
      res.json?.warnings?.some((w) => w.code === 'isolated_graph_node' && w.file === 'wiki/bracket-only.md'),
      'Page with only [[wikilink]] syntax must remain isolated until linked via standard relative Markdown link',
    );
  } finally {
    sb.cleanup();
  }
});

test('v1.1 5-seed STARTER_TYPES, domain & sourceCount parsing, forgiving open-ended type emergence, and soft missing_domain warning', () => {
  assert.deepEqual(
    [...bundleLib.STARTER_TYPES].sort(),
    ['category', 'expression', 'method', 'platform', 'recipe'],
  );

  const sb = makeSandbox();
  try {
    const bundleDir = createValidMiniBundle(sb, 'v11-domain-check');

    writeRel(
      bundleDir,
      'cases/case-beta.md',
      `---
type: case
title: 案例 Beta
status: active
authority: synthesized
raw_sources:
  - beta-deck.pdf
---

# 案例 Beta
`,
    );

    // Seed types: recipe & expression without domain (must NOT trigger missing_domain or singleton_custom_type)
    writeRel(
      bundleDir,
      'wiki/my-recipe.md',
      `---
type: recipe
title: 破题叙事配方
status: active
authority: human
sources:
  - cases/case-alpha.md
  - cases/case-beta.md
---

# 破题叙事配方

关联：[方法 A](page-a.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/my-expression.md',
      `---
type: expression
title: 三栏论证页面表达
status: active
authority: synthesized
sources:
  - cases/case-alpha.md
---

# 三栏论证页面表达

关联：[方法 A](page-a.md)
`,
    );

    // platform & category WITHOUT domain -> MUST emit soft warning missing_domain (still exit 0)
    writeRel(
      bundleDir,
      'wiki/platform-no-domain.md',
      `---
type: platform
title: 缺域平台页
status: draft
authority: synthesized
sources:
  - cases/case-alpha.md
---

# 缺域平台页

关联：[方法 A](page-a.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/category-no-domain.md',
      `---
type: category
title: 缺域品类页
status: active
authority: human
sources:
  - cases/case-alpha.md
---

# 缺域品类页

关联：[方法 A](page-a.md)
`,
    );

    // category WITH domain -> must NOT emit missing_domain
    writeRel(
      bundleDir,
      'wiki/category-with-domain.md',
      `---
type: category
domain: [大健康-骨关节]
title: 有域品类页
status: draft
authority: synthesized
sources:
  - cases/case-alpha.md
---

# 有域品类页

关联：[方法 A](page-a.md)
`,
    );

    // Retired platform without domain -> must NOT emit missing_domain
    writeRel(
      bundleDir,
      'wiki/archived-platform.md',
      `---
type: platform
title: 已归档平台页
status: archived
authority: synthesized
sources:
  - cases/case-alpha.md
---

# 已归档平台页
`,
    );

    // Emergent custom type `heuristic` -> forgiving open-ended parse succeeds; singleton flagged softly (exit 0)
    writeRel(
      bundleDir,
      'wiki/emergent-heuristic.md',
      `---
type: heuristic
title: 涌现启发式
status: active
authority: synthesized
sources:
  - cases/case-alpha.md
---

# 涌现启发式

关联：[方法 A](page-a.md)
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [方法 A](wiki/page-a.md)
- [平台打法 B](wiki/page-b.md)
- [破题叙事配方](wiki/my-recipe.md)
- [三栏论证页面表达](wiki/my-expression.md)
- [缺域平台页](wiki/platform-no-domain.md)
- [缺域品类页](wiki/category-no-domain.md)
- [有域品类页](wiki/category-with-domain.md)
- [涌现启发式](wiki/emergent-heuristic.md)
`,
    );
    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index

- [已归档平台页](wiki/archived-platform.md)
`,
    );

    // Verify bundle.mjs parsing of domain & sourceCount
    const loaded = bundleLib.loadBundle(bundleDir);
    assert.deepEqual(loaded.pageMap.get('wiki/page-b.md').domain, ['小红书']);
    assert.equal(loaded.pageMap.get('wiki/page-b.md').sourceCount, 1);
    assert.deepEqual(loaded.pageMap.get('wiki/my-recipe.md').domain, []);
    assert.equal(loaded.pageMap.get('wiki/my-recipe.md').sourceCount, 2);
    assert.deepEqual(loaded.pageMap.get('wiki/category-with-domain.md').domain, ['大健康-骨关节']);
    assert.equal(loaded.pageMap.get('wiki/category-with-domain.md').sourceCount, 1);

    // Verify check soft warnings
    const res = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(res.status, 0, `missing_domain & emergent type must never exit 1; stderr=${res.stderr}`);
    assert.equal(res.json?.ok, true);
    assert.deepEqual(res.json?.errors, []);

    const missingDomainFiles = (res.json?.warnings || [])
      .filter((w) => w.code === 'missing_domain')
      .map((w) => w.file)
      .sort();
    assert.deepEqual(missingDomainFiles, [
      'wiki/category-no-domain.md',
      'wiki/platform-no-domain.md',
    ]);

    // Only heuristic is outside the 5 seed types -> singleton_custom_types === ['heuristic']
    assert.deepEqual(res.json?.governance?.singleton_custom_types, ['heuristic']);
  } finally {
    sb.cleanup();
  }
});

test('check emits non-blocking catalog_bloat_hint warning when active_wiki_pages > 100 (excluding retired pages) and still exits 0', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = join(sb.dir, 'bloat-threshold-bundle');
    assert.equal(runCli(['init', bundleDir, '--name', 'Bloat Test'], { configPath: sb.configPath }).status, 0);

    writeRel(
      bundleDir,
      'cases/case-base.md',
      '---\ntype: case\ntitle: 基础案例\nstatus: active\nauthority: synthesized\n---\n\n# 基础案例\n',
    );

    const activeLinks = [];
    for (let i = 1; i <= 100; i += 1) {
      const id = String(i).padStart(3, '0');
      const nextId = String(i === 100 ? 1 : i + 1).padStart(3, '0');
      writeRel(
        bundleDir,
        `wiki/m-${id}.md`,
        `---
type: method
title: 方法 ${id}
status: ${i % 2 === 0 ? 'draft' : 'active'}
authority: synthesized
sources:
  - cases/case-base.md
---

# 方法 ${id}

关联：[方法 ${nextId}](m-${nextId}.md)
`,
      );
      activeLinks.push(`- [方法 ${id}](wiki/m-${id}.md)`);
    }

    const archivedLinks = [];
    for (let j = 1; j <= 3; j += 1) {
      writeRel(
        bundleDir,
        `wiki/old-${j}.md`,
        `---
type: method
title: 已退场旧法 ${j}
status: ${j === 1 ? 'superseded' : 'archived'}
authority: synthesized
sources:
  - cases/case-base.md
---

# 已退场旧法 ${j}
`,
      );
      archivedLinks.push(`- [已退场旧法 ${j}](wiki/old-${j}.md)`);
    }

    writeRel(bundleDir, 'index.md', `# Index\n\n${activeLinks.join('\n')}\n`);
    writeRel(bundleDir, 'archive-index.md', `# Archive Index\n\n${archivedLinks.join('\n')}\n`);

    // 1. Exactly 100 active/draft wiki pages (+ 3 retired pages = 103 total): must NOT trigger catalog_bloat_hint
    const atLimit = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(atLimit.status, 0, atLimit.stdout + atLimit.stderr);
    assert.equal(atLimit.json?.ok, true);
    assert.deepEqual(atLimit.json?.errors, []);
    assert.equal(atLimit.json?.stats?.active_wiki_pages, 100);
    assert.equal(atLimit.json?.stats?.archived_wiki_pages, 3);
    assert.equal(
      (atLimit.json?.warnings || []).some((w) => w.code === 'catalog_bloat_hint'),
      false,
      'Exactly 100 active wiki pages (plus retired pages) must not trigger catalog_bloat_hint',
    );

    // 2. Add 101st active wiki page -> MUST emit non-blocking catalog_bloat_hint warning with exit 0
    writeRel(
      bundleDir,
      'wiki/m-101.md',
      `---
type: method
title: 方法 101
status: active
authority: synthesized
sources:
  - cases/case-base.md
---

# 方法 101

关联：[方法 001](m-001.md)
`,
    );
    activeLinks.push('- [方法 101](wiki/m-101.md)');
    writeRel(bundleDir, 'index.md', `# Index\n\n${activeLinks.join('\n')}\n`);

    const overLimit = runCli(['check', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(overLimit.status, 0, `catalog_bloat_hint must never fail exit code; stderr=${overLimit.stderr}`);
    assert.equal(overLimit.json?.ok, true);
    assert.deepEqual(overLimit.json?.errors, []);
    assert.equal(overLimit.json?.stats?.active_wiki_pages, 101);

    const bloatWarnings = (overLimit.json?.warnings || []).filter((w) => w.code === 'catalog_bloat_hint');
    assert.equal(bloatWarnings.length, 1, `Expected 1 catalog_bloat_hint warning, got: ${JSON.stringify(overLimit.json?.warnings)}`);
    assert.equal(bloatWarnings[0].active_wiki_pages, 101);
    assert.equal(bloatWarnings[0].threshold, 100);
    assert.match(bloatWarnings[0].message, /归并|升维/);
    assert.match(bloatWarnings[0].message, /退场|archive-index/);

    // 3. --text surfaces catalog_bloat_hint cleanly while still reporting PASS
    const overText = runCli(['check', '--wiki-dir', bundleDir, '--text'], { configPath: sb.configPath });
    assert.equal(overText.status, 0, overText.stderr);
    assert.match(overText.stdout, /^PASS /);
    assert.match(overText.stdout, /catalog_bloat_hint/);
  } finally {
    sb.cleanup();
  }
});

test('normalizeCaseSource handles nested multi-../ paths in wiki/ and cases/ subdirectories, --today works in check, and check/config --optional align', () => {
  // 1. Direct normalizeCaseSource multi-../ & nested cases/ subdirectories
  assert.equal(bundleLib.normalizeCaseSource('../../cases/2026/retail/case-x.md'), 'cases/2026/retail/case-x.md');
  assert.equal(bundleLib.normalizeCaseSource('../../../cases/a/b/c.md'), 'cases/a/b/c.md');
  assert.equal(
    bundleLib.normalizeCaseSource('../../cases/2026/retail/case-x.md', 'wiki/sub/method.md'),
    'cases/2026/retail/case-x.md',
  );
  assert.equal(
    bundleLib.normalizeCaseSource('../../b2b/prior.md', 'cases/2026/retail/followup.md'),
    'cases/b2b/prior.md',
  );

  const sb = makeSandbox();
  try {
    // 2. check --optional & config --optional when unconfigured or pointing to non-existent configured bundle
    const optUncfg = runCli(['check', '--optional'], { configPath: sb.configPath });
    assert.equal(optUncfg.status, 0, optUncfg.stderr);
    assert.equal(optUncfg.json?.configured, false);
    assert.equal(optUncfg.json?.skipped, true);

    const optUncfgText = runCli(['check', '--optional', '--text'], { configPath: sb.configPath });
    assert.equal(optUncfgText.status, 0, optUncfgText.stderr);
    assert.match(optUncfgText.stdout, /^SKIPPED \(unconfigured\):/);

    const cfgOpt = runCli(['config', '--optional'], { configPath: sb.configPath });
    assert.equal(cfgOpt.status, 0, cfgOpt.stderr);
    assert.equal(cfgOpt.json?.configured, false);

    // Stale config pointing to deleted directory: check --optional must skip cleanly (exit 0) matching list --optional
    writeFileSync(sb.configPath, JSON.stringify({ active_bundle: join(sb.dir, 'deleted-bundle-dir') }), 'utf8');
    const optStaleCfg = runCli(['check', '--optional'], { configPath: sb.configPath });
    assert.equal(optStaleCfg.status, 0, `check --optional on missing configured dir must exit 0: ${optStaleCfg.stdout}\n${optStaleCfg.stderr}`);
    assert.equal(optStaleCfg.json?.configured, false);
    assert.equal(optStaleCfg.json?.skipped, true);

    // 3. Nested wiki/sub/ & cases/2026/retail/ provenance + deterministic check --today YYYY-MM-DD
    const bundleDir = join(sb.dir, 'nested-and-today');
    assert.equal(runCli(['init', bundleDir, '--name', 'Nested & Today'], { configPath: sb.configPath }).status, 0);

    writeRel(
      bundleDir,
      'cases/2026/retail/case-nested.md',
      `---
type: case
title: 嵌套零售案例
status: active
authority: synthesized
---

# 嵌套零售案例
`,
    );
    writeRel(
      bundleDir,
      'wiki/sub/deep-method.md',
      `---
type: method
title: 深层子目录方法
status: active
authority: human
sources:
  - ../../cases/2026/retail/case-nested.md
last_verified: 2026-06-01
stale_after: 2026-09-01
---

# 深层子目录方法

关联：[同伴方法](../peer.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/peer.md',
      `---
type: method
title: 同伴方法
status: active
authority: synthesized
sources:
  - ../cases/2026/retail/case-nested.md
stale_after: 2026-10-01
---

# 同伴方法

关联：[深层子目录方法](sub/deep-method.md)
`,
    );
    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [深层子目录方法](wiki/sub/deep-method.md)
- [同伴方法](wiki/peer.md)
`,
    );

    const beforeStale = runCli(['check', '--wiki-dir', bundleDir, '--today', '2026-08-15'], { configPath: sb.configPath });
    assert.equal(beforeStale.status, 0, beforeStale.stdout + beforeStale.stderr);
    assert.equal(beforeStale.json?.checked_at, '2026-08-15');
    assert.deepEqual(beforeStale.json?.errors, []);
    assert.equal(beforeStale.json?.governance?.stale_pages?.length, 0);

    const midStale = runCli(['check', '--wiki-dir', bundleDir, '--today', '2026-09-15'], { configPath: sb.configPath });
    assert.equal(midStale.status, 0, midStale.stdout + midStale.stderr);
    assert.equal(midStale.json?.checked_at, '2026-09-15');
    assert.deepEqual(
      midStale.json?.governance?.stale_pages?.map((p) => p.rel_path),
      ['wiki/sub/deep-method.md'],
    );
    assert.equal(midStale.json?.governance?.human_review_due?.length, 1);

    const badToday = runCli(['check', '--wiki-dir', bundleDir, '--today', '2026-02-30'], { configPath: sb.configPath });
    assert.equal(badToday.status, 2);
    assert.match(badToday.stderr, /--today/);

    // Missing nested multi-../ case source MUST be caught as broken_source
    writeRel(
      bundleDir,
      'wiki/sub/deep-method.md',
      `---
type: method
title: 深层子目录方法
status: active
authority: human
sources:
  - ../../cases/2026/retail/nonexistent-case.md
---

# 深层子目录方法

关联：[同伴方法](../peer.md)
`,
    );
    const brokenNested = runCli(['check', '--wiki-dir', bundleDir, '--today', '2026-08-15'], { configPath: sb.configPath });
    assert.equal(brokenNested.status, 1);
    assert.equal(brokenNested.json?.errors?.some((e) => e.code === 'broken_source'), true);

    // Canonical ## 高频规则 and legacy read-compatibility both extract pitfalls
    writeRel(
      bundleDir,
      'wiki/rules-canonical.md',
      `---
type: method
title: 高频规则测试页
status: active
authority: human
sources:
  - ../cases/2026/retail/deep-case.md
---

# 高频规则测试页

## 高频规则

先核对真实购买频次，再谈会员分层。
`,
    );
    const legacyHeading = '高频防' + '线';
    writeRel(
      bundleDir,
      'wiki/rules-legacy.md',
      `---
type: method
title: 旧版标题兼容页
status: active
authority: human
sources:
  - ../cases/2026/retail/deep-case.md
---

# 旧版标题兼容页

## ${legacyHeading}

存量用户文档中的旧标题仍可无损提取注意事项。
`,
    );
    const loadedCompat = bundleLib.loadBundle(bundleDir);
    const canonicalPage = loadedCompat.wikiPages.find((p) => p.relPath === 'wiki/rules-canonical.md');
    const legacyPage = loadedCompat.wikiPages.find((p) => p.relPath === 'wiki/rules-legacy.md');
    assert.match(canonicalPage?.pitfalls || '', /购买频次/);
    assert.match(legacyPage?.pitfalls || '', /存量用户文档/);
  } finally {
    sb.cleanup();
  }

  // 4. Zero stale internal OKF comments in scripts/
  const scriptsDir = join(SKILL_ROOT, 'scripts');
  for (const file of walkAllFiles(scriptsDir)) {
    const content = readFileSync(file, 'utf8');
    assert.equal(/\bOKF\b/i.test(content), false, `${file} must not contain stale OKF jargon`);
  }
});
