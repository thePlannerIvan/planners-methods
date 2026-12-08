import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const ENV_VAR = 'PLANNERS_METHODS_DIR';
export const CONFIG_ENV_VAR = 'PLANNERS_METHODS_CONFIG';
export const CONFIG_DIR = join(homedir(), '.config', 'planners-methods');
export const CONFIG_PATH = join(CONFIG_DIR, 'config.json');

export function resolveConfigPath({ configPath = null, env = process.env } = {}) {
  if (configPath && String(configPath).trim()) {
    return resolve(String(configPath).trim());
  }
  const envCfg = env?.[CONFIG_ENV_VAR]?.trim();
  if (envCfg) {
    return resolve(envCfg);
  }
  return CONFIG_PATH;
}

export function readUserConfig(configPath = null, env = process.env) {
  const effectivePath = resolveConfigPath({ configPath, env });
  if (!existsSync(effectivePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(effectivePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function writeUserConfig(data, configPath = null, env = process.env) {
  const effectivePath = resolveConfigPath({ configPath, env });
  mkdirSync(dirname(effectivePath), { recursive: true });
  writeFileSync(effectivePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return effectivePath;
}

export function isBundleDir(dir) {
  try {
    const abs = resolve(dir);
    return (
      existsSync(abs)
      && statSync(abs).isDirectory()
      && existsSync(join(abs, 'index.md'))
      && existsSync(join(abs, 'wiki'))
    );
  } catch {
    return false;
  }
}

/**
 * Three-layer bundle discovery:
 *   1. Explicit --wiki-dir
 *   2. Environment variable PLANNERS_METHODS_DIR
 *   3. User pointer ~/.config/planners-methods/config.json (or PLANNERS_METHODS_CONFIG / --config-path)
 */
export function resolveBundleDir({ explicitDir = null, env = process.env, configPath = null } = {}) {
  const effectiveConfigPath = resolveConfigPath({ configPath, env });
  const cfg = readUserConfig(effectiveConfigPath, env);
  const sourceRoots = Array.isArray(cfg?.source_roots) ? cfg.source_roots : [];

  if (explicitDir && String(explicitDir).trim()) {
    const abs = resolve(String(explicitDir).trim());
    return {
      configured: true,
      wikiDir: abs,
      source: 'flag',
      configPath: effectiveConfigPath,
      sourceRoots,
      exists: isBundleDir(abs),
    };
  }
  const envVal = env?.[ENV_VAR]?.trim();
  if (envVal) {
    const abs = resolve(envVal);
    return {
      configured: true,
      wikiDir: abs,
      source: 'env',
      configPath: effectiveConfigPath,
      sourceRoots,
      exists: isBundleDir(abs),
    };
  }
  if (cfg?.active_bundle && typeof cfg.active_bundle === 'string' && cfg.active_bundle.trim()) {
    const abs = resolve(cfg.active_bundle.trim());
    return {
      configured: true,
      wikiDir: abs,
      source: 'config',
      configPath: effectiveConfigPath,
      sourceRoots,
      exists: isBundleDir(abs),
    };
  }
  return {
    configured: false,
    wikiDir: null,
    source: 'unconfigured',
    configPath: effectiveConfigPath,
    sourceRoots,
    exists: false,
  };
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function defaultSchemaMarkdown(title) {
  return `# ${title} · Schema (Karpathy LLM Wiki + OKF)

本目录是一个独立、自描述的工作方法知识包（Knowledge Bundle），以纯净 Markdown + 最小 YAML Frontmatter 为唯一真源。

## 目录边界（两层硬分离）

\`\`\`text
<bundle>/
├── SCHEMA.md          ← 本协议（结构、字段与演化规则）
├── index.md           ← 现行活页总目录（仅列 active / draft 活方法页，与 \`list\` 命令共同作为「目录先路由」主入口）
├── archive-index.md   ← 已退场目录（仅列 archived / superseded 页面）
├── log.md             ← 倒序维护日志（最新条目在顶部）
├── cases/             ← 单项目与单品牌解码底稿（保留项目背景、过程转折与证据出处）
├── wiki/              ← 去项目化活方法图谱（止步于 category 与 platform，不建单品牌活页）
└── inbox/             ← 实战轻反思暂存区（随时投递，按需编译吸收）
\`\`\`

## OKF 最小 Frontmatter 约定

每份 \`wiki/*.md\` 活方法页遵循宽容消费模型（消费端忽略未知自定义字段，必填项极简）：

\`\`\`yaml
---
type: method          # 必填；5 个核心种子页型：method | recipe | expression | platform | category（允许自然涌现新词）
domain: []            # 可选；platform 与 category 推荐必填（品类页恪守「一核心品类一页」，如 [运动户外]、[大健康-骨关节]），通用页留空
title: 页面标题        # 必填（缺省时回退至 H1）
status: draft         # active | draft | superseded | archived
authority: synthesized # human（实践者亲验，受权威锁保护，但仍受鲜度复审约束） | synthesized（模型编译草稿）
applies_to: [proposal, bypage]  # 可选：下游消费提示
tags: []              # 可选：主题词
sources:              # 推荐：支撑本页的 cases/*.md 相对路径或外部来源标识（以真实条数呈现 1案样本 / N案验证，不造数字 confidence）
  - cases/example-case.md
last_verified: YYYY-MM-DD  # 可选：最近一次经人确认或实战验证的日期
stale_after: YYYY-MM-DD    # 可选：鲜度提醒日期（platform 建议 3–6 个月，category 建议 6–12 个月）
---
\`\`\`

每份 \`cases/*.md\` 案例底稿使用 \`type: case\`（严禁出现在 \`wiki/\` 目录），承载单品牌专属经验并记录 \`raw_sources\`（原始项目文档路径清单，供 \`scan\` 识别增量）。

## 六大演进领词（6 Leading Words）与治理纪律

1. **\`De-contextualized\`（去语境化）**：剥离客户专名与一次性数字（留在 \`cases/\`），\`wiki/\` 止步于 \`category\` 与 \`platform\`，不为单品牌建活页。
2. **\`Practitioner Delta\`（一线增量）**：只沉淀模型通用语料难以稳定给出的隐性取舍、反直觉边界与一线体感，剔除教科书套话。
3. **\`Canonical Naming\`（规范命名）**：用领域高频可召回的精准概念名命名单页，辅以 \`aliases\`，拒绝空泛大词与多主题拼盘。
4. **\`Falsifiable Hypothesis\`（可证伪假设）**：写清适用前提、置顶误用红线（\`## 误用红线\`），用真实 \`sources\` 样本量诚实标示验证基础（\`1案样本\` 必须显式写明样本边界与潜在失效前提，不伪装成铁律）。
5. **\`Counterexample Synthesis\`（反例驱动升维）**：遇新案例冲突时显式暴露张力、推导更高维边界；同族 4–5 篇 \`recipe\`/\`method\` 显露共同规律时合并升维并双索引退场旧页。
6. **\`Argumentative Progression\`（论证推进）**：\`recipe\` 与 \`expression\` 须讲清从开题、转折到落子的推进动量与页面呈现语法，而非静态要点罗列。
7. **商业/广告策略师专业语域与单品类纯化**：行文精准、克制、指向具体工作动作，统一使用业内常规用词，杜绝生造复合词与松散口语；\`category\` 活页严格遵循「一核心品类一页」（仅高度共享同一购买决策逻辑的相邻小类可合页，禁止无关行业拼盘）。
8. **目录先路由（Catalog-First）与权威锁共审**：日常消费优先通过 \`list\`（或直读 \`index.md\`）通览目录挑出 3–5 篇活页直读全文，按需辅以 \`query\` 定向查词；活跃页数偏高时通过归并升维与退场保持精炼。\`authority: human\` 严禁自动覆写，超期后门禁 \`check\` 单列 \`stale_human_page\` 与 \`human_review_due\`，Agent 须主动发起人机共审决定刷新、修订或迁入 \`archive-index.md\` 退场。
`;
}

export function initBundle(
  targetDir,
  { name = 'Working Methods Wiki', use = false, force = false, sourceRoots = null, configPath = null, env = process.env } = {},
) {
  const root = resolve(targetDir);
  if (existsSync(join(root, 'index.md')) && !force) {
    throw new Error(`目标目录已存在知识包（${join(root, 'index.md')}）；如需覆盖核心索引请加 --force`);
  }
  mkdirSync(join(root, 'cases'), { recursive: true });
  mkdirSync(join(root, 'wiki'), { recursive: true });
  mkdirSync(join(root, 'inbox'), { recursive: true });

  const date = todayIso();
  writeFileSync(join(root, 'SCHEMA.md'), defaultSchemaMarkdown(name), 'utf8');
  writeFileSync(
    join(root, 'index.md'),
    `# ${name} · 活页目录\n\n> 仅收录现行有效（\`active\` / \`draft\`）的去项目化工作方法页。已退场条目见 [archive-index.md](archive-index.md)，单项目解码底稿位于 \`cases/\`，变更历史见 [log.md](log.md)。\n\n## 核心方法与图谱\n\n<!-- 按工作场景分组列出 [页面标题](wiki/<slug>.md)（type · 一句话适用场景） -->\n`,
    'utf8',
  );
  writeFileSync(
    join(root, 'archive-index.md'),
    `# ${name} · 归档与退场目录\n\n> 收录已过时（\`archived\`）或已被新版本取代（\`superseded\`）的历史页面。\n`,
    'utf8',
  );
  writeFileSync(
    join(root, 'log.md'),
    `# ${name} · 维护日志\n\n## [${date}] 初始化知识包\n- 建立 Karpathy + OKF 两层目录骨架（\`cases/\` + \`wiki/\` + \`inbox/\`）与双索引。\n`,
    'utf8',
  );

  let boundInfo = null;
  if (use) {
    boundInfo = bindBundle(root, { sourceRoots, configPath, env });
  }
  return {
    ok: true,
    wiki_dir: root,
    name,
    bound: Boolean(use),
    config_path: boundInfo ? boundInfo.config_path : null,
    source_roots: boundInfo ? boundInfo.source_roots : [],
  };
}

export function bindBundle(targetDir, { sourceRoots = null, configPath = null, env = process.env } = {}) {
  const root = resolve(targetDir);
  if (!isBundleDir(root)) {
    throw new Error(`目标目录不是有效知识包（缺少 index.md 或 wiki/）：${root}`);
  }
  const effectiveConfigPath = resolveConfigPath({ configPath, env });
  const prev = readUserConfig(effectiveConfigPath, env) || {};
  const next = {
    ...prev,
    active_bundle: root,
    updated_at: new Date().toISOString(),
  };
  if (Array.isArray(sourceRoots)) {
    next.source_roots = [...new Set(sourceRoots.map((p) => resolve(p)))];
  } else if (!Array.isArray(next.source_roots)) {
    next.source_roots = [];
  }
  writeUserConfig(next, effectiveConfigPath, env);
  return {
    ok: true,
    active_bundle: root,
    source_roots: next.source_roots,
    config_path: effectiveConfigPath,
  };
}
