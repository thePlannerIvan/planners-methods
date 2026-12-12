import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, posix, relative, resolve, sep } from 'node:path';

export const STARTER_TYPES = new Set([
  'method',
  'recipe',
  'expression',
  'platform',
  'category',
]);
export const STARTER_TYPE_ORDER = [...STARTER_TYPES];
export const STARTER_TYPE_RANK = new Map(STARTER_TYPE_ORDER.map((t, idx) => [t, idx]));
export const DOMAIN_SCOPED_TYPES = new Set(['platform', 'category']);
export const VALID_STATUSES = new Set(['active', 'draft', 'superseded', 'archived']);
export const VALID_AUTHORITIES = new Set(['human', 'synthesized']);

export function isRetiredStatus(status) {
  return status === 'archived' || status === 'superseded';
}

export function isValidIsoDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = new Date(`${str}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === str;
}

export function isUniversalPage(page) {
  const doms = page.domain || [];
  return doms.length === 0 && !DOMAIN_SCOPED_TYPES.has(String(page.type || '').toLowerCase());
}

export function domainsOverlap(domsA, domsB) {
  if (!domsA?.length || !domsB?.length) return false;
  const lowerA = domsA.map((d) => String(d).toLowerCase());
  const lowerB = domsB.map((d) => String(d).toLowerCase());
  return lowerA.some((a) => lowerB.some((b) => a === b || a.includes(b) || b.includes(a)));
}

export function matchesDomainFilter(page, domainLowerList) {
  if (!domainLowerList || domainLowerList.length === 0) return true;
  if (isUniversalPage(page)) return true;
  return domainsOverlap(page.domain, domainLowerList);
}

export function evaluateFreshness(page, today) {
  if (isRetiredStatus(page.status)) {
    return {
      stale: false,
      needs_human_review: false,
      freshness_note: null,
    };
  }

  const stale = isValidIsoDate(page.staleAfter) && page.staleAfter < today;
  if (!stale) {
    return {
      stale: false,
      needs_human_review: false,
      freshness_note: null,
    };
  }

  const needsHumanReview = page.authority === 'human';
  const freshnessNote = needsHumanReview
    ? `人类权威页已超期（stale_after: ${page.staleAfter}），引用前请主动与实践者复审讨论，确认刷新日期、修订或退场。`
    : `页面已超期（stale_after: ${page.staleAfter}），建议结合近期实战核验或更新。`;

  return {
    stale: true,
    needs_human_review: needsHumanReview,
    freshness_note: freshnessNote,
  };
}

export function formatPageBadges(item) {
  const typeLabel = item.type || 'untyped';
  const scopeBadge = item.domain && item.domain.length > 0
    ? `${typeLabel} · ${item.domain.join('/')}`
    : typeLabel;
  const badges = [scopeBadge, item.authority, item.status];
  const sourceCount = Number(item.source_count ?? (item.sources ? item.sources.length : 0));
  if (sourceCount >= 2) badges.push(`${sourceCount}案验证`);
  else if (sourceCount === 1) badges.push('1案样本');
  if (item.needs_human_review) badges.push('NEEDS_HUMAN_REVIEW');
  if (item.stale) badges.push('STALE');
  return `[${badges.join(' | ')}]`;
}

export function normalizeRelativeRef(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^(?:\.\.?\/)+/, '');
  return cleaned ? posix.normalize(cleaned) : '';
}

export function normalizeCaseSource(src, fromRelPath = null) {
  const trimmed = String(src ?? '').trim().split('#', 1)[0].trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('cases/') || trimmed.startsWith('./cases/')) {
    return posix.normalize(trimmed);
  }
  if (/^(?:\.\.?\/)+cases\//.test(trimmed)) {
    if (fromRelPath) {
      const fromDir = posix.dirname(fromRelPath);
      return posix.normalize(fromDir === '.' ? trimmed : posix.join(fromDir, trimmed));
    }
    return normalizeRelativeRef(trimmed);
  }
  if (fromRelPath && String(fromRelPath).startsWith('cases/') && /^\.\.?\//.test(trimmed)) {
    const fromDir = posix.dirname(fromRelPath);
    const joined = posix.normalize(posix.join(fromDir, trimmed));
    if (joined.startsWith('cases/')) return joined;
  }
  return null;
}

function toPosix(p) {
  return p.split(sep).join('/');
}

function unquote(val) {
  const s = String(val ?? '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseScalar(raw) {
  const s = String(raw ?? '').trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    const items = [];
    let cur = '';
    let quote = null;
    for (let i = 0; i < inner.length; i += 1) {
      const ch = inner[i];
      if (quote) {
        if (ch === quote && inner[i - 1] !== '\\') quote = null;
        else cur += ch;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ',') {
        if (cur.trim()) items.push(unquote(cur));
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) items.push(unquote(cur));
    return items;
  }
  return unquote(s);
}

function stripInlineComment(valRaw) {
  let quote = null;
  for (let i = 0; i < valRaw.length; i += 1) {
    const ch = valRaw[i];
    if (quote) {
      if (ch === quote && valRaw[i - 1] !== '\\') quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(valRaw[i - 1]))) {
      return valRaw.slice(0, i).trim();
    }
  }
  return valRaw.trim();
}

/**
 * Forgiving YAML frontmatter parser (zero external deps, extensible metadata).
 * Supports scalars, inline arrays, multi-line `- item` lists, and one-level nested maps.
 */
export function parseFrontmatter(raw) {
  const text = String(raw ?? '').replace(/^\uFEFF/, '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { frontmatter: null, body: text, frontmatterLines: 0 };

  const block = match[1];
  const body = text.slice(match[0].length);
  const fm = {};
  let currentBlockKey = null;

  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const listMatch = line.match(/^\s+-\s+(.*)$/) || (currentBlockKey ? line.match(/^-\s+(.*)$/) : null);
    if (listMatch && currentBlockKey) {
      if (!Array.isArray(fm[currentBlockKey])) fm[currentBlockKey] = [];
      fm[currentBlockKey].push(parseScalar(stripInlineComment(listMatch[1])));
      continue;
    }

    const nestedKvMatch = line.match(/^\s+([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (nestedKvMatch && currentBlockKey) {
      if (!fm[currentBlockKey] || Array.isArray(fm[currentBlockKey]) || typeof fm[currentBlockKey] !== 'object') {
        fm[currentBlockKey] = {};
      }
      const subVal = stripInlineComment(nestedKvMatch[2]);
      fm[currentBlockKey][nestedKvMatch[1]] = subVal === '' ? null : parseScalar(subVal);
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1];
      const valRaw = stripInlineComment(kvMatch[2]);
      if (valRaw === '') {
        fm[key] = null;
        currentBlockKey = key;
      } else {
        fm[key] = parseScalar(valRaw);
        currentBlockKey = null;
      }
    }
  }

  return {
    frontmatter: fm,
    body,
    frontmatterLines: match[0].split(/\r?\n/).length - 1,
  };
}

function stripNonLinkRegions(md) {
  return String(md ?? '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

export function extractMarkdownLinks(md) {
  const clean = stripNonLinkRegions(md);
  const links = [];
  const mdRe = /(?<!!)\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m;
  while ((m = mdRe.exec(clean)) !== null) {
    const href = m[2].trim();
    if (/^(https?:|mailto:|#)/i.test(href)) continue;
    links.push({ kind: 'markdown', label: m[1].trim(), href: href.split('#')[0] });
  }
  return links;
}

export function extractSections(body) {
  const sections = [];
  const lines = String(body ?? '').split(/\r?\n/);
  let h1 = null;
  let cur = null;

  for (const line of lines) {
    const h1m = line.match(/^#\s+(.+)$/);
    if (h1m && !h1) {
      h1 = h1m[1].trim();
      continue;
    }
    const h2m = line.match(/^##\s+(.+)$/);
    if (h2m) {
      if (cur) sections.push({ heading: cur.heading, content: cur.lines.join('\n').trim() });
      cur = { heading: h2m[1].trim(), lines: [] };
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  if (cur) sections.push({ heading: cur.heading, content: cur.lines.join('\n').trim() });

  return { h1, sections };
}

function listMarkdownFiles(dir, rootDir) {
  const out = [];
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  function walk(cur) {
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = join(cur, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && extname(entry.name).toLowerCase() === '.md') {
        out.push({ absPath: full, relPath: toPosix(relative(rootDir, full)) });
      }
    }
  }
  walk(dir);
  return out.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

function asScalarString(val) {
  if (val == null || Array.isArray(val) || typeof val === 'object') return null;
  const s = String(val).trim();
  return s || null;
}

function asStringArray(val) {
  if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
  if (typeof val === 'string' && val.trim()) return [val.trim()];
  return [];
}

function firstParagraphSummary(body, sections) {
  const summarySec = sections.find((s) => /^(摘要|核心判断|适用场景|解决的问题|一句话|Summary|Core)/i.test(s.heading));
  if (summarySec?.content) {
    return summarySec.content.split(/\r?\n/).find((l) => l.trim() && !l.trim().startsWith('#'))?.replace(/^(?:[-*>]+\s+)+/, '').trim() || '';
  }
  for (const line of String(body ?? '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('---')) continue;
    return t.replace(/^(?:[-*>]+\s+)+/, '').trim();
  }
  return '';
}

function findSnippet(sections, pattern) {
  const hit = sections.find((s) => pattern.test(s.heading));
  if (!hit) return null;
  const text = hit.content.trim();
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}

export function resolveLinkTarget(fromRelPath, link, pageMap) {
  const href = typeof link === 'string' ? link : link?.href;
  if (!href) return null;
  const fromDir = posix.dirname(fromRelPath);
  const joined = posix.normalize(fromDir === '.' ? href : posix.join(fromDir, href));
  if (pageMap.has(joined)) return joined;
  if (!joined.endsWith('.md') && pageMap.has(`${joined}.md`)) return `${joined}.md`;
  return null;
}

export function loadBundle(wikiDir) {
  const root = resolve(wikiDir);
  const indexFile = join(root, 'index.md');
  const archiveIndexFile = join(root, 'archive-index.md');
  const logFile = join(root, 'log.md');
  const schemaFile = join(root, 'SCHEMA.md');
  const wikiDirPath = join(root, 'wiki');
  const casesDirPath = join(root, 'cases');
  const inboxDirPath = join(root, 'inbox');

  const hasWikiDir = existsSync(wikiDirPath) && statSync(wikiDirPath).isDirectory();
  const hasCasesDir = existsSync(casesDirPath) && statSync(casesDirPath).isDirectory();
  const hasInboxDir = existsSync(inboxDirPath) && statSync(inboxDirPath).isDirectory();

  const wikiFiles = listMarkdownFiles(wikiDirPath, root);
  const caseFiles = listMarkdownFiles(casesDirPath, root);
  const inboxFiles = listMarkdownFiles(inboxDirPath, root);

  const pages = [];
  const loadPage = ({ absPath, relPath }, layer) => {
    const raw = readFileSync(absPath, 'utf8');
    const lineCount = raw.split(/\r?\n/).length;
    const { frontmatter, body } = parseFrontmatter(raw);
    const fm = frontmatter || {};
    const { h1, sections } = extractSections(body);
    const slug = basename(relPath, '.md');
    const conceptId = asScalarString(fm.id) || relPath.replace(/\.md$/i, '');
    const title = asScalarString(fm.title) || asScalarString(fm.name) || h1 || slug;
    const rawLinks = extractMarkdownLinks(body);

    const hasExplicitStatus = Boolean(frontmatter && Object.prototype.hasOwnProperty.call(frontmatter, 'status') && frontmatter.status !== null);
    const hasExplicitAuthority = Boolean(frontmatter && Object.prototype.hasOwnProperty.call(frontmatter, 'authority') && frontmatter.authority !== null);
    const status = hasExplicitStatus ? (asScalarString(fm.status) ?? '') : 'active';
    const authority = hasExplicitAuthority ? (asScalarString(fm.authority) ?? '') : 'synthesized';
    const domain = asStringArray(fm.domain);
    const sources = asStringArray(fm.sources);

    return {
      layer, // 'wiki' | 'cases'
      conceptId,
      slug,
      relPath,
      absPath,
      lineCount,
      frontmatter,
      type: asScalarString(fm.type),
      domain,
      title,
      aliases: asStringArray(fm.aliases),
      status,
      authority,
      appliesTo: asStringArray(fm.applies_to),
      tags: asStringArray(fm.tags),
      sources,
      sourceCount: sources.length,
      rawSources: asStringArray(fm.raw_sources),
      lastVerified: asScalarString(fm.last_verified),
      staleAfter: asScalarString(fm.stale_after),
      updated: asScalarString(fm.updated),
      summary: asScalarString(fm.summary) || firstParagraphSummary(body, sections),
      // Read-compatibility for legacy external user pages still using the retired heading
      pitfalls: findSnippet(sections, new RegExp('(误用|避坑|红线|高频规则|高频防' + '线|失效|反模式|Pitfall|Anti-pattern)', 'i')),
      pageStructure: findSnippet(sections, /(页面表达|页序|论证结构|Slide|Page Structure)/i),
      headings: sections.map((s) => s.heading),
      sections,
      body,
      rawLinks,
      outgoing: [],
      backlinks: [],
      brokenLinks: [],
    };
  };

  for (const f of wikiFiles) pages.push(loadPage(f, 'wiki'));
  for (const f of caseFiles) pages.push(loadPage(f, 'cases'));

  const pageMap = new Map();
  for (const p of pages) {
    pageMap.set(p.relPath, p);
  }

  // Resolve graph edges & backlinks
  const rootReserved = new Set(['SCHEMA.md', 'index.md', 'archive-index.md', 'log.md']);
  for (const page of pages) {
    const seenOut = new Set();
    for (const link of page.rawLinks) {
      const resolvedRel = resolveLinkTarget(page.relPath, link, pageMap);
      if (resolvedRel) {
        if (resolvedRel !== page.relPath && !seenOut.has(resolvedRel)) {
          seenOut.add(resolvedRel);
          page.outgoing.push(resolvedRel);
          pageMap.get(resolvedRel).backlinks.push(page.relPath);
        }
      } else {
        // Check if link points to an existing non-page bundle file (like index.md / SCHEMA.md),
        // strictly inside the bundle root (never escaping via ../)
        const relCheck = posix.normalize(posix.join(posix.dirname(page.relPath), link.href));
        const withinBundle = Boolean(relCheck && !relCheck.startsWith('..') && !posix.isAbsolute(relCheck));
        if (withinBundle && (rootReserved.has(relCheck) || existsSync(resolve(root, relCheck)))) {
          continue;
        }
        page.brokenLinks.push(link);
      }
    }
  }

  const readIndexLinks = (filePath, relFrom) => {
    if (!existsSync(filePath)) return { exists: false, raw: '', links: [] };
    const raw = readFileSync(filePath, 'utf8');
    const links = extractMarkdownLinks(raw).map((l) => ({
      ...l,
      resolved: resolveLinkTarget(relFrom, l, pageMap),
    }));
    return { exists: true, raw, links };
  };

  const index = readIndexLinks(indexFile, 'index.md');
  const archiveIndex = readIndexLinks(archiveIndexFile, 'archive-index.md');
  const logRaw = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
  const schemaRaw = existsSync(schemaFile) ? readFileSync(schemaFile, 'utf8') : '';

  const inbox = inboxFiles.map(({ absPath, relPath }) => {
    const raw = readFileSync(absPath, 'utf8');
    const { frontmatter, body } = parseFrontmatter(raw);
    const { h1 } = extractSections(body);
    return {
      relPath,
      absPath,
      title: frontmatter?.title || h1 || basename(relPath, '.md'),
      date: frontmatter?.date || null,
      body: body.trim(),
    };
  });

  return {
    wikiDir: root,
    hasSchema: existsSync(schemaFile),
    hasIndex: index.exists,
    hasArchiveIndex: archiveIndex.exists,
    hasLog: existsSync(logFile),
    hasWikiDir,
    hasCasesDir,
    hasInboxDir,
    schemaRaw,
    logRaw,
    index,
    archiveIndex,
    pages,
    wikiPages: pages.filter((p) => p.layer === 'wiki'),
    casePages: pages.filter((p) => p.layer === 'cases'),
    pageMap,
    inbox,
  };
}
