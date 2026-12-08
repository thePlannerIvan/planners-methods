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
  const dir = mkdtempSync(join(tmpdir(), 'pm-list-test-'));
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

test('list --help and starter-bundle catalog JSON contract expose all routing fields and exclude cases/', () => {
  const sb = makeSandbox();
  try {
    const topHelp = runCli(['--help'], { configPath: sb.configPath });
    assert.equal(topHelp.status, 0);
    assert.match(topHelp.stdout, /\blist\b/);

    const listHelp = runCli(['list', '--help'], { configPath: sb.configPath });
    assert.equal(listHelp.status, 0, listHelp.stderr);
    for (const flag of ['--type', '--domain', '--applies-to', '--include-archived', '--today', '--optional', '--text']) {
      assert.ok(listHelp.stdout.includes(flag), `list --help missing ${flag}`);
    }

    const listShortHelp = runCli(['list', '-h'], { configPath: sb.configPath });
    assert.equal(listShortHelp.status, 0, listShortHelp.stderr);
    assert.equal(listShortHelp.stdout, listHelp.stdout);

    const res = runCli(['list', '--wiki-dir', STARTER_DIR, '--today', '2026-12-07'], {
      configPath: sb.configPath,
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.json?.ok, true);
    assert.equal(res.json?.configured, true);
    assert.equal(res.json?.wiki_dir, STARTER_DIR);
    assert.equal(res.json?.as_of, '2026-12-07');
    assert.equal(res.json?.total, 3);
    assert.equal(res.json?.items?.length, 3);

    // Must exclude cases/
    assert.ok(
      res.json.items.every((item) => item.rel_path.startsWith('wiki/')),
      `list must only return wiki/ pages, got: ${JSON.stringify(res.json.items.map((i) => i.rel_path))}`,
    );

    // Every item must expose all 14 required routing metadata fields
    const requiredFields = [
      'concept_id',
      'title',
      'type',
      'domain',
      'tags',
      'source_count',
      'authority',
      'status',
      'stale',
      'needs_human_review',
      'freshness_note',
      'summary',
      'rel_path',
      'abs_path',
    ];
    for (const item of res.json.items) {
      for (const field of requiredFields) {
        assert.ok(Object.prototype.hasOwnProperty.call(item, field), `Missing field "${field}" in ${item.rel_path}`);
      }
      assert.ok(Array.isArray(item.domain));
      assert.ok(Array.isArray(item.tags));
      assert.equal(typeof item.source_count, 'number');
      assert.equal(typeof item.stale, 'boolean');
      assert.equal(typeof item.needs_human_review, 'boolean');
      assert.equal(item.abs_path, join(STARTER_DIR, item.rel_path));
    }

    // Core seed group order on starter-bundle: method -> expression -> platform
    assert.deepEqual(
      res.json.items.map((i) => i.rel_path),
      [
        'wiki/category-upgrade-diagnosis.md',
        'wiki/tension-to-positioning-sequence.md',
        'wiki/social-seeding-search-loop.md',
      ],
    );
    const plat = res.json.items[2];
    assert.equal(plat.type, 'platform');
    assert.deepEqual(plat.domain, ['小红书']);
    assert.equal(plat.source_count, 1);
    assert.equal(plat.authority, 'human');
    assert.equal(plat.status, 'active');
  } finally {
    sb.cleanup();
  }
});

test('list sorts deterministically by seed type group -> emergent type alpha -> authority human -> source_count desc -> title/rel_path asc', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'sort-bundle');

    for (const n of [1, 2, 3]) {
      writeRel(
        bundleDir,
        `cases/c${n}.md`,
        `---\ntype: case\ntitle: Case ${n}\nstatus: active\nauthority: synthesized\n---\n\n# Case ${n}\n`,
      );
    }

    const pages = [
      // Emergent types (must come after 5 core seed types, alphabetically: cadence < heuristic even when filenames sort opposite)
      {
        rel: 'wiki/a-heuristic.md',
        fm: 'type: heuristic\ntitle: 启发式规则\nstatus: active\nauthority: human\nsources: [cases/c1.md, cases/c2.md]',
      },
      {
        rel: 'wiki/z-cadence.md',
        fm: 'type: cadence\ntitle: 复盘节奏\nstatus: draft\nauthority: synthesized',
      },
      // Category
      {
        rel: 'wiki/cat-a.md',
        fm: 'type: category\ndomain: [功能饮料]\ntitle: 功能饮料认知\nstatus: draft\nauthority: synthesized\nsources: [cases/c1.md]',
      },
      // Platform
      {
        rel: 'wiki/plat-a.md',
        fm: 'type: platform\ndomain: [小红书]\ntitle: 小红书打法\nstatus: active\nauthority: synthesized\nsources: [cases/c1.md, cases/c2.md]',
      },
      // Expression
      {
        rel: 'wiki/expr-a.md',
        fm: 'type: expression\ntitle: 排他矩阵语法\nstatus: active\nauthority: synthesized',
      },
      // Recipe
      {
        rel: 'wiki/recipe-a.md',
        fm: 'type: recipe\ntitle: 通用提案骨架\nstatus: active\nauthority: synthesized\nsources: [cases/c1.md]',
      },
      // Method tie-breakers:
      // 1) human + 3 sources
      {
        rel: 'wiki/m-human-3.md',
        fm: 'type: method\ntitle: Zeta 人类高样本\nstatus: active\nauthority: human\nsources: [cases/c1.md, cases/c2.md, cases/c3.md]',
      },
      // 2) human + 1 source (still beats synthesized + 3 sources!)
      {
        rel: 'wiki/m-human-1.md',
        fm: 'type: method\ntitle: Alpha 人类低样本\nstatus: draft\nauthority: human\nsources: [cases/c1.md]',
      },
      // 3) synthesized + 3 sources
      {
        rel: 'wiki/m-synth-3.md',
        fm: 'type: method\ntitle: Omega 模型高样本\nstatus: active\nauthority: synthesized\nsources: [cases/c1.md, cases/c2.md, cases/c3.md]',
      },
      // 4) synthesized + 1 source + title tie-breaker (Alpha < Beta)
      {
        rel: 'wiki/m-synth-1-beta.md',
        fm: 'type: method\ntitle: Beta 模型方法\nstatus: active\nauthority: synthesized\nsources: [cases/c1.md]',
      },
      {
        rel: 'wiki/m-synth-1-alpha-b.md',
        fm: 'type: method\ntitle: Alpha 模型方法\nstatus: active\nauthority: synthesized\nsources: [cases/c1.md]',
      },
      {
        rel: 'wiki/m-synth-1-alpha-a.md',
        fm: 'type: method\ntitle: Alpha 模型方法\nstatus: active\nauthority: synthesized\nsources: [cases/c1.md]',
      },
    ];

    for (const p of pages) {
      writeRel(bundleDir, p.rel, `---\n${p.fm}\n---\n\n# Page\n\n一句话摘要。\n`);
    }
    writeRel(
      bundleDir,
      'index.md',
      `# Index\n\n${pages.map((p) => `- [${p.rel}](${p.rel})`).join('\n')}\n`,
    );

    const res = runCli(['list', '--wiki-dir', bundleDir, '--today', '2026-12-07'], {
      configPath: sb.configPath,
    });
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(
      res.json.items.map((i) => i.rel_path),
      [
        'wiki/m-human-3.md',
        'wiki/m-human-1.md',
        'wiki/m-synth-3.md',
        'wiki/m-synth-1-alpha-a.md',
        'wiki/m-synth-1-alpha-b.md',
        'wiki/m-synth-1-beta.md',
        'wiki/recipe-a.md',
        'wiki/expr-a.md',
        'wiki/plat-a.md',
        'wiki/cat-a.md',
        'wiki/z-cadence.md',
        'wiki/a-heuristic.md',
      ],
    );
  } finally {
    sb.cleanup();
  }
});

test('list filters by --type, repeatable --domain (preserving universal pages), --applies-to, and --include-archived', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'filter-list-bundle');

    writeRel(
      bundleDir,
      'cases/case-1.md',
      '---\ntype: case\ntitle: 案例 1\nstatus: active\nauthority: synthesized\n---\n\n# 案例 1\n',
    );

    const pages = [
      {
        rel: 'wiki/univ-method.md',
        content: `---
type: method
title: 通用竞品诊断法
status: active
authority: human
applies_to: [proposal]
tags: [竞品, 定位]
sources: [cases/case-1.md]
---

# 通用竞品诊断法

跨品类通用的竞品拆解方法。
`,
      },
      {
        rel: 'wiki/univ-expr.md',
        content: `---
type: expression
title: 排他性分工矩阵语法
status: active
authority: synthesized
applies_to: [bypage, proposal]
tags: [矩阵, 分工]
sources: [cases/case-1.md]
---

# 排他性分工矩阵语法

用于逐页文案的多角色分工表达。
`,
      },
      {
        rel: 'wiki/scoped-method.md',
        content: `---
type: method
domain: [小红书]
title: 小红书专属词根法
status: active
authority: synthesized
applies_to: [proposal]
tags: [词根]
sources: [cases/case-1.md]
---

# 小红书专属词根法

带显式领域作用域的限定方法页。
`,
      },
      {
        rel: 'wiki/plat-xhs.md',
        content: `---
type: platform
domain: [小红书]
title: 小红书种草节奏
status: active
authority: human
applies_to: [proposal]
tags: [种草, 搜推]
sources: [cases/case-1.md]
---

# 小红书种草节奏

小红书平台实战规律。
`,
      },
      {
        rel: 'wiki/plat-dy.md',
        content: `---
type: platform
domain: [抖音]
title: 抖音短视频冷启动
status: draft
authority: synthesized
applies_to: [proposal]
tags: [短视频]
sources: [cases/case-1.md]
---

# 抖音短视频冷启动

抖音平台实战规律。
`,
      },
      {
        rel: 'wiki/plat-unscoped.md',
        content: `---
type: platform
title: 缺域平台草稿
status: draft
authority: synthesized
applies_to: [proposal]
sources: [cases/case-1.md]
---

# 缺域平台草稿

未填写 domain 的平台页。
`,
      },
      {
        rel: 'wiki/cat-bone.md',
        content: `---
type: category
domain: [大健康-骨关节]
title: 骨关节品类认知
status: draft
authority: synthesized
applies_to: [proposal]
tags: [大健康, 骨关节]
sources: [cases/case-1.md]
---

# 骨关节品类认知

大健康细分品类判断。
`,
      },
      {
        rel: 'wiki/cat-outdoor.md',
        content: `---
type: category
domain: [运动户外]
title: 运动户外品类认知
status: active
authority: human
applies_to: [proposal]
tags: [户外]
sources: [cases/case-1.md]
---

# 运动户外品类认知

运动户外品类判断。
`,
      },
      {
        rel: 'wiki/retired-archived.md',
        content: `---
type: method
title: 已归档旧方法
status: archived
authority: human
applies_to: [proposal]
---

# 已归档旧方法

已过时方法。
`,
      },
      {
        rel: 'wiki/retired-superseded.md',
        content: `---
type: recipe
title: 被取代旧配方
status: superseded
authority: synthesized
applies_to: [bypage]
---

# 被取代旧配方

已被新配方取代。
`,
      },
    ];

    for (const p of pages) writeRel(bundleDir, p.rel, p.content);
    writeRel(
      bundleDir,
      'index.md',
      `# Index\n\n${pages
        .filter((p) => !p.rel.includes('retired-'))
        .map((p) => `- [${p.rel}](${p.rel})`)
        .join('\n')}\n`,
    );
    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index\n\n- [retired-archived](wiki/retired-archived.md)\n- [retired-superseded](wiki/retired-superseded.md)\n`,
    );

    // 1. Default excludes archived & superseded (returns 8 active/draft pages)
    const defRes = runCli(['list', '--wiki-dir', bundleDir, '--today', '2026-12-07'], {
      configPath: sb.configPath,
    });
    assert.equal(defRes.status, 0, defRes.stderr);
    assert.equal(defRes.json.total, 8);
    assert.ok(!defRes.json.items.some((i) => i.status === 'archived' || i.status === 'superseded'));

    // 2. --include-archived includes both archived and superseded (returns all 10)
    const archRes = runCli(['list', '--include-archived', '--wiki-dir', bundleDir, '--today', '2026-12-07'], {
      configPath: sb.configPath,
    });
    assert.equal(archRes.status, 0, archRes.stderr);
    assert.equal(archRes.json.total, 10);
    assert.equal(archRes.json.filters.include_archived, true);
    const archSet = new Set(archRes.json.items.map((i) => i.rel_path));
    assert.ok(archSet.has('wiki/retired-archived.md'));
    assert.ok(archSet.has('wiki/retired-superseded.md'));

    // 3. --type filter (case-insensitive)
    const typeRes = runCli(['list', '--type', 'Expression', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(typeRes.status, 0, typeRes.stderr);
    assert.equal(typeRes.json.filters.type, 'Expression');
    assert.deepEqual(typeRes.json.items.map((i) => i.rel_path), ['wiki/univ-expr.md']);

    // 4. --applies-to filter (case-insensitive)
    const appliesRes = runCli(['list', '--applies-to', 'ByPage', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(appliesRes.status, 0, appliesRes.stderr);
    assert.equal(appliesRes.json.filters.applies_to, 'ByPage');
    assert.deepEqual(appliesRes.json.items.map((i) => i.rel_path), ['wiki/univ-expr.md']);

    // 5. Single --domain keeps universal pages + matched scoped pages, excludes unmatched & unscoped platform/category
    const domOne = runCli(['list', '--domain', '运动户外', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(domOne.status, 0, domOne.stderr);
    assert.deepEqual(domOne.json.filters.domain, ['运动户外']);
    assert.deepEqual(
      domOne.json.items.map((i) => i.rel_path),
      ['wiki/univ-method.md', 'wiki/univ-expr.md', 'wiki/cat-outdoor.md'],
    );

    // 6. Repeatable --domain with substring match ("大健康" matches "大健康-骨关节", "小红书" matches scoped method & platform)
    const domMulti = runCli(['list', '--domain', '大健康', '--domain', '小红书', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
    });
    assert.equal(domMulti.status, 0, domMulti.stderr);
    assert.deepEqual(domMulti.json.filters.domain, ['大健康', '小红书']);
    assert.deepEqual(
      domMulti.json.items.map((i) => i.rel_path),
      [
        'wiki/univ-method.md',
        'wiki/scoped-method.md',
        'wiki/univ-expr.md',
        'wiki/plat-xhs.md',
        'wiki/cat-bone.md',
      ],
    );

    // 7. Combined --type + --domain + --applies-to
    const combined = runCli(
      ['list', '--type', 'category', '--domain', '大健康', '--applies-to', 'proposal', '--wiki-dir', bundleDir],
      { configPath: sb.configPath },
    );
    assert.equal(combined.status, 0, combined.stderr);
    assert.deepEqual(combined.json.items.map((i) => i.rel_path), ['wiki/cat-bone.md']);
  } finally {
    sb.cleanup();
  }
});

test('list freshness signaling (--today / PLANNERS_METHODS_TODAY) and compact one-line --text cards', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'freshness-text-bundle');

    writeRel(
      bundleDir,
      'cases/c1.md',
      '---\ntype: case\ntitle: Case 1\nstatus: active\nauthority: synthesized\n---\n\n# Case 1\n',
    );
    writeRel(
      bundleDir,
      'cases/c2.md',
      '---\ntype: case\ntitle: Case 2\nstatus: active\nauthority: synthesized\n---\n\n# Case 2\n',
    );

    writeRel(
      bundleDir,
      'wiki/stale-human-plat.md',
      `---
type: platform
domain: [小红书, 抖音]
title: 双平台投流节奏
status: active
authority: human
tags: [种草, 搜推]
sources:
  - cases/c1.md
  - cases/c2.md
last_verified: 2026-01-01
stale_after: 2026-06-01
summary: 拆解双平台内容种草与搜索承接的联动节奏，用于评估投流配比与词根一致性。
---

# 双平台投流节奏

详细说明。
`,
    );

    writeRel(
      bundleDir,
      'wiki/stale-synth-method.md',
      `---
type: method
title: 价格带卡位诊断
status: draft
authority: synthesized
tags: [价格带]
sources:
  - cases/c1.md
stale_after: 2026-06-01
---

# 价格带卡位诊断

识别主流竞品价格空档与心智锚点。
`,
    );

    writeRel(
      bundleDir,
      'wiki/fresh-method.md',
      `---
type: method
title: 品牌张力诊断法
status: active
authority: human
tags: [定位, 品牌张力]
last_verified: 2026-05-01
stale_after: 2026-12-31
---

# 品牌张力诊断法

${'这是一段刻意拉长的摘要文本用于验证单行卡片截断控制不会撑爆上下文窗口'.repeat(5)}
`,
    );

    writeRel(
      bundleDir,
      'wiki/retired-old.md',
      `---
type: method
title: 已归档旧方法
status: archived
authority: human
stale_after: 2020-01-01
---

# 已归档旧方法

已退场。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Index

- [stale-human-plat](wiki/stale-human-plat.md)
- [stale-synth-method](wiki/stale-synth-method.md)
- [fresh-method](wiki/fresh-method.md)
`,
    );
    writeRel(
      bundleDir,
      'archive-index.md',
      `# Archive Index

- [retired-old](wiki/retired-old.md)
`,
    );

    // 1. Exact boundary date (stale_after === today): NOT stale yet
    const boundary = runCli(['list', '--wiki-dir', bundleDir, '--today', '2026-06-01'], {
      configPath: sb.configPath,
    });
    assert.equal(boundary.status, 0, boundary.stderr);
    assert.equal(boundary.json.as_of, '2026-06-01');
    assert.equal(boundary.json.stale_count, 0);
    assert.equal(boundary.json.human_review_due_count, 0);
    assert.ok(boundary.json.items.every((i) => !i.stale && !i.needs_human_review && i.freshness_note === null));

    // 2. Day after via PLANNERS_METHODS_TODAY + --include-archived
    const envStale = runCli(['list', '--include-archived', '--wiki-dir', bundleDir], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_TODAY: '2026-06-02' },
    });
    assert.equal(envStale.status, 0, envStale.stderr);
    assert.equal(envStale.json.as_of, '2026-06-02');
    assert.equal(envStale.json.stale_count, 2);
    assert.equal(envStale.json.human_review_due_count, 1);

    const byPath = new Map(envStale.json.items.map((i) => [i.rel_path, i]));
    assert.equal(byPath.get('wiki/stale-human-plat.md').stale, true);
    assert.equal(byPath.get('wiki/stale-human-plat.md').needs_human_review, true);
    assert.match(byPath.get('wiki/stale-human-plat.md').freshness_note, /2026-06-01/);
    assert.equal(byPath.get('wiki/stale-synth-method.md').stale, true);
    assert.equal(byPath.get('wiki/stale-synth-method.md').needs_human_review, false);
    assert.match(byPath.get('wiki/stale-synth-method.md').freshness_note, /2026-06-01/);
    assert.equal(byPath.get('wiki/fresh-method.md').stale, false);
    assert.equal(byPath.get('wiki/retired-old.md').stale, false);
    assert.equal(byPath.get('wiki/retired-old.md').needs_human_review, false);
    assert.equal(byPath.get('wiki/retired-old.md').freshness_note, null);

    // 3. --today overrides PLANNERS_METHODS_TODAY
    const overrideToday = runCli(['list', '--wiki-dir', bundleDir, '--today', '2026-05-01'], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_TODAY: '2026-06-02' },
    });
    assert.equal(overrideToday.status, 0, overrideToday.stderr);
    assert.equal(overrideToday.json.as_of, '2026-05-01');
    assert.equal(overrideToday.json.stale_count, 0);

    // 4. Compact one-line --text output
    const textRes = runCli(['list', '--wiki-dir', bundleDir, '--today', '2026-06-02', '--text'], {
      configPath: sb.configPath,
    });
    assert.equal(textRes.status, 0, textRes.stderr);
    const lines = textRes.stdout.trimEnd().split('\n');
    assert.match(lines[0], /^Catalog: 3 page\(s\)/);
    assert.match(lines[0], /stale=2/);
    assert.match(lines[0], /human_review_due=1/);

    const itemLines = lines.slice(1);
    assert.equal(itemLines.length, 3, `Expected strictly 1 line per item, got ${itemLines.length}:\n${textRes.stdout}`);

    // Order: fresh-method (method, human) -> stale-synth-method (method, synthesized) -> stale-human-plat (platform, human)
    assert.match(itemLines[0], /^- \[method \| human \| active\] 品牌张力诊断法 #定位 #品牌张力 — .*… \(wiki\/fresh-method\.md\)$/);
    assert.match(itemLines[1], /^- \[method \| synthesized \| draft \| 1案样本 \| STALE\] 价格带卡位诊断 #价格带 — 识别主流竞品价格空档与心智锚点。 \(wiki\/stale-synth-method\.md\)$/);
    assert.match(
      itemLines[2],
      /^- \[platform · 小红书\/抖音 \| human \| active \| 2案验证 \| NEEDS_HUMAN_REVIEW \| STALE\] 双平台投流节奏 #种草 #搜推 — 拆解双平台内容种草与搜索承接的联动节奏.* \(wiki\/stale-human-plat\.md\)$/,
    );

    // 5. Filtered --text includes Filters line; zero-match --text succeeds cleanly
    const filteredText = runCli(
      ['list', '--type', 'category', '--domain', '大健康', '--wiki-dir', bundleDir, '--text'],
      { configPath: sb.configPath },
    );
    assert.equal(filteredText.status, 0, filteredText.stderr);
    assert.match(filteredText.stdout, /^Catalog: 0 page\(s\)/);
    assert.match(filteredText.stdout, /Filters: type=category, domain=大健康/);
    assert.match(filteredText.stdout, /无匹配|无现行活方法页/);
  } finally {
    sb.cleanup();
  }
});

test('list supports three-layer discovery, --optional unconfigured fallback, empty bundle, and strict exit 2 diagnostics', () => {
  const sb = makeSandbox();
  try {
    // 1. Unconfigured with --optional -> exit 0, configured: false, items: [], total: 0
    const optJson = runCli(['list', '--optional'], { configPath: sb.configPath });
    assert.equal(optJson.status, 0, optJson.stderr);
    assert.equal(optJson.json?.ok, true);
    assert.equal(optJson.json?.configured, false);
    assert.deepEqual(optJson.json?.items, []);
    assert.equal(optJson.json?.total, 0);
    assert.ok(optJson.json?.hint);

    const optText = runCli(['list', '--optional', '--text'], { configPath: sb.configPath });
    assert.equal(optText.status, 0, optText.stderr);
    assert.match(optText.stdout, /SKIPPED/);

    // 2. Broken / deleted bundle pointer with --optional -> graceful exit 0
    const brokenOpt = runCli(['list', '--optional'], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_DIR: join(sb.dir, 'deleted-bundle') },
    });
    assert.equal(brokenOpt.status, 0, brokenOpt.stderr);
    assert.equal(brokenOpt.json?.ok, true);
    assert.equal(brokenOpt.json?.configured, false);
    assert.deepEqual(brokenOpt.json?.items, []);

    // 3. Unconfigured WITHOUT --optional -> exit 2 with clear stderr
    const reqUnconfigured = runCli(['list'], { configPath: sb.configPath });
    assert.equal(reqUnconfigured.status, 2);
    assert.ok(reqUnconfigured.stderr.trim().length > 0);

    // 4. Empty initialized bundle succeeds with 0 items
    const emptyBundle = initTempBundle(sb, 'empty-list-bundle');
    const emptyRes = runCli(['list', '--wiki-dir', emptyBundle], { configPath: sb.configPath });
    assert.equal(emptyRes.status, 0, emptyRes.stderr);
    assert.equal(emptyRes.json?.ok, true);
    assert.equal(emptyRes.json?.configured, true);
    assert.equal(emptyRes.json?.total, 0);
    assert.deepEqual(emptyRes.json?.items, []);

    const emptyText = runCli(['list', '--wiki-dir', emptyBundle, '--text'], { configPath: sb.configPath });
    assert.equal(emptyText.status, 0, emptyText.stderr);
    assert.match(emptyText.stdout, /Catalog: 0 page\(s\)/);
    assert.match(emptyText.stdout, /无现行活方法页/);

    // 5. Three-layer discovery precedence on list: --wiki-dir > PLANNERS_METHODS_DIR > config
    const bundleCfg = initTempBundle(sb, 'list-cfg');
    const bundleEnv = initTempBundle(sb, 'list-env');
    writeRel(bundleCfg, 'wiki/cfg-only.md', '---\ntype: method\ntitle: FromConfig\nstatus: active\n---\n\n# FromConfig\n');
    writeRel(bundleCfg, 'index.md', '# Index\n\n- [FromConfig](wiki/cfg-only.md)\n');
    writeRel(bundleEnv, 'wiki/env-only.md', '---\ntype: method\ntitle: FromEnv\nstatus: active\n---\n\n# FromEnv\n');
    writeRel(bundleEnv, 'index.md', '# Index\n\n- [FromEnv](wiki/env-only.md)\n');

    assert.equal(runCli(['use', bundleCfg], { configPath: sb.configPath }).status, 0);

    const fromCfg = runCli(['list'], { configPath: sb.configPath });
    assert.equal(fromCfg.status, 0, fromCfg.stderr);
    assert.equal(fromCfg.json.wiki_dir, bundleCfg);
    assert.deepEqual(fromCfg.json.items.map((i) => i.rel_path), ['wiki/cfg-only.md']);

    const fromCfgFlag = runCli(['list', '--config-path', sb.configPath]);
    assert.equal(fromCfgFlag.status, 0, fromCfgFlag.stderr);
    assert.equal(fromCfgFlag.json.wiki_dir, bundleCfg);
    assert.deepEqual(fromCfgFlag.json.items.map((i) => i.rel_path), ['wiki/cfg-only.md']);

    const fromEnv = runCli(['list'], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_DIR: bundleEnv },
    });
    assert.equal(fromEnv.status, 0, fromEnv.stderr);
    assert.equal(fromEnv.json.wiki_dir, bundleEnv);
    assert.deepEqual(fromEnv.json.items.map((i) => i.rel_path), ['wiki/env-only.md']);

    const fromFlag = runCli(['list', '--wiki-dir', STARTER_DIR], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_DIR: bundleEnv },
    });
    assert.equal(fromFlag.status, 0, fromFlag.stderr);
    assert.equal(fromFlag.json.wiki_dir, STARTER_DIR);
    assert.equal(fromFlag.json.total, 3);

    // 6. Strict exit 2 diagnostics for invalid flags, positional args, empty filter values, invalid dates, and bad --wiki-dir
    const invalidCases = [
      ['list', 'unexpected-positional', '--wiki-dir', STARTER_DIR],
      ['list', '--unknown-flag', '--wiki-dir', STARTER_DIR],
      ['list', '--type', '', '--wiki-dir', STARTER_DIR],
      ['list', '--type', '   ', '--wiki-dir', STARTER_DIR],
      ['list', '--domain', '', '--wiki-dir', STARTER_DIR],
      ['list', '--applies-to', '', '--wiki-dir', STARTER_DIR],
      ['list', '--today', 'not-a-date', '--wiki-dir', STARTER_DIR],
      ['list', '--today', '2026-02-30', '--wiki-dir', STARTER_DIR],
      ['list', '--today', 'invalid', '--optional'],
      ['list', '--wiki-dir', join(sb.dir, 'nonexistent-bundle')],
    ];
    for (const args of invalidCases) {
      const res = runCli(args, { configPath: sb.configPath });
      assert.equal(res.status, 2, `Expected exit 2 for [${args.join(' ')}], got ${res.status} (stdout=${res.stdout})`);
      assert.ok(res.stderr.trim().length > 0, `Expected non-empty stderr for [${args.join(' ')}]`);
    }

    const badEnvToday = runCli(['list', '--wiki-dir', STARTER_DIR], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_TODAY: '2026-13-01' },
    });
    assert.equal(badEnvToday.status, 2);
    assert.ok(badEnvToday.stderr.trim().length > 0);
  } finally {
    sb.cleanup();
  }
});

test('list excludes invalid non-retired status values by default (strict active | draft filter matching check.mjs)', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = initTempBundle(sb, 'invalid-status-bundle');

    writeRel(
      bundleDir,
      'wiki/valid-active.md',
      '---\ntype: method\ntitle: 现行活页\nstatus: active\nauthority: human\n---\n\n# 现行活页\n',
    );
    writeRel(
      bundleDir,
      'wiki/valid-draft.md',
      '---\ntype: recipe\ntitle: 草稿活页\nstatus: draft\nauthority: synthesized\n---\n\n# 草稿活页\n',
    );
    writeRel(
      bundleDir,
      'wiki/invalid-typo-status.md',
      '---\ntype: method\ntitle: 非法状态页\nstatus: deprecated-typo\nauthority: synthesized\n---\n\n# 非法状态页\n',
    );
    writeRel(
      bundleDir,
      'wiki/invalid-empty-status.md',
      '---\ntype: method\ntitle: 空状态页\nstatus: ""\nauthority: synthesized\n---\n\n# 空状态页\n',
    );
    writeRel(
      bundleDir,
      'index.md',
      '# Index\n\n- [valid-active](wiki/valid-active.md)\n- [valid-draft](wiki/valid-draft.md)\n',
    );

    const defRes = runCli(['list', '--wiki-dir', bundleDir, '--today', '2026-12-07'], {
      configPath: sb.configPath,
    });
    assert.equal(defRes.status, 0, defRes.stderr);
    assert.deepEqual(
      defRes.json.items.map((i) => i.rel_path),
      ['wiki/valid-active.md', 'wiki/valid-draft.md'],
      `Invalid non-retired status pages leaked into default list: ${JSON.stringify(defRes.json.items)}`,
    );

    const allRes = runCli(['list', '--include-archived', '--wiki-dir', bundleDir, '--today', '2026-12-07'], {
      configPath: sb.configPath,
    });
    assert.equal(allRes.status, 0, allRes.stderr);
    assert.equal(allRes.json.total, 4);
  } finally {
    sb.cleanup();
  }
});
