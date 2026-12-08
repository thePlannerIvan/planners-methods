import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, posix, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { loadBundle, parseFrontmatter, STARTER_TYPES } from '../scripts/lib/bundle.mjs';
import { defaultSchemaMarkdown } from '../scripts/lib/config.mjs';

const SKILL_ROOT = resolve(import.meta.dirname, '..');
const CLI_PATH = join(SKILL_ROOT, 'scripts', 'methods.mjs');
const STARTER_DIR = join(SKILL_ROOT, 'examples', 'starter-bundle');

function toPosix(p) {
  return p.split(sep).join('/');
}

function walkTextFiles(dir, { skipDirs = new Set(['node_modules', '.git']), skipPrefixes = ['docs/adr/', 'docs/specs/'] } = {}) {
  const out = [];
  const binaryExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.pdf', '.zip', '.woff', '.woff2', '.ttf']);
  function walk(cur) {
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      if (entry.name.startsWith('.') && entry.name !== '.gitignore') continue;
      const full = join(cur, entry.name);
      const rel = toPosix(relative(SKILL_ROOT, full));
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        if (skipPrefixes.some((p) => `${rel}/`.startsWith(p))) continue;
        walk(full);
      } else if (entry.isFile()) {
        if (binaryExts.has(extname(entry.name).toLowerCase())) continue;
        if (skipPrefixes.some((p) => rel.startsWith(p))) continue;
        out.push({ absPath: full, relPath: rel });
      }
    }
  }
  walk(dir);
  return out.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

function extractDocMarkdownLinks(md) {
  const lines = md.split(/\r?\n/);
  const links = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const noCode = line.replace(/`[^`]*`/g, '');
    const re = /(?<!!)\[[^\]]+\]\(([^)]+)\)/g;
    let match;
    while ((match = re.exec(noCode)) !== null) {
      const rawTarget = match[1].trim();
      if (!rawTarget) continue;
      const target = rawTarget.split(/\s+(?=["'])/, 1)[0].replace(/^<|>$/g, '').trim();
      if (/^(https?:|mailto:|data:|#)/i.test(target)) continue;
      const clean = target.split('#', 1)[0].split('?', 1)[0].trim();
      if (clean) links.push({ line: i + 1, rawTarget, target: clean });
    }
  }
  return links;
}

test('SKILL.md frontmatter is Model-invoked, sharp, and covers canonical attribution & 5 non-linear branches', () => {
  const skillPath = join(SKILL_ROOT, 'SKILL.md');
  assert.ok(existsSync(skillPath), 'SKILL.md must exist');
  const raw = readFileSync(skillPath, 'utf8');
  const { frontmatter, body } = parseFrontmatter(raw);

  assert.ok(frontmatter, 'SKILL.md must have valid YAML frontmatter');
  assert.equal(frontmatter.name, 'planners-methods', 'frontmatter name must match directory name');
  assert.equal(typeof frontmatter.description, 'string');
  assert.ok(frontmatter.description.trim().length >= 40, 'description must be substantial and trigger-complete');
  assert.notEqual(
    frontmatter['disable-model-invocation'],
    true,
    'planners-methods must remain Model-invoked (no disable-model-invocation: true)',
  );

  // Description covers all 5 workflow branches
  for (const branchHint of ['检索', '蒸馏', '权威锁', '收件箱', '阅读页']) {
    assert.ok(
      frontmatter.description.includes(branchHint),
      `SKILL.md description should surface branch hint "${branchHint}"`,
    );
  }

  // Canonical attribution
  assert.ok(body.includes('阿祖不看 TVC · [demyth.info](https://demyth.info)'), 'SKILL.md must include canonical attribution');
  assert.ok(body.includes('`Lawyif@163.com`'), 'SKILL.md must include canonical email');

  // Required sections, practitioner scope, non-linear 5 branches, Catalog-First routing, Authority Lock + staleness review, 6 Leading Words, progressive disclosure
  for (const required of [
    '目标与判据',
    '平台运营',
    '品牌策略',
    'scripts/methods.mjs',
    'references/schema-and-extraction.md',
    '中途重入',
    'Query',
    'Auto-Ingest',
    'Discuss & Lock',
    'Evolve & Prune',
    'Check & Render',
    '目录先路由',
    'Catalog-First',
    '`list`',
    'index.md',
    '3–5',
    '辅助',
    'catalog_bloat_hint',
    'authority: human',
    'stale_human_page',
    'human_review_due',
    'needs_human_review',
    '严禁静默覆写',
    '主动发起人机复审讨论',
    '完成判据',
    'De-contextualized',
    'Practitioner Delta',
    'Canonical Naming',
    'Falsifiable Hypothesis',
    'Counterexample Synthesis',
    'Argumentative Progression',
    'missing_domain',
    '--domain',
  ]) {
    assert.ok(body.includes(required), `SKILL.md must cover "${required}"`);
  }

  // Catalog-First is the single primary routing path with zero artificial 150-page if/else split
  assert.ok(
    !/(?:150\s*页|超过\s*150|[><]=?\s*150)/.test(body),
    'SKILL.md must NOT introduce an artificial 150-page if/else routing threshold',
  );
  // Tools table must list `list` before `query` as the primary routing command
  const listRowIdx = body.indexOf('| `list`');
  const queryRowIdx = body.indexOf('| `query');
  assert.ok(listRowIdx !== -1 && queryRowIdx !== -1 && listRowIdx < queryRowIdx, 'SKILL.md Tools table must present `list` as the primary routing command before auxiliary `query`');

  // Deprecation sweep: zero legacy retired identifiers
  const retiredTokens = [
    'planners-method-' + 'wiki',
    'query-' + 'wiki.mjs',
    'lint-' + 'wiki.mjs',
    'lens_' + 'id',
    'base-' + 'wiki',
  ];
  for (const token of retiredTokens) {
    assert.ok(!raw.includes(token), `SKILL.md must not reference retired identifier "${token}"`);
  }

  // Single Source of Truth: freshness horizons, profile triage bullets, and 3-option staleness protocol live ONLY in references/schema-and-extraction.md
  for (const duplicatedDetail of [
    '3–6 个月',
    '6–12 个月',
    '12–18 个月',
    '- `process-rich`：',
    '- `deliverable-led`：',
    '- `notes-only`：',
    '**刷新有效**',
    '**修订升级**',
    '**双索引退场**',
  ]) {
    assert.ok(
      !body.includes(duplicatedDetail),
      `SKILL.md should point to references/schema-and-extraction.md instead of duplicating "${duplicatedDetail}"`,
    );
  }
});

test('README.md and references/schema-and-extraction.md cover open-source quickstart, schema, and governance protocols', () => {
  const readmePath = join(SKILL_ROOT, 'README.md');
  const refPath = join(SKILL_ROOT, 'references', 'schema-and-extraction.md');
  assert.ok(existsSync(readmePath), 'README.md must exist');
  assert.ok(existsSync(refPath), 'references/schema-and-extraction.md must exist');

  const pkg = JSON.parse(readFileSync(join(SKILL_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '1.2.0', 'package.json version must be bumped to 1.2.0');

  const readme = readFileSync(readmePath, 'utf8');
  for (const required of [
    'AGPL-3.0',
    'npx skills add https://github.com/thePlannerIvan/planners-methods --skill planners-methods',
    'scripts/methods.mjs init',
    'scripts/methods.mjs scan',
    'scripts/methods.mjs list',
    'scripts/methods.mjs query',
    'scripts/methods.mjs check',
    'scripts/methods.mjs render',
    '目录先路由',
    'Catalog-First',
    'Karpathy',
    'OKF',
    '阿祖不看 TVC · demyth.info',
    'https://demyth.info',
    'Lawyif@163.com',
    'De-contextualized',
    'Practitioner Delta',
    'Canonical Naming',
    'Falsifiable Hypothesis',
    'Counterexample Synthesis',
    'Argumentative Progression',
    ...STARTER_TYPES,
  ]) {
    assert.ok(readme.includes(required), `README.md missing "${required}"`);
  }

  const ref = readFileSync(refPath, 'utf8');
  for (const required of [
    'cases/',
    'wiki/',
    'inbox/',
    'process-rich',
    'deliverable-led',
    'notes-only',
    'cloud_only',
    'authority: human',
    'stale_after',
    'stale_human_page',
    'human_review_due',
    'archive-index.md',
    'domain',
    'missing_domain',
    '3–6 个月',
    '6–12 个月',
    '12 个月',
    '刷新有效',
    '修订升级',
    '双索引退场',
    'De-contextualized',
    'Practitioner Delta',
    'Canonical Naming',
    'Falsifiable Hypothesis',
    'Counterexample Synthesis',
    'Argumentative Progression',
    'Counterexample Challenge',
    'Meta-Synthesis',
    'Wiki-blind',
    'anchoring',
    'template_lock_in',
    'fabricated_claim',
    'coverage_gap',
    'retrieval_failure',
    '目录先路由',
    'Catalog-First',
    'scripts/methods.mjs list',
    '--max-neighbors',
    'catalog_bloat_hint',
    '商业/广告策略师专业语域',
    '业内常规用词',
    '一核心品类一页',
    '1案样本',
    '样本边界',
    ...STARTER_TYPES,
  ]) {
    assert.ok(ref.includes(required), `references/schema-and-extraction.md missing "${required}"`);
  }
  assert.ok(
    ref.includes('生造') && ref.includes('口语'),
    'references/schema-and-extraction.md must explicitly prohibit coined compound buzzwords and casual slang',
  );
  assert.ok(
    !/(?:150\s*页|超过\s*150|[><]=?\s*150)/.test(ref),
    'references/schema-and-extraction.md must NOT introduce an artificial 150-page if/else routing threshold',
  );

  // GLOSSARY.md & ADR-0002 / ADR-0003 alignment
  const glossary = readFileSync(join(SKILL_ROOT, 'GLOSSARY.md'), 'utf8');
  for (const term of ['类型种子', '方法（Method）', '叙事配方（Recipe）', '页面表达（Expression）', '领域作用域（Domain）', '一核心品类一页', '目录先路由']) {
    assert.ok(glossary.includes(term), `GLOSSARY.md missing "${term}"`);
  }
  assert.ok(
    existsSync(join(SKILL_ROOT, 'docs', 'adr', '0002-five-seed-types-leading-words-and-open-labeled-query.md')),
    'docs/adr/0002-five-seed-types-leading-words-and-open-labeled-query.md must exist',
  );
  const adr3Path = join(SKILL_ROOT, 'docs', 'adr', '0003-catalog-first-routing-and-domain-gated-query.md');
  assert.ok(existsSync(adr3Path), 'docs/adr/0003-catalog-first-routing-and-domain-gated-query.md must exist');
  const adr3 = parseFrontmatter(readFileSync(adr3Path, 'utf8'));
  assert.equal(adr3.frontmatter?.status, 'accepted', 'ADR-0003 frontmatter status must be accepted');
});

test('All local Markdown links in active docs resolve strictly inside planners-methods/', () => {
  const docs = [
    join(SKILL_ROOT, 'SKILL.md'),
    join(SKILL_ROOT, 'README.md'),
    join(SKILL_ROOT, 'GLOSSARY.md'),
    join(SKILL_ROOT, 'references', 'schema-and-extraction.md'),
  ];

  for (const docPath of docs) {
    const raw = readFileSync(docPath, 'utf8');
    const relDoc = toPosix(relative(SKILL_ROOT, docPath));
    for (const { line, rawTarget, target } of extractDocMarkdownLinks(raw)) {
      const resolved = resolve(dirname(docPath), target);
      const relFromSkill = toPosix(relative(SKILL_ROOT, resolved));
      assert.ok(
        !relFromSkill.startsWith('..') && !posix.isAbsolute(relFromSkill),
        `${relDoc}:${line} link "${rawTarget}" escapes planners-methods root`,
      );
      assert.ok(
        existsSync(resolved),
        `${relDoc}:${line} broken local Markdown link "${rawTarget}" -> ${relFromSkill}`,
      );
    }
  }
});

test('Zero private host paths, private workspace refs, or watermark typos across active planners-methods files', () => {
  const forbiddenPatterns = [
    ['personal host path', new RegExp('/Users/' + '[A-Za-z0-9._-]+', 'i')],
    ['linux home path', new RegExp('/home/' + '[A-Za-z0-9._-]+', 'i')],
    ['windows user path', /C:\\Users\\[A-Za-z0-9_-]+/i],
    ['private chief-of-staff ref', new RegExp('00-chief-of-' + 'staff')],
    ['private commercial project dir', new RegExp('04-' + '商业项目')],
    ['private library publish script', new RegExp('publish_' + 'skills\\.py')],
    ['private workspace name', new RegExp('Codex' + 'Project')],
    ['forbidden watermark typo', new RegExp('阿祖' + '不看红绿灯')],
    ['misspelled domain', new RegExp('\\bdem' + 'ith\\.info\\b', 'i')],
    ['retired private skill name', new RegExp('planners-method-' + 'wiki')],
  ];

  const files = walkTextFiles(SKILL_ROOT);
  assert.ok(files.length >= 10, 'Expected active planners-methods files to scan');

  for (const { absPath, relPath } of files) {
    // Allow test-core / test-scan / test-docs-hygiene regex fixtures only where needed;
    // patterns above are constructed dynamically so this file stays clean too.
    const text = readFileSync(absPath, 'utf8');
    for (const [label, regex] of forbiddenPatterns) {
      assert.ok(!regex.test(text), `${relPath} contains ${label}`);
    }
  }
});

test('examples/starter-bundle aligns with SCHEMA.md, STARTER_TYPES, and CLI check/query', () => {
  assert.ok(existsSync(STARTER_DIR) && statSync(STARTER_DIR).isDirectory(), 'examples/starter-bundle must exist');
  const bundle = loadBundle(STARTER_DIR);

  assert.equal(bundle.wikiPages.length, 3, 'starter-bundle should contain 3 interlinked wiki pages');
  assert.equal(bundle.casePages.length, 1, 'starter-bundle should contain 1 case note');
  assert.equal(bundle.inbox.length, 1, 'starter-bundle should contain 1 inbox reflection');

  // Every wiki page type must be a recognized STARTER_TYPE and have inter-wiki links
  for (const page of bundle.wikiPages) {
    assert.ok(
      STARTER_TYPES.has(page.type),
      `starter page ${page.relPath} uses non-starter type "${page.type}"`,
    );
    assert.ok(page.outgoing.length >= 1, `starter page ${page.relPath} must link to sibling pages`);
    assert.ok(page.sources.length >= 1, `starter page ${page.relPath} must cite cases/ provenance`);
  }

  // Must demonstrate human authority, platform craft (with domain), method, and bypage expression with pageStructure
  assert.ok(bundle.wikiPages.some((p) => p.authority === 'human'), 'starter-bundle must include authority: human');
  assert.ok(
    bundle.wikiPages.some((p) => p.type === 'platform' && Array.isArray(p.domain) && p.domain.includes('小红书')),
    'starter-bundle must include platform craft page with domain: [小红书]',
  );
  assert.ok(bundle.wikiPages.some((p) => p.type === 'method'), 'starter-bundle must include method page');
  assert.ok(
    bundle.wikiPages.some((p) => p.type === 'expression' && p.appliesTo.includes('bypage') && Boolean(p.pageStructure)),
    'starter-bundle must include a bypage expression with extractable pageStructure',
  );

  // SCHEMA.md stays aligned with defaultSchemaMarkdown starter types, 6 Leading Words & human freshness governance
  const starterSchema = readFileSync(join(STARTER_DIR, 'SCHEMA.md'), 'utf8');
  const defaultSchema = defaultSchemaMarkdown('Test');
  for (const t of STARTER_TYPES) {
    assert.ok(starterSchema.includes(t), `examples/starter-bundle/SCHEMA.md missing starter type "${t}"`);
    assert.ok(defaultSchema.includes(t), `defaultSchemaMarkdown missing starter type "${t}"`);
  }
  for (const lw of [
    'De-contextualized',
    'Practitioner Delta',
    'Canonical Naming',
    'Falsifiable Hypothesis',
    'Counterexample Synthesis',
    'Argumentative Progression',
  ]) {
    assert.ok(starterSchema.includes(lw), `examples/starter-bundle/SCHEMA.md missing Leading Word "${lw}"`);
    assert.ok(defaultSchema.includes(lw), `defaultSchemaMarkdown missing Leading Word "${lw}"`);
  }
  assert.ok(starterSchema.includes('stale_human_page') && starterSchema.includes('human_review_due'));
  for (const v12Token of ['一核心品类一页', '商业/广告策略师专业语域', '业内常规用词', '目录先路由', 'list', '样本边界']) {
    assert.ok(starterSchema.includes(v12Token), `examples/starter-bundle/SCHEMA.md missing "${v12Token}"`);
    assert.ok(defaultSchema.includes(v12Token), `defaultSchemaMarkdown missing "${v12Token}"`);
  }

  // CLI list exits 0 on starter-bundle and returns all 3 living wiki pages
  const listRes = spawnSync(
    process.execPath,
    [CLI_PATH, 'list', '--wiki-dir', STARTER_DIR],
    { encoding: 'utf8', cwd: SKILL_ROOT },
  );
  assert.equal(listRes.status, 0, listRes.stdout + listRes.stderr);
  const listReport = JSON.parse(listRes.stdout);
  assert.equal(listReport.ok, true);
  assert.equal(listReport.total, 3);
  assert.equal(listReport.items.length, 3);

  // CLI check exits 0 on starter-bundle with zero missing_domain warnings
  const checkRes = spawnSync(
    process.execPath,
    [CLI_PATH, 'check', '--wiki-dir', STARTER_DIR],
    { encoding: 'utf8', cwd: SKILL_ROOT },
  );
  assert.equal(checkRes.status, 0, checkRes.stdout + checkRes.stderr);
  const report = JSON.parse(checkRes.stdout);
  assert.equal(report.ok, true);
  assert.deepEqual(report.errors, []);
  assert.equal(
    (report.warnings || []).some((w) => w.code === 'missing_domain'),
    false,
    'examples/starter-bundle must have zero missing_domain warnings',
  );
});

test('Downstream proposal & bypage skills feature Catalog-First strong reminders before drafting without adding hard gates', (t) => {
  const proposalDir = resolve(SKILL_ROOT, '..', 'planners-proposal');
  const bypageDir = resolve(SKILL_ROOT, '..', 'planners-bypage');
  const proposalSkillPath = join(proposalDir, 'SKILL.md');
  const bypageSkillPath = join(bypageDir, 'SKILL.md');

  if (!existsSync(proposalSkillPath) || !existsSync(bypageSkillPath)) {
    t.skip('Sibling planners-proposal / planners-bypage skills not present (standalone repo layout)');
    return;
  }

  const proposalSkill = readFileSync(proposalSkillPath, 'utf8');
  for (const needle of [
    '强提醒',
    'planners-methods/scripts/methods.mjs list --applies-to proposal --optional --text',
    '3–5',
    '--optional',
    '无硬门禁',
  ]) {
    assert.ok(proposalSkill.includes(needle), `planners-proposal/SKILL.md missing "${needle}"`);
  }
  const propPlaybook = proposalSkill.slice(proposalSkill.indexOf('## 执行路线'));
  const propReminderIdx = propPlaybook.indexOf('methods.mjs list --applies-to proposal --optional --text');
  const propDraftIdx = propPlaybook.indexOf('3. **撰写与校验 `storyline.md`**');
  assert.ok(
    propReminderIdx !== -1 && propDraftIdx !== -1 && propReminderIdx < propDraftIdx,
    'planners-proposal/SKILL.md strong reminder must appear BEFORE drafting storyline.md',
  );
  const propValidator = readFileSync(join(proposalDir, 'scripts', 'validate-storyline-doc.mjs'), 'utf8');
  assert.ok(!propValidator.includes('planners-methods'), 'planners-proposal validator must NOT add a hard gate on planners-methods');

  const bypageSkill = readFileSync(bypageSkillPath, 'utf8');
  for (const needle of [
    '强提醒',
    'planners-methods/scripts/methods.mjs list --applies-to bypage --optional --text',
    'expression',
    '--optional',
    '无硬门禁',
  ]) {
    assert.ok(bypageSkill.includes(needle), `planners-bypage/SKILL.md missing "${needle}"`);
  }
  const bypagePlaybook = bypageSkill.slice(bypageSkill.indexOf('## 执行路线'));
  const bypageReminderIdx = bypagePlaybook.indexOf('methods.mjs list --applies-to bypage --optional --text');
  const bypageSlideCopyIdx = bypagePlaybook.indexOf('运用 `slide-copy` 展开每页内容');
  assert.ok(
    bypageReminderIdx !== -1 && bypageSlideCopyIdx !== -1 && bypageReminderIdx < bypageSlideCopyIdx,
    'planners-bypage/SKILL.md strong reminder must appear BEFORE drafting slide copy',
  );
  const bypageCheck = readFileSync(join(bypageDir, 'scripts', 'check.mjs'), 'utf8');
  assert.ok(!bypageCheck.includes('planners-methods'), 'planners-bypage check.mjs must NOT add a hard gate on planners-methods');
});
