(function () {
  'use strict';

  const WIDE_INSPECTOR_MIN = 1080;
  const COMPACT_NAV_MAX = 640;

  const LAYER_LABELS = {
    wiki: '活方法页',
    cases: '案例底稿',
    inbox: '方法收件箱',
    archived: '归档退场',
  };

  const STATUS_LABELS = {
    active: '现行',
    draft: '草稿',
    superseded: '已取代',
    archived: '已归档',
  };

  const TYPE_LABELS = {
    method: '方法',
    recipe: '叙事配方',
    expression: '页面表达',
    platform: '平台实战',
    category: '品类认知',
  };

  const UNTYPED_LABEL = '未分类';

  function formatTypeLabel(rawType) {
    if (!rawType) return UNTYPED_LABEL;
    return TYPE_LABELS[rawType] || rawType;
  }

  function formatSampleBadge(item) {
    if (!item || item.layer !== 'wiki') return null;
    const count = Number(item.source_count ?? (item.sources || []).length);
    if (!Number.isFinite(count) || count <= 0) return null;
    return count === 1 ? '1 案样本' : `${count} 案验证`;
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs && typeof attrs === 'object') {
      for (const [key, val] of Object.entries(attrs)) {
        if (val == null || val === false) continue;
        if (key === 'className') {
          node.className = String(val);
        } else if (key === 'text') {
          node.textContent = String(val);
        } else if (key === 'dataset' && typeof val === 'object') {
          for (const [dk, dv] of Object.entries(val)) {
            if (dv != null) node.dataset[dk] = String(dv);
          }
        } else if (key.startsWith('on') && typeof val === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), val);
        } else if (val === true) {
          node.setAttribute(key, '');
        } else {
          node.setAttribute(key, String(val));
        }
      }
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function posixNormalize(rawPath) {
    const parts = String(rawPath || '').split('/');
    const stack = [];
    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (stack.length > 0 && stack[stack.length - 1] !== '..') {
          stack.pop();
        } else {
          stack.push('..');
        }
      } else {
        stack.push(part);
      }
    }
    return stack.join('/');
  }

  function posixDirname(relPath) {
    const idx = String(relPath || '').lastIndexOf('/');
    return idx === -1 ? '' : relPath.slice(0, idx);
  }

  function isSafeExternalHref(href) {
    const trimmed = String(href || '').trim();
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('https:') && trimmed.slice(6, 8) === '//') return true;
    if (lower.startsWith('http:') && trimmed.slice(5, 7) === '//') return true;
    if (lower.startsWith('mailto:')) return true;
    return false;
  }

  function isBlockedScheme(href) {
    return /^\s*(?:javascript|vbscript|data)\s*:/i.test(String(href || ''));
  }

  function slugifyHeading(text) {
    return String(text || '')
      .trim()
      .toLowerCase()
      .replace(/[^\w\u4e00-\u9fff\s-]/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 64) || 'section';
  }

  // Load embedded bundle data
  const dataEl = document.getElementById('pm-bundle-data');
  if (!dataEl) return;
  let DATA;
  try {
    DATA = JSON.parse(dataEl.textContent || '{}');
  } catch {
    return;
  }

  const allPages = Array.isArray(DATA.pages) ? DATA.pages : [];
  const allInbox = Array.isArray(DATA.inbox) ? DATA.inbox : [];
  const logEntries = Array.isArray(DATA.log?.entries) ? DATA.log.entries : [];
  const governance = DATA.governance || {};
  const stats = DATA.stats || {};

  const pageByPath = new Map();
  for (const p of allPages) {
    pageByPath.set(p.rel_path, p);
  }
  const inboxByPath = new Map();
  for (const item of allInbox) {
    inboxByPath.set(item.rel_path, item);
  }

  // DOM references
  const dom = {
    body: document.body,
    workspace: document.getElementById('workspace'),
    bundleStats: document.getElementById('bundleStats'),
    reloadBtn: document.getElementById('reloadBtn'),
    navToggle: document.getElementById('navToggle'),
    navRail: document.getElementById('navRail'),
    layerTabs: document.getElementById('layerTabs'),
    filterSection: document.getElementById('filterSection'),
    typeFilterGroup: document.getElementById('typeFilterGroup'),
    typeFilters: document.getElementById('typeFilters'),
    statusFilterGroup: document.getElementById('statusFilterGroup'),
    statusFilters: document.getElementById('statusFilters'),
    feedHeading: document.getElementById('feedHeading'),
    feedCount: document.getElementById('feedCount'),
    pageList: document.getElementById('pageList'),
    readingStage: document.getElementById('readingStage'),
    pageView: document.getElementById('pageView'),
    inspectorPanel: document.getElementById('inspectorPanel'),
    inspectorBody: document.getElementById('inspectorBody'),
    inspectorToggle: document.getElementById('inspectorToggle'),
    inspectorClose: document.getElementById('inspectorClose'),
    inspectorDot: document.getElementById('inspectorDot'),
    searchInput: document.getElementById('searchInput'),
    searchClear: document.getElementById('searchClear'),
    searchKbd: document.getElementById('searchKbd'),
    govBtn: document.getElementById('govBtn'),
    govBtnCount: document.getElementById('govBtnCount'),
    govPopover: document.getElementById('govPopover'),
    shortcutBtn: document.getElementById('shortcutBtn'),
    shortcutSheet: document.getElementById('shortcutSheet'),
    shortcutClose: document.getElementById('shortcutClose'),
    drawerBackdrop: document.getElementById('drawerBackdrop'),
    tooltip: document.getElementById('wbTooltip'),
    toast: document.getElementById('toastBanner'),
  };

  const state = {
    layer: 'wiki',
    typeFilter: null,
    statusFilters: { human: false, draft: false, stale: false },
    query: '',
    selectedId: null,
    composing: false,
    navCollapsed: false,
    navDrawerOpen: false,
    inspectorUserIntent: null,
    inspectorDrawerOpen: false,
    inspectorHasContent: false,
    lastFocusBeforePopover: null,
  };

  let toastTimer = null;
  function showToast(message) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    requestAnimationFrame(() => dom.toast.classList.add('is-visible'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.remove('is-visible');
      setTimeout(() => {
        if (!dom.toast.classList.contains('is-visible')) dom.toast.hidden = true;
      }, 180);
    }, 2400);
  }

  function isImeEvent(e) {
    return Boolean(state.composing || e.isComposing || e.keyCode === 229);
  }

  function isTextInputFocused() {
    const active = document.activeElement;
    if (!active) return false;
    const tag = active.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable;
  }

  function containerWidth() {
    return dom.workspace?.clientWidth || window.innerWidth || 1280;
  }

  function isCompactViewport() {
    return containerWidth() < COMPACT_NAV_MAX;
  }

  function isOverlayInspectorViewport() {
    return containerWidth() < WIDE_INSPECTOR_MIN;
  }

  // Layer item collections
  function itemsInLayer(layer) {
    if (layer === 'wiki') return allPages.filter((p) => p.layer === 'wiki' && !p.is_archived);
    if (layer === 'archived') return allPages.filter((p) => p.layer === 'wiki' && p.is_archived);
    if (layer === 'cases') return allPages.filter((p) => p.layer === 'cases');
    if (layer === 'inbox') return allInbox;
    return [];
  }

  function matchesSearch(item, q) {
    if (!q) return true;
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return true;
    const haystack = [
      item.title,
      item.rel_path,
      item.type,
      item.type ? formatTypeLabel(item.type) : '',
      item.summary,
      ...(item.domain || []),
      ...(item.aliases || []),
      ...(item.tags || []),
      ...(item.applies_to || []),
      ...(item.headings || []),
      item.body,
    ]
      .filter(Boolean)
      .join('\n')
      .toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  }

  function filteredItems() {
    const list = itemsInLayer(state.layer);
    const q = state.query.trim();
    const filtered = list.filter((item) => {
      if (state.layer === 'wiki' || state.layer === 'archived') {
        if (state.typeFilter && (item.type || UNTYPED_LABEL) !== state.typeFilter) return false;
        if (state.statusFilters.human && item.authority !== 'human') return false;
        if (state.statusFilters.draft && item.status !== 'draft') return false;
        if (state.statusFilters.stale && !item.is_stale) return false;
      } else if (state.layer === 'cases') {
        if (state.statusFilters.human && item.authority !== 'human') return false;
        if (state.statusFilters.draft && item.status !== 'draft') return false;
        if (state.statusFilters.stale && !item.is_stale) return false;
      }
      return matchesSearch(item, q);
    });

    // Prioritize stale human review items when stale filter is active, otherwise preserve clean order
    if (state.statusFilters.stale) {
      filtered.sort((a, b) => Number(Boolean(b.is_stale_human)) - Number(Boolean(a.is_stale_human)));
    }
    return filtered;
  }

  function getItemById(id) {
    if (!id) return null;
    return pageByPath.get(id) || inboxByPath.get(id) || null;
  }

  function layerOfItem(item) {
    if (!item) return 'wiki';
    if (item.layer === 'inbox') return 'inbox';
    if (item.layer === 'cases') return 'cases';
    if (item.is_archived) return 'archived';
    return 'wiki';
  }

  function hasInspectorContent(item) {
    if (!item) return false;
    if (item.layer === 'inbox') {
      return Boolean(item.mentioned_pages && item.mentioned_pages.length > 0);
    }
    const outCount = (item.outgoing || []).length;
    const backCount = (item.backlinks || []).length;
    const srcCount = (item.sources || []).length + (item.raw_sources || []).length;
    return outCount > 0 || backCount > 0 || srcCount > 0;
  }

  // Resolve internal relative Markdown link from a source page
  function resolveInternalHref(fromRelPath, href) {
    const cleanHref = String(href || '').split('#')[0].trim();
    if (!cleanHref) return null;

    if (cleanHref === 'archive-index.md' || cleanHref === '../archive-index.md') {
      return { special: 'archived' };
    }
    if (cleanHref === 'index.md' || cleanHref === '../index.md') {
      return { special: 'wiki' };
    }
    if (cleanHref === 'log.md' || cleanHref === '../log.md') {
      return { special: 'log' };
    }

    const baseDir = posixDirname(fromRelPath);
    const joined = posixNormalize(baseDir ? `${baseDir}/${cleanHref}` : cleanHref);
    if (pageByPath.has(joined)) return { relPath: joined };
    if (!joined.endsWith('.md') && pageByPath.has(`${joined}.md`)) return { relPath: `${joined}.md` };
    if (inboxByPath.has(joined)) return { relPath: joined };
    if (pageByPath.has(cleanHref)) return { relPath: cleanHref };
    return null;
  }

  // -------------------------------------------------------------------------
  // Pure-DOM Safe Markdown Renderer (Zero innerHTML)
  // -------------------------------------------------------------------------
  function renderInline(text, fromRelPath) {
    const frag = document.createDocumentFragment();
    const input = String(text || '');
    const tokenRe = /`([^`\n]+)`|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*\n]+)\*/g;
    let lastIdx = 0;
    let match;

    while ((match = tokenRe.exec(input)) !== null) {
      if (match.index > lastIdx) {
        frag.appendChild(document.createTextNode(input.slice(lastIdx, match.index)));
      }

      if (match[1] !== undefined) {
        const codeText = match[1];
        if (pageByPath.has(codeText)) {
          frag.appendChild(createInternalAnchor(codeText, codeText));
        } else {
          frag.appendChild(el('code', { text: codeText }));
        }
      } else if (match[2] !== undefined) {
        const label = match[2];
        const href = match[3].trim();
        if (isBlockedScheme(href)) {
          frag.appendChild(document.createTextNode(label));
        } else if (isSafeExternalHref(href)) {
          frag.appendChild(
            el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, renderInline(label, fromRelPath)),
          );
        } else if (href.startsWith('#')) {
          const anchorId = slugifyHeading(href.slice(1));
          frag.appendChild(
            el(
              'a',
              {
                href: `#${anchorId}`,
                onClick: (ev) => {
                  ev.preventDefault();
                  const targetEl = document.getElementById(`h-${anchorId}`);
                  if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                },
              },
              renderInline(label, fromRelPath),
            ),
          );
        } else {
          const resolved = resolveInternalHref(fromRelPath, href);
          if (resolved?.relPath) {
            frag.appendChild(createInternalAnchor(label, resolved.relPath));
          } else if (resolved?.special === 'archived') {
            frag.appendChild(
              el('a', {
                href: '#layer=archived',
                text: label,
                onClick: (ev) => {
                  ev.preventDefault();
                  switchLayer('archived');
                },
              }),
            );
          } else if (resolved?.special === 'wiki') {
            frag.appendChild(
              el('a', {
                href: '#layer=wiki',
                text: label,
                onClick: (ev) => {
                  ev.preventDefault();
                  switchLayer('wiki');
                },
              }),
            );
          } else if (resolved?.special === 'log') {
            frag.appendChild(
              el('a', {
                href: '#log',
                text: label,
                onClick: (ev) => {
                  ev.preventDefault();
                  openGovPopover();
                },
              }),
            );
          } else {
            frag.appendChild(el('span', { className: 'md-unresolved-link', text: label, title: `未找到目标：${href}` }));
          }
        }
      } else if (match[4] !== undefined || match[5] !== undefined) {
        const inner = match[4] ?? match[5];
        frag.appendChild(el('strong', null, renderInline(inner, fromRelPath)));
      } else if (match[6] !== undefined) {
        frag.appendChild(el('del', null, renderInline(match[6], fromRelPath)));
      } else if (match[7] !== undefined) {
        frag.appendChild(el('em', null, renderInline(match[7], fromRelPath)));
      }

      lastIdx = tokenRe.lastIndex;
    }

    if (lastIdx < input.length) {
      frag.appendChild(document.createTextNode(input.slice(lastIdx)));
    }
    return frag;
  }

  function createInternalAnchor(label, targetRelPath) {
    return el('a', {
      className: 'md-internal-link',
      href: `#page=${encodeURIComponent(targetRelPath)}`,
      dataset: { targetRel: targetRelPath },
      text: label,
      onClick: (ev) => {
        ev.preventDefault();
        navigateToPage(targetRelPath, { pushHash: true });
      },
    });
  }

  function splitTableRow(line) {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split('|').map((cell) => cell.trim());
  }

  function isTableDivider(line) {
    const cells = splitTableRow(line);
    return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
  }

  function renderMarkdown(markdown, fromRelPath, pageTitle) {
    const container = el('div', { className: 'prose' });
    const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
    let i = 0;
    let skippedDuplicateH1 = false;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Fenced code block
      const fenceMatch = line.match(/^```([^\s`]*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || 'text';
        const codeLines = [];
        i += 1;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        const codeText = codeLines.join('\n');
        const copyBtn = el('button', {
          type: 'button',
          className: 'code-copy-btn',
          text: '复制',
          onClick: () => {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
              navigator.clipboard.writeText(codeText).then(
                () => showToast('已复制代码块'),
                () => showToast('当前环境不支持剪贴板写入'),
              );
            } else {
              showToast('当前环境不支持剪贴板写入');
            }
          },
        });
        const wrap = el(
          'div',
          { className: 'code-block-wrap' },
          el('div', { className: 'code-block-bar' }, el('span', { text: lang }), copyBtn),
          el('pre', null, el('code', { text: codeText })),
        );
        container.appendChild(wrap);
        continue;
      }

      // Horizontal rule
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        container.appendChild(el('hr'));
        i += 1;
        continue;
      }

      // Headings
      const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const headingText = headingMatch[2].trim();
        i += 1;
        if (level === 1 && !skippedDuplicateH1 && pageTitle && headingText === pageTitle.trim()) {
          skippedDuplicateH1 = true;
          continue;
        }
        const hEl = el(
          `h${level}`,
          { id: `h-${slugifyHeading(headingText)}` },
          renderInline(headingText, fromRelPath),
        );
        container.appendChild(hEl);
        continue;
      }

      // Blockquote (1px hairline fog surface — zero left stripe)
      if (/^>\s?/.test(trimmed)) {
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        const bq = el('blockquote');
        let paraBuf = [];
        const flushBqPara = () => {
          if (paraBuf.length === 0) return;
          bq.appendChild(el('p', null, renderInline(paraBuf.join(' '), fromRelPath)));
          paraBuf = [];
        };
        for (const ql of quoteLines) {
          if (!ql.trim()) flushBqPara();
          else paraBuf.push(ql.trim());
        }
        flushBqPara();
        container.appendChild(bq);
        continue;
      }

      // GFM Table
      if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
        const headers = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        const thead = el(
          'thead',
          null,
          el(
            'tr',
            null,
            headers.map((h) => el('th', null, renderInline(h, fromRelPath))),
          ),
        );
        const tbody = el(
          'tbody',
          null,
          rows.map((row) =>
            el(
              'tr',
              null,
              headers.map((_, idx) => el('td', null, renderInline(row[idx] ?? '', fromRelPath))),
            ),
          ),
        );
        container.appendChild(el('div', { className: 'table-scroll' }, el('table', null, thead, tbody)));
        continue;
      }

      // Lists (unordered & ordered, supporting simple nested indentation & task lists)
      const listStart = line.match(/^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/);
      if (listStart) {
        const isOrdered = Boolean(listStart[3]);
        const listEl = el(isOrdered ? 'ol' : 'ul');
        const baseIndent = listStart[1].length;

        while (i < lines.length) {
          const itemMatch = lines[i].match(/^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/);
          if (!itemMatch) break;
          const itemIndent = itemMatch[1].length;
          const itemOrdered = Boolean(itemMatch[3]);
          if (itemIndent < baseIndent) break;
          if (itemIndent === baseIndent && itemOrdered !== isOrdered) break;

          if (itemIndent > baseIndent && listEl.lastElementChild) {
            const subTag = itemOrdered ? 'ol' : 'ul';
            let subList = listEl.lastElementChild.querySelector(`:scope > ${subTag}`);
            if (!subList) {
              subList = el(subTag);
              listEl.lastElementChild.appendChild(subList);
            }
            subList.appendChild(buildListItem(itemMatch[4], fromRelPath));
          } else {
            listEl.appendChild(buildListItem(itemMatch[4], fromRelPath));
          }
          i += 1;
        }
        container.appendChild(listEl);
        continue;
      }

      // Paragraph
      const paraLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (
          !curTrim
          || /^```/.test(cur)
          || /^#{1,6}\s+/.test(cur)
          || /^>\s?/.test(curTrim)
          || /^(?:-{3,}|\*{3,}|_{3,})$/.test(curTrim)
          || /^(\s*)(?:[-*+]|\d+\.)\s+/.test(cur)
          || (cur.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(curTrim);
        i += 1;
      }
      if (paraLines.length > 0) {
        container.appendChild(el('p', null, renderInline(paraLines.join(' '), fromRelPath)));
      }
    }

    return container;
  }

  function buildListItem(rawText, fromRelPath) {
    const taskMatch = rawText.match(/^\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === 'x';
      return el(
        'li',
        { className: 'task-item' },
        el('span', { className: 'task-box', text: checked ? '[x]' : '[ ]', 'aria-label': checked ? '已完成' : '未完成' }),
        el('span', null, renderInline(taskMatch[2], fromRelPath)),
      );
    }
    return el('li', null, renderInline(rawText, fromRelPath));
  }

  // -------------------------------------------------------------------------
  // Rendering Topbar Stats, Filters, Left Index Feed, Reading Canvas, Inspector
  // -------------------------------------------------------------------------
  function renderStaticChromeCounts() {
    const wikiCount = itemsInLayer('wiki').length;
    const casesCount = itemsInLayer('cases').length;
    const inboxCount = itemsInLayer('inbox').length;
    const archivedCount = itemsInLayer('archived').length;

    if (dom.bundleStats) {
      dom.bundleStats.textContent = `${wikiCount} 活页 · ${casesCount} 案例`;
    }
    for (const [layer, count] of Object.entries({
      wiki: wikiCount,
      cases: casesCount,
      inbox: inboxCount,
      archived: archivedCount,
    })) {
      const badge = dom.layerTabs?.querySelector(`[data-count-for="${layer}"]`);
      if (badge) badge.textContent = String(count);
    }

    // Governance button count indicator (subtle semantic tone when overdue)
    const staleHumanCount = (governance.stale_human_paths || []).length;
    const staleTotal = (governance.stale_paths || []).length;
    const hardErrors = (governance.errors || []).length;
    const attention = hardErrors + staleTotal;
    if (dom.govBtnCount) {
      if (attention > 0) {
        dom.govBtnCount.hidden = false;
        dom.govBtnCount.textContent = String(attention);
        dom.govBtnCount.classList.toggle('has-stale-human', hardErrors > 0 || staleHumanCount > 0);
        dom.govBtnCount.classList.toggle('has-stale', hardErrors === 0 && staleHumanCount === 0 && staleTotal > 0);
      } else {
        dom.govBtnCount.hidden = true;
      }
    }
  }

  function renderLayerTabs() {
    if (!dom.layerTabs) return;
    for (const btn of dom.layerTabs.querySelectorAll('.layer-tab')) {
      const active = btn.dataset.layer === state.layer;
      btn.setAttribute('aria-selected', String(active));
    }
    if (dom.feedHeading) {
      dom.feedHeading.textContent = LAYER_LABELS[state.layer] || '页面';
    }
  }

  function renderFilters() {
    if (!dom.filterSection) return;
    const showFilters = state.layer !== 'inbox';
    dom.filterSection.hidden = !showFilters;
    if (!showFilters) return;

    const showTypes = state.layer === 'wiki' || state.layer === 'archived';
    if (dom.typeFilterGroup) dom.typeFilterGroup.hidden = !showTypes;

    if (showTypes && dom.typeFilters) {
      const layerItems = itemsInLayer(state.layer);
      const counts = new Map();
      for (const p of layerItems) {
        const t = p.type || UNTYPED_LABEL;
        counts.set(t, (counts.get(t) || 0) + 1);
      }
      const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

      if (state.typeFilter && !counts.has(state.typeFilter)) {
        state.typeFilter = null;
      }

      const nodes = [
        el(
          'button',
          {
            type: 'button',
            className: 'type-chip',
            'aria-pressed': String(state.typeFilter === null),
            onClick: () => {
              state.typeFilter = null;
              syncAndRender();
            },
          },
          '全部',
          el('span', { className: 'chip-count', text: layerItems.length }),
        ),
      ];
      for (const [typeName, count] of entries) {
        const pressed = state.typeFilter === typeName;
        nodes.push(
          el(
            'button',
            {
              type: 'button',
              className: 'type-chip',
              dataset: { typeValue: typeName },
              'aria-pressed': String(pressed),
              onClick: () => {
                state.typeFilter = state.typeFilter === typeName ? null : typeName;
                syncAndRender();
              },
            },
            formatTypeLabel(typeName),
            el('span', { className: 'chip-count', text: count }),
          ),
        );
      }
      dom.typeFilters.replaceChildren(...nodes);
    }

    if (dom.statusFilters) {
      for (const btn of dom.statusFilters.querySelectorAll('.filter-pill')) {
        const key = btn.dataset.statusFilter;
        btn.setAttribute('aria-pressed', String(Boolean(state.statusFilters[key])));
      }
    }
  }

  function renderFeed(items) {
    if (dom.feedCount) dom.feedCount.textContent = String(items.length);
    if (!dom.pageList) return;

    if (items.length === 0) {
      dom.pageList.replaceChildren(
        el('div', {
          className: 'feed-empty',
          text: state.query || hasActiveFilters() ? '没有匹配当前筛选条件的条目' : `当前「${LAYER_LABELS[state.layer]}」为空`,
        }),
      );
      return;
    }

    const nodes = items.map((item) => {
      const isActive = item.rel_path === state.selectedId;
      const metaNodes = [];

      if (item.layer === 'inbox') {
        if (item.date) metaNodes.push(el('span', { className: 'feed-type', text: item.date }));
        if (item.mentioned_pages?.length) {
          metaNodes.push(el('span', { text: `关联 ${item.mentioned_pages.length} 页` }));
        }
      } else {
        if (item.type) metaNodes.push(el('span', { className: 'feed-type', text: formatTypeLabel(item.type) }));
        for (const domTag of item.domain || []) {
          metaNodes.push(el('span', { className: 'feed-domain', text: domTag }));
        }
        const sampleLabel = formatSampleBadge(item);
        if (sampleLabel) {
          metaNodes.push(el('span', { className: 'feed-sample', text: sampleLabel }));
        }
        if (item.is_stale_human) {
          metaNodes.push(el('span', { className: 'sem-tag is-stale-human', text: '权威过期' }));
        } else if (item.is_stale) {
          metaNodes.push(el('span', { className: 'sem-tag is-stale', text: '需复审' }));
        } else if (item.authority === 'human') {
          metaNodes.push(el('span', { className: 'sem-tag is-human', text: '权威' }));
        }
        if (item.status === 'draft') {
          metaNodes.push(el('span', { className: 'sem-tag is-draft', text: '草稿' }));
        } else if (item.is_archived) {
          metaNodes.push(el('span', { className: 'sem-tag is-archived', text: STATUS_LABELS[item.status] || item.status }));
        }
        const outLen = (item.outgoing || []).length;
        const inLen = (item.backlinks || []).length;
        if (outLen > 0 || inLen > 0) {
          metaNodes.push(el('span', { className: 'feed-degree', text: `↗${outLen} ↙${inLen}` }));
        }
      }

      return el(
        'button',
        {
          type: 'button',
          className: `feed-item${isActive ? ' is-active' : ''}`,
          dataset: { relPath: item.rel_path },
          'aria-current': isActive ? 'page' : null,
          onClick: () => {
            navigateToPage(item.rel_path, { pushHash: true });
            if (isCompactViewport()) closeAllDrawers();
          },
        },
        el('span', { className: 'feed-item-title', text: item.title }),
        metaNodes.length > 0 ? el('span', { className: 'feed-item-meta' }, metaNodes) : null,
      );
    });

    dom.pageList.replaceChildren(...nodes);
  }

  function hasActiveFilters() {
    return Boolean(
      state.typeFilter
      || state.statusFilters.human
      || state.statusFilters.draft
      || state.statusFilters.stale
      || state.query.trim(),
    );
  }

  function resetAllFilters() {
    state.typeFilter = null;
    state.statusFilters = { human: false, draft: false, stale: false };
    state.query = '';
    if (dom.searchInput) dom.searchInput.value = '';
    syncSearchControls();
    syncAndRender();
  }

  function renderPageCanvas(item) {
    if (!dom.pageView) return;

    if (!item) {
      const emptyBox = el(
        'div',
        { className: 'stage-empty' },
        el('h2', { text: hasActiveFilters() ? '当前筛选无匹配页面' : `${DATA.title || '知识包'} · 暂无内容` }),
        el('p', {
          text: hasActiveFilters()
            ? '可以调整页型、权威状态或清除搜索关键词继续浏览。'
            : `当前「${LAYER_LABELS[state.layer]}」尚无 Markdown 条目。`,
        }),
        hasActiveFilters()
          ? el('button', { type: 'button', className: 'reset-filter-btn', text: '重置筛选', onClick: resetAllFilters })
          : null,
      );
      dom.pageView.replaceChildren(emptyBox);
      return;
    }

    const headerChildren = [];
    const layerTag = LAYER_LABELS[layerOfItem(item)] || '文档';
    headerChildren.push(el('div', { className: 'page-eyebrow' }, el('span', { text: layerTag })));
    headerChildren.push(el('h1', { className: 'page-title', text: item.title }));

    const ribbon = [];
    if (item.layer === 'inbox') {
      if (item.date) ribbon.push(el('span', { className: 'meta-chip is-mono', text: item.date }));
      ribbon.push(el('span', { className: 'meta-chip', text: '待编译反思便签' }));
    } else {
      if (item.type) ribbon.push(el('span', { className: 'meta-chip', text: formatTypeLabel(item.type) }));
      for (const domTag of item.domain || []) {
        ribbon.push(
          el('button', {
            type: 'button',
            className: 'tag-btn is-domain',
            text: domTag,
            title: `搜索作用域 ${domTag}`,
            onClick: () => applySearchTerm(domTag),
          }),
        );
      }
      if (item.authority === 'human') {
        ribbon.push(el('span', { className: 'sem-tag is-human', text: '人类权威' }));
      } else {
        ribbon.push(el('span', { className: 'meta-chip', text: '模型编译' }));
      }
      const sampleLabel = formatSampleBadge(item);
      if (sampleLabel) {
        ribbon.push(el('span', { className: 'meta-chip is-sample', text: sampleLabel }));
      }
      if (item.status && item.status !== 'active') {
        const cls = item.status === 'draft' ? 'sem-tag is-draft' : 'sem-tag is-archived';
        ribbon.push(el('span', { className: cls, text: STATUS_LABELS[item.status] || item.status }));
      }
      if (item.is_stale_human) {
        ribbon.push(el('span', { className: 'sem-tag is-stale-human', text: '权威页过期需复审' }));
      } else if (item.is_stale) {
        ribbon.push(el('span', { className: 'sem-tag is-stale', text: '过期需复审' }));
      }
      for (const scope of item.applies_to || []) {
        ribbon.push(
          el('button', {
            type: 'button',
            className: 'tag-btn',
            text: `@${scope}`,
            title: `搜索适用场景 ${scope}`,
            onClick: () => applySearchTerm(scope),
          }),
        );
      }
      for (const tag of item.tags || []) {
        ribbon.push(
          el('button', {
            type: 'button',
            className: 'tag-btn',
            text: `#${tag}`,
            title: `搜索标签 ${tag}`,
            onClick: () => applySearchTerm(tag),
          }),
        );
      }
    }

    if (ribbon.length > 0) {
      headerChildren.push(el('div', { className: 'page-meta-ribbon' }, ribbon));
    }

    // Compact inline metadata strip (ensures freshness & custom metadata stay visible even when right graph rail auto-collapses)
    if (item.layer !== 'inbox') {
      const detailItems = [];
      if (item.last_verified) {
        detailItems.push(el('span', { className: 'meta-detail-item', text: `核验 ${item.last_verified}` }));
      }
      if (item.stale_after) {
        const staleCls = item.is_stale_human ? ' is-stale-human' : item.is_stale ? ' is-stale' : '';
        detailItems.push(
          el('span', {
            className: `meta-detail-item${staleCls}`,
            text: `复审期限 ${item.stale_after}${item.is_stale ? '（已到期）' : ''}`,
          }),
        );
      }
      if (item.updated && item.updated !== item.last_verified) {
        detailItems.push(el('span', { className: 'meta-detail-item', text: `更新 ${item.updated}` }));
      }
      if (item.line_count) {
        detailItems.push(el('span', { className: 'meta-detail-item', text: `${item.line_count} 行` }));
      }
      for (const [ek, ev] of Object.entries(item.extra_meta || {})) {
        const displayVal = Array.isArray(ev) ? ev.join(', ') : typeof ev === 'object' ? JSON.stringify(ev) : String(ev);
        detailItems.push(el('span', { className: 'meta-detail-item', text: `${ek}: ${displayVal}` }));
      }
      if (detailItems.length > 0) {
        headerChildren.push(el('div', { className: 'page-meta-details' }, detailItems));
      }
    }

    if (item.is_stale_human) {
      headerChildren.push(
        el(
          'div',
          { className: 'freshness-notice is-human', role: 'note' },
          el('strong', { text: '权威页复审提醒：' }),
          `本页由人类权威锁保护，但已超过复审期限（${item.stale_after || '已到期'}）。建议结合最新实战与模型共审，决定刷新核验日期、改写或退场归档。`,
        ),
      );
    } else if (item.is_stale) {
      headerChildren.push(
        el(
          'div',
          { className: 'freshness-notice', role: 'note' },
          el('strong', { text: '鲜度提醒：' }),
          `本页已超过复审期限（${item.stale_after || '已到期'}），建议核验当下适用性。`,
        ),
      );
    }

    const headerEl = el('header', { className: 'page-header' }, headerChildren);
    const proseEl = renderMarkdown(item.body, item.rel_path, item.title);
    dom.pageView.replaceChildren(headerEl, proseEl);
  }

  function renderInspector(item) {
    const hasContent = hasInspectorContent(item);
    state.inspectorHasContent = hasContent;

    if (!dom.inspectorBody) return;
    if (!hasContent) {
      dom.inspectorBody.replaceChildren();
      syncLayoutClasses();
      return;
    }

    const sections = [];

    if (item.layer === 'inbox') {
      if (item.mentioned_pages?.length) {
        const list = item.mentioned_pages
          .map((rel) => pageByPath.get(rel))
          .filter(Boolean)
          .map((ref) =>
            el(
              'button',
              {
                type: 'button',
                className: 'graph-link-btn',
                onClick: () => navigateToPage(ref.rel_path, { pushHash: true }),
              },
              el('span', { className: 'graph-link-title', text: ref.title }),
              el('span', {
                className: 'graph-link-sub',
                text: `${ref.type ? formatTypeLabel(ref.type) : (LAYER_LABELS[ref.layer] || '关联页')}${ref.domain?.length ? ` · ${ref.domain.join('/')}` : ''}`,
              }),
            ),
          );
        if (list.length > 0) {
          sections.push(
            el(
              'section',
              { className: 'inspector-group' },
              el('div', { className: 'inspector-group-head' }, el('span', { text: '提及的关联页面' }), el('span', { text: String(list.length) })),
              el('div', { className: 'graph-link-list' }, list),
            ),
          );
        }
      }
    } else {
      // 1. Outgoing links
      if ((item.outgoing || []).length > 0) {
        sections.push(
          el(
            'section',
            { className: 'inspector-group' },
            el('div', { className: 'inspector-group-head' }, el('span', { text: '出链 · 关联延伸' }), el('span', { text: String(item.outgoing.length) })),
            el(
              'div',
              { className: 'graph-link-list' },
              item.outgoing.map((ref) =>
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'graph-link-btn',
                    onClick: () => {
                      navigateToPage(ref.rel_path, { pushHash: true });
                      if (isOverlayInspectorViewport()) closeAllDrawers();
                    },
                  },
                  el('span', { className: 'graph-link-title', text: ref.title }),
                  el('span', {
                    className: 'graph-link-sub',
                    text: `${ref.type ? formatTypeLabel(ref.type) : (LAYER_LABELS[ref.layer] || '活方法页')}${ref.domain?.length ? ` · ${ref.domain.join('/')}` : ''}${ref.authority === 'human' ? ' · 权威' : ''}`,
                  }),
                ),
              ),
            ),
          ),
        );
      }

      // 2. Incoming backlinks
      if ((item.backlinks || []).length > 0) {
        sections.push(
          el(
            'section',
            { className: 'inspector-group' },
            el('div', { className: 'inspector-group-head' }, el('span', { text: '反向链接 · 被引用' }), el('span', { text: String(item.backlinks.length) })),
            el(
              'div',
              { className: 'graph-link-list' },
              item.backlinks.map((ref) =>
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'graph-link-btn',
                    onClick: () => {
                      navigateToPage(ref.rel_path, { pushHash: true });
                      if (isOverlayInspectorViewport()) closeAllDrawers();
                    },
                  },
                  el('span', { className: 'graph-link-title', text: ref.title }),
                  el('span', {
                    className: 'graph-link-sub',
                    text: `${ref.layer === 'cases' ? '案例底稿' : (ref.type ? formatTypeLabel(ref.type) : (LAYER_LABELS[ref.layer] || '活方法页'))}${ref.domain?.length ? ` · ${ref.domain.join('/')}` : ''}`,
                  }),
                ),
              ),
            ),
          ),
        );
      }

      // 3. Clickable Case Provenance Cards & Raw Sources
      const provCards = [];
      for (const src of item.sources || []) {
        if (src.rel_path) {
          provCards.push(
            el(
              'button',
              {
                type: 'button',
                className: 'provenance-card',
                onClick: () => {
                  navigateToPage(src.rel_path, { pushHash: true });
                  if (isOverlayInspectorViewport()) closeAllDrawers();
                },
              },
              el('span', {
                className: 'provenance-eyebrow',
                text: src.is_case
                  ? `案例底稿${src.raw_sources?.length ? ` · ${src.raw_sources.length} 份原文` : ''}`
                  : '关联来源',
              }),
              el('span', { className: 'provenance-title', text: src.title }),
              src.summary ? el('span', { className: 'provenance-summary', text: src.summary }) : null,
            ),
          );
        } else {
          provCards.push(
            el(
              'div',
              { className: 'provenance-card is-static' },
              el('span', { className: 'provenance-eyebrow', text: '外部出处' }),
              el('span', { className: 'provenance-title', text: src.title }),
            ),
          );
        }
      }
      for (const rawSrc of item.raw_sources || []) {
        provCards.push(
          el(
            'div',
            { className: 'provenance-card is-static' },
            el('span', { className: 'provenance-eyebrow', text: '原始方案文件' }),
            el('span', { className: 'provenance-title', text: rawSrc }),
          ),
        );
      }
      if (provCards.length > 0) {
        sections.push(
          el(
            'section',
            { className: 'inspector-group' },
            el('div', { className: 'inspector-group-head' }, el('span', { text: '案例与出处溯源' }), el('span', { text: String(provCards.length) })),
            ...provCards,
          ),
        );
      }
    }

    dom.inspectorBody.replaceChildren(...sections);
    syncLayoutClasses();
  }

  // -------------------------------------------------------------------------
  // Layout & Responsive Drawer Coordination
  // -------------------------------------------------------------------------
  function syncLayoutClasses() {
    const compactNav = isCompactViewport();
    const overlayInspector = isOverlayInspectorViewport();

    // Left Nav Rail
    if (dom.navRail) {
      dom.navRail.classList.toggle('is-overlay', compactNav);
    }
    dom.body.classList.toggle('is-nav-collapsed', !compactNav && state.navCollapsed);
    dom.body.classList.toggle('is-nav-drawer-open', compactNav && state.navDrawerOpen);
    const navExpanded = compactNav ? state.navDrawerOpen : !state.navCollapsed;
    dom.navToggle?.setAttribute('aria-expanded', String(navExpanded));

    // Right Graph Inspector Rail (Auto-collapse when empty!)
    if (dom.inspectorPanel) {
      dom.inspectorPanel.classList.toggle('is-overlay', overlayInspector);
    }
    const empty = !state.inspectorHasContent;
    dom.body.classList.toggle('is-inspector-empty', empty);

    let inspectorVisible = false;
    if (!empty) {
      if (overlayInspector) {
        inspectorVisible = state.inspectorDrawerOpen;
      } else {
        inspectorVisible = state.inspectorUserIntent !== false;
      }
    }
    dom.body.classList.toggle('is-inspector-collapsed', !overlayInspector && !inspectorVisible);
    dom.body.classList.toggle('is-inspector-drawer-open', overlayInspector && inspectorVisible);
    dom.inspectorToggle?.setAttribute('aria-expanded', String(inspectorVisible));

    // Dot Scarcity: show 5px neutral dot ONLY when inspector has unseen content and is collapsed
    if (dom.inspectorDot) {
      dom.inspectorDot.hidden = empty || inspectorVisible;
    }

    // Drawer backdrop
    const anyDrawer = (compactNav && state.navDrawerOpen) || (overlayInspector && inspectorVisible);
    if (dom.drawerBackdrop) {
      dom.drawerBackdrop.hidden = !anyDrawer;
    }
  }

  function closeAllDrawers() {
    state.navDrawerOpen = false;
    state.inspectorDrawerOpen = false;
    syncLayoutClasses();
  }

  function toggleNavRail() {
    if (isCompactViewport()) {
      state.navDrawerOpen = !state.navDrawerOpen;
      if (state.navDrawerOpen) state.inspectorDrawerOpen = false;
    } else {
      state.navCollapsed = !state.navCollapsed;
    }
    syncLayoutClasses();
  }

  function toggleInspectorRail() {
    if (!state.inspectorHasContent) {
      showToast('当前页面暂无图谱链接或出处信息');
      return;
    }
    if (isOverlayInspectorViewport()) {
      state.inspectorDrawerOpen = !state.inspectorDrawerOpen;
      if (state.inspectorDrawerOpen) state.navDrawerOpen = false;
    } else {
      const currentlyOpen = state.inspectorUserIntent !== false;
      state.inspectorUserIntent = !currentlyOpen;
    }
    syncLayoutClasses();
  }

  // -------------------------------------------------------------------------
  // Navigation & Sync Pipeline
  // -------------------------------------------------------------------------
  function applySearchTerm(term) {
    state.query = String(term || '');
    if (dom.searchInput) dom.searchInput.value = state.query;
    syncSearchControls();
    syncAndRender();
  }

  function syncSearchControls() {
    const hasQuery = Boolean(state.query.trim());
    if (dom.searchClear) dom.searchClear.hidden = !hasQuery;
    if (dom.searchKbd) dom.searchKbd.hidden = hasQuery;
  }

  function updateHash(relPath) {
    const desired = relPath ? `#page=${encodeURIComponent(relPath)}` : `#layer=${state.layer}`;
    if (window.location.hash === desired) return;
    try {
      window.history.pushState(null, '', desired);
    } catch {
      window.location.hash = desired;
    }
  }

  function switchLayer(layer) {
    if (!LAYER_LABELS[layer]) return;
    state.layer = layer;
    state.typeFilter = null;
    syncAndRender({ updateUrl: true });
  }

  function navigateToPage(relPath, { pushHash = false } = {}) {
    const target = getItemById(relPath);
    if (!target) return;

    const targetLayer = layerOfItem(target);
    if (state.layer !== targetLayer) {
      state.layer = targetLayer;
      state.typeFilter = null;
    }

    // If current filter/search hides the clicked target, gently clear blocking filters so navigation never feels broken
    const visible = filteredItems();
    if (!visible.some((x) => x.rel_path === relPath)) {
      state.typeFilter = null;
      state.statusFilters = { human: false, draft: false, stale: false };
      if (state.query.trim()) {
        state.query = '';
        if (dom.searchInput) dom.searchInput.value = '';
        syncSearchControls();
      }
    }

    state.selectedId = relPath;
    if (pushHash) updateHash(relPath);
    syncAndRender();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function syncAndRender({ updateUrl = false } = {}) {
    renderLayerTabs();
    renderFilters();
    const visible = filteredItems();

    if (!visible.some((x) => x.rel_path === state.selectedId)) {
      state.selectedId = visible.length > 0 ? visible[0].rel_path : null;
    }

    const current = getItemById(state.selectedId);
    renderFeed(visible);
    renderPageCanvas(current);
    renderInspector(current);

    if (updateUrl && state.selectedId) {
      updateHash(state.selectedId);
    }
  }

  function stepSelection(delta) {
    const visible = filteredItems();
    if (visible.length === 0) return;
    const idx = visible.findIndex((x) => x.rel_path === state.selectedId);
    const nextIdx = idx === -1 ? 0 : Math.min(visible.length - 1, Math.max(0, idx + delta));
    const next = visible[nextIdx];
    if (next && next.rel_path !== state.selectedId) {
      navigateToPage(next.rel_path, { pushHash: true });
      const btn = dom.pageList?.querySelector(`[data-rel-path="${CSS.escape(next.rel_path)}"]`);
      btn?.scrollIntoView({ block: 'nearest' });
    }
  }

  // -------------------------------------------------------------------------
  // Governance & Maintenance Log Popover + Shortcut Sheet Popover
  // -------------------------------------------------------------------------
  function closePopovers({ restoreFocus = false } = {}) {
    const wasOpen = Boolean(
      (dom.shortcutSheet && !dom.shortcutSheet.hidden)
      || (dom.govPopover && !dom.govPopover.hidden),
    );
    if (dom.shortcutSheet) dom.shortcutSheet.hidden = true;
    if (dom.govPopover) dom.govPopover.hidden = true;
    dom.shortcutBtn?.setAttribute('aria-expanded', 'false');
    dom.govBtn?.setAttribute('aria-expanded', 'false');
    if (wasOpen && restoreFocus && state.lastFocusBeforePopover) {
      state.lastFocusBeforePopover.focus?.();
      state.lastFocusBeforePopover = null;
    }
    return wasOpen;
  }

  function toggleShortcutSheet() {
    if (!dom.shortcutSheet) return;
    const willOpen = dom.shortcutSheet.hidden;
    closePopovers();
    if (willOpen) {
      state.lastFocusBeforePopover = document.activeElement;
      dom.shortcutSheet.hidden = false;
      dom.shortcutBtn?.setAttribute('aria-expanded', 'true');
      dom.shortcutClose?.focus();
    }
  }

  function renderGovPopover() {
    if (!dom.govPopover) return;
    const nodes = [];

    nodes.push(
      el(
        'div',
        { className: 'popover-head' },
        el('strong', { text: governance.ok === false ? '体检发现硬错误' : '知识包体检与日志' }),
        el(
          'button',
          {
            type: 'button',
            className: 'rail-close-btn',
            title: '关闭 (Esc)',
            'aria-label': '关闭体检面板',
            onClick: () => closePopovers({ restoreFocus: true }),
          },
          '×',
        ),
      ),
    );

    nodes.push(
      el(
        'div',
        { className: 'gov-summary-grid' },
        el('div', { className: 'gov-stat-cell' }, el('span', { className: 'gov-stat-val', text: stats.human_locked ?? 0 }), el('span', { className: 'gov-stat-key', text: '人类权威' })),
        el('div', { className: 'gov-stat-cell' }, el('span', { className: 'gov-stat-val', text: stats.stale_human ?? 0 }), el('span', { className: 'gov-stat-key', text: '权威过期' })),
        el('div', { className: 'gov-stat-cell' }, el('span', { className: 'gov-stat-val', text: stats.inbox ?? 0 }), el('span', { className: 'gov-stat-key', text: '待吸收便签' })),
      ),
    );

    // Hard errors from check gate
    const hardErrors = Array.isArray(governance.errors) ? governance.errors : [];
    if (hardErrors.length > 0) {
      nodes.push(
        el(
          'div',
          { className: 'gov-section' },
          el('div', { className: 'gov-section-title is-danger', text: `门禁硬错误（${hardErrors.length}）` }),
          el(
            'div',
            { className: 'gov-error-list' },
            hardErrors.map((err) => {
              const targetPage = err.file ? pageByPath.get(err.file) : null;
              const children = [
                el('span', { className: 'gov-error-file', text: err.file || '知识包' }),
                el('span', { className: 'gov-error-msg', text: err.message || '检测到结构错误' }),
              ];
              if (targetPage) {
                return el(
                  'button',
                  {
                    type: 'button',
                    className: 'gov-error-item is-clickable',
                    onClick: () => {
                      closePopovers();
                      navigateToPage(targetPage.rel_path, { pushHash: true });
                    },
                  },
                  ...children,
                );
              }
              return el('div', { className: 'gov-error-item' }, ...children);
            }),
          ),
        ),
      );
    }

    // Overdue human review queue
    const staleHuman = (governance.stale_human_paths || []).map((rel) => pageByPath.get(rel)).filter(Boolean);
    if (staleHuman.length > 0) {
      nodes.push(
        el(
          'div',
          { className: 'gov-section' },
          el('div', { className: 'gov-section-title', text: '人类权威页复审队列' }),
          el(
            'div',
            { className: 'gov-item-list' },
            staleHuman.map((p) =>
              el(
                'button',
                {
                  type: 'button',
                  className: 'gov-jump-btn',
                  onClick: () => {
                    closePopovers();
                    navigateToPage(p.rel_path, { pushHash: true });
                  },
                },
                el('span', { text: p.title }),
                el('span', { className: 'sem-tag is-stale-human', text: p.stale_after || '已到期' }),
              ),
            ),
          ),
        ),
      );
    }

    // Singleton custom types notice
    const singletons = governance.singleton_custom_types || [];
    if (singletons.length > 0) {
      nodes.push(
        el(
          'div',
          { className: 'gov-section' },
          el('div', { className: 'gov-section-title', text: '涌现单例页型（复盘可决定保留或归并）' }),
          el(
            'div',
            { className: 'chip-row' },
            singletons.map((t) =>
              el('button', {
                type: 'button',
                className: 'type-chip',
                text: t,
                onClick: () => {
                  closePopovers();
                  state.layer = 'wiki';
                  state.typeFilter = t;
                  syncAndRender();
                },
              }),
            ),
          ),
        ),
      );
    }

    // Recent maintenance log entries
    if (logEntries.length > 0) {
      nodes.push(
        el(
          'div',
          { className: 'gov-section' },
          el('div', { className: 'gov-section-title', text: '最近维护日志' }),
          ...logEntries.slice(0, 4).map((entry) =>
            el(
              'div',
              { className: 'gov-log-entry' },
              el('div', { className: 'gov-log-head', text: entry.heading }),
              entry.body ? el('div', { className: 'gov-log-body', text: entry.body }) : null,
            ),
          ),
        ),
      );
    }

    dom.govPopover.replaceChildren(...nodes);
  }

  function openGovPopover() {
    if (!dom.govPopover) return;
    renderGovPopover();
    closePopovers();
    state.lastFocusBeforePopover = document.activeElement;
    dom.govPopover.hidden = false;
    dom.govBtn?.setAttribute('aria-expanded', 'true');
  }

  function toggleGovPopover() {
    if (!dom.govPopover) return;
    if (!dom.govPopover.hidden) {
      closePopovers({ restoreFocus: true });
    } else {
      openGovPopover();
    }
  }

  // -------------------------------------------------------------------------
  // Warm-switch Fast Tooltips (180ms cold / 40ms warm)
  // -------------------------------------------------------------------------
  function bindFastTooltips() {
    if (!dom.tooltip) return;
    let showTimer = null;
    let warmUntil = 0;
    let activeTarget = null;

    const hideTip = () => {
      clearTimeout(showTimer);
      if (activeTarget && activeTarget.dataset.savedTitle) {
        activeTarget.setAttribute('title', activeTarget.dataset.savedTitle);
        delete activeTarget.dataset.savedTitle;
      }
      activeTarget = null;
      dom.tooltip.classList.remove('is-visible');
      dom.tooltip.hidden = true;
    };

    const showTipFor = (target) => {
      const label = target.dataset.savedTitle || target.getAttribute('title') || target.getAttribute('aria-label');
      if (!label) return;
      if (target.getAttribute('title')) {
        target.dataset.savedTitle = target.getAttribute('title');
        target.removeAttribute('title');
      }
      activeTarget = target;
      const shortcut = target.dataset.shortcut;
      const children = [document.createTextNode(label)];
      if (shortcut) children.push(el('kbd', { text: shortcut }));
      dom.tooltip.replaceChildren(...children);
      dom.tooltip.hidden = false;

      const rect = target.getBoundingClientRect();
      const tipRect = dom.tooltip.getBoundingClientRect();
      const left = Math.min(window.innerWidth - tipRect.width - 8, Math.max(8, rect.left + rect.width / 2 - tipRect.width / 2));
      const top = rect.bottom + 7;
      dom.tooltip.style.left = `${left}px`;
      dom.tooltip.style.top = `${top}px`;
      dom.tooltip.classList.add('is-visible');
      warmUntil = Date.now() + 900;
    };

    const triggerTargets = document.querySelectorAll('.topbar [title]');
    for (const btn of triggerTargets) {
      btn.addEventListener('mouseenter', () => {
        clearTimeout(showTimer);
        const delay = Date.now() < warmUntil ? 40 : 180;
        showTimer = setTimeout(() => showTipFor(btn), delay);
      });
      btn.addEventListener('mouseleave', hideTip);
      btn.addEventListener('focus', () => {
        clearTimeout(showTimer);
        showTimer = setTimeout(() => showTipFor(btn), 120);
      });
      btn.addEventListener('blur', hideTip);
      btn.addEventListener('click', hideTip);
    }
  }

  // -------------------------------------------------------------------------
  // Event Binding
  // -------------------------------------------------------------------------
  dom.reloadBtn?.addEventListener('click', () => window.location.reload());
  dom.navToggle?.addEventListener('click', toggleNavRail);
  dom.inspectorToggle?.addEventListener('click', toggleInspectorRail);
  dom.inspectorClose?.addEventListener('click', () => {
    if (isOverlayInspectorViewport()) {
      state.inspectorDrawerOpen = false;
    } else {
      state.inspectorUserIntent = false;
    }
    syncLayoutClasses();
  });
  dom.drawerBackdrop?.addEventListener('click', closeAllDrawers);
  dom.shortcutBtn?.addEventListener('click', toggleShortcutSheet);
  dom.shortcutClose?.addEventListener('click', () => closePopovers({ restoreFocus: true }));
  dom.govBtn?.addEventListener('click', toggleGovPopover);

  // Layer tabs
  dom.layerTabs?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.layer-tab');
    if (!btn || !btn.dataset.layer) return;
    switchLayer(btn.dataset.layer);
  });

  // Status filter pills
  dom.statusFilters?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.filter-pill');
    if (!btn) return;
    const key = btn.dataset.statusFilter;
    if (!key || !(key in state.statusFilters)) return;
    state.statusFilters[key] = !state.statusFilters[key];
    syncAndRender();
  });

  // IME-safe Search input
  dom.searchInput?.addEventListener('compositionstart', () => {
    state.composing = true;
  });
  dom.searchInput?.addEventListener('compositionend', () => {
    state.composing = false;
    state.query = dom.searchInput.value;
    syncSearchControls();
    syncAndRender();
  });
  dom.searchInput?.addEventListener('input', () => {
    if (state.composing) return;
    state.query = dom.searchInput.value;
    syncSearchControls();
    syncAndRender();
  });
  dom.searchInput?.addEventListener('keydown', (ev) => {
    if (isImeEvent(ev)) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      dom.searchInput.blur();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      if (state.query.trim()) {
        applySearchTerm('');
      } else {
        dom.searchInput.blur();
      }
    }
  });
  dom.searchClear?.addEventListener('click', () => {
    applySearchTerm('');
    dom.searchInput?.focus();
  });

  // Light-dismiss popovers on outside click
  document.addEventListener('click', (ev) => {
    const target = ev.target;
    if (dom.shortcutSheet && !dom.shortcutSheet.hidden) {
      if (!dom.shortcutSheet.contains(target) && !dom.shortcutBtn?.contains(target)) {
        closePopovers();
      }
    }
    if (dom.govPopover && !dom.govPopover.hidden) {
      if (!dom.govPopover.contains(target) && !dom.govBtn?.contains(target)) {
        closePopovers();
      }
    }
  });

  // Global IME-safe keyboard shortcuts
  document.addEventListener('keydown', (ev) => {
    if (isImeEvent(ev)) return;

    // ⌘K / Ctrl+K focuses search from anywhere
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      closePopovers();
      dom.searchInput?.focus();
      dom.searchInput?.select();
      return;
    }

    if (ev.key === 'Escape') {
      if (closePopovers({ restoreFocus: true })) {
        ev.preventDefault();
        return;
      }
      if (state.navDrawerOpen || state.inspectorDrawerOpen) {
        ev.preventDefault();
        closeAllDrawers();
        return;
      }
      if (document.activeElement === dom.searchInput) {
        ev.preventDefault();
        if (state.query.trim()) applySearchTerm('');
        else dom.searchInput.blur();
      }
      return;
    }

    if (isTextInputFocused() || ev.metaKey || ev.ctrlKey || ev.altKey) return;

    if (ev.key === '/') {
      ev.preventDefault();
      closePopovers();
      dom.searchInput?.focus();
      dom.searchInput?.select();
    } else if (ev.key === '?') {
      ev.preventDefault();
      toggleShortcutSheet();
    } else if (ev.key === '[') {
      ev.preventDefault();
      toggleNavRail();
    } else if (ev.key === ']') {
      ev.preventDefault();
      toggleInspectorRail();
    } else if (ev.key === 'j' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      stepSelection(1);
    } else if (ev.key === 'k' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      stepSelection(-1);
    } else if (ev.key === '1') {
      switchLayer('wiki');
    } else if (ev.key === '2') {
      switchLayer('cases');
    } else if (ev.key === '3') {
      switchLayer('inbox');
    } else if (ev.key === '4') {
      switchLayer('archived');
    }
  });

  // Hash navigation (Back / Forward)
  function applyFromHash() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#page=')) {
      const targetRel = decodeURIComponent(hash.slice('#page='.length));
      if (getItemById(targetRel)) {
        navigateToPage(targetRel, { pushHash: false });
        return true;
      }
    } else if (hash.startsWith('#layer=')) {
      const targetLayer = hash.slice('#layer='.length);
      if (LAYER_LABELS[targetLayer]) {
        state.layer = targetLayer;
        syncAndRender();
        return true;
      }
    }
    return false;
  }

  window.addEventListener('hashchange', applyFromHash);
  window.addEventListener('resize', syncLayoutClasses);
  if (typeof ResizeObserver === 'function' && dom.workspace) {
    new ResizeObserver(syncLayoutClasses).observe(dom.workspace);
  }

  // Initial Boot
  renderStaticChromeCounts();
  syncSearchControls();
  bindFastTooltips();

  if (!applyFromHash()) {
    // Pick first non-empty layer if active wiki is empty
    const order = ['wiki', 'cases', 'inbox', 'archived'];
    const firstNonEmpty = order.find((l) => itemsInLayer(l).length > 0) || 'wiki';
    state.layer = firstNonEmpty;
    syncAndRender();
  }
})();
