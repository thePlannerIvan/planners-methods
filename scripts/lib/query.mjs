import {
  DOMAIN_SCOPED_TYPES,
  domainsOverlap,
  evaluateFreshness,
  formatPageBadges,
  isRetiredStatus,
  isUniversalPage,
  isValidIsoDate,
  matchesDomainFilter,
  normalizeCaseSource,
} from './bundle.mjs';

const STOPWORDS = new Set([
  '如何', '怎么', '怎样', '什么', '需要', '可以', '一个', '我们', '进行', '通过', '找到', '关于', '这个', '那个',
  'how', 'what', 'why', 'when', 'with', 'from', 'that', 'this', 'the', 'and', 'for',
]);

const HAN_BREAK_CHARS = new Set([
  '的', '了', '和', '与', '在', '是', '把', '被', '给', '让', '向', '从', '到',
  '吗', '呢', '吧', '着', '过', '么', '之', '及', '或', '并', '做', '用',
]);

const ZH_SEGMENTER = new Intl.Segmenter('zh', { granularity: 'word' });

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function flushHanRun(run, out) {
  if (run.length < 2) {
    run.length = 0;
    return;
  }
  if (run.length <= 4) {
    out.push(run.join(''));
  }
  if (run.length >= 3) {
    for (let i = 0; i < run.length - 1; i += 1) {
      out.push(`${run[i]}${run[i + 1]}`);
    }
  }
  run.length = 0;
}

export function tokenizeQuery(query) {
  const chunks = String(query ?? '')
    .toLowerCase()
    .split(/[\s,，、；;|/。！？!?：:（）()【】[\]“”""''‘’《》<>·]+/u)
    .filter(Boolean);

  if (chunks.length === 0) return [];

  const tokens = [];
  for (const chunk of chunks) {
    tokens.push(chunk);

    if (/[-_–—]/.test(chunk)) {
      for (const part of chunk.split(/[-_–—]+/).filter(Boolean)) {
        if (part.length > 1 || /\p{Script=Han}/u.test(part)) {
          tokens.push(part);
        }
      }
    }

    if (/\p{Script=Han}/u.test(chunk)) {
      const hanRun = [];
      for (const seg of ZH_SEGMENTER.segment(chunk)) {
        if (!seg.isWordLike) {
          flushHanRun(hanRun, tokens);
          continue;
        }
        const word = seg.segment;
        const isSingleHan = word.length === 1 && /\p{Script=Han}/u.test(word);
        if (isSingleHan) {
          if (HAN_BREAK_CHARS.has(word)) {
            flushHanRun(hanRun, tokens);
          } else {
            hanRun.push(word);
          }
        } else {
          flushHanRun(hanRun, tokens);
          if (word.length > 1) {
            tokens.push(word);
          }
        }
      }
      flushHanRun(hanRun, tokens);
    }
  }

  const filtered = [...new Set(tokens.filter((t) => t.length > 0 && !STOPWORDS.has(t)))];
  if (filtered.length > 0) return filtered;
  return [...new Set(chunks)];
}

const METADATA_WEIGHTS = {
  title: 5,
  aliases: 4,
  conceptId: 4,
  tags: 3,
  domain: 3,
  type: 3,
  appliesTo: 2,
};

const STRUCTURED_BODY_WEIGHTS = {
  summary: 3,
  headings: 2.5,
  pitfalls: 2,
  pageStructure: 2,
};

const BODY_WEIGHT = 1;

function countTermOccurrences(text, term) {
  if (!text || !term) return 0;
  if (/^[a-z0-9][a-z0-9_-]*$/.test(term) && term.length <= 2) {
    const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(term)}(?![a-z0-9])`, 'g');
    let count = 0;
    while (re.exec(text) !== null) count += 1;
    return count;
  }
  return text.split(term).length - 1;
}

function scorePage(page, terms) {
  const metadataFields = {
    title: String(page.title || '').toLowerCase(),
    aliases: page.aliases.join(' ').toLowerCase(),
    conceptId: String(page.conceptId || '').toLowerCase(),
    tags: page.tags.join(' ').toLowerCase(),
    domain: (page.domain || []).join(' ').toLowerCase(),
    type: String(page.type || '').toLowerCase(),
    appliesTo: page.appliesTo.join(' ').toLowerCase(),
  };

  const structuredBodyFields = {
    summary: String(page.summary || '').toLowerCase(),
    headings: page.headings.join(' ').toLowerCase(),
    pitfalls: String(page.pitfalls || '').toLowerCase(),
    pageStructure: String(page.pageStructure || '').toLowerCase(),
  };

  const bodyText = String(page.body || '').toLowerCase();
  const h1Match = bodyText.match(/^#\s+(.+)$/m);
  const h1Text = h1Match ? h1Match[1] : '';

  let score = 0;
  const matchedTerms = new Set();
  const matchedFields = new Set();

  for (const term of terms) {
    let titleMatched = false;
    for (const [field, text] of Object.entries(metadataFields)) {
      const occ = countTermOccurrences(text, term);
      if (occ > 0) {
        score += Math.min(occ, 4) * METADATA_WEIGHTS[field];
        matchedTerms.add(term);
        matchedFields.add(field);
        if (field === 'title') titleMatched = true;
      }
    }

    let coveredBodyOcc = titleMatched ? countTermOccurrences(h1Text, term) : 0;
    for (const [field, text] of Object.entries(structuredBodyFields)) {
      const occ = countTermOccurrences(text, term);
      if (occ > 0) {
        score += Math.min(occ, 4) * STRUCTURED_BODY_WEIGHTS[field];
        matchedTerms.add(term);
        matchedFields.add(field);
        if (bodyText.includes(text.slice(0, Math.min(text.length, 40))) || field === 'headings') {
          coveredBodyOcc += occ;
        }
      }
    }

    const bodyOcc = countTermOccurrences(bodyText, term);
    if (bodyOcc > 0) {
      const residualOcc = Math.max(0, bodyOcc - coveredBodyOcc);
      if (residualOcc > 0) {
        score += Math.min(residualOcc, 4) * BODY_WEIGHT;
        matchedTerms.add(term);
        matchedFields.add('body');
      } else if (!matchedTerms.has(term)) {
        score += BODY_WEIGHT;
        matchedTerms.add(term);
        matchedFields.add('body');
      }
    }
  }

  // Multi-term coverage bonus when query matches several distinct terms
  if (matchedTerms.size > 1) {
    score += (matchedTerms.size - 1) * 0.5;
  }

  // Slight boost for human-verified and active pages
  if (score > 0 && page.authority === 'human') score += 1.5;
  if (score > 0 && page.status === 'active') score += 0.5;

  return {
    score: Math.round(score * 10) / 10,
    matched_terms: [...matchedTerms],
    matched_fields: [...matchedFields],
  };
}

function relationSortRank(relation) {
  if (relation === 'source_case' || relation === 'links_to') return 0;
  return 1;
}

function neighborDomainAlignmentRank(originPage, targetPage, domainLowerList) {
  if (isUniversalPage(targetPage)) return 0;
  if (domainsOverlap(originPage?.domain, targetPage.domain)) return 0;
  if (domainLowerList?.length > 0 && domainsOverlap(domainLowerList, targetPage.domain)) return 0;
  return 1;
}

function expandNeighbors(
  bundle,
  startRelPath,
  maxHops,
  { includeCases, includeArchived, maxNeighbors = 5, domainLowerList = [], today },
) {
  if (maxHops <= 0) {
    return { neighbors: [], total: 0, truncated: false };
  }
  const originPage = bundle.pageMap.get(startRelPath);
  const visited = new Set([startRelPath]);
  const queue = [{ rel: startRelPath, hop: 0 }];
  const discovered = [];

  while (queue.length) {
    const { rel, hop } = queue.shift();
    if (hop >= maxHops) continue;
    const page = bundle.pageMap.get(rel);
    if (!page) continue;

    const sourceCaseEdges = includeCases
      ? page.sources
          .map((s) => (bundle.pageMap.has(s) ? s : normalizeCaseSource(s, page.relPath)))
          .filter((s) => s && bundle.pageMap.has(s))
          .map((r) => ({ rel: r, relation: 'source_case' }))
      : [];

    const edges = [
      ...sourceCaseEdges,
      ...page.outgoing.map((r) => ({ rel: r, relation: 'links_to' })),
      ...page.backlinks.map((r) => ({ rel: r, relation: 'linked_by' })),
    ];

    for (const edge of edges) {
      if (visited.has(edge.rel)) continue;
      const target = bundle.pageMap.get(edge.rel);
      if (!target) continue;
      if (!includeCases && target.layer === 'cases') continue;
      if (!includeArchived && isRetiredStatus(target.status)) continue;

      visited.add(edge.rel);
      const targetFreshness = evaluateFreshness(target, today);
      discovered.push({
        domainAlignRank: neighborDomainAlignmentRank(originPage, target, domainLowerList),
        item: {
          hop: hop + 1,
          relation: edge.relation,
          concept_id: target.conceptId,
          title: target.title,
          type: target.type,
          domain: target.domain || [],
          source_count: target.sourceCount ?? (target.sources || []).length,
          status: target.status,
          authority: target.authority,
          stale: targetFreshness.stale,
          needs_human_review: targetFreshness.needs_human_review,
          rel_path: target.relPath,
          abs_path: target.absPath,
          summary: target.summary,
        },
      });
      queue.push({ rel: edge.rel, hop: hop + 1 });
    }
  }

  discovered.sort(
    (a, b) =>
      a.item.hop - b.item.hop
      || relationSortRank(a.item.relation) - relationSortRank(b.item.relation)
      || a.domainAlignRank - b.domainAlignRank
      || (a.item.authority === 'human' ? 0 : 1) - (b.item.authority === 'human' ? 0 : 1)
      || a.item.rel_path.localeCompare(b.item.rel_path),
  );

  const total = discovered.length;
  const neighbors = discovered.slice(0, maxNeighbors).map((entry) => entry.item);
  return {
    neighbors,
    total,
    truncated: total > neighbors.length,
  };
}

function passesDomainAdmissionGate(page, terms) {
  const identityFields = [
    String(page.title || '').toLowerCase(),
    (page.aliases || []).join(' ').toLowerCase(),
    (page.domain || []).join(' ').toLowerCase(),
    (page.tags || []).join(' ').toLowerCase(),
  ];
  return terms.some((term) => identityFields.some((text) => countTermOccurrences(text, term) > 0));
}

function statusSortRank(status) {
  if (status === 'active') return 0;
  if (status === 'draft') return 1;
  return 2;
}

export function queryBundle(
  bundle,
  {
    query = '',
    type = null,
    domain = null,
    appliesTo = null,
    hops = 1,
    maxNeighbors = 5,
    includeCases = false,
    includeArchived = false,
    limit = 6,
    today = new Date().toISOString().slice(0, 10),
  } = {},
) {
  const q = String(query ?? '').trim();
  const typeFilter = type != null ? String(type).trim() : null;
  const appliesToFilter = appliesTo != null ? String(appliesTo).trim() : null;
  const domainFilters = (Array.isArray(domain) ? domain : domain != null ? [domain] : [])
    .map((d) => String(d).trim())
    .filter(Boolean);

  if (!q && !typeFilter && !appliesToFilter && domainFilters.length === 0) {
    throw new Error('请至少提供 --query、<keywords>、--type、--domain 或 --applies-to 之一');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) {
    throw new Error('--limit 必须是 1 到 25 之间的整数');
  }
  if (!Number.isInteger(hops) || hops < 0 || hops > 2) {
    throw new Error('--hops 必须是 0、1 或 2');
  }
  if (!Number.isInteger(maxNeighbors) || maxNeighbors < 0 || maxNeighbors > 50) {
    throw new Error('--max-neighbors 必须是 0 到 50 之间的整数');
  }
  if (!isValidIsoDate(today)) {
    throw new Error(`--today / PLANNERS_METHODS_TODAY 必须是合法的 YYYY-MM-DD 日期，收到：${today}`);
  }

  const terms = q ? tokenizeQuery(q) : [];
  const typeLower = typeFilter ? typeFilter.toLowerCase() : null;
  const appliesToLower = appliesToFilter ? appliesToFilter.toLowerCase() : null;
  const domainLowerList = domainFilters.map((d) => d.toLowerCase());

  const candidates = includeCases ? bundle.pages : bundle.wikiPages;
  const results = [];

  if (!q || terms.length > 0) {
    for (const page of candidates) {
      if (!includeArchived && isRetiredStatus(page.status)) continue;
      if (typeLower && String(page.type || '').toLowerCase() !== typeLower) continue;
      if (appliesToLower && !page.appliesTo.some((tag) => tag.toLowerCase() === appliesToLower)) continue;
      if (domainLowerList.length > 0 && !matchesDomainFilter(page, domainLowerList)) continue;
      if (
        terms.length > 0
        && domainLowerList.length === 0
        && page.layer !== 'cases'
        && DOMAIN_SCOPED_TYPES.has(String(page.type || '').toLowerCase())
        && !passesDomainAdmissionGate(page, terms)
      ) {
        continue;
      }

      let match = { score: 1, matched_terms: [], matched_fields: [] };
      if (terms.length > 0) {
        match = scorePage(page, terms);
        if (match.score <= 0) continue;
      }

      const freshness = evaluateFreshness(page, today);
      const neighborExpansion = expandNeighbors(bundle, page.relPath, hops, {
        includeCases,
        includeArchived,
        maxNeighbors,
        domainLowerList,
        today,
      });

      results.push({
        concept_id: page.conceptId,
        title: page.title,
        layer: page.layer,
        type: page.type,
        domain: page.domain || [],
        source_count: page.sourceCount ?? (page.sources || []).length,
        status: page.status,
        authority: page.authority,
        applies_to: page.appliesTo,
        tags: page.tags,
        summary: page.summary,
        pitfalls: page.pitfalls,
        page_structure: page.pageStructure,
        sources: page.sources,
        last_verified: page.lastVerified,
        stale_after: page.staleAfter,
        stale: freshness.stale,
        needs_human_review: freshness.needs_human_review,
        freshness_note: freshness.freshness_note,
        rel_path: page.relPath,
        abs_path: page.absPath,
        ...match,
        neighbors: neighborExpansion.neighbors,
        neighbors_total: neighborExpansion.total,
        neighbors_truncated: neighborExpansion.truncated,
      });
    }
  }

  results.sort(
    (a, b) =>
      b.score - a.score
      || (a.authority === 'human' ? 0 : 1) - (b.authority === 'human' ? 0 : 1)
      || statusSortRank(a.status) - statusSortRank(b.status)
      || a.rel_path.localeCompare(b.rel_path),
  );

  const returnedResults = results.slice(0, limit);

  return {
    ok: true,
    configured: true,
    wiki_dir: bundle.wikiDir,
    as_of: today,
    query: q,
    terms,
    filters: {
      type: typeFilter || null,
      domain: domainFilters,
      applies_to: appliesToFilter || null,
      hops,
      max_neighbors: maxNeighbors,
      include_cases: includeCases,
      include_archived: includeArchived,
    },
    total_matches: results.length,
    returned: returnedResults.length,
    stale_matches: returnedResults.filter((r) => r.stale).length,
    human_review_due_matches: returnedResults.filter((r) => r.needs_human_review).length,
    results: returnedResults,
    note: '工作方法上下文仅用于启发分析思路、项目推进与页面表达；绝不替代当次项目的一手事实或事实核查。',
  };
}

function condenseSnippet(text, maxLen = 220) {
  const single = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ');
  return single.length > maxLen ? `${single.slice(0, maxLen)}…` : single;
}

export function formatQueryText(r) {
  const lines = [
    `Query "${r.query || '*'}" -> ${r.returned}/${r.total_matches} matches (${r.wiki_dir}, as_of=${r.as_of})`,
  ];

  const activeFilters = [];
  if (r.filters?.type) activeFilters.push(`type=${r.filters.type}`);
  if (r.filters?.domain && r.filters.domain.length > 0) activeFilters.push(`domain=${r.filters.domain.join(',')}`);
  if (r.filters?.applies_to) activeFilters.push(`applies_to=${r.filters.applies_to}`);
  if (r.filters) activeFilters.push(`hops=${r.filters.hops}`);
  if (r.filters?.max_neighbors != null) activeFilters.push(`max_neighbors=${r.filters.max_neighbors}`);
  if (r.filters?.include_cases) activeFilters.push('include_cases=true');
  if (r.filters?.include_archived) activeFilters.push('include_archived=true');
  if (activeFilters.length > 0) {
    lines.push(`Filters: ${activeFilters.join(', ')}`);
  }

  if (r.results.length === 0) {
    lines.push('(无匹配结果)');
    return `${lines.join('\n')}\n`;
  }

  for (const item of r.results) {
    lines.push(`- ${formatPageBadges(item)} ${item.title} (${item.rel_path}, score=${item.score})`);
    if (item.freshness_note) {
      lines.push(`  鲜度提示: ${item.freshness_note}`);
    }
    if (item.summary) {
      lines.push(`  摘要: ${condenseSnippet(item.summary, 200)}`);
    }
    if (item.pitfalls) {
      lines.push(`  误用红线: ${condenseSnippet(item.pitfalls, 240)}`);
    }
    if (item.page_structure) {
      lines.push(`  页面表达: ${condenseSnippet(item.page_structure, 240)}`);
    }
    if (item.neighbors && item.neighbors.length > 0) {
      const nbSummary = item.neighbors
        .map((n) => {
          const domMark = n.domain && n.domain.length > 0 ? ` [${n.domain.join('/')}]` : '';
          const staleMark = n.needs_human_review ? ' [NEEDS_HUMAN_REVIEW]' : n.stale ? ' [STALE]' : '';
          return `[hop${n.hop}|${n.relation}] ${n.title}${domMark} (${n.rel_path})${staleMark}`;
        })
        .join('; ');
      const truncNote = item.neighbors_truncated
        ? ` （仅显示前 ${item.neighbors.length}/${item.neighbors_total} 条，可用 --max-neighbors 展开）`
        : '';
      lines.push(`  关联邻居: ${nbSummary}${truncNote}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
