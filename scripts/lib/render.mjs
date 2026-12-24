import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { isRetiredStatus, isValidIsoDate, loadBundle, normalizeCaseSource, normalizeRelativeRef } from './bundle.mjs';
import { checkBundle } from './check.mjs';

export const CANONICAL_WATERMARK = '阿祖不看 TVC · demyth.info';

const ASSETS_DIR = resolve(import.meta.dirname, '../../assets');

const CORE_FRONTMATTER_KEYS = new Set([
  'id',
  'type',
  'domain',
  'title',
  'name',
  'aliases',
  'status',
  'authority',
  'applies_to',
  'tags',
  'sources',
  'raw_sources',
  'last_verified',
  'stale_after',
  'updated',
  'summary',
]);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeInlineJson(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function safeInlineStyle(css) {
  return String(css ?? '').replace(/<\/style/gi, '<\\/style');
}

function safeInlineScript(js) {
  return String(js ?? '').replace(/<\/script/gi, '<\\/script');
}

function deriveBundleTitle(bundle, explicitTitle) {
  if (explicitTitle && String(explicitTitle).trim()) {
    return String(explicitTitle).trim();
  }
  const indexH1 = String(bundle.index?.raw || '').match(/^#\s+(.+)$/m);
  if (indexH1 && indexH1[1]) {
    const cleaned = indexH1[1]
      .trim()
      .replace(/\s*[·—–|-]\s*(活页目录|活方法页目录|目录|Index)\s*$/i, '')
      .trim();
    if (cleaned) return cleaned;
  }
  return basename(bundle.wikiDir) || 'Working Methods Wiki';
}

function resolveSources(page, pageMap) {
  return (page.sources || []).map((raw) => {
    const norm = normalizeCaseSource(raw, page.relPath) || normalizeRelativeRef(raw);
    const target = pageMap.get(norm) || pageMap.get(String(raw).trim()) || null;
    if (target) {
      return {
        rel_path: target.relPath,
        title: target.title,
        summary: target.summary || '',
        raw_sources: target.rawSources || [],
        is_case: target.layer === 'cases',
      };
    }
    return {
      rel_path: null,
      title: raw,
      summary: '',
      raw_sources: [],
      is_case: false,
    };
  });
}

function toGraphRef(relPath, pageMap) {
  const target = pageMap.get(relPath);
  if (!target) return null;
  return {
    rel_path: target.relPath,
    title: target.title,
    layer: target.layer,
    type: target.type || '',
    domain: target.domain || [],
    authority: target.authority,
  };
}

function extractExtraMeta(frontmatter) {
  if (!frontmatter || typeof frontmatter !== 'object') return {};
  const extra = {};
  for (const [k, v] of Object.entries(frontmatter)) {
    if (CORE_FRONTMATTER_KEYS.has(k) || v == null) continue;
    extra[k] = v;
  }
  return extra;
}

function extractMentionedPages(body, pageMap) {
  const found = [];
  const seen = new Set();
  const re = /(?:wiki|cases)\/[A-Za-z0-9._/-]+\.md/g;
  let match;
  while ((match = re.exec(String(body ?? ''))) !== null) {
    const candidate = posix.normalize(match[0]);
    if (pageMap.has(candidate) && !seen.has(candidate)) {
      seen.add(candidate);
      found.push(candidate);
    }
  }
  return found;
}

function parseLogEntries(logRaw) {
  const entries = [];
  const lines = String(logRaw ?? '').split(/\r?\n/);
  let current = null;
  for (const line of lines) {
    const headingMatch = line.match(/^##\s+(.+)$/);
    if (headingMatch) {
      if (current) {
        entries.push({
          heading: current.heading,
          date: current.date,
          body: current.lines.join('\n').trim(),
        });
      }
      const heading = headingMatch[1].trim();
      const dateMatch = heading.match(/(\d{4}-\d{2}-\d{2})/);
      current = {
        heading,
        date: dateMatch ? dateMatch[1] : null,
        lines: [],
      };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) {
    entries.push({
      heading: current.heading,
      date: current.date,
      body: current.lines.join('\n').trim(),
    });
  }
  return entries;
}

export function buildViewerPayload(wikiDir, { title = null, today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!isValidIsoDate(today)) {
    throw new Error(`--today / PLANNERS_METHODS_TODAY 必须是合法的 YYYY-MM-DD 日期，收到：${today}`);
  }
  const bundle = loadBundle(wikiDir);
  const check = checkBundle(bundle.wikiDir, { today });
  const resolvedTitle = deriveBundleTitle(bundle, title);

  const stalePaths = new Set((check.governance.stale_pages || []).map((p) => p.rel_path));
  const staleHumanPaths = new Set((check.governance.human_review_due || []).map((p) => p.rel_path));

  const pages = bundle.pages.map((page) => ({
    layer: page.layer,
    is_archived: isRetiredStatus(page.status),
    rel_path: page.relPath,
    title: page.title,
    type: page.type || '',
    domain: page.domain || [],
    source_count: page.sourceCount ?? (page.sources || []).length,
    status: page.status,
    authority: page.authority,
    applies_to: page.appliesTo || [],
    tags: page.tags || [],
    aliases: page.aliases || [],
    sources: resolveSources(page, bundle.pageMap),
    raw_sources: page.rawSources || [],
    last_verified: page.lastVerified || null,
    stale_after: page.staleAfter || null,
    updated: page.updated || null,
    is_stale: stalePaths.has(page.relPath),
    is_stale_human: staleHumanPaths.has(page.relPath),
    summary: page.summary || '',
    line_count: page.lineCount,
    headings: page.headings || [],
    outgoing: (page.outgoing || []).map((rel) => toGraphRef(rel, bundle.pageMap)).filter(Boolean),
    backlinks: (page.backlinks || []).map((rel) => toGraphRef(rel, bundle.pageMap)).filter(Boolean),
    extra_meta: extractExtraMeta(page.frontmatter),
    body: page.body || '',
  }));

  const inbox = (bundle.inbox || []).map((item) => ({
    rel_path: item.relPath,
    layer: 'inbox',
    title: item.title,
    date: item.date || null,
    body: item.body || '',
    mentioned_pages: extractMentionedPages(item.body, bundle.pageMap),
  }));

  const logEntries = parseLogEntries(bundle.logRaw);

  return {
    bundle,
    payload: {
      schema_version: 'planners-methods-viewer/1',
      title: resolvedTitle,
      generated_at: today,
      watermark: CANONICAL_WATERMARK,
      stats: {
        wiki_active: check.stats.active_wiki_pages,
        wiki_archived: check.stats.archived_wiki_pages,
        wiki_total: check.stats.wiki_pages,
        cases: check.stats.case_pages,
        inbox: check.stats.inbox_items,
        human_locked: check.governance.human_locked_count,
        stale: stalePaths.size,
        stale_human: staleHumanPaths.size,
        hard_errors: check.stats.hard_errors,
      },
      governance: {
        ok: check.ok,
        checked_at: check.checked_at,
        type_distribution: check.governance.type_distribution,
        singleton_custom_types: check.governance.singleton_custom_types,
        stale_paths: [...stalePaths].sort(),
        stale_human_paths: [...staleHumanPaths].sort(),
        errors: (check.errors || []).map((e) => ({
          code: e.code,
          file: e.file,
          message: e.message,
        })),
      },
      pages,
      inbox,
      log: {
        entries: logEntries,
      },
    },
  };
}

export function buildViewerHtml(payload) {
  const tokensCss = safeInlineStyle(readFileSync(join(ASSETS_DIR, 'workbench-tokens.css'), 'utf8'));
  const viewerCss = safeInlineStyle(readFileSync(join(ASSETS_DIR, 'viewer.css'), 'utf8'));
  const viewerJs = safeInlineScript(readFileSync(join(ASSETS_DIR, 'viewer.js'), 'utf8'));
  const safeTitle = escapeHtml(payload.title);
  const safeJson = safeInlineJson(payload);

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="author" content="${CANONICAL_WATERMARK}">
  <title>${safeTitle}</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%3E%3Cstyle%3E%3Aroot%7Bcolor%3A%23111113%7D%40media%28prefers-color-scheme%3Adark%29%7B%3Aroot%7Bcolor%3A%23F4F4F6%7D%7D%3C%2Fstyle%3E%3Cpath%20fill%3D%22currentColor%22%20d%3D%22M4.25%204.25H19.75V8.25A11.5%2011.5%200%200%200%208.25%2019.75H4.25Z%22%2F%3E%3Cpath%20fill%3D%22var%28--spot%2C%20%23E24B2B%29%22%20d%3D%22M19.75%2011.95A7.8%207.8%200%200%200%2011.95%2019.75H19.75Z%22%2F%3E%3C%2Fsvg%3E">
  <style id="workbench-tokens">
${tokensCss}
  </style>
  <style id="pm-viewer-style">
${viewerCss}
  </style>
</head>
<body>
  <header class="topbar" role="banner">
    <div class="top-left">
      <div class="brand">
        <svg class="brand-mark" width="22" height="22" viewBox="0 0 24 24" role="img" aria-label="planners-methods" focusable="false">
          <path fill="currentColor" d="M4.25 4.25H19.75V8.25A11.5 11.5 0 0 0 8.25 19.75H4.25Z"/>
          <path fill="var(--spot, #E24B2B)" d="M19.75 11.95A7.8 7.8 0 0 0 11.95 19.75H19.75Z"/>
        </svg>
        <div class="brand-meta">
          <strong id="bundleTitle">${safeTitle}</strong>
          <span class="brand-stats" id="bundleStats"></span>
        </div>
      </div>
    </div>
    <div class="search-wrap" role="search">
      <svg class="search-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>
      </svg>
      <input type="search" id="searchInput" class="topbar-search" placeholder="搜索方法、作用域、标签或正文…" autocomplete="off" spellcheck="false" aria-label="搜索知识包">
      <button type="button" id="searchClear" class="search-clear" aria-label="清除搜索" title="清除搜索 (Esc)" hidden>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>
      </button>
      <kbd class="search-kbd" id="searchKbd" aria-hidden="true">/</kbd>
    </div>
    <div class="top-actions">
      <button type="button" class="topbar-toggle" id="reloadBtn" aria-label="重新加载页面" title="重新加载页面">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>
        </svg>
      </button>
      <button type="button" class="topbar-pill-btn" id="govBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="govPopover" aria-label="体检与维护日志" title="体检与维护日志">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <path d="M12 3 4 7v6c0 5 3.4 7.8 8 9 4.6-1.2 8-4 8-9V7l-8-4Z"/><path d="m9 12 2 2 4-4"/>
        </svg>
        <span class="gov-btn-count" id="govBtnCount" hidden></span>
      </button>
      <button type="button" class="topbar-toggle" id="shortcutBtn" data-shortcut="?" aria-haspopup="dialog" aria-expanded="false" aria-controls="shortcutSheet" aria-label="快捷键一览" title="快捷键一览">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.4 2.4 0 1 1 3.7 2c-.8.5-1.3 1-1.3 2"/><circle cx="12" cy="16.8" r="0.6" fill="currentColor" stroke="none"/>
        </svg>
      </button>
      <button type="button" class="topbar-toggle" id="navToggle" data-shortcut="[" aria-expanded="true" aria-controls="navRail" aria-label="切换索引边栏" title="切换索引边栏">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>
        </svg>
      </button>
      <button type="button" class="topbar-toggle" id="inspectorToggle" data-shortcut="]" aria-expanded="false" aria-controls="inspectorPanel" aria-label="图谱与出处溯源" title="图谱与出处溯源">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>
        </svg>
        <span class="inspector-dot" id="inspectorDot" hidden aria-hidden="true"></span>
      </button>
    </div>
  </header>

  <div class="drawer-backdrop" id="drawerBackdrop" hidden></div>

  <div class="workspace" id="workspace">
    <div class="workbench" id="workbench">
      <aside class="nav-rail" id="navRail" aria-label="知识包目录">
        <div class="layer-tabs" id="layerTabs" role="tablist" aria-label="知识分层">
          <button type="button" class="layer-tab" role="tab" data-layer="wiki" aria-selected="true">活页<span class="tab-count" data-count-for="wiki">0</span></button>
          <button type="button" class="layer-tab" role="tab" data-layer="cases" aria-selected="false">案例<span class="tab-count" data-count-for="cases">0</span></button>
          <button type="button" class="layer-tab" role="tab" data-layer="inbox" aria-selected="false">收件箱<span class="tab-count" data-count-for="inbox">0</span></button>
          <button type="button" class="layer-tab" role="tab" data-layer="archived" aria-selected="false">归档<span class="tab-count" data-count-for="archived">0</span></button>
        </div>

        <div class="filter-section" id="filterSection">
          <div class="filter-group" id="typeFilterGroup">
            <div class="rail-head filter-head">
              <span class="rail-label">页型</span>
            </div>
            <div class="chip-row" id="typeFilters" role="group" aria-label="按涌现页型筛选"></div>
          </div>
          <div class="filter-group" id="statusFilterGroup">
            <div class="rail-head filter-head">
              <span class="rail-label">权威与鲜度</span>
            </div>
            <div class="chip-row" id="statusFilters" role="group" aria-label="按权威态与鲜度筛选">
              <button type="button" class="filter-pill" data-status-filter="human" aria-pressed="false">人类权威</button>
              <button type="button" class="filter-pill" data-status-filter="draft" aria-pressed="false">草稿</button>
              <button type="button" class="filter-pill" data-status-filter="stale" aria-pressed="false">过期需复审</button>
            </div>
          </div>
        </div>

        <div class="rail-head feed-head">
          <span class="rail-label" id="feedHeading">活方法页</span>
          <span class="rail-count" id="feedCount">0</span>
        </div>
        <nav class="index-feed" id="pageList" aria-label="页面索引列表"></nav>
      </aside>

      <main class="reading-stage" id="readingStage" aria-label="正文阅读区">
        <article class="reading-column" id="readingColumn">
          <div id="pageView"></div>
          <footer class="viewer-footer">
            <span class="personal-watermark" aria-label="作者水印">${CANONICAL_WATERMARK}</span>
          </footer>
        </article>
      </main>

      <aside class="inspector-rail" id="inspectorPanel" aria-label="图谱与出处溯源">
        <header class="rail-head inspector-head">
          <span class="rail-label">图谱与溯源</span>
          <button type="button" class="rail-close-btn" id="inspectorClose" title="收起侧栏 (])" aria-label="收起图谱侧栏">
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>
          </button>
        </header>
        <div class="inspector-body" id="inspectorBody"></div>
      </aside>
    </div>
  </div>

  <div class="floating-popover gov-popover" id="govPopover" role="dialog" aria-modal="false" aria-label="知识包体检与维护日志" hidden></div>

  <div class="floating-popover shortcut-sheet" id="shortcutSheet" role="dialog" aria-modal="false" aria-label="快捷键一览" hidden>
    <div class="popover-head">
      <strong>快捷键</strong>
      <button type="button" class="rail-close-btn" id="shortcutClose" title="关闭 (Esc)" aria-label="关闭快捷键一览">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>
      </button>
    </div>
    <ul class="shortcut-list">
      <li><span>聚焦搜索</span><kbd>/ 或 ⌘K</kbd></li>
      <li><span>清空 / 关闭</span><kbd>Esc</kbd></li>
      <li><span>上 / 下一篇</span><kbd>k / j</kbd></li>
      <li><span>索引边栏</span><kbd>[</kbd></li>
      <li><span>图谱侧栏</span><kbd>]</kbd></li>
      <li><span>切换分层</span><kbd>1 – 4</kbd></li>
      <li><span>快捷键一览</span><kbd>?</kbd></li>
    </ul>
  </div>

  <div class="wb-tooltip" id="wbTooltip" role="tooltip" hidden></div>
  <div class="toast-banner" id="toastBanner" role="status" aria-live="polite" hidden></div>

  <script id="pm-bundle-data" type="application/json">${safeJson}</script>
  <script>
${viewerJs}
  </script>
</body>
</html>
`;
}

export function renderBundle(wikiDir, { outPath = null, title = null, today = new Date().toISOString().slice(0, 10) } = {}) {
  const { bundle, payload } = buildViewerPayload(wikiDir, { title, today });
  const targetOut = outPath ? resolve(outPath) : join(bundle.wikiDir, 'wiki-viewer.html');
  const html = buildViewerHtml(payload);

  mkdirSync(dirname(targetOut), { recursive: true });
  writeFileSync(targetOut, html, 'utf8');

  return {
    ok: true,
    wiki_dir: bundle.wikiDir,
    out_path: targetOut,
    title: payload.title,
    bytes: Buffer.byteLength(html, 'utf8'),
    stats: payload.stats,
  };
}
