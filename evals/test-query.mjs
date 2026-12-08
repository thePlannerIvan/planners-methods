import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const SKILL_ROOT = resolve(import.meta.dirname, '..');
const CLI_PATH = join(SKILL_ROOT, 'scripts', 'methods.mjs');
const STARTER_DIR = join(SKILL_ROOT, 'examples', 'starter-bundle');

function makeSandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'pm-query-test-'));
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
  delete cleanEnv.PLANNERS_METHODS_TODAY;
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

function writeRel(root, relPath, content) {
  const full = join(root, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf8');
}

function initTempBundle(sb, name) {
  const bundleDir = join(sb.dir, name);
  const res = runCli(['init', bundleDir, '--name', name], { configPath: sb.configPath });
  assert.equal(res.status, 0, res.stderr);
  return bundleDir;
}

test('starter-bundle bilingual query (zh compounds + en + mixed), snippet extraction, and stopword/punctuation safety', () => {
  const sb = makeSandbox();
  try {
    // 1. Natural Chinese phrase containing compounds ICU Segmenter splits into single chars ("词根对齐", "种草", "闭环")
    const zhCompound = runCli(
      ['query', '做词根对齐的闭环', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'],
      { configPath: sb.configPath },
    );
    assert.equal(zhCompound.status, 0, zhCompound.stderr);
    assert.equal(zhCompound.json?.ok, true);
    assert.equal(zhCompound.json?.configured, true);
    assert.ok(zhCompound.json.results.length >= 1, 'Expected natural Chinese compound phrase to match');
    assert.equal(zhCompound.json.results[0].rel_path, 'wiki/social-seeding-search-loop.md');
    assert.ok(zhCompound.json.results[0].pitfalls, 'Expected pitfalls snippet extracted');
    assert.match(zhCompound.json.results[0].pitfalls, /词根/);
    assert.equal(zhCompound.json.results[0].page_structure, null);

    // 2. Chinese compound "品类破题" should match category-upgrade-diagnosis.md
    const zhCategory = runCli(
      ['query', '如何做品类破题', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'],
      { configPath: sb.configPath },
    );
    assert.equal(zhCategory.status, 0, zhCategory.stderr);
    assert.ok(zhCategory.json.results.length >= 1, 'Expected 如何做品类破题 to match');
    assert.equal(zhCategory.json.results[0].rel_path, 'wiki/category-upgrade-diagnosis.md');

    // 3. Mixed English/token query ("P1-P3" + --query flag) matches tension-to-positioning-sequence & extracts page_structure
    const mixedP1 = runCli(
      ['query', '--query', 'P1-P3', '论证链', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'],
      { configPath: sb.configPath },
    );
    assert.equal(mixedP1.status, 0, mixedP1.stderr);
    assert.ok(mixedP1.json.results.length >= 1);
    const p1Hit = mixedP1.json.results[0];
    assert.equal(p1Hit.rel_path, 'wiki/tension-to-positioning-sequence.md');
    assert.ok(p1Hit.pitfalls && p1Hit.pitfalls.includes('P1'), 'Expected pitfalls snippet');
    assert.ok(p1Hit.page_structure && p1Hit.page_structure.includes('P1') && p1Hit.page_structure.includes('P3'), 'Expected page_structure snippet');

    // 4. English concept_id / slug query works on universal method pages ("upgrade diagnosis"),
    //    while platform/category pages are NOT admitted solely via filename slug when --domain is omitted
    const enRes = runCli(
      ['query', 'upgrade', 'diagnosis', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'],
      { configPath: sb.configPath },
    );
    assert.equal(enRes.status, 0, enRes.stderr);
    assert.ok(enRes.json.results.length >= 1);
    assert.equal(enRes.json.results[0].rel_path, 'wiki/category-upgrade-diagnosis.md');
    assert.ok(enRes.json.results[0].matched_fields.includes('conceptId'));

    const gatedSlugRes = runCli(
      ['query', 'seeding', 'search', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'],
      { configPath: sb.configPath },
    );
    assert.equal(gatedSlugRes.status, 0, gatedSlugRes.stderr);
    assert.ok(
      !gatedSlugRes.json.results.some((r) => r.rel_path === 'wiki/social-seeding-search-loop.md'),
      'platform page must NOT pass admission gate via conceptId/filename slug alone',
    );

    const explicitDomainSlugRes = runCli(
      ['query', 'seeding', 'search', '--domain', '小红书', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'],
      { configPath: sb.configPath },
    );
    assert.equal(explicitDomainSlugRes.status, 0, explicitDomainSlugRes.stderr);
    assert.equal(explicitDomainSlugRes.json.results[0]?.rel_path, 'wiki/social-seeding-search-loop.md');
    assert.ok(explicitDomainSlugRes.json.results[0].matched_fields.includes('conceptId'));

    // 5. Stopword-only query ("如何") and punctuation-only query ("？？？") must NOT return every page with score=1
    const stopwordOnly = runCli(
      ['query', '如何', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'],
      { configPath: sb.configPath },
    );
    assert.equal(stopwordOnly.status, 0, stopwordOnly.stderr);
    for (const item of stopwordOnly.json.results) {
      assert.ok(item.matched_terms.length > 0, 'Stopword-only query must not act as unfiltered wildcard');
    }

    const punctOnly = runCli(
      ['query', '？？？', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'],
      { configPath: sb.configPath },
    );
    assert.equal(punctOnly.status, 0, punctOnly.stderr);
    assert.equal(punctOnly.json.total_matches, 0);
    assert.deepEqual(punctOnly.json.results, []);
  } finally {
    sb.cleanup();
  }
});

test('weighted field scoring (title > aliases > tags > headings > body), short ASCII boundaries, and authority: human priority', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'scoring-bundle');

    writeRel(
      bundleDir,
      'wiki/match-title.md',
      `---
type: method
title: Nebula 战略框架
status: active
authority: synthesized
---

# Nebula 战略框架

通用说明。
`,
    );
    writeRel(
      bundleDir,
      'wiki/match-alias.md',
      `---
type: method
title: 通用方法一
aliases: [Nebula 别名]
status: active
authority: synthesized
---

# 通用方法一

通用说明。
`,
    );
    writeRel(
      bundleDir,
      'wiki/match-tag.md',
      `---
type: method
title: 通用方法二
tags: [nebula]
status: active
authority: synthesized
---

# 通用方法二

通用说明。
`,
    );
    writeRel(
      bundleDir,
      'wiki/match-heading.md',
      `---
type: method
title: 通用方法三
status: active
authority: synthesized
---

# 通用方法三

## Nebula 执行要点

通用说明。
`,
    );
    writeRel(
      bundleDir,
      'wiki/match-body.md',
      `---
type: method
title: 通用方法四
status: active
authority: synthesized
---

# 通用方法四

通用说明。

## 背景

正文中仅出现一次 nebula 概念。
`,
    );

    writeRel(
      bundleDir,
      'wiki/match-pitfalls.md',
      `---
type: method
title: 通用方法五
status: active
authority: synthesized
---

# 通用方法五

通用说明。

## 误用红线
不要误用 nebula 指标。
`,
    );
    writeRel(
      bundleDir,
      'wiki/match-structure.md',
      `---
type: method
title: 通用方法六
status: active
authority: synthesized
---

# 通用方法六

通用说明。

## 页面表达结构
P1 用 nebula 对比矩阵收口。
`,
    );

    // Equivalent pair differing ONLY in authority (human vs synthesized)
    writeRel(
      bundleDir,
      'wiki/tie-synth.md',
      `---
type: pattern
title: Quartz 双轨推演法
status: active
authority: synthesized
applies_to: [bypage]
---

# Quartz 双轨推演法

核心内容完全一致。
`,
    );
    writeRel(
      bundleDir,
      'wiki/tie-human.md',
      `---
type: pattern
title: Quartz 双轨推演法
status: active
authority: human
applies_to: [bypage]
---

# Quartz 双轨推演法

核心内容完全一致。
`,
    );

    // Short ASCII boundary check: "AI" should match "AI策略" and NOT "detail"
    writeRel(
      bundleDir,
      'wiki/short-ai-hit.md',
      `---
type: heuristic
title: AI策略清单
status: active
authority: synthesized
---

# AI策略清单

使用 AI 工具辅助复盘。
`,
    );
    writeRel(
      bundleDir,
      'wiki/retail-detail-manual.md',
      `---
type: heuristic
title: Retail Detail Manual
status: active
authority: synthesized
---

# Retail Detail Manual

Check every detail and email chain carefully.
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [match-title](wiki/match-title.md)
- [match-alias](wiki/match-alias.md)
- [match-tag](wiki/match-tag.md)
- [match-heading](wiki/match-heading.md)
- [match-pitfalls](wiki/match-pitfalls.md)
- [match-structure](wiki/match-structure.md)
- [match-body](wiki/match-body.md)
- [tie-synth](wiki/tie-synth.md)
- [tie-human](wiki/tie-human.md)
- [short-ai-hit](wiki/short-ai-hit.md)
- [retail-detail-manual](wiki/retail-detail-manual.md)
`,
    );

    // 1. Weighted field ranking order
    const fieldRes = runCli(
      ['query', 'nebula', '--wiki-dir', bundleDir, '--limit', '10'],
      { configPath: sb.configPath },
    );
    assert.equal(fieldRes.status, 0, fieldRes.stderr);
    const rankedPaths = fieldRes.json.results.map((r) => r.rel_path);
    assert.deepEqual(rankedPaths, [
      'wiki/match-title.md',
      'wiki/match-alias.md',
      'wiki/match-tag.md',
      'wiki/match-heading.md',
      'wiki/match-pitfalls.md',
      'wiki/match-structure.md',
      'wiki/match-body.md',
    ]);
    assert.ok(fieldRes.json.results[0].score > fieldRes.json.results[1].score);
    assert.ok(fieldRes.json.results[1].score > fieldRes.json.results[2].score);
    assert.ok(fieldRes.json.results[2].score > fieldRes.json.results[3].score);
    assert.ok(fieldRes.json.results[3].score > fieldRes.json.results[4].score);
    assert.equal(fieldRes.json.results[4].score, fieldRes.json.results[5].score);
    assert.ok(fieldRes.json.results[5].score > fieldRes.json.results[6].score);
    assert.ok(fieldRes.json.results[4].matched_fields.includes('pitfalls'));
    assert.ok(fieldRes.json.results[5].matched_fields.includes('pageStructure'));

    // 2. Equivalent keyword match: human strictly beats synthesized
    const tieKeyword = runCli(
      ['query', 'Quartz', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(tieKeyword.status, 0, tieKeyword.stderr);
    assert.deepEqual(
      tieKeyword.json.results.map((r) => r.rel_path),
      ['wiki/tie-human.md', 'wiki/tie-synth.md'],
    );
    assert.ok(tieKeyword.json.results[0].score > tieKeyword.json.results[1].score);

    // 3. Equivalent filter-only query: human strictly beats synthesized
    const tieFilter = runCli(
      ['query', '--applies-to', 'bypage', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(tieFilter.status, 0, tieFilter.stderr);
    assert.deepEqual(
      tieFilter.json.results.map((r) => r.rel_path),
      ['wiki/tie-human.md', 'wiki/tie-synth.md'],
    );

    // 4. Short ASCII token boundary: "AI" hits short-ai-hit and does NOT match "detail"/"email"
    const aiRes = runCli(
      ['query', 'AI', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(aiRes.status, 0, aiRes.stderr);
    assert.deepEqual(
      aiRes.json.results.map((r) => r.rel_path),
      ['wiki/short-ai-hit.md'],
    );
  } finally {
    sb.cleanup();
  }
});

test('filters (--type, --applies-to, --limit, --include-cases, --include-archived) and default retirement exclusion', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'filter-bundle');

    writeRel(
      bundleDir,
      'cases/case-cobalt.md',
      `---
type: case
title: Cobalt 案例复盘
status: active
authority: synthesized
raw_sources:
  - cobalt.pdf
---

# Cobalt 案例复盘

记录 Cobalt 项目的实战背景。
`,
    );
    writeRel(
      bundleDir,
      'wiki/active-platform.md',
      `---
type: platform
title: Cobalt 平台投放法
status: active
authority: human
applies_to: [proposal, bypage]
sources:
  - cases/case-cobalt.md
---

# Cobalt 平台投放法

关联 [旧归档](archived-method.md)。
`,
    );
    writeRel(
      bundleDir,
      'wiki/draft-pattern.md',
      `---
type: pattern
title: Cobalt 页序模式
status: draft
authority: synthesized
applies_to: [bypage]
sources:
  - cases/case-cobalt.md
---

# Cobalt 页序模式

页序结构说明。
`,
    );
    writeRel(
      bundleDir,
      'wiki/archived-method.md',
      `---
type: method
title: Cobalt 已归档旧法
status: archived
authority: human
applies_to: [proposal]
---

# Cobalt 已归档旧法

已被淘汰的 Cobalt 打法。
`,
    );
    writeRel(
      bundleDir,
      'wiki/superseded-method.md',
      `---
type: method
title: Cobalt 被取代旧法
status: superseded
authority: synthesized
applies_to: [proposal]
---

# Cobalt 被取代旧法

已被新版取代的 Cobalt 打法。
`,
    );
    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [active-platform](wiki/active-platform.md)
- [draft-pattern](wiki/draft-pattern.md)
`,
    );
    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index

- [archived-method](wiki/archived-method.md)
- [superseded-method](wiki/superseded-method.md)
`,
    );

    // 1. Default excludes cases, archived, superseded (from BOTH results AND neighbors)
    const defRes = runCli(['query', 'Cobalt', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(defRes.status, 0, defRes.stderr);
    const defPaths = defRes.json.results.map((r) => r.rel_path);
    assert.deepEqual(defPaths, ['wiki/active-platform.md', 'wiki/draft-pattern.md']);
    for (const item of defRes.json.results) {
      assert.ok(
        !item.neighbors.some((n) => n.status === 'archived' || n.status === 'superseded'),
        `Retired page leaked into default neighbors: ${JSON.stringify(item.neighbors)}`,
      );
      assert.ok(
        !item.neighbors.some((n) => n.rel_path.startsWith('cases/')),
        `Case page leaked into default neighbors: ${JSON.stringify(item.neighbors)}`,
      );
    }

    // 2. --include-archived includes archived & superseded in results AND neighbors
    const archRes = runCli(
      ['query', 'Cobalt', '--include-archived', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(archRes.status, 0, archRes.stderr);
    const archPaths = new Set(archRes.json.results.map((r) => r.rel_path));
    assert.ok(archPaths.has('wiki/archived-method.md'));
    assert.ok(archPaths.has('wiki/superseded-method.md'));
    assert.ok(!archPaths.has('cases/case-cobalt.md'));
    const activePlatformHit = archRes.json.results.find((r) => r.rel_path === 'wiki/active-platform.md');
    assert.ok(
      activePlatformHit.neighbors.some((n) => n.rel_path === 'wiki/archived-method.md'),
      'Expected archived neighbor when --include-archived is set',
    );

    // 3. --include-cases includes cases/ in results
    const caseRes = runCli(
      ['query', 'Cobalt', '--include-cases', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(caseRes.status, 0, caseRes.stderr);
    const caseHit = caseRes.json.results.find((r) => r.rel_path === 'cases/case-cobalt.md');
    assert.ok(caseHit, 'Expected cases/case-cobalt.md in results when --include-cases is set');
    assert.equal(caseHit.layer, 'cases');

    // 4. --type standalone filter (case-insensitive)
    const typeRes = runCli(['query', '--type', 'Platform', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(typeRes.status, 0, typeRes.stderr);
    assert.deepEqual(typeRes.json.results.map((r) => r.rel_path), ['wiki/active-platform.md']);

    // 5. --applies-to standalone filter + --limit
    const appliesRes = runCli(
      ['query', '--applies-to', 'bypage', '--limit', '1', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(appliesRes.status, 0, appliesRes.stderr);
    assert.equal(appliesRes.json.total_matches, 2);
    assert.equal(appliesRes.json.returned, 1);
    assert.equal(appliesRes.json.results.length, 1);
    // Human-verified active-platform ranks first over draft-pattern
    assert.equal(appliesRes.json.results[0].rel_path, 'wiki/active-platform.md');
  } finally {
    sb.cleanup();
  }
});

test('bidirectional 1-2 hop graph expansion, deduplication, and relation labels (links_to / linked_by / source_case)', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'graph-bundle');

    writeRel(
      bundleDir,
      'cases/case-origin.md',
      `---
type: case
title: 起源案例
status: active
authority: synthesized
raw_sources:
  - origin.pdf
---

# 起源案例

提炼自本案：[核心枢纽](../wiki/hub.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/hub.md',
      `---
type: method
title: 核心枢纽 AnchorHub
status: active
authority: human
sources:
  - cases/case-origin.md
---

# 核心枢纽 AnchorHub

## 误用红线
不要跳过验证。

指向出链：[一跳出链](hop1-out.md)
指向已归档：[已退场邻居](retired-node.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/hop1-out.md',
      `---
type: pattern
title: 一跳出链
status: active
authority: synthesized
---

# 一跳出链

互链回枢纽：[核心枢纽](hub.md)
继续指向二跳：[二跳叶子](hop2-leaf.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/hop1-in.md',
      `---
type: heuristic
title: 一跳入链
status: active
authority: synthesized
---

# 一跳入链

反向指向枢纽：[核心枢纽](hub.md)
同样指向二跳形成菱形路径：[二跳叶子](hop2-leaf.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/hop2-leaf.md',
      `---
type: platform
title: 二跳叶子
status: active
authority: human
---

# 二跳叶子

位于 2 跳距离的方法页。
`,
    );

    writeRel(
      bundleDir,
      'wiki/hop2-backlinker.md',
      `---
type: domain-craft
title: 二跳反向入链
status: active
authority: synthesized
---

# 二跳反向入链

反向指向一跳入链：[一跳入链](hop1-in.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/retired-node.md',
      `---
type: method
title: 已退场邻居
status: archived
authority: synthesized
---

# 已退场邻居

已归档，默认不应进入邻居展开。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [hub](wiki/hub.md)
- [hop1-out](wiki/hop1-out.md)
- [hop1-in](wiki/hop1-in.md)
- [hop2-leaf](wiki/hop2-leaf.md)
- [hop2-backlinker](wiki/hop2-backlinker.md)
`,
    );
    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index

- [retired-node](wiki/retired-node.md)
`,
    );

    // 1. --hops 0 -> no neighbors
    const hop0 = runCli(['query', 'AnchorHub', '--hops', '0', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(hop0.status, 0, hop0.stderr);
    assert.equal(hop0.json.results[0].rel_path, 'wiki/hub.md');
    assert.deepEqual(hop0.json.results[0].neighbors, []);

    // 2. --hops 1 (default) -> bidirectional links_to + linked_by, deduplicated, no hop2 / no cases / no retired
    const hop1 = runCli(['query', 'AnchorHub', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(hop1.status, 0, hop1.stderr);
    const n1 = hop1.json.results[0].neighbors;
    assert.equal(n1.length, 2, `Expected exactly 2 hop-1 neighbors, got: ${JSON.stringify(n1)}`);
    const byPath1 = new Map(n1.map((n) => [n.rel_path, n]));
    assert.equal(byPath1.get('wiki/hop1-out.md')?.hop, 1);
    assert.equal(byPath1.get('wiki/hop1-out.md')?.relation, 'links_to');
    assert.equal(byPath1.get('wiki/hop1-in.md')?.hop, 1);
    assert.equal(byPath1.get('wiki/hop1-in.md')?.relation, 'linked_by');
    assert.ok(!byPath1.has('wiki/hub.md'), 'Must not include self as neighbor');
    assert.ok(!byPath1.has('wiki/hop2-leaf.md'), 'Must not include hop-2 when hops=1');
    assert.ok(!byPath1.has('wiki/retired-node.md'), 'Must not include archived neighbor by default');
    assert.ok(!byPath1.has('cases/case-origin.md'), 'Must not include case neighbor without --include-cases');

    // 3. --hops 2 -> includes hop2-leaf deduplicated (despite diamond path) AND hop2-backlinker (linked_by)
    const hop2 = runCli(['query', 'AnchorHub', '--hops', '2', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(hop2.status, 0, hop2.stderr);
    const n2 = hop2.json.results[0].neighbors;
    const leafMatches = n2.filter((n) => n.rel_path === 'wiki/hop2-leaf.md');
    assert.equal(leafMatches.length, 1, `Expected hop2-leaf exactly once, got: ${JSON.stringify(n2)}`);
    assert.equal(leafMatches[0].hop, 2);
    assert.equal(leafMatches[0].relation, 'links_to');
    const backlinkerMatches = n2.filter((n) => n.rel_path === 'wiki/hop2-backlinker.md');
    assert.equal(backlinkerMatches.length, 1, `Expected hop2-backlinker once, got: ${JSON.stringify(n2)}`);
    assert.equal(backlinkerMatches[0].hop, 2);
    assert.equal(backlinkerMatches[0].relation, 'linked_by');
    assert.equal(new Set(n2.map((n) => n.rel_path)).size, n2.length, 'Neighbors must be deduplicated');

    // 4. --hops 1 --include-cases -> source_case MUST be labeled 'source_case' even when case also backlinks to hub!
    const withCases = runCli(
      ['query', 'AnchorHub', '--hops', '1', '--include-cases', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(withCases.status, 0, withCases.stderr);
    const hubHit = withCases.json.results.find((r) => r.rel_path === 'wiki/hub.md');
    const caseNeighbor = hubHit.neighbors.filter((n) => n.rel_path === 'cases/case-origin.md');
    assert.equal(caseNeighbor.length, 1, `Expected case-origin once, got: ${JSON.stringify(hubHit.neighbors)}`);
    assert.equal(caseNeighbor[0].hop, 1);
    assert.equal(caseNeighbor[0].relation, 'source_case');
  } finally {
    sb.cleanup();
  }
});

test('freshness signaling (stale, needs_human_review, freshness_note), --today / PLANNERS_METHODS_TODAY, and --text output', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'freshness-bundle');

    writeRel(
      bundleDir,
      'wiki/stale-human.md',
      `---
type: platform
title: FreshProbe 过期人类权威页
status: active
authority: human
last_verified: 2026-01-01
stale_after: 2026-06-01
---

# FreshProbe 过期人类权威页

## 误用红线
严禁机械照搬历史投放配比。

## 页面表达结构
P1 复盘失效原因 → P2 新平台机制 → P3 调整动作。

关联 [FreshProbe 过期模型草稿](stale-synth.md)。
`,
    );

    writeRel(
      bundleDir,
      'wiki/stale-synth.md',
      `---
type: method
title: FreshProbe 过期模型草稿
status: draft
authority: synthesized
stale_after: 2026-06-01
---

# FreshProbe 过期模型草稿

模型自动归纳的草稿。
`,
    );

    writeRel(
      bundleDir,
      'wiki/fresh-human.md',
      `---
type: method
title: FreshProbe 未过期人类页
status: active
authority: human
last_verified: 2026-05-01
stale_after: 2026-12-31
---

# FreshProbe 未过期人类页

仍在有效期内。
`,
    );

    writeRel(
      bundleDir,
      'wiki/retired-old.md',
      `---
type: method
title: FreshProbe 已归档旧页
status: archived
authority: human
stale_after: 2020-01-01
---

# FreshProbe 已归档旧页

早已退场。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [stale-human](wiki/stale-human.md)
- [stale-synth](wiki/stale-synth.md)
- [fresh-human](wiki/fresh-human.md)
`,
    );
    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index

- [retired-old](wiki/retired-old.md)
`,
    );

    // 1. Exact boundary date (stale_after === today): NOT stale yet (aligned with check.mjs `< today`)
    const boundaryRes = runCli(
      ['query', 'FreshProbe', '--wiki-dir', bundleDir, '--today', '2026-06-01'],
      { configPath: sb.configPath },
    );
    assert.equal(boundaryRes.status, 0, boundaryRes.stderr);
    assert.equal(boundaryRes.json.as_of, '2026-06-01');
    for (const item of boundaryRes.json.results) {
      assert.equal(item.stale, false, `Expected ${item.rel_path} not stale on exact stale_after date`);
      assert.equal(item.needs_human_review, false);
      assert.equal(item.freshness_note, null);
    }

    // 2. One day after stale_after via PLANNERS_METHODS_TODAY env var
    const envStaleRes = runCli(
      ['query', 'FreshProbe', '--include-archived', '--wiki-dir', bundleDir],
      { configPath: sb.configPath, env: { PLANNERS_METHODS_TODAY: '2026-06-02' } },
    );
    assert.equal(envStaleRes.status, 0, envStaleRes.stderr);
    assert.equal(envStaleRes.json.as_of, '2026-06-02');
    assert.equal(envStaleRes.json.stale_matches, 2);
    assert.equal(envStaleRes.json.human_review_due_matches, 1);
    const byPath = new Map(envStaleRes.json.results.map((r) => [r.rel_path, r]));

    const staleHuman = byPath.get('wiki/stale-human.md');
    assert.equal(staleHuman.stale, true);
    assert.equal(staleHuman.needs_human_review, true);
    assert.ok(staleHuman.freshness_note && staleHuman.freshness_note.includes('2026-06-01'));
    assert.match(staleHuman.freshness_note, /复审|人类权威/);

    // Neighbor freshness should also be surfaced
    const synthNeighbor = staleHuman.neighbors.find((n) => n.rel_path === 'wiki/stale-synth.md');
    assert.ok(synthNeighbor, 'Expected stale-synth neighbor');
    assert.equal(synthNeighbor.stale, true);
    assert.equal(synthNeighbor.needs_human_review, false);

    const staleSynth = byPath.get('wiki/stale-synth.md');
    assert.equal(staleSynth.stale, true);
    assert.equal(staleSynth.needs_human_review, false);
    assert.ok(staleSynth.freshness_note && staleSynth.freshness_note.includes('2026-06-01'));

    const freshHuman = byPath.get('wiki/fresh-human.md');
    assert.equal(freshHuman.stale, false);
    assert.equal(freshHuman.needs_human_review, false);
    assert.equal(freshHuman.freshness_note, null);

    // Retired page is not flagged for active review (aligned with check.mjs)
    const retiredOld = byPath.get('wiki/retired-old.md');
    assert.equal(retiredOld.stale, false);
    assert.equal(retiredOld.needs_human_review, false);
    assert.equal(retiredOld.freshness_note, null);

    // 3. --today CLI flag overrides PLANNERS_METHODS_TODAY env var
    const overrideRes = runCli(
      ['query', 'FreshProbe', '--wiki-dir', bundleDir, '--today', '2026-05-15'],
      { configPath: sb.configPath, env: { PLANNERS_METHODS_TODAY: '2026-06-02' } },
    );
    assert.equal(overrideRes.status, 0, overrideRes.stderr);
    assert.equal(overrideRes.json.as_of, '2026-05-15');
    assert.ok(overrideRes.json.results.every((r) => r.stale === false));

    // 4. --text output surfaces freshness_note, NEEDS_HUMAN_REVIEW / STALE, pitfalls, page_structure, and neighbors
    const textRes = runCli(
      ['query', 'FreshProbe', '--wiki-dir', bundleDir, '--today', '2026-06-02', '--text'],
      { configPath: sb.configPath },
    );
    assert.equal(textRes.status, 0, textRes.stderr);
    assert.match(textRes.stdout, /NEEDS_HUMAN_REVIEW/);
    assert.match(textRes.stdout, /STALE/);
    assert.match(textRes.stdout, /2026-06-01/);
    assert.match(textRes.stdout, /严禁机械照搬历史投放配比/);
    assert.match(textRes.stdout, /P1 复盘失效原因/);
    assert.match(textRes.stdout, /links_to/);
    assert.match(textRes.stdout, /wiki\/stale-synth\.md/);

    // 5. --text on zero matches succeeds cleanly
    const emptyText = runCli(
      ['query', 'totally-nonexistent-term-xyz', '--wiki-dir', bundleDir, '--text'],
      { configPath: sb.configPath },
    );
    assert.equal(emptyText.status, 0, emptyText.stderr);
    assert.match(emptyText.stdout, /0\/0/);
  } finally {
    sb.cleanup();
  }
});

test('--optional graceful unconfigured mode, three-layer bundle discovery on query, and strict exit 2 diagnostics', () => {
  const sb = makeSandbox();
  try {
    // 1. Unconfigured with --optional -> exit 0, configured: false, results: []
    const optKeyword = runCli(['query', '定位', '--optional'], { configPath: sb.configPath });
    assert.equal(optKeyword.status, 0, optKeyword.stderr);
    assert.equal(optKeyword.json?.ok, true);
    assert.equal(optKeyword.json?.configured, false);
    assert.deepEqual(optKeyword.json?.results, []);
    assert.equal(optKeyword.json?.total_matches, 0);
    assert.equal(optKeyword.json?.returned, 0);
    assert.ok(optKeyword.json?.hint);

    const optFilter = runCli(['query', '--applies-to', 'bypage', '--optional'], { configPath: sb.configPath });
    assert.equal(optFilter.status, 0, optFilter.stderr);
    assert.equal(optFilter.json?.ok, true);
    assert.equal(optFilter.json?.configured, false);
    assert.deepEqual(optFilter.json?.results, []);

    const optText = runCli(['query', '定位', '--optional', '--text'], { configPath: sb.configPath });
    assert.equal(optText.status, 0, optText.stderr);
    assert.match(optText.stdout, /SKIPPED/);

    // 2. Broken / deleted bundle pointer with --optional -> still graceful exit 0
    const brokenOpt = runCli(
      ['query', '定位', '--optional'],
      { configPath: sb.configPath, env: { PLANNERS_METHODS_DIR: join(sb.dir, 'deleted-bundle') } },
    );
    assert.equal(brokenOpt.status, 0, brokenOpt.stderr);
    assert.equal(brokenOpt.json?.ok, true);
    assert.equal(brokenOpt.json?.configured, false);
    assert.deepEqual(brokenOpt.json?.results, []);

    // 3. Unconfigured WITHOUT --optional -> exit 2 with stderr diagnostic
    const reqUnconfigured = runCli(['query', '定位'], { configPath: sb.configPath });
    assert.equal(reqUnconfigured.status, 2);
    assert.ok(reqUnconfigured.stderr.trim().length > 0);

    // 4. Three-layer bundle discovery works for query itself (config < env < flag)
    const bundleCfg = initTempBundle(sb, 'query-cfg');
    const bundleEnv = initTempBundle(sb, 'query-env');
    writeRel(bundleCfg, 'wiki/only-cfg.md', '---\ntype: method\ntitle: OnlyInConfig\nstatus: active\n---\n\n# OnlyInConfig\n');
    writeRel(bundleCfg, 'index.md', '# Index\n\n- [OnlyInConfig](wiki/only-cfg.md)\n');
    writeRel(bundleEnv, 'wiki/only-env.md', '---\ntype: method\ntitle: OnlyInEnv\nstatus: active\n---\n\n# OnlyInEnv\n');
    writeRel(bundleEnv, 'index.md', '# Index\n\n- [OnlyInEnv](wiki/only-env.md)\n');
    assert.equal(runCli(['use', bundleCfg], { configPath: sb.configPath }).status, 0);

    const qFromCfg = runCli(['query', 'OnlyInConfig'], { configPath: sb.configPath });
    assert.equal(qFromCfg.status, 0, qFromCfg.stderr);
    assert.equal(qFromCfg.json.results.length, 1);

    const qFromEnv = runCli(['query', 'OnlyInEnv'], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_DIR: bundleEnv },
    });
    assert.equal(qFromEnv.status, 0, qFromEnv.stderr);
    assert.equal(qFromEnv.json.results.length, 1);

    const qFromFlag = runCli(['query', '品类升级', '--wiki-dir', STARTER_DIR], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_DIR: bundleEnv },
    });
    assert.equal(qFromFlag.status, 0, qFromFlag.stderr);
    assert.equal(qFromFlag.json.wiki_dir, STARTER_DIR);
    assert.ok(qFromFlag.json.results.length >= 1);

    // 5. Invalid flags & missing query/filter ALWAYS exit 2 with clear stderr
    const invalidCases = [
      ['query', '--wiki-dir', STARTER_DIR], // missing query/type/applies-to
      ['query', '--optional'], // missing query/type/applies-to even with --optional!
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--unknown-flag'],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--hops', '3'],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--hops=-1'],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--hops', 'abc'],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--limit', '0'],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--limit', '26'],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--today', 'not-a-date'],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--today', '2026-02-30'],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--type', ''],
      ['query', '定位', '--wiki-dir', STARTER_DIR, '--applies-to', ''],
      ['query', '定位', '--wiki-dir', join(sb.dir, 'nonexistent-dir')],
    ];
    for (const args of invalidCases) {
      const res = runCli(args, { configPath: sb.configPath });
      assert.equal(res.status, 2, `Expected exit 2 for [${args.join(' ')}], got ${res.status} (stdout=${res.stdout})`);
      assert.ok(res.stderr.trim().length > 0, `Expected non-empty stderr for [${args.join(' ')}]`);
    }

    // Invalid PLANNERS_METHODS_TODAY env var also exits 2
    const badEnvToday = runCli(
      ['query', '定位', '--wiki-dir', STARTER_DIR],
      { configPath: sb.configPath, env: { PLANNERS_METHODS_TODAY: '2026-13-01' } },
    );
    assert.equal(badEnvToday.status, 2);
    assert.ok(badEnvToday.stderr.trim().length > 0);

    // query --help exits 0 and documents key options
    const helpRes = runCli(['query', '--help'], { configPath: sb.configPath });
    assert.equal(helpRes.status, 0);
    assert.match(helpRes.stdout, /--hops/);
    assert.match(helpRes.stdout, /--domain/);
    assert.match(helpRes.stdout, /--optional/);
    assert.match(helpRes.stdout, /--today/);
  } finally {
    sb.cleanup();
  }
});

test('v1.1 open labeled query by default, repeatable --domain filtering, domain weighted scoring, source_count, and --text scope/evidence badges', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'domain-query-bundle');

    for (const n of [1, 2, 3]) {
      writeRel(
        bundleDir,
        `cases/case-${n}.md`,
        `---
type: case
title: 实战案例 ${n}
status: active
authority: synthesized
raw_sources:
  - case-${n}.pdf
---

# 实战案例 ${n}
`,
      );
    }

    writeRel(
      bundleDir,
      'wiki/univ-method.md',
      `---
type: method
title: ScopeProbe 通用分析法
status: active
authority: human
sources:
  - cases/case-1.md
  - cases/case-2.md
---

# ScopeProbe 通用分析法

关联：[骨关节品类判断](cat-bone.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/univ-recipe.md',
      `---
type: recipe
title: ScopeProbe 叙事推进配方
status: active
authority: synthesized
---

# ScopeProbe 叙事推进配方

无出处样本的通用叙事配方。
`,
    );

    writeRel(
      bundleDir,
      'wiki/plat-xhs.md',
      `---
type: platform
domain: [小红书]
title: ScopeProbe 小红书投放法
status: active
authority: human
sources:
  - cases/case-1.md
---

# ScopeProbe 小红书投放法

小红书一线打法。
`,
    );

    writeRel(
      bundleDir,
      'wiki/plat-multi.md',
      `---
type: platform
domain: [小红书, 抖音]
title: ScopeProbe 双平台联投法
status: active
authority: human
sources:
  - cases/case-1.md
  - cases/case-2.md
  - cases/case-3.md
---

# ScopeProbe 双平台联投法

双平台联投实践。
`,
    );

    writeRel(
      bundleDir,
      'wiki/plat-dy.md',
      `---
type: platform
domain: [抖音]
title: ScopeProbe 抖音直播打法
status: draft
authority: synthesized
sources:
  - cases/case-2.md
---

# ScopeProbe 抖音直播打法

抖音直播节奏。
`,
    );

    writeRel(
      bundleDir,
      'wiki/cat-bone.md',
      `---
type: category
domain: [大健康-骨关节]
title: ScopeProbe 骨关节品类认知
status: draft
authority: synthesized
sources:
  - cases/case-1.md
---

# ScopeProbe 骨关节品类认知

大健康骨关节实操假设。
`,
    );

    writeRel(
      bundleDir,
      'wiki/cat-outdoor.md',
      `---
type: category
domain: [运动户外]
title: ScopeProbe 运动户外品类认知
status: active
authority: human
sources:
  - cases/case-1.md
  - cases/case-2.md
---

# ScopeProbe 运动户外品类认知

运动户外价格带认知。
`,
    );

    writeRel(
      bundleDir,
      'wiki/plat-unscoped.md',
      `---
type: platform
title: ScopeProbe 未标域平台页
status: draft
authority: synthesized
sources:
  - cases/case-1.md
---

# ScopeProbe 未标域平台页

未填写 domain 的平台页。
`,
    );

    // Weighted domain scoring test pages (weight: 3 -> beats heading 2.5 & body 1, ties with tags 3)
    writeRel(
      bundleDir,
      'wiki/score-domain.md',
      `---
type: category
domain: [VortexDom]
title: 域命中测试页
status: active
authority: synthesized
---

# 域命中测试页

普通内容。
`,
    );
    writeRel(
      bundleDir,
      'wiki/score-heading.md',
      `---
type: method
title: 标题行命中测试页
status: active
authority: synthesized
---

# 标题行命中测试页

## VortexDom 分析要点

普通内容。
`,
    );
    writeRel(
      bundleDir,
      'wiki/score-body.md',
      `---
type: method
title: 正文命中测试页
status: active
authority: synthesized
---

# 正文命中测试页

通用说明。

## 背景

正文提到一次 vortexdom。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [univ-method](wiki/univ-method.md)
- [univ-recipe](wiki/univ-recipe.md)
- [plat-xhs](wiki/plat-xhs.md)
- [plat-multi](wiki/plat-multi.md)
- [plat-dy](wiki/plat-dy.md)
- [cat-bone](wiki/cat-bone.md)
- [cat-outdoor](wiki/cat-outdoor.md)
- [plat-unscoped](wiki/plat-unscoped.md)
- [score-domain](wiki/score-domain.md)
- [score-heading](wiki/score-heading.md)
- [score-body](wiki/score-body.md)
`,
    );

    // 1. Open by default (NO --domain): returns ALL 8 ScopeProbe pages (never hides platform/category)
    const openRes = runCli(['query', 'ScopeProbe', '--limit', '20', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(openRes.status, 0, openRes.stderr);
    assert.equal(openRes.json.total_matches, 8);
    assert.deepEqual(openRes.json.filters.domain, []);

    // Verify domain & source_count on both results and neighbors
    const byPath = new Map(openRes.json.results.map((r) => [r.rel_path, r]));
    assert.deepEqual(byPath.get('wiki/univ-method.md').domain, []);
    assert.equal(byPath.get('wiki/univ-method.md').source_count, 2);
    assert.deepEqual(byPath.get('wiki/plat-multi.md').domain, ['小红书', '抖音']);
    assert.equal(byPath.get('wiki/plat-multi.md').source_count, 3);
    assert.deepEqual(byPath.get('wiki/cat-bone.md').domain, ['大健康-骨关节']);
    assert.equal(byPath.get('wiki/cat-bone.md').source_count, 1);
    assert.equal(byPath.get('wiki/univ-recipe.md').source_count, 0);

    const boneNeighbor = byPath.get('wiki/univ-method.md').neighbors.find((n) => n.rel_path === 'wiki/cat-bone.md');
    assert.ok(boneNeighbor, 'Expected cat-bone neighbor on univ-method');
    assert.deepEqual(boneNeighbor.domain, ['大健康-骨关节']);
    assert.equal(boneNeighbor.source_count, 1);

    // 2. Single --domain filter: keeps universal pages + matching domain pages only
    const outdoorRes = runCli(
      ['query', 'ScopeProbe', '--domain', '运动户外', '--limit', '20', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(outdoorRes.status, 0, outdoorRes.stderr);
    assert.deepEqual(outdoorRes.json.filters.domain, ['运动户外']);
    assert.deepEqual(
      outdoorRes.json.results.map((r) => r.rel_path).sort(),
      ['wiki/cat-outdoor.md', 'wiki/univ-method.md', 'wiki/univ-recipe.md'],
    );

    // 3. Repeatable --domain filter with substring match ("大健康" matches "大健康-骨关节")
    const multiDomRes = runCli(
      ['query', 'ScopeProbe', '--domain', '大健康', '--domain', '小红书', '--limit', '20', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(multiDomRes.status, 0, multiDomRes.stderr);
    assert.deepEqual(multiDomRes.json.filters.domain, ['大健康', '小红书']);
    assert.deepEqual(
      multiDomRes.json.results.map((r) => r.rel_path).sort(),
      [
        'wiki/cat-bone.md',
        'wiki/plat-multi.md',
        'wiki/plat-xhs.md',
        'wiki/univ-method.md',
        'wiki/univ-recipe.md',
      ],
    );

    // 4. Standalone --domain without keywords works; empty --domain exits 2
    const standaloneDom = runCli(['query', '--domain', '运动户外', '--limit', '20', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(standaloneDom.status, 0, standaloneDom.stderr);
    const standaloneSet = new Set(standaloneDom.json.results.map((r) => r.rel_path));
    assert.ok(standaloneSet.has('wiki/cat-outdoor.md'));
    assert.ok(standaloneSet.has('wiki/univ-method.md'));
    assert.ok(!standaloneSet.has('wiki/cat-bone.md'));
    assert.ok(!standaloneSet.has('wiki/plat-xhs.md'));

    const emptyDomErr = runCli(['query', 'ScopeProbe', '--domain', '', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(emptyDomErr.status, 2);
    assert.ok(emptyDomErr.stderr.trim().length > 0);

    // 5. Weighted domain scoring (weight: 3 -> beats heading 2.5 and body 1)
    const domScoreRes = runCli(['query', 'vortexdom', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(domScoreRes.status, 0, domScoreRes.stderr);
    assert.deepEqual(
      domScoreRes.json.results.map((r) => r.rel_path),
      ['wiki/score-domain.md', 'wiki/score-heading.md', 'wiki/score-body.md'],
    );
    assert.ok(domScoreRes.json.results[0].matched_fields.includes('domain'));
    assert.ok(domScoreRes.json.results[0].score > domScoreRes.json.results[1].score);
    assert.ok(domScoreRes.json.results[1].score > domScoreRes.json.results[2].score);

    // 6. formatQueryText (--text) renders scope & evidence count badges cleanly
    const textRes = runCli(
      ['query', 'ScopeProbe', '--limit', '20', '--wiki-dir', bundleDir, '--text'],
      { configPath: sb.configPath },
    );
    assert.equal(textRes.status, 0, textRes.stderr);
    assert.match(textRes.stdout, /\[category · 大健康-骨关节 \| synthesized \| draft \| 1案样本\]/);
    assert.match(textRes.stdout, /\[method \| human \| active \| 2案验证\]/);
    assert.match(textRes.stdout, /\[platform · 小红书\/抖音 \| human \| active \| 3案验证\]/);
    assert.match(textRes.stdout, /\[recipe \| synthesized \| active\]/);

    const filteredText = runCli(
      ['query', 'ScopeProbe', '--domain', '大健康', '--wiki-dir', bundleDir, '--text'],
      { configPath: sb.configPath },
    );
    assert.equal(filteredText.status, 0, filteredText.stderr);
    assert.match(filteredText.stdout, /domain=大健康/);
  } finally {
    sb.cleanup();
  }
});

test('v1.2 domain/tag admission gate excludes body/summary/pitfalls/headings/appliesTo-only scoped pages when --domain is omitted', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'admission-gate-bundle');

    writeRel(
      bundleDir,
      'wiki/method-cold-start.md',
      `---
type: method
title: 新锐消费品冷启动打法
status: active
authority: human
applies_to: [proposal]
tags: [冷启动, 增长]
---

# 新锐消费品冷启动打法

## 核心判断
先锁定高势能单点场景完成冷启动，再放大投放。
`,
    );

    writeRel(
      bundleDir,
      'wiki/recipe-launch.md',
      `---
type: recipe
title: 红海新品上市叙事配方
status: active
authority: synthesized
applies_to: [proposal]
tags: [新品上市, 冷启动]
---

# 红海新品上市叙事配方

围绕冷启动窗口组织四步论证主线。
`,
    );

    // Long category page stuffed with generic buzzwords ONLY in summary/headings/pitfalls/body/applies_to
    writeRel(
      bundleDir,
      'wiki/cat-outdoor.md',
      `---
type: category
domain: [运动户外]
title: 运动户外品类认知
status: active
authority: human
applies_to: [proposal]
tags: [运动户外, 冲锋衣]
summary: 讨论小红书冷启动与功能饮料跨界人群调研方法
---

# 运动户外品类认知

## 小红书冷启动节奏

## 误用红线
做小红书冷启动不要照搬功能饮料的投放节奏，冷启动失败多源于盲目铺量。

## 正文细节
小红书冷启动、功能饮料对比、小红书冷启动实操、冷启动复盘、小红书冷启动转化、功能饮料冷启动案例。
`,
    );

    // Unrelated platform page mentioning 小红书 and 冷启动 only in body
    writeRel(
      bundleDir,
      'wiki/plat-douyin.md',
      `---
type: platform
domain: [抖音]
title: 抖音直播转化节奏
status: active
authority: human
applies_to: [proposal]
tags: [抖音, 直播]
---

# 抖音直播转化节奏

相比小红书冷启动，抖音冷启动更依赖直播间即时转化。小红书冷启动只做前置蓄水，功能饮料冷启动亦然。
`,
    );

    // Non-platform/non-category page with explicit non-empty domain -> NOT gated by platform/category admission gate
    writeRel(
      bundleDir,
      'wiki/scoped-appliance-method.md',
      `---
type: method
domain: [大家电]
title: 大家电线下巡店诊断
status: active
authority: human
applies_to: [proposal]
tags: [大家电, 线下渠道]
---

# 大家电线下巡店诊断

在讨论小红书冷启动与功能饮料冷启动时，大家电线下巡店有完全不同的节奏。冷启动、冷启动、冷启动。
`,
    );

    // Domain-tagged case note whose match lives ONLY in body text -> --include-cases must NOT gate cases/ notes
    writeRel(
      bundleDir,
      'cases/case-beverage-body-only.md',
      `---
type: case
domain: [功能饮料]
title: 某新锐品牌复盘底稿
status: active
authority: synthesized
raw_sources:
  - beverage-review.pdf
---

# 某新锐品牌复盘底稿

正文中记录了电解质冷启动复盘与小红书冷启动的实操转折。
`,
    );

    // Category page whose English filename slug contains "category" and "home" (and body mentions both),
    // but title/aliases/domain/tags contain NEITHER "home" nor "category" -> MUST be rejected by admission gate!
    writeRel(
      bundleDir,
      'wiki/category-home-demo.md',
      `---
type: category
domain: [卫浴厨电]
title: 卫浴选购心智认知
aliases: [厨卫决策链路]
status: active
authority: human
applies_to: [proposal]
tags: [卫浴, 装企渠道]
---

# 卫浴选购心智认知

正文中顺带提及 home 场景与 category 心智扩展，但标题、别名、领域与标签均不含英文词。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [method-cold-start](wiki/method-cold-start.md)
- [recipe-launch](wiki/recipe-launch.md)
- [cat-outdoor](wiki/cat-outdoor.md)
- [plat-douyin](wiki/plat-douyin.md)
- [scoped-appliance-method](wiki/scoped-appliance-method.md)
- [category-home-demo](wiki/category-home-demo.md)
`,
    );

    // 1. Natural language query without --domain: body/summary/headings/pitfalls-only platform/category pages MUST be excluded,
    //    while non-platform/category pages (including domain-tagged method pages) are NOT gated
    const res = runCli(
      ['query', '新锐功能饮料如何做小红书冷启动', '--limit', '10', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(res.status, 0, res.stderr);
    const hitPaths = res.json.results.map((r) => r.rel_path);
    assert.ok(hitPaths.includes('wiki/method-cold-start.md'), `Expected universal method page in results: ${hitPaths}`);
    assert.ok(hitPaths.includes('wiki/recipe-launch.md'), `Expected universal recipe page in results: ${hitPaths}`);
    assert.ok(hitPaths.includes('wiki/scoped-appliance-method.md'), `Non-platform/category method page must NOT be gated: ${hitPaths}`);
    assert.ok(!hitPaths.includes('wiki/cat-outdoor.md'), `Unrelated category page leaked via body/summary/headings/pitfalls: ${hitPaths}`);
    assert.ok(!hitPaths.includes('wiki/plat-douyin.md'), `Unrelated platform page leaked via body: ${hitPaths}`);

    // 2. Query matching ONLY applies_to ("proposal") without --domain MUST NOT admit platform/category pages
    const appliesKeywordRes = runCli(
      ['query', 'proposal', '--limit', '10', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(appliesKeywordRes.status, 0, appliesKeywordRes.stderr);
    const appliesHitPaths = appliesKeywordRes.json.results.map((r) => r.rel_path);
    assert.ok(appliesHitPaths.includes('wiki/method-cold-start.md'));
    assert.ok(appliesHitPaths.includes('wiki/recipe-launch.md'));
    assert.ok(appliesHitPaths.includes('wiki/scoped-appliance-method.md'));
    assert.ok(!appliesHitPaths.includes('wiki/cat-outdoor.md'), `Scoped category page leaked via applies_to: ${appliesHitPaths}`);
    assert.ok(!appliesHitPaths.includes('wiki/plat-douyin.md'), `Scoped platform page leaked via applies_to: ${appliesHitPaths}`);

    // 3. Filename slug / conceptId words ("home", "category") must NOT sneak category-home-demo.md past the admission gate
    for (const slugWord of ['home', 'category']) {
      const slugRes = runCli(
        ['query', slugWord, '--limit', '10', '--wiki-dir', bundleDir],
        { configPath: sb.configPath },
      );
      assert.equal(slugRes.status, 0, slugRes.stderr);
      const slugPaths = slugRes.json.results.map((r) => r.rel_path);
      assert.ok(
        !slugPaths.includes('wiki/category-home-demo.md'),
        `category-home-demo.md leaked past admission gate via conceptId slug for "${slugWord}": ${slugPaths}`,
      );
    }

    // 4. --include-cases must NOT gate cases/ notes even when a case note carries a domain field and matches body text only
    const caseBodyRes = runCli(
      ['query', '电解质冷启动复盘', '--include-cases', '--limit', '10', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(caseBodyRes.status, 0, caseBodyRes.stderr);
    const caseBodyPaths = caseBodyRes.json.results.map((r) => r.rel_path);
    assert.ok(
      caseBodyPaths.includes('cases/case-beverage-body-only.md'),
      `Expected domain-tagged case note body match with --include-cases, got: ${caseBodyPaths}`,
    );
  } finally {
    sb.cleanup();
  }
});

test('v1.2 admission gate admits title/aliases/domain/tags matches, honors explicit --domain & filter-only bypass, and ignores wiki/ path prefix', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'admission-positive-bundle');

    writeRel(
      bundleDir,
      'cases/case-xhs-1.md',
      `---
type: case
title: 小红书案例一
status: active
authority: synthesized
raw_sources: [xhs-1.pdf]
---

# 小红书案例一
`,
    );

    writeRel(
      bundleDir,
      'wiki/plat-xhs-loop.md',
      `---
type: platform
domain: [小红书]
title: 社区内容种草节奏
aliases: [笔记心智链路]
tags: [双列流, 搜索承接]
status: active
authority: human
applies_to: [proposal]
sources:
  - cases/case-xhs-1.md
---

# 社区内容种草节奏

讨论功能饮料冷启动时的内容与搜索联动。
`,
    );

    writeRel(
      bundleDir,
      'wiki/cat-outdoor.md',
      `---
type: category
domain: [运动户外]
title: 硬壳机能服饰认知
aliases: [冲锋衣赛道]
tags: [防晒衣, 露营]
status: active
authority: human
applies_to: [proposal]
---

# 硬壳机能服饰认知

正文中顺带提及冷启动与 wiki 知识沉淀机制。
`,
    );

    writeRel(
      bundleDir,
      'wiki/method-generic.md',
      `---
type: method
title: 通用冷启动诊断法
status: active
authority: synthesized
applies_to: [proposal]
---

# 通用冷启动诊断法

适用于跨行业冷启动与 wiki 梳理。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [plat-xhs-loop](wiki/plat-xhs-loop.md)
- [cat-outdoor](wiki/cat-outdoor.md)
- [method-generic](wiki/method-generic.md)
`,
    );

    // 1. Domain match admits plat-xhs-loop (title does NOT mention 小红书), while excluding cat-outdoor
    const domHit = runCli(
      ['query', '新锐功能饮料如何做小红书冷启动', '--wiki-dir', bundleDir, '--text'],
      { configPath: sb.configPath },
    );
    assert.equal(domHit.status, 0, domHit.stderr);
    assert.match(domHit.stdout, /\[platform · 小红书 \| human \| active \| 1案样本\]/);
    assert.ok(!domHit.stdout.includes('wiki/cat-outdoor.md'));

    // 2. Title match admits cat-outdoor
    const titleHit = runCli(['query', '硬壳机能', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(titleHit.status, 0, titleHit.stderr);
    assert.deepEqual(titleHit.json.results.map((r) => r.rel_path), ['wiki/cat-outdoor.md']);

    // 3. Aliases match admits cat-outdoor and plat-xhs-loop
    const aliasHit = runCli(['query', '冲锋衣赛道', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(aliasHit.status, 0, aliasHit.stderr);
    assert.deepEqual(aliasHit.json.results.map((r) => r.rel_path), ['wiki/cat-outdoor.md']);

    // 4. Tags match admits cat-outdoor
    const tagHit = runCli(['query', '防晒衣', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(tagHit.status, 0, tagHit.stderr);
    assert.deepEqual(tagHit.json.results.map((r) => r.rel_path), ['wiki/cat-outdoor.md']);

    // 5. Querying "wiki" must NOT falsely admit cat-outdoor via its wiki/ directory prefix in conceptId
    const wikiPrefixRes = runCli(['query', 'wiki', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(wikiPrefixRes.status, 0, wikiPrefixRes.stderr);
    assert.deepEqual(wikiPrefixRes.json.results.map((r) => r.rel_path), ['wiki/method-generic.md']);

    // 6. Explicit --domain bypasses the admission gate so body-only match "冷启动" admits cat-outdoor
    const explicitDomRes = runCli(
      ['query', '冷启动', '--domain', '运动户外', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(explicitDomRes.status, 0, explicitDomRes.stderr);
    assert.deepEqual(
      explicitDomRes.json.results.map((r) => r.rel_path).sort(),
      ['wiki/cat-outdoor.md', 'wiki/method-generic.md'],
    );

    // 7. Filter-only queries (terms.length === 0) are NOT blocked by the admission gate
    const filterTypeRes = runCli(['query', '--type', 'category', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(filterTypeRes.status, 0, filterTypeRes.stderr);
    assert.deepEqual(filterTypeRes.json.results.map((r) => r.rel_path), ['wiki/cat-outdoor.md']);

    const filterAppliesRes = runCli(['query', '--applies-to', 'proposal', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(filterAppliesRes.status, 0, filterAppliesRes.stderr);
    assert.deepEqual(
      filterAppliesRes.json.results.map((r) => r.rel_path).sort(),
      ['wiki/cat-outdoor.md', 'wiki/method-generic.md', 'wiki/plat-xhs-loop.md'],
    );
  } finally {
    sb.cleanup();
  }
});

test('v1.2 default neighbor cap (top 5) and priority sorting (hop -> relation -> domain alignment -> human authority -> rel_path)', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'neighbor-cap-bundle');

    writeRel(
      bundleDir,
      'cases/case-xhs.md',
      `---
type: case
title: 小红书起源案例
status: active
authority: synthesized
raw_sources: [xhs-origin.pdf]
---

# 小红书起源案例
`,
    );

    writeRel(
      bundleDir,
      'wiki/plat-xhs-hub.md',
      `---
type: platform
domain: [小红书]
title: XhsHub 小红书中心节点
status: active
authority: human
sources:
  - cases/case-xhs.md
---

# XhsHub 小红书中心节点

出链到通用方法：[通用出链](b-out-univ-human.md)
出链到跨品类参考：[大家电出链](z-out-other-cat.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/b-out-univ-human.md',
      `---
type: method
title: 通用出链方法
status: active
authority: human
---

# 通用出链方法

指向二跳超级节点：[二跳节点](hop2-super.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/hop2-super.md',
      `---
type: method
title: 二跳通用权威节点
status: active
authority: human
---

# 二跳通用权威节点
`,
    );

    writeRel(
      bundleDir,
      'wiki/z-out-other-cat.md',
      `---
type: category
domain: [大家电]
title: 大家电出链品类
status: active
authority: synthesized
---

# 大家电出链品类
`,
    );

    writeRel(
      bundleDir,
      'wiki/m-in-univ-human.md',
      `---
type: method
title: 通用入链权威方法
status: active
authority: human
---

# 通用入链权威方法

反向引用：[中心节点](plat-xhs-hub.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/n-in-xhs-human.md',
      `---
type: platform
domain: [小红书]
title: 小红书同域入链权威页
status: active
authority: human
---

# 小红书同域入链权威页

反向引用：[中心节点](plat-xhs-hub.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/a-in-xhs-synth.md',
      `---
type: platform
domain: [小红书]
title: 小红书同域入链草稿页
status: draft
authority: synthesized
---

# 小红书同域入链草稿页

反向引用：[中心节点](plat-xhs-hub.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/p-in-univ-synth.md',
      `---
type: recipe
title: 通用入链草稿配方
status: draft
authority: synthesized
---

# 通用入链草稿配方

反向引用：[中心节点](plat-xhs-hub.md)
`,
    );

    const unrelatedDomains = ['运动户外', '美妆护肤', '口腔护理', '宠物食品', '母婴洗护', '居家日化'];
    const unrelatedIndexLines = [];
    for (let i = 0; i < unrelatedDomains.length; i += 1) {
      const idx = String(i + 1).padStart(2, '0');
      const rel = `wiki/aa-cat-${idx}.md`;
      unrelatedIndexLines.push(`- [aa-cat-${idx}](${rel})`);
      writeRel(
        bundleDir,
        rel,
        `---
type: category
domain: [${unrelatedDomains[i]}]
title: 无关品类回链 ${idx}
status: active
authority: human
---

# 无关品类回链 ${idx}

反向引用：[中心节点](plat-xhs-hub.md)
`,
      );
    }

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [plat-xhs-hub](wiki/plat-xhs-hub.md)
- [b-out-univ-human](wiki/b-out-univ-human.md)
- [hop2-super](wiki/hop2-super.md)
- [z-out-other-cat](wiki/z-out-other-cat.md)
- [m-in-univ-human](wiki/m-in-univ-human.md)
- [n-in-xhs-human](wiki/n-in-xhs-human.md)
- [a-in-xhs-synth](wiki/a-in-xhs-synth.md)
- [p-in-univ-synth](wiki/p-in-univ-synth.md)
${unrelatedIndexLines.join('\n')}
`,
    );

    // 1. Default query caps neighbors to top 5, exposes neighbors_total & neighbors_truncated, and excludes all 6 unrelated category backlinks
    const res = runCli(['query', 'XhsHub', '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.json.filters.max_neighbors, 5);
    const hub = res.json.results[0];
    assert.equal(hub.rel_path, 'wiki/plat-xhs-hub.md');
    assert.equal(hub.neighbors_total, 12);
    assert.equal(hub.neighbors_truncated, true);
    assert.deepEqual(
      hub.neighbors.map((n) => n.rel_path),
      [
        'wiki/b-out-univ-human.md', // hop1, links_to, universal, human
        'wiki/z-out-other-cat.md',  // hop1, links_to, unrelated, synthesized (links_to beats all linked_by)
        'wiki/m-in-univ-human.md',  // hop1, linked_by, universal, human (rel_path < n-)
        'wiki/n-in-xhs-human.md',   // hop1, linked_by, same-domain, human
        'wiki/a-in-xhs-synth.md',   // hop1, linked_by, same-domain, synthesized (beats unrelated human aa-cat-*)
      ],
    );

    // 2. --hops 2 still keeps hop1 neighbors ahead of hop2 even when hop2 is links_to + universal + human
    const hop2Res = runCli(['query', 'XhsHub', '--hops', '2', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(hop2Res.status, 0, hop2Res.stderr);
    const hub2 = hop2Res.json.results[0];
    assert.equal(hub2.neighbors_total, 13);
    assert.equal(hub2.neighbors_truncated, true);
    assert.equal(hub2.neighbors.length, 5);
    assert.ok(hub2.neighbors.every((n) => n.hop === 1), 'Hop-1 neighbors must fill top 5 before hop-2');

    // 3. --include-cases ranks source_case alongside links_to ahead of linked_by
    const withCasesRes = runCli(['query', 'XhsHub', '--include-cases', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(withCasesRes.status, 0, withCasesRes.stderr);
    const hubCases = withCasesRes.json.results.find((r) => r.rel_path === 'wiki/plat-xhs-hub.md');
    assert.equal(hubCases.neighbors_total, 13);
    assert.equal(hubCases.neighbors_truncated, true);
    assert.deepEqual(
      hubCases.neighbors.map((n) => n.rel_path),
      [
        'wiki/b-out-univ-human.md', // hop1, links_to, universal, human
        'cases/case-xhs.md',        // hop1, source_case, universal, synthesized
        'wiki/z-out-other-cat.md',  // hop1, links_to, unrelated, synthesized
        'wiki/m-in-univ-human.md',  // hop1, linked_by, universal, human
        'wiki/n-in-xhs-human.md',   // hop1, linked_by, same-domain, human
      ],
    );

    // 4. --text surfaces truncation notice cleanly
    const textRes = runCli(['query', 'XhsHub', '--wiki-dir', bundleDir, '--text'], {
      configPath: sb.configPath,
    });
    assert.equal(textRes.status, 0, textRes.stderr);
    assert.match(textRes.stdout, /max_neighbors=5/);
    assert.match(textRes.stdout, /5\/12|--max-neighbors/);
  } finally {
    sb.cleanup();
  }
});

test('v1.2 --max-neighbors explicit override (0..50), exit-2 validation on invalid values, and --help documentation', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'max-neighbors-cli-bundle');

    writeRel(
      bundleDir,
      'wiki/hub-node.md',
      `---
type: method
title: CapProbe 核心节点
status: active
authority: human
---

# CapProbe 核心节点
`,
    );

    const indexLines = ['- [hub-node](wiki/hub-node.md)'];
    for (let i = 1; i <= 8; i += 1) {
      const rel = `wiki/nb-${String(i).padStart(2, '0')}.md`;
      indexLines.push(`- [nb-${i}](${rel})`);
      writeRel(
        bundleDir,
        rel,
        `---
type: recipe
title: 邻居节点 ${i}
status: active
authority: synthesized
---

# 邻居节点 ${i}

指向：[核心节点](hub-node.md)
`,
      );
    }
    writeRel(bundleDir, 'index.md', `# Index\n\n${indexLines.join('\n')}\n`);

    // 1. --max-neighbors 0 -> empty neighbors, still reports neighbors_total=8 and neighbors_truncated=true
    const cap0 = runCli(['query', 'CapProbe', '--max-neighbors', '0', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(cap0.status, 0, cap0.stderr);
    assert.equal(cap0.json.filters.max_neighbors, 0);
    assert.deepEqual(cap0.json.results[0].neighbors, []);
    assert.equal(cap0.json.results[0].neighbors_total, 8);
    assert.equal(cap0.json.results[0].neighbors_truncated, true);

    // 2. --max-neighbors 7 -> 7 of 8, truncated=true
    const cap7 = runCli(['query', 'CapProbe', '--max-neighbors', '7', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(cap7.status, 0, cap7.stderr);
    assert.equal(cap7.json.filters.max_neighbors, 7);
    assert.equal(cap7.json.results[0].neighbors.length, 7);
    assert.equal(cap7.json.results[0].neighbors_total, 8);
    assert.equal(cap7.json.results[0].neighbors_truncated, true);

    // 3. --max-neighbors 20 and upper bound 50 -> returns all 8, truncated=false
    const cap20 = runCli(['query', 'CapProbe', '--max-neighbors', '20', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(cap20.status, 0, cap20.stderr);
    assert.equal(cap20.json.filters.max_neighbors, 20);
    assert.equal(cap20.json.results[0].neighbors.length, 8);
    assert.equal(cap20.json.results[0].neighbors_total, 8);
    assert.equal(cap20.json.results[0].neighbors_truncated, false);

    const cap50 = runCli(['query', 'CapProbe', '--max-neighbors', '50', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(cap50.status, 0, cap50.stderr);
    assert.equal(cap50.json.filters.max_neighbors, 50);
    assert.equal(cap50.json.results[0].neighbors.length, 8);
    assert.equal(cap50.json.results[0].neighbors_truncated, false);

    // 4. Invalid --max-neighbors values exit 2 with non-empty stderr diagnostic
    const invalidCalls = [
      ['query', 'CapProbe', '--max-neighbors=-1', '--wiki-dir', bundleDir],
      ['query', 'CapProbe', '--max-neighbors', '-1', '--wiki-dir', bundleDir],
      ['query', 'CapProbe', '--max-neighbors', '51', '--wiki-dir', bundleDir],
      ['query', 'CapProbe', '--max-neighbors', 'abc', '--wiki-dir', bundleDir],
      ['query', 'CapProbe', '--max-neighbors', '2.5', '--wiki-dir', bundleDir],
      ['query', 'CapProbe', '--max-neighbors=', '--wiki-dir', bundleDir],
      ['query', 'CapProbe', '--max-neighbors', '', '--wiki-dir', bundleDir],
      ['query', 'CapProbe', '--wiki-dir', bundleDir, '--max-neighbors'],
    ];
    for (const args of invalidCalls) {
      const bad = runCli(args, { configPath: sb.configPath });
      assert.equal(bad.status, 2, `Expected exit 2 for [${args.join(' ')}], got ${bad.status} (stdout=${bad.stdout})`);
      assert.ok(bad.stderr.trim().length > 0, `Expected non-empty stderr for [${args.join(' ')}]`);
    }

    // 5. query --help documents --max-neighbors
    const helpRes = runCli(['query', '--help'], { configPath: sb.configPath });
    assert.equal(helpRes.status, 0, helpRes.stderr);
    assert.match(helpRes.stdout, /--max-neighbors/);
  } finally {
    sb.cleanup();
  }
});

test('v1.2 neighbor domain alignment on universal origin prioritizes universal peers and active --domain matches over unrelated categories', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'univ-neighbor-align-bundle');

    writeRel(
      bundleDir,
      'wiki/univ-hub.md',
      `---
type: method
title: AlignProbe 通用破题框架
status: active
authority: human
---

# AlignProbe 通用破题框架
`,
    );

    writeRel(
      bundleDir,
      'wiki/z-univ-recipe.md',
      `---
type: recipe
title: 通用叙事配方
status: active
authority: synthesized
---

# 通用叙事配方

引用：[通用破题框架](univ-hub.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/z-cat-outdoor.md',
      `---
type: category
domain: [运动户外]
title: 运动户外落地页
status: active
authority: synthesized
---

# 运动户外落地页

引用：[通用破题框架](univ-hub.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/aa-cat-beauty.md',
      `---
type: category
domain: [美妆护肤]
title: 美妆护肤落地页
status: active
authority: human
---

# 美妆护肤落地页

引用：[通用破题框架](univ-hub.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/ab-cat-appliance.md',
      `---
type: category
domain: [大家电]
title: 大家电落地页
status: active
authority: human
---

# 大家电落地页

引用：[通用破题框架](univ-hub.md)
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [univ-hub](wiki/univ-hub.md)
- [z-univ-recipe](wiki/z-univ-recipe.md)
- [z-cat-outdoor](wiki/z-cat-outdoor.md)
- [aa-cat-beauty](wiki/aa-cat-beauty.md)
- [ab-cat-appliance](wiki/ab-cat-appliance.md)
`,
    );

    // Without --domain, universal neighbor z-univ-recipe (synthesized) beats human category neighbors aa-cat-beauty / ab-cat-appliance
    const noDom = runCli(
      ['query', 'AlignProbe', '--max-neighbors', '2', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(noDom.status, 0, noDom.stderr);
    assert.deepEqual(
      noDom.json.results[0].neighbors.map((n) => n.rel_path),
      ['wiki/z-univ-recipe.md', 'wiki/aa-cat-beauty.md'],
    );

    // With --domain 运动户外, z-cat-outdoor (synthesized, domain-aligned) beats human unrelated categories aa-cat-beauty / ab-cat-appliance
    const withDom = runCli(
      ['query', 'AlignProbe', '--domain', '运动户外', '--max-neighbors', '2', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(withDom.status, 0, withDom.stderr);
    assert.deepEqual(
      withDom.json.results[0].neighbors.map((n) => n.rel_path),
      ['wiki/z-cat-outdoor.md', 'wiki/z-univ-recipe.md'],
    );
  } finally {
    sb.cleanup();
  }
});
