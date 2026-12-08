import {
  evaluateFreshness,
  formatPageBadges,
  isValidIsoDate,
  matchesDomainFilter,
  STARTER_TYPE_ORDER,
  STARTER_TYPE_RANK,
} from './bundle.mjs';

function typeGroupRank(type) {
  const norm = String(type || '').trim().toLowerCase();
  if (!norm) return STARTER_TYPE_ORDER.length + 1;
  return STARTER_TYPE_RANK.has(norm) ? STARTER_TYPE_RANK.get(norm) : STARTER_TYPE_ORDER.length;
}

function compareCatalogItems(a, b) {
  const rankDiff = typeGroupRank(a.type) - typeGroupRank(b.type);
  if (rankDiff !== 0) return rankDiff;

  const typeA = String(a.type || '').trim().toLowerCase();
  const typeB = String(b.type || '').trim().toLowerCase();
  const typeDiff = typeA.localeCompare(typeB, 'en');
  if (typeDiff !== 0) return typeDiff;

  const authDiff = (a.authority === 'human' ? 0 : 1) - (b.authority === 'human' ? 0 : 1);
  if (authDiff !== 0) return authDiff;

  const sourceDiff = (b.source_count || 0) - (a.source_count || 0);
  if (sourceDiff !== 0) return sourceDiff;

  const titleDiff = String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hans-CN');
  if (titleDiff !== 0) return titleDiff;

  return String(a.rel_path || '').localeCompare(String(b.rel_path || ''), 'en');
}

export function listBundle(
  bundle,
  {
    type = null,
    domain = null,
    appliesTo = null,
    includeArchived = false,
    today = new Date().toISOString().slice(0, 10),
  } = {},
) {
  if (!isValidIsoDate(today)) {
    throw new Error(`--today / PLANNERS_METHODS_TODAY 必须是合法的 YYYY-MM-DD 日期，收到：${today}`);
  }

  const typeFilter = type != null ? String(type).trim() : null;
  const appliesToFilter = appliesTo != null ? String(appliesTo).trim() : null;
  const domainFilters = (Array.isArray(domain) ? domain : domain != null ? [domain] : [])
    .map((d) => String(d).trim())
    .filter(Boolean);

  const typeLower = typeFilter ? typeFilter.toLowerCase() : null;
  const appliesToLower = appliesToFilter ? appliesToFilter.toLowerCase() : null;
  const domainLowerList = domainFilters.map((d) => d.toLowerCase());

  const items = [];
  for (const page of bundle.wikiPages) {
    if (!includeArchived && page.status !== 'active' && page.status !== 'draft') continue;
    if (typeLower && String(page.type || '').toLowerCase() !== typeLower) continue;
    if (appliesToLower && !page.appliesTo.some((tag) => tag.toLowerCase() === appliesToLower)) continue;
    if (domainLowerList.length > 0 && !matchesDomainFilter(page, domainLowerList)) continue;

    const freshness = evaluateFreshness(page, today);
    items.push({
      concept_id: page.conceptId,
      title: page.title,
      type: page.type,
      domain: page.domain || [],
      tags: page.tags || [],
      source_count: page.sourceCount ?? (page.sources || []).length,
      authority: page.authority,
      status: page.status,
      stale: freshness.stale,
      needs_human_review: freshness.needs_human_review,
      freshness_note: freshness.freshness_note,
      summary: page.summary,
      rel_path: page.relPath,
      abs_path: page.absPath,
    });
  }

  items.sort(compareCatalogItems);

  return {
    ok: true,
    configured: true,
    wiki_dir: bundle.wikiDir,
    as_of: today,
    filters: {
      type: typeFilter || null,
      domain: domainFilters,
      applies_to: appliesToFilter || null,
      include_archived: includeArchived,
    },
    total: items.length,
    stale_count: items.filter((item) => item.stale).length,
    human_review_due_count: items.filter((item) => item.needs_human_review).length,
    items,
    note: '工作方法目录用于「目录先路由」：请先按页型、领域作用域、标签与摘要挑选 3–5 篇目标活页，再直读其正文；绝不替代当次项目的一手事实或事实核查。',
  };
}

function condenseSingleLine(text, maxLen = 110) {
  const single = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!single) return '';
  return single.length > maxLen ? `${single.slice(0, maxLen)}…` : single;
}

export function formatListText(result) {
  const headerParts = [`Catalog: ${result.total} page(s) (${result.wiki_dir}, as_of=${result.as_of})`];
  if (result.stale_count > 0) headerParts.push(`stale=${result.stale_count}`);
  if (result.human_review_due_count > 0) headerParts.push(`human_review_due=${result.human_review_due_count}`);
  const lines = [headerParts.join(' | ')];

  const activeFilters = [];
  if (result.filters?.type) activeFilters.push(`type=${result.filters.type}`);
  if (result.filters?.domain && result.filters.domain.length > 0) {
    activeFilters.push(`domain=${result.filters.domain.join(',')}`);
  }
  if (result.filters?.applies_to) activeFilters.push(`applies_to=${result.filters.applies_to}`);
  if (result.filters?.include_archived) activeFilters.push('include_archived=true');
  if (activeFilters.length > 0) {
    lines.push(`Filters: ${activeFilters.join(', ')}`);
  }

  if (!result.items || result.items.length === 0) {
    lines.push(activeFilters.length > 0 ? '(无匹配活方法页)' : '(无现行活方法页)');
    return `${lines.join('\n')}\n`;
  }

  for (const item of result.items) {
    const title = condenseSingleLine(item.title, 80);
    const tagSegment = item.tags && item.tags.length > 0
      ? ` ${item.tags.map((t) => `#${condenseSingleLine(t, 32)}`).join(' ')}`
      : '';
    const summary = condenseSingleLine(item.summary, 110);
    const summarySegment = summary ? ` — ${summary}` : '';

    lines.push(`- ${formatPageBadges(item)} ${title}${tagSegment}${summarySegment} (${item.rel_path})`);
  }

  return `${lines.join('\n')}\n`;
}
