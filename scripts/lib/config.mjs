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
  return `# ${title} · Schema

本目录是一个独立的工作方法库，以纯净 Markdown 和简洁 YAML Frontmatter 为唯一真源。

## 目录结构（案例与方法分离）

\`\`\`text
<bundle>/
├── SCHEMA.md          ← 本说明（结构、字段与维护约定）
├── index.md           ← 现行目录（仅列 active / draft 方法页，与 \`list\` 共同作为日常查页入口）
├── archive-index.md   ← 归档目录（仅列 archived / superseded 页面）
├── log.md             ← 倒序维护日志（最新记录在顶部）
├── cases/             ← 单项目案例底稿（保留背景、过程转折、单品牌细节与出处）
├── wiki/              ← 可迁移方法页（止步于 category 与 platform，不为单品牌建页）
└── inbox/             ← 反思暂存区（随时记一笔，后续统一整理）
\`\`\`

## Frontmatter 约定（兼容 OKF 宽容格式）

解析器忽略未知自定义字段，可随时扩展：

\`\`\`yaml
---
type: method          # 必填；5 类默认页型：method | recipe | expression | platform | category（允许按需新增）
domain: []            # platform 与 category 推荐填写（品类遵循「一核心品类一页」，如 [运动户外]），通用页留空
title: 页面标题        # 推荐（缺省取 H1）
status: draft         # active | draft | superseded | archived
authority: synthesized # human（人工确认，不自动覆盖，到期需复审） | synthesized（模型整理草稿）
applies_to: [proposal, bypage]  # 可选：下游按场景预筛
tags: []              # 可选：检索标签
sources:              # 推荐：对应的 cases/*.md 相对路径或外部出处（真实条数显示为 1案样本 / N案验证）
  - cases/example-case.md
last_verified: YYYY-MM-DD  # 可选：最近一次经人确认或验证日期
stale_after: YYYY-MM-DD    # 可选：复审到期日（platform 建议 3–6 个月，category 建议 6–12 个月）
---
\`\`\`

\`cases/*.md\` 案例底稿使用 \`type: case\`（不能放进 \`wiki/\`），记录单品牌细节和 \`raw_sources\`（原始项目文件路径，供 \`scan\` 识别增量）。

## 六大提炼原则与写作约定

1. **\`De-contextualized\`（去项目化）**：客户专名和单品牌细节留在 \`cases/\`，\`wiki/\` 止步于 \`category\` 和 \`platform\`。
2. **\`Practitioner Delta\`（一线增量）**：只写模型靠通用知识难以稳定给出的隐性取舍、反直觉边界与一线经验，剔除教科书套话。
3. **\`Canonical Naming\`（规范命名）**：一页聚焦一个清晰主题，用实践者常喊的概念名作标题并配 \`aliases\`，不拼大杂烩。
4. **\`Falsifiable Hypothesis\`（可证伪假设）**：写清适用前提与避坑红线（\`## 误用红线\`），以 \`sources\` 真实条数呈现验证底数（\`1案样本\` 写明样本边界与失效前提）。
5. **\`Counterexample Synthesis\`（反例驱动演进）**：遇新案例冲突时推导出更高层边界；同类 4–5 篇 \`recipe\`/\`method\` 显露共同规律时合并成一篇总页，旧页移入 \`archive-index.md\`。
6. **\`Argumentative Progression\`（论证推进）**：\`recipe\` 和 \`expression\` 写清逻辑推进与页面承接，不列静态大纲清单。
7. **策略师语域与单品类边界**：使用精准克制的商业/广告策略师语域和业内常规用词，不生造复合黑话，也不写松散口语；\`category\` 遵循「一核心品类一页」。
8. **先看目录选页与过期复审**：日常查页优先用 \`list\`（或直接看 \`index.md\`）挑 3–5 篇读全文，按需补跑 \`query\`；活跃页变多时靠合并与归档保持精炼。\`authority: human\` 页面不自动覆盖，到期后由 \`check\` 标出（\`stale_human_page\` / \`human_review_due\`），需先找人讨论再决定沿用、修改还是归档。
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
