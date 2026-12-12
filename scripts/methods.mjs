#!/usr/bin/env node
import { isValidIsoDate, loadBundle } from './lib/bundle.mjs';
import { checkBundle, formatCheckText } from './lib/check.mjs';
import { bindBundle, initBundle, resolveBundleDir } from './lib/config.mjs';
import { formatListText, listBundle } from './lib/list.mjs';
import { formatQueryText, queryBundle } from './lib/query.mjs';
import { renderBundle } from './lib/render.mjs';
import { extractText, scanWorkspaces } from './lib/scan.mjs';

class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CliUsageError';
  }
}

const UNCONFIGURED_HINT =
  '尚未绑定工作方法知识包。请运行 `node scripts/methods.mjs init <dir> --use` 初始化并绑定，或传入 `--wiki-dir <dir>` / 设置环境变量 `PLANNERS_METHODS_DIR`。';

const TOP_HELP = `planners-methods — 开源工作方法 Wiki 引擎统一 CLI

用法:
  node scripts/methods.mjs <command> [options]

核心命令:
  init <dir>     初始化标准知识包骨架（cases/ + wiki/ + inbox/ + 双索引）
  use <dir>      绑定活动知识包并可选登记多源根
  config         查看三层知识包发现链解析状态（--wiki-dir > PLANNERS_METHODS_DIR > 本机配置）
  check          统一门禁体检（硬错误退出 1；软治理信号含过期人类权威页复审队列）
  list           目录先路由主入口：紧凑列出全部现行活方法页元数据与摘要（支持 --type / --domain / --applies-to / --optional / --text）
  query          辅助定向查词与多跳追溯（对 platform/category 启用领域/标签准入，默认返回前 5 条 1 跳邻居，支持 --type / --domain / --applies-to / --hops / --max-neighbors / --optional）
  scan           多源根云盘安全降噪盘点与增量状态计算
  extract <file> 轻量文档正文抽取（.md/.txt/.html/.pptx/.docx/.pdf）
  render         编译单文件离线阅读页

通用选项:
  --help, -h             查看帮助（支持 <command> --help）
  --config-path <path>   覆盖本机配置文件路径（亦可用 PLANNERS_METHODS_CONFIG 环境变量）
  --text                 以人类可读文本格式输出（默认输出结构化 JSON）

退出码:
  0  成功（含 --optional 未配置静默空返）
  1  门禁不通过（check 存在硬错误）
  2  参数错误、未知选项或运行异常
`;

function parseArgs(argv, { flags = {}, minPositional = 0, maxPositional = Infinity } = {}) {
  const opts = {};
  for (const [name, kind] of Object.entries(flags)) {
    if (kind === 'boolean') opts[name] = false;
    else if (kind === 'multi') opts[name] = [];
    else opts[name] = null;
  }
  const positional = [];
  let endOfFlags = false;

  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (!endOfFlags && (tok === '--help' || tok === '-h')) {
      return { help: true, opts, positional };
    }
    if (!endOfFlags && tok === '--') {
      endOfFlags = true;
      continue;
    }
    if (!endOfFlags && tok.startsWith('-')) {
      if (!tok.startsWith('--')) {
        throw new CliUsageError(`未知短选项：${tok}`);
      }
      const eqIdx = tok.indexOf('=');
      const rawName = eqIdx === -1 ? tok.slice(2) : tok.slice(2, eqIdx);
      const inlineVal = eqIdx === -1 ? null : tok.slice(eqIdx + 1);
      const kind = flags[rawName];
      if (!kind) {
        throw new CliUsageError(`未知选项：--${rawName}`);
      }
      if (kind === 'boolean') {
        if (inlineVal !== null) {
          throw new CliUsageError(`开关选项 --${rawName} 不接受参数值`);
        }
        opts[rawName] = true;
      } else {
        let val = inlineVal;
        if (val === null) {
          if (i + 1 >= argv.length || argv[i + 1].startsWith('-')) {
            throw new CliUsageError(`选项 --${rawName} 缺少参数值`);
          }
          i += 1;
          val = argv[i];
        }
        if (kind === 'multi') opts[rawName].push(val);
        else opts[rawName] = val;
      }
      continue;
    }
    positional.push(tok);
  }

  if (positional.length < minPositional) {
    throw new CliUsageError(`缺少必需位置参数（至少需要 ${minPositional} 个）`);
  }
  if (positional.length > maxPositional) {
    throw new CliUsageError(`多余的位置参数：${positional.slice(maxPositional).join(' ')}`);
  }

  return { help: false, opts, positional };
}

function parsePositiveInt(raw, flagName, { min = 0, max = Infinity } = {}) {
  const trimmed = String(raw ?? '').trim();
  const n = /^-?\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new CliUsageError(`--${flagName} 必须是 ${min} 到 ${max} 之间的整数，收到：${raw}`);
  }
  return n;
}

function emit(payload, { textMode = false, formatText = null } = {}) {
  if (textMode && typeof formatText === 'function') {
    process.stdout.write(formatText(payload));
  } else {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  }
}

function resolveToday(rawToday) {
  const today = rawToday !== null && rawToday !== undefined
    ? String(rawToday).trim()
    : (process.env.PLANNERS_METHODS_TODAY?.trim() || new Date().toISOString().slice(0, 10));
  if (!isValidIsoDate(today)) {
    throw new CliUsageError(`--today / PLANNERS_METHODS_TODAY 必须是合法的 YYYY-MM-DD 日期，收到：${today}`);
  }
  return today;
}

function parseCatalogFiltersAndToday(opts) {
  if (opts.type !== null && !opts.type.trim()) {
    throw new CliUsageError('--type 不能为空');
  }
  if (opts.domain.some((d) => !d.trim())) {
    throw new CliUsageError('--domain 不能为空');
  }
  if (opts['applies-to'] !== null && !opts['applies-to'].trim()) {
    throw new CliUsageError('--applies-to 不能为空');
  }
  const typeFilter = opts.type ? opts.type.trim() : null;
  const domainFilters = opts.domain.map((d) => d.trim());
  const appliesToFilter = opts['applies-to'] ? opts['applies-to'].trim() : null;
  const today = resolveToday(opts.today);

  return { typeFilter, domainFilters, appliesToFilter, today };
}

function resolveActiveBundle(opts, { required = false, requireExists = true } = {}) {
  const resolved = resolveBundleDir({
    explicitDir: opts['wiki-dir'] || null,
    configPath: opts['config-path'] || null,
  });
  const ready = resolved.configured && (!requireExists || resolved.exists);
  if (required && !ready) {
    throw new CliUsageError(
      resolved.configured
        ? `指定的知识包目录无效或缺失核心文件：${resolved.wikiDir}`
        : UNCONFIGURED_HINT,
    );
  }
  return { ...resolved, ready };
}

const COMMANDS = {
  init: {
    help: `用法: node scripts/methods.mjs init <dir> [options]

在目标目录初始化标准工作方法知识包骨架（SCHEMA.md / index.md / archive-index.md / log.md / cases/ / wiki/ / inbox/）。

选项:
  --name <title>         知识包标题（默认 "Working Methods Wiki"）
  --use                  初始化后立即绑定为当前活动知识包
  --source-root <path>   登记源工作区路径（可重复传入，配合 --use 生效）
  --force                允许覆写已存在的核心索引文件
  --config-path <path>   指定用户配置文件路径
  --text                 以文本格式输出
  --help, -h             查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          name: 'string',
          use: 'boolean',
          force: 'boolean',
          'source-root': 'multi',
          'config-path': 'string',
          text: 'boolean',
        },
        minPositional: 1,
        maxPositional: 1,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.init.help);
        return 0;
      }
      const { opts, positional } = parsed;
      if (opts['source-root'].length > 0 && !opts.use) {
        throw new CliUsageError('--source-root 仅在搭配 --use 绑定配置时生效');
      }
      const result = initBundle(positional[0], {
        name: opts.name || 'Working Methods Wiki',
        use: opts.use,
        force: opts.force,
        sourceRoots: opts['source-root'].length > 0 ? opts['source-root'] : null,
        configPath: opts['config-path'] || null,
      });
      emit(result, {
        textMode: opts.text,
        formatText: (r) =>
          `Initialized bundle: ${r.wiki_dir}\n`
          + `Name: ${r.name}\n`
          + `Bound: ${r.bound ? `yes (${r.config_path})` : 'no'}\n`
          + (r.source_roots.length ? `Source roots: ${r.source_roots.join(', ')}\n` : ''),
      });
      return 0;
    },
  },

  use: {
    help: `用法: node scripts/methods.mjs use <dir> [options]

将已存在的有效知识包目录绑定为当前活动知识包。

选项:
  --source-root <path>   登记源工作区路径（可重复传入，替换已登记列表）
  --config-path <path>   指定用户配置文件路径
  --text                 以文本格式输出
  --help, -h             查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          'source-root': 'multi',
          'config-path': 'string',
          text: 'boolean',
        },
        minPositional: 1,
        maxPositional: 1,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.use.help);
        return 0;
      }
      const { opts, positional } = parsed;
      const result = bindBundle(positional[0], {
        sourceRoots: opts['source-root'].length > 0 ? opts['source-root'] : null,
        configPath: opts['config-path'] || null,
      });
      emit(result, {
        textMode: opts.text,
        formatText: (r) =>
          `Active bundle: ${r.active_bundle}\n`
          + `Config path: ${r.config_path}\n`
          + (r.source_roots.length ? `Source roots: ${r.source_roots.join(', ')}\n` : ''),
      });
      return 0;
    },
  },

  config: {
    help: `用法: node scripts/methods.mjs config [options]

查看当前活动知识包的三层发现链解析结果（--wiki-dir > PLANNERS_METHODS_DIR > 用户配置）。

选项:
  --wiki-dir <dir>       显式指定知识包路径（测试或覆盖优先级）
  --config-path <path>   指定用户配置文件路径
  --optional             兼容下游可选探针调用（未配置知识包时保持退出码 0）
  --text                 以文本格式输出
  --help, -h             查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          'wiki-dir': 'string',
          'config-path': 'string',
          optional: 'boolean',
          text: 'boolean',
        },
        minPositional: 0,
        maxPositional: 0,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.config.help);
        return 0;
      }
      const { opts } = parsed;
      const resolved = resolveBundleDir({
        explicitDir: opts['wiki-dir'] || null,
        configPath: opts['config-path'] || null,
      });
      const payload = {
        ok: true,
        configured: resolved.configured,
        source: resolved.source,
        wiki_dir: resolved.wikiDir,
        exists: resolved.exists,
        config_path: resolved.configPath,
        source_roots: resolved.sourceRoots,
        ...(resolved.configured ? {} : { hint: UNCONFIGURED_HINT }),
      };
      emit(payload, {
        textMode: opts.text,
        formatText: (p) =>
          `Configured: ${p.configured ? 'yes' : 'no'} (source: ${p.source})\n`
          + (p.wiki_dir ? `Bundle: ${p.wiki_dir} (valid: ${p.exists ? 'yes' : 'no'})\n` : '')
          + `Config path: ${p.config_path}\n`
          + (p.source_roots.length ? `Source roots: ${p.source_roots.join(', ')}\n` : '')
          + (p.hint ? `Hint: ${p.hint}\n` : ''),
      });
      return 0;
    },
  },

  check: {
    help: `用法: node scripts/methods.mjs check [options]

对知识包执行统一确定性门禁体检：
- 硬错误（退出 1）：核心文件缺失、缺 frontmatter/type、非法 status/authority、重复 conceptId、断链、失效 cases/ 出处、wiki/ 误放 case、双索引错位、孤儿页、重复索引链接。
- 软治理信号（不单独导致失败）：过期项、人类权威页过期复审队列（stale_human_page / human_review_due）、platform/category 缺 domain（missing_domain）、缺出处、孤立图谱节点、超长活页（>180 行）、活跃活页体量偏高软提示（catalog_bloat_hint，>100 页）、涌现 type 分布与单例漂移、待处理收件箱、人类权威锁计数。

选项:
  --wiki-dir <dir>       显式指定知识包路径
  --config-path <path>   指定用户配置文件路径
  --today <YYYY-MM-DD>   覆盖鲜度判定基准日期（亦可用 PLANNERS_METHODS_TODAY 环境变量）
  --optional             未配置知识包时优雅返回 configured: false 并以退出码 0 退出
  --text                 以人类可读文本格式输出
  --help, -h             查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          'wiki-dir': 'string',
          'config-path': 'string',
          today: 'string',
          optional: 'boolean',
          text: 'boolean',
        },
        minPositional: 0,
        maxPositional: 0,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.check.help);
        return 0;
      }
      const { opts } = parsed;
      const today = resolveToday(opts.today);
      const resolved = resolveActiveBundle(opts, { required: !opts.optional, requireExists: Boolean(opts.optional) });
      if (!resolved.ready) {
        const payload = {
          ok: true,
          configured: false,
          skipped: true,
          source: resolved.source,
          wiki_dir: resolved.wikiDir,
          checked_at: today,
          hint: UNCONFIGURED_HINT,
        };
        emit(payload, {
          textMode: opts.text,
          formatText: (p) => `SKIPPED (unconfigured): ${p.hint}\n`,
        });
        return 0;
      }

      const report = checkBundle(resolved.wikiDir, { today });
      emit(report, { textMode: opts.text, formatText: formatCheckText });
      return report.ok ? 0 : 1;
    },
  },

  list: {
    help: `用法: node scripts/methods.mjs list [options]

「目录先路由（Catalog-First）」主入口：一次性紧凑列出全部现行活方法页（active / draft）的页型、领域作用域、标签、样本量、权威态、状态、鲜度提示与摘要，供 Agent 凭语义与标签直选 3–5 篇后再读全文。

选项:
  --type <type>          按页型过滤（核心 5 种子：method / recipe / expression / platform / category，或自定义涌现词）
  --domain <name>        按平台或品类作用域过滤（可重复传入，支持大小写不敏感子串/精确匹配；同时保留全部通用页）
  --applies-to <tag>     按适用下游场景过滤（如 proposal / bypage）
  --include-archived     包含 archived / superseded 退场页面
  --today <YYYY-MM-DD>   覆盖鲜度判定基准日期（亦可用 PLANNERS_METHODS_TODAY 环境变量）
  --optional             未配置知识包时返回 configured: false 与空列表（退出 0）
  --wiki-dir <dir>       显式指定知识包路径
  --config-path <path>   指定用户配置文件路径
  --text                 以单行紧凑文本卡片格式输出
  --help, -h             查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          type: 'string',
          domain: 'multi',
          'applies-to': 'string',
          'include-archived': 'boolean',
          today: 'string',
          optional: 'boolean',
          'wiki-dir': 'string',
          'config-path': 'string',
          text: 'boolean',
        },
        minPositional: 0,
        maxPositional: 0,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.list.help);
        return 0;
      }
      const { opts } = parsed;
      const { typeFilter, domainFilters, appliesToFilter, today } = parseCatalogFiltersAndToday(opts);

      const resolved = resolveActiveBundle(opts, { required: !opts.optional, requireExists: true });
      if (!resolved.ready) {
        const payload = {
          ok: true,
          configured: false,
          source: resolved.source,
          wiki_dir: resolved.wikiDir,
          as_of: today,
          filters: {
            type: typeFilter || null,
            domain: domainFilters,
            applies_to: appliesToFilter || null,
            include_archived: opts['include-archived'],
          },
          total: 0,
          stale_count: 0,
          human_review_due_count: 0,
          items: [],
          hint: UNCONFIGURED_HINT,
        };
        emit(payload, {
          textMode: opts.text,
          formatText: (p) => `SKIPPED (unconfigured): ${p.hint}\n`,
        });
        return 0;
      }

      const bundle = loadBundle(resolved.wikiDir);
      const result = listBundle(bundle, {
        type: typeFilter,
        domain: domainFilters,
        appliesTo: appliesToFilter,
        includeArchived: opts['include-archived'],
        today,
      });
      emit(result, {
        textMode: opts.text,
        formatText: formatListText,
      });
      return 0;
    },
  },

  query: {
    help: `用法: node scripts/methods.mjs query [keywords...] [options]

按中英文关键词、type、domain 与 applies_to 检索活方法页，并展开 1–2 跳图谱邻居，自动摘取误用红线、页面表达结构、作用域与证据样本量及鲜度复审提示。
未传入 --domain 且提供关键词时，platform / category 活页须命中自身标题、别名、领域作用域或标签才参与计分上榜；传入一个或多个 --domain 时，保留全部通用页并仅纳入命中作用域的限定页。

选项:
  --query <text>           查询关键词（亦可作为位置参数传入）
  --type <type>            按页型过滤（核心 5 种子：method / recipe / expression / platform / category，或自定义涌现词）
  --domain <name>          按平台或品类作用域过滤（可重复传入，支持大小写不敏感子串/精确匹配；同时保留全部通用页）
  --applies-to <tag>       按适用下游场景过滤（如 proposal / bypage）
  --hops <0|1|2>           图谱展开跳数（默认 1）
  --max-neighbors <0-50>   每条结果最多返回的关联邻居数（默认 5，按跳数、出链优先、同域/通用优先、人类权威优先截断）
  --limit <1-25>           返回条数上限（默认 6）
  --include-cases          包含 cases/ 案例底稿与 source_case 邻居
  --include-archived       包含 archived / superseded 退场页面
  --today <YYYY-MM-DD>     覆盖鲜度判定基准日期（亦可用 PLANNERS_METHODS_TODAY 环境变量）
  --optional               未配置知识包时返回 configured: false 与空结果集（退出 0）
  --wiki-dir <dir>         显式指定知识包路径
  --config-path <path>     指定用户配置文件路径
  --text                   以人类可读文本格式输出
  --help, -h               查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          query: 'string',
          type: 'string',
          domain: 'multi',
          'applies-to': 'string',
          hops: 'string',
          'max-neighbors': 'string',
          limit: 'string',
          'include-cases': 'boolean',
          'include-archived': 'boolean',
          today: 'string',
          optional: 'boolean',
          'wiki-dir': 'string',
          'config-path': 'string',
          text: 'boolean',
        },
        minPositional: 0,
        maxPositional: Infinity,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.query.help);
        return 0;
      }
      const { opts, positional } = parsed;
      const queryText = [opts.query, ...positional].filter(Boolean).join(' ').trim();
      const { typeFilter, domainFilters, appliesToFilter, today } = parseCatalogFiltersAndToday(opts);
      if (!queryText && !typeFilter && !appliesToFilter && domainFilters.length === 0) {
        throw new CliUsageError('请至少提供 --query、<keywords>、--type、--domain 或 --applies-to 之一');
      }

      const hops = opts.hops !== null ? parsePositiveInt(opts.hops, 'hops', { min: 0, max: 2 }) : 1;
      const maxNeighbors = opts['max-neighbors'] !== null
        ? parsePositiveInt(opts['max-neighbors'], 'max-neighbors', { min: 0, max: 50 })
        : 5;
      const limit = opts.limit !== null ? parsePositiveInt(opts.limit, 'limit', { min: 1, max: 25 }) : 6;

      const resolved = resolveActiveBundle(opts, { required: !opts.optional, requireExists: true });
      if (!resolved.ready) {
        const payload = {
          ok: true,
          configured: false,
          source: resolved.source,
          wiki_dir: resolved.wikiDir,
          query: queryText,
          results: [],
          total_matches: 0,
          returned: 0,
          hint: UNCONFIGURED_HINT,
        };
        emit(payload, {
          textMode: opts.text,
          formatText: (p) => `SKIPPED (unconfigured): ${p.hint}\n`,
        });
        return 0;
      }

      const bundle = loadBundle(resolved.wikiDir);
      const result = queryBundle(bundle, {
        query: queryText,
        type: typeFilter,
        domain: domainFilters,
        appliesTo: appliesToFilter,
        hops,
        maxNeighbors,
        limit,
        includeCases: opts['include-cases'],
        includeArchived: opts['include-archived'],
        today,
      });
      emit(result, {
        textMode: opts.text,
        formatText: formatQueryText,
      });
      return 0;
    },
  },

  scan: {
    help: `用法: node scripts/methods.mjs scan [roots...] [options]

多源根云盘安全降噪盘点，输出按项目聚合的高信号候选文件清单与增量状态。

选项:
  --root <path>                  指定源目录（可重复传入；未提供时回退至已登记 source_roots）
  --wiki-dir <dir>               显式指定知识包路径（用于按 cases/ raw_sources 判重）
  --config-path <path>           指定用户配置文件路径
  --max-depth <n>                最大扫描深度（默认 4）
  --limit <n>                    返回项目数上限（默认 80）
  --max-files-per-project <n>    每项目返回交付物/过程文件上限（默认 60）
  --only-pending                 仅返回尚未全部入库的项目
  --text                         以文本格式输出
  --help, -h                     查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          root: 'multi',
          'wiki-dir': 'string',
          'config-path': 'string',
          'max-depth': 'string',
          limit: 'string',
          'max-files-per-project': 'string',
          'only-pending': 'boolean',
          text: 'boolean',
        },
        minPositional: 0,
        maxPositional: Infinity,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.scan.help);
        return 0;
      }
      const { opts, positional } = parsed;
      const resolved = resolveBundleDir({
        explicitDir: opts['wiki-dir'] || null,
        configPath: opts['config-path'] || null,
      });
      if (opts['wiki-dir'] && !resolved.exists) {
        throw new CliUsageError(`指定的知识包目录无效或缺失核心文件：${resolved.wikiDir}`);
      }
      const roots = [...positional, ...opts.root];
      const effectiveRoots = roots.length > 0 ? roots : resolved.sourceRoots;
      if (!effectiveRoots.length) {
        throw new CliUsageError('请至少提供一个源目录（位置参数 / --root），或先通过 use --source-root 登记源目录');
      }
      const maxDepth = opts['max-depth'] !== null ? parsePositiveInt(opts['max-depth'], 'max-depth', { min: 0, max: 20 }) : 4;
      const limit = opts.limit !== null ? parsePositiveInt(opts.limit, 'limit', { min: 1, max: 500 }) : 80;
      const maxFilesPerProject = opts['max-files-per-project'] !== null
        ? parsePositiveInt(opts['max-files-per-project'], 'max-files-per-project', { min: 1, max: 1000 })
        : 60;
      const result = scanWorkspaces(effectiveRoots, {
        wikiDir: resolved.configured && resolved.exists ? resolved.wikiDir : null,
        maxDepth,
        limit,
        maxFilesPerProject,
        onlyPending: opts['only-pending'],
      });
      emit(result, {
        textMode: opts.text,
        formatText: (r) => {
          const lines = [
            `Scanned ${r.scanned_roots.length} root(s): ${r.total_projects} projects, ${r.total_candidate_files} candidates (ignored ${r.ignored_noise_files}, cloud-only ${r.cloud_only_files})`,
          ];
          for (const p of r.projects) {
            lines.push(`- [${p.status}|${p.profile}] ${p.project} (candidates=${p.total_candidates}, cloud_only=${p.cloud_only_files})`);
          }
          return `${lines.join('\n')}\n`;
        },
      });
      return 0;
    },
  },

  extract: {
    help: `用法: node scripts/methods.mjs extract <file> [options]

轻量无重依赖提取文档正文（支持 .md/.txt/.html/.pptx/.docx/.pdf），默认拒读未下载云端占位符。

选项:
  --max-chars <n>        最大返回字符数（默认 60000）
  --allow-cloud          显式允许读取云端占位文件（可能触发云盘下载）
  --text                 仅输出提取出的纯文本正文
  --help, -h             查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          'max-chars': 'string',
          'allow-cloud': 'boolean',
          text: 'boolean',
        },
        minPositional: 1,
        maxPositional: 1,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.extract.help);
        return 0;
      }
      const { opts, positional } = parsed;
      const maxChars = opts['max-chars'] !== null ? parsePositiveInt(opts['max-chars'], 'max-chars', { min: 1, max: 500000 }) : 60000;
      const result = extractText(positional[0], {
        maxChars,
        allowCloud: opts['allow-cloud'],
      });
      emit(result, {
        textMode: opts.text,
        formatText: (r) => `${r.text}\n`,
      });
      return 0;
    },
  },

  render: {
    help: `用法: node scripts/methods.mjs render [options]

将知识包编译为零外链的单文件离线阅读页 HTML。

选项:
  --wiki-dir <dir>       显式指定知识包路径
  --config-path <path>   指定用户配置文件路径
  --output, --out <path> 输出 HTML 路径（默认 <wiki-dir>/wiki-viewer.html）
  --title <text>         自定义阅读页标题
  --today <YYYY-MM-DD>   覆盖鲜度判定与生成基准日期（亦可用 PLANNERS_METHODS_TODAY 环境变量）
  --text                 以文本格式输出
  --help, -h             查看本命令帮助
`,
    run(argv) {
      const parsed = parseArgs(argv, {
        flags: {
          'wiki-dir': 'string',
          'config-path': 'string',
          out: 'string',
          output: 'string',
          title: 'string',
          today: 'string',
          text: 'boolean',
        },
        minPositional: 0,
        maxPositional: 0,
      });
      if (parsed.help) {
        process.stdout.write(COMMANDS.render.help);
        return 0;
      }
      if (parsed.opts.out && parsed.opts.output && parsed.opts.out !== parsed.opts.output) {
        throw new CliUsageError('--out 与 --output 不能同时指定不同的输出路径');
      }
      const { opts } = parsed;
      const today = resolveToday(opts.today);
      const resolved = resolveActiveBundle(opts, { required: true, requireExists: true });
      const result = renderBundle(resolved.wikiDir, {
        outPath: opts.output || opts.out || null,
        title: opts.title || null,
        today,
      });
      emit(result, {
        textMode: opts.text,
        formatText: (r) => `Rendered offline viewer: ${r.out_path} (${r.bytes} bytes)\n`,
      });
      return 0;
    },
  },
};

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    process.stdout.write(TOP_HELP);
    process.exitCode = 0;
    return;
  }
  const cmdName = argv[0];
  const cmd = COMMANDS[cmdName];
  if (!cmd) {
    process.stderr.write(`未知子命令：${cmdName}\n运行 \`node scripts/methods.mjs --help\` 查看可用命令。\n`);
    process.exitCode = 2;
    return;
  }
  try {
    const code = await cmd.run(argv.slice(1));
    process.exitCode = typeof code === 'number' ? code : 0;
  } catch (err) {
    process.stderr.write(`Error: ${err?.message || String(err)}\n`);
    process.exitCode = 2;
  }
}

main();
