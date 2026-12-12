import { existsSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import {
  DOMAIN_SCOPED_TYPES,
  isRetiredStatus,
  isValidIsoDate,
  loadBundle,
  normalizeCaseSource,
  STARTER_TYPES,
  VALID_AUTHORITIES,
  VALID_STATUSES,
} from './bundle.mjs';

const OVERSIZED_LINE_LIMIT = 180;
const ACTIVE_WIKI_SOFT_LIMIT = 100;

function isValidLocalBundleFile(bundleRoot, href) {
  const norm = posix.normalize(href);
  if (!norm || norm.startsWith('..') || posix.isAbsolute(norm)) return false;
  return existsSync(resolve(bundleRoot, norm));
}

export function checkBundle(
  wikiDir,
  { today = new Date().toISOString().slice(0, 10) } = {},
) {
  if (!isValidIsoDate(today)) {
    throw new Error(`--today / PLANNERS_METHODS_TODAY 必须是合法的 YYYY-MM-DD 日期，收到：${today}`);
  }
  const bundle = loadBundle(wikiDir);
  const errors = [];
  const warnings = [];

  // 1. Core bundle files & directories
  const coreChecks = [
    [bundle.hasSchema, 'missing_core_file', 'SCHEMA.md', '缺少核心协议文件 SCHEMA.md'],
    [bundle.hasIndex, 'missing_core_file', 'index.md', '缺少现行活页目录 index.md'],
    [bundle.hasArchiveIndex, 'missing_core_file', 'archive-index.md', '缺少归档退场目录 archive-index.md'],
    [bundle.hasLog, 'missing_core_file', 'log.md', '缺少维护日志 log.md'],
    [bundle.hasWikiDir, 'missing_core_dir', 'wiki/', '缺少活方法页目录 wiki/'],
    [bundle.hasCasesDir, 'missing_core_dir', 'cases/', '缺少案例底稿目录 cases/'],
    [bundle.hasInboxDir, 'missing_core_dir', 'inbox/', '缺少方法收件箱目录 inbox/'],
  ];
  for (const [present, code, file, message] of coreChecks) {
    if (!present) {
      errors.push({ code, file, message });
    }
  }

  // 2. Frontmatter, required type, valid status/authority, cases/wiki separation, duplicate conceptId, broken links & sources
  const conceptIdOwners = new Map();
  for (const page of bundle.pages) {
    if (!conceptIdOwners.has(page.conceptId)) conceptIdOwners.set(page.conceptId, []);
    conceptIdOwners.get(page.conceptId).push(page.relPath);

    // Broken internal links inside page body
    for (const link of page.brokenLinks) {
      errors.push({
        code: 'broken_link',
        file: page.relPath,
        target: link.href,
        label: link.label,
        message: `断链或越界链接：[${link.label}](${link.href})`,
      });
    }

    // Broken `sources` pointing to missing `cases/...`
    for (const src of page.sources) {
      const normCase = normalizeCaseSource(src, page.relPath);
      if (normCase) {
        const valid =
          normCase.startsWith('cases/')
          && (bundle.pageMap.has(normCase) || isValidLocalBundleFile(bundle.wikiDir, normCase));
        if (!valid) {
          errors.push({
            code: 'broken_source',
            file: page.relPath,
            source: src,
            message: `出处引用指向不存在的案例底稿：${src}`,
          });
        }
      }
    }

    if (!page.frontmatter) {
      errors.push({
        code: 'missing_frontmatter',
        file: page.relPath,
        message: '缺少 YAML Frontmatter（最小元数据头）',
      });
      continue;
    }

    if (!page.type) {
      errors.push({
        code: 'missing_type',
        file: page.relPath,
        message: 'Frontmatter 缺少必填字段 `type`',
      });
    } else if (page.layer === 'wiki' && page.type === 'case') {
      errors.push({
        code: 'case_in_wiki',
        file: page.relPath,
        message: '`type: case` 严禁放置在 `wiki/` 活方法页域；单项目案例底稿必须放入 `cases/`',
      });
    } else if (page.layer === 'cases' && page.type !== 'case') {
      errors.push({
        code: 'non_case_in_cases',
        file: page.relPath,
        value: page.type,
        message: `\`cases/\` 案例底稿目录仅允许 \`type: case\`，收到 \`type: ${page.type}\`；去项目化方法页请放入 \`wiki/\``,
      });
    }

    if (!VALID_STATUSES.has(page.status)) {
      errors.push({
        code: 'invalid_status',
        file: page.relPath,
        value: page.status,
        message: `非法 status 值 "${page.status}"（允许：active | draft | superseded | archived）`,
      });
    }

    if (!VALID_AUTHORITIES.has(page.authority)) {
      errors.push({
        code: 'invalid_authority',
        file: page.relPath,
        value: page.authority,
        message: `非法 authority 值 "${page.authority}"（允许：human | synthesized）`,
      });
    }
  }

  for (const [conceptId, files] of conceptIdOwners.entries()) {
    if (files.length > 1) {
      errors.push({
        code: 'duplicate_concept_id',
        concept_id: conceptId,
        file: files[0],
        files,
        message: `重复的 conceptId "${conceptId}" 出现在多份文件中：${files.join(', ')}`,
      });
    }
  }

  // 3. Index & archive-index links: broken links + duplicates + dual-index coverage
  const inspectIndex = (indexObj, indexFileName) => {
    const targets = new Set();
    const seenCounts = new Map();
    if (!indexObj.exists) return targets;

    for (const link of indexObj.links) {
      if (link.resolved) {
        const count = (seenCounts.get(link.resolved) || 0) + 1;
        seenCounts.set(link.resolved, count);
        if (count === 2) {
          errors.push({
            code: 'duplicate_index_link',
            file: indexFileName,
            target: link.resolved,
            message: `${indexFileName} 重复收录页面链接：${link.resolved}`,
          });
        }
        targets.add(link.resolved);
      } else if (isValidLocalBundleFile(bundle.wikiDir, link.href)) {
        continue;
      } else {
        errors.push({
          code: 'broken_link',
          file: indexFileName,
          target: link.href,
          label: link.label,
          message: `${indexFileName} 含断链：[${link.label}](${link.href})`,
        });
      }
    }
    return targets;
  };

  const activeIndexed = inspectIndex(bundle.index, 'index.md');
  const archivedIndexed = inspectIndex(bundle.archiveIndex, 'archive-index.md');

  for (const page of bundle.wikiPages) {
    if (page.status === 'active' || page.status === 'draft') {
      if (bundle.hasIndex && !activeIndexed.has(page.relPath)) {
        errors.push({
          code: 'orphan_wiki_page',
          file: page.relPath,
          message: `现行活方法页（status: ${page.status}）未收录于 index.md`,
        });
      }
      if (archivedIndexed.has(page.relPath)) {
        errors.push({
          code: 'active_in_archive_index',
          file: page.relPath,
          message: `现行活方法页（status: ${page.status}）误收录于 archive-index.md，请移出归档目录`,
        });
      }
    } else if (isRetiredStatus(page.status)) {
      if (activeIndexed.has(page.relPath)) {
        errors.push({
          code: 'archived_in_active_index',
          file: page.relPath,
          message: `已退场页面（status: ${page.status}）仍滞留在 index.md，请移至 archive-index.md`,
        });
      }
      if (bundle.hasArchiveIndex && !archivedIndexed.has(page.relPath)) {
        errors.push({
          code: 'archived_missing_from_archive_index',
          file: page.relPath,
          message: `已退场页面（status: ${page.status}）未收录于 archive-index.md`,
        });
      }
    }
  }

  // 4. Soft warnings & governance summary (never exit 1 alone)
  const stalePages = [];
  const humanReviewDue = [];
  const humanLockedPages = [];
  const typeCounts = new Map();
  const typeOwners = new Map();

  for (const page of bundle.pages) {
    if (isRetiredStatus(page.status)) continue;

    if (page.authority === 'human') {
      humanLockedPages.push({
        concept_id: page.conceptId,
        rel_path: page.relPath,
        layer: page.layer,
        title: page.title,
        last_verified: page.lastVerified,
        stale_after: page.staleAfter,
      });
    }

    if (isValidIsoDate(page.staleAfter) && page.staleAfter < today) {
      const staleItem = {
        concept_id: page.conceptId,
        rel_path: page.relPath,
        layer: page.layer,
        title: page.title,
        authority: page.authority,
        last_verified: page.lastVerified,
        stale_after: page.staleAfter,
      };
      stalePages.push(staleItem);

      if (page.authority === 'human') {
        humanReviewDue.push({
          ...staleItem,
          reason: 'stale_after_passed',
        });
        warnings.push({
          code: 'stale_human_page',
          file: page.relPath,
          concept_id: page.conceptId,
          title: page.title,
          stale_after: page.staleAfter,
          last_verified: page.lastVerified,
          message: `人类权威页已超过鲜度期限（stale_after: ${page.staleAfter}），请主动发起人机复审讨论，确认刷新日期、修订或退场`,
        });
      } else {
        warnings.push({
          code: 'stale_page',
          file: page.relPath,
          concept_id: page.conceptId,
          title: page.title,
          stale_after: page.staleAfter,
          last_verified: page.lastVerified,
          message: `页面已超过鲜度期限（stale_after: ${page.staleAfter}），建议核验或更新`,
        });
      }
    }

    if (page.layer !== 'wiki') continue;

    if (DOMAIN_SCOPED_TYPES.has(page.type) && page.domain.length === 0) {
      warnings.push({
        code: 'missing_domain',
        file: page.relPath,
        type: page.type,
        message: `\`type: ${page.type}\` 活方法页缺少 \`domain\` 作用域标识（如 domain: [小红书] 或 domain: [运动户外]），建议补充以便区分适用边界`,
      });
    }

    if (page.sources.length === 0) {
      warnings.push({
        code: 'missing_sources',
        file: page.relPath,
        message: '活方法页缺少 `sources` 出处锚点（建议关联 cases/*.md 或外部来源）',
      });
    }

    const wikiOut = page.outgoing.filter((rel) => bundle.pageMap.get(rel)?.layer === 'wiki');
    const wikiIn = page.backlinks.filter((rel) => bundle.pageMap.get(rel)?.layer === 'wiki');
    if (wikiOut.length === 0 && wikiIn.length === 0) {
      warnings.push({
        code: 'isolated_graph_node',
        file: page.relPath,
        message: '孤立图谱节点：在 wiki/ 域中无任何出链或入链，建议通过相对 Markdown 链接建立跨页关联',
      });
    }

    if (page.lineCount > OVERSIZED_LINE_LIMIT) {
      warnings.push({
        code: 'oversized_page',
        file: page.relPath,
        lines: page.lineCount,
        limit: OVERSIZED_LINE_LIMIT,
        message: `活方法页篇幅过长（${page.lineCount} 行 > ${OVERSIZED_LINE_LIMIT} 行），建议拆分为主题聚焦页并互链`,
      });
    }

    if (page.type && page.type !== 'case') {
      typeCounts.set(page.type, (typeCounts.get(page.type) || 0) + 1);
      if (!typeOwners.has(page.type)) typeOwners.set(page.type, []);
      typeOwners.get(page.type).push(page.relPath);
    }
  }

  const sortedTypes = [...typeCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const typeDistribution = Object.fromEntries(sortedTypes);
  const singletonCustomTypes = sortedTypes
    .filter(([t, count]) => !STARTER_TYPES.has(t) && count === 1)
    .map(([t]) => t)
    .sort();

  for (const customType of singletonCustomTypes) {
    const owner = typeOwners.get(customType)?.[0] || '';
    warnings.push({
      code: 'singleton_custom_type',
      file: owner,
      type: customType,
      message: `涌现自定义页型 "${customType}" 仅出现 1 次（${owner}），可在复盘时决定保留为新页型或归并至现有词表`,
    });
  }

  const pendingInbox = bundle.inbox.map((item) => ({
    rel_path: item.relPath,
    title: item.title,
    date: item.date,
  }));
  if (pendingInbox.length > 0) {
    warnings.push({
      code: 'pending_inbox',
      file: 'inbox/',
      count: pendingInbox.length,
      files: pendingInbox.map((i) => i.rel_path),
      message: `方法收件箱有 ${pendingInbox.length} 条待吸收反思便签`,
    });
  }

  const activeWikiPages = bundle.wikiPages.filter((p) => p.status === 'active' || p.status === 'draft').length;
  const archivedWikiPages = bundle.wikiPages.filter((p) => isRetiredStatus(p.status)).length;
  if (activeWikiPages > ACTIVE_WIKI_SOFT_LIMIT) {
    warnings.push({
      code: 'catalog_bloat_hint',
      file: 'index.md',
      active_wiki_pages: activeWikiPages,
      threshold: ACTIVE_WIKI_SOFT_LIMIT,
      message: `现行活方法页数量偏高（${activeWikiPages} > ${ACTIVE_WIKI_SOFT_LIMIT}），建议优先对同族方法或配方执行归并升维，并将已过时或被替代页面通过双索引迁入 archive-index.md 退场，以维持「目录先路由」的高信噪比`,
    });
  }

  return {
    ok: errors.length === 0,
    wiki_dir: bundle.wikiDir,
    checked_at: today,
    stats: {
      wiki_pages: bundle.wikiPages.length,
      active_wiki_pages: activeWikiPages,
      archived_wiki_pages: archivedWikiPages,
      case_pages: bundle.casePages.length,
      inbox_items: bundle.inbox.length,
      hard_errors: errors.length,
      warnings: warnings.length,
    },
    errors,
    warnings,
    governance: {
      type_distribution: typeDistribution,
      singleton_custom_types: singletonCustomTypes,
      stale_pages: stalePages,
      human_review_due: humanReviewDue,
      human_locked_count: humanLockedPages.length,
      human_locked_pages: humanLockedPages,
      pending_inbox_count: pendingInbox.length,
      pending_inbox: pendingInbox,
    },
  };
}

export function formatCheckText(report) {
  const lines = [
    `${report.ok ? 'PASS' : 'FAIL'} ${report.wiki_dir} (${report.checked_at})`,
    `Stats: wiki=${report.stats.wiki_pages} (active=${report.stats.active_wiki_pages}, archived=${report.stats.archived_wiki_pages}), cases=${report.stats.case_pages}, inbox=${report.stats.inbox_items}, errors=${report.stats.hard_errors}, warnings=${report.stats.warnings}`,
  ];

  if (report.errors.length > 0) {
    lines.push('', 'Hard Errors:');
    for (const err of report.errors) {
      lines.push(`  - [${err.code}] ${err.file}: ${err.message}`);
    }
  }

  const gov = report.governance;
  if (gov.human_review_due.length > 0) {
    lines.push('', `Human Review Due (${gov.human_review_due.length}):`);
    for (const item of gov.human_review_due) {
      lines.push(`  - [stale_human_page] ${item.rel_path} ("${item.title}", stale_after=${item.stale_after})`);
    }
  }

  if (report.warnings.length > 0) {
    lines.push('', 'Soft Warnings:');
    for (const w of report.warnings) {
      lines.push(`  - [${w.code}] ${w.file}: ${w.message}`);
    }
  }

  const typesSummary = Object.entries(gov.type_distribution)
    .map(([k, v]) => `${k}:${v}`)
    .join(', ');
  lines.push(
    '',
    'Governance Summary:',
    `  Types: ${typesSummary || '(none)'}`,
    `  Singleton custom types: ${gov.singleton_custom_types.length ? gov.singleton_custom_types.join(', ') : '(none)'}`,
    `  Human-locked pages: ${gov.human_locked_count}`,
    `  Pending inbox: ${gov.pending_inbox_count}`,
  );

  return `${lines.join('\n')}\n`;
}
