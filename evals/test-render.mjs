import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const SKILL_ROOT = resolve(import.meta.dirname, '..');
const CLI_PATH = join(SKILL_ROOT, 'scripts', 'methods.mjs');
const STARTER_DIR = join(SKILL_ROOT, 'examples', 'starter-bundle');

function makeSandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'pm-render-test-'));
  const configPath = join(dir, 'isolated-config.json');
  return {
    dir,
    configPath,
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function runCli(args, { env = {}, configPath = null, cwd = SKILL_ROOT } = {}) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.PLANNERS_METHODS_DIR;
  delete cleanEnv.PLANNERS_METHODS_CONFIG;
  if (configPath) {
    cleanEnv.PLANNERS_METHODS_CONFIG = configPath;
  }
  Object.assign(cleanEnv, env);

  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    env: cleanEnv,
    encoding: 'utf8',
  });
  let json = null;
  if (res.stdout && res.stdout.trim().startsWith('{')) {
    try {
      json = JSON.parse(res.stdout);
    } catch {
      json = null;
    }
  }
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    json,
  };
}

function writeRel(root, relPath, content) {
  const full = join(root, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf8');
}

function extractEmbeddedJson(html) {
  const match = html.match(
    /<script\s+id=["']pm-bundle-data["']\s+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  assert.ok(match, 'Rendered HTML must embed <script id="pm-bundle-data" type="application/json">');
  return JSON.parse(match[1]);
}

function extractInlineScripts(html) {
  const scripts = [];
  const re = /<script(?![^>]*type=["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    scripts.push(m[1]);
  }
  return scripts;
}

function extractInlineStyles(html) {
  const styles = [];
  const re = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    styles.push(m[1]);
  }
  return styles;
}

test('render --help exits 0 and unconfigured render exits 2 with clear diagnostic', () => {
  const sb = makeSandbox();
  try {
    const helpRes = runCli(['render', '--help'], { configPath: sb.configPath });
    assert.equal(helpRes.status, 0, helpRes.stderr);
    assert.match(helpRes.stdout, /--wiki-dir/);
    assert.match(helpRes.stdout, /--output|--out/);
    assert.match(helpRes.stdout, /--today/);

    const uncfgRes = runCli(['render'], { configPath: sb.configPath });
    assert.equal(uncfgRes.status, 2);
    assert.ok(uncfgRes.stderr.length > 0, 'Unconfigured render must emit stderr hint');
  } finally {
    sb.cleanup();
  }
});

test('render forwards --today YYYY-MM-DD (and PLANNERS_METHODS_TODAY) for deterministic staleness and resolves nested multi-../ case sources', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = join(sb.dir, 'render-today-bundle');
    assert.equal(runCli(['init', bundleDir, '--name', 'Deterministic Today'], { configPath: sb.configPath }).status, 0);

    writeRel(
      bundleDir,
      'cases/2026/sub/case-nested.md',
      `---
type: case
title: 嵌套案例底稿
status: active
authority: synthesized
raw_sources:
  - nested-brief.pdf
---

# 嵌套案例底稿
`,
    );
    writeRel(
      bundleDir,
      'wiki/sub/method-nested.md',
      `---
type: method
title: 子目录方法页
status: active
authority: human
sources:
  - ../../cases/2026/sub/case-nested.md
stale_after: 2026-09-01
---

# 子目录方法页
`,
    );
    writeRel(
      bundleDir,
      'index.md',
      `# Deterministic Today · 活页目录

- [子目录方法页](wiki/sub/method-nested.md)
`,
    );

    const outFresh = join(sb.dir, 'fresh.html');
    const resFresh = runCli(['render', '--wiki-dir', bundleDir, '--output', outFresh, '--today', '2026-08-01'], {
      configPath: sb.configPath,
    });
    assert.equal(resFresh.status, 0, resFresh.stderr);
    const payloadFresh = extractEmbeddedJson(readFileSync(outFresh, 'utf8'));
    assert.equal(payloadFresh.generated_at, '2026-08-01');
    assert.equal(payloadFresh.governance.checked_at, '2026-08-01');
    assert.equal(payloadFresh.stats.stale, 0);
    const nestedPageFresh = payloadFresh.pages.find((p) => p.rel_path === 'wiki/sub/method-nested.md');
    assert.equal(nestedPageFresh.is_stale, false);
    assert.equal(nestedPageFresh.sources[0].rel_path, 'cases/2026/sub/case-nested.md');
    assert.equal(nestedPageFresh.sources[0].is_case, true);

    const outStale = join(sb.dir, 'stale.html');
    const resStale = runCli(['render', '--wiki-dir', bundleDir, '--output', outStale, '--today', '2026-10-01'], {
      configPath: sb.configPath,
    });
    assert.equal(resStale.status, 0, resStale.stderr);
    const payloadStale = extractEmbeddedJson(readFileSync(outStale, 'utf8'));
    assert.equal(payloadStale.generated_at, '2026-10-01');
    assert.equal(payloadStale.stats.stale, 1);
    assert.equal(payloadStale.stats.stale_human, 1);

    const badDate = runCli(['render', '--wiki-dir', bundleDir, '--today', 'not-a-date'], {
      configPath: sb.configPath,
    });
    assert.equal(badDate.status, 2);
  } finally {
    sb.cleanup();
  }
});

test('render compiles starter-bundle to custom --output / --out and default <wikiDir>/wiki-viewer.html', () => {
  const sb = makeSandbox();
  try {
    // 1. Render starter-bundle to an explicit --output path (never polluting repo starter-bundle)
    const outCustom = join(sb.dir, 'nested', 'custom-viewer.html');
    const res1 = runCli(
      ['render', '--wiki-dir', STARTER_DIR, '--output', outCustom, '--title', 'Custom Starter Viewer'],
      { configPath: sb.configPath },
    );
    assert.equal(res1.status, 0, res1.stderr);
    assert.equal(res1.json?.ok, true);
    assert.equal(res1.json?.out_path, outCustom);
    assert.equal(res1.json?.title, 'Custom Starter Viewer');
    assert.ok(res1.json?.bytes > 5000, 'Expected substantial single-file HTML output');
    assert.ok(existsSync(outCustom), 'Output HTML file must exist');

    const html = readFileSync(outCustom, 'utf8');
    assert.match(html, /^<!doctype html>/i);
    assert.match(html, /<title>Custom Starter Viewer<\/title>/);

    // 2. Also verify --out alias and --text mode
    const outAlias = join(sb.dir, 'alias-viewer.html');
    const res2 = runCli(
      ['render', '--wiki-dir', STARTER_DIR, '--out', outAlias, '--text'],
      { configPath: sb.configPath },
    );
    assert.equal(res2.status, 0, res2.stderr);
    assert.match(res2.stdout, /alias-viewer\.html/);
    assert.ok(existsSync(outAlias));

    // 3. Default output path inside a temp bundle -> <wikiDir>/wiki-viewer.html
    const tempBundle = join(sb.dir, 'temp-bundle');
    assert.equal(runCli(['init', tempBundle, '--name', 'Default Path Wiki'], { configPath: sb.configPath }).status, 0);
    const res3 = runCli(['render', '--wiki-dir', tempBundle], { configPath: sb.configPath });
    assert.equal(res3.status, 0, res3.stderr);
    const expectedDefault = join(tempBundle, 'wiki-viewer.html');
    assert.equal(res3.json?.out_path, expectedDefault);
    assert.ok(existsSync(expectedDefault), 'Default output must be <wikiDir>/wiki-viewer.html');
  } finally {
    sb.cleanup();
  }
});

test('rendered HTML enforces offline zero-external-URL, canonical watermark, workbench tokens, dark mode, and no native dialogs or left decorative bars', () => {
  const sb = makeSandbox();
  try {
    const outPath = join(sb.dir, 'starter-viewer.html');
    const res = runCli(['render', '--wiki-dir', STARTER_DIR, '--output', outPath], {
      configPath: sb.configPath,
    });
    assert.equal(res.status, 0, res.stderr);

    const html = readFileSync(outPath, 'utf8');

    // Zero external scripts, stylesheets, CDNs, fonts, or http(s) URLs in the offline HTML
    assert.doesNotMatch(html, /<script[^>]+src\s*=/i, 'Must not load external scripts');
    assert.doesNotMatch(html, /<link[^>]+rel=["'][^"']*stylesheet/i, 'Must not load external stylesheets');
    assert.doesNotMatch(html, /@import\s+/i, 'Must not use CSS @import');
    assert.doesNotMatch(html, /https?:\/\//i, 'Starter-bundle offline HTML must contain zero http(s):// external links');

    // Canonical author watermark & meta author matching validate_library.py
    assert.match(html, /阿祖不看 TVC · demyth\.info/);
    assert.match(html, /<meta\s+name=["']author["']\s+content=["']阿祖不看 TVC · demyth\.info["']/i);
    assert.match(html, /aria-label=["']作者水印["'][^>]*>阿祖不看 TVC · demyth\.info</);

    // Embedded workbench tokens & dual dark-theme passthrough
    assert.match(html, /--wb-canvas:\s*#FFFFFF/i);
    assert.match(html, /--wb-rail:\s*#FAFAFB/i);
    assert.match(html, /--wb-brand-seal:\s*#E24B2B/i);
    assert.match(html, /--wb-prose-ink:\s*#27272A/i);
    assert.match(html, /body\[data-ds-dark-theme\]/);
    assert.match(html, /@media\s*\(prefers-color-scheme:\s*dark\)/);
    assert.match(html, /<meta\s+name=["']color-scheme["']\s+content=["']light dark["']/i);

    // Zero host path leakage inside generated HTML
    assert.ok(!html.includes(STARTER_DIR), 'Rendered HTML must not leak host bundle absolute path');
    assert.ok(!html.includes(sb.dir), 'Rendered HTML must not leak host sandbox absolute path');

    // Inline scripts compile cleanly & contain zero browser native dialogs
    const inlineScripts = extractInlineScripts(html);
    assert.ok(inlineScripts.length >= 1, 'Expected inline viewer script');
    const allJs = inlineScripts.join('\n');
    assert.doesNotMatch(allJs, /\bwindow\.(alert|confirm|prompt)\s*\(/, 'Must not call window.alert/confirm/prompt');
    assert.doesNotMatch(allJs, /(^|[^\w.$])(alert|confirm|prompt)\s*\(/m, 'Must not call bare alert/confirm/prompt');
    assert.doesNotMatch(allJs, /\.innerHTML\s*=/, 'Viewer script should construct DOM safely without raw innerHTML');
    for (const js of inlineScripts) {
      assert.doesNotThrow(() => new vm.Script(js), 'Inline viewer JS must be syntactically valid');
    }

    // Workbench CSS discipline: no decorative border-left stripes on prose/callouts/cards;
    // sole #E24B2B brand color stays confined to the brand seal; no unused .page-rel-path
    const styles = extractInlineStyles(html);
    assert.ok(styles.length >= 2, 'Expected inlined workbench-tokens.css and viewer.css');
    const viewerCss = styles[styles.length - 1];
    assert.doesNotMatch(viewerCss, /#E24B2B/i, 'viewer.css must not hardcode brand #E24B2B outside token seal');
    assert.doesNotMatch(viewerCss, /border-left\s*:\s*[2-9]px/i, 'Must not use thick decorative border-left stripes');
    assert.doesNotMatch(viewerCss, /\.page-rel-path\b/, 'Unused .page-rel-path selector must be removed from viewer.css');
    assert.match(viewerCss, /--wb-prose-strong-weight/, 'Must honor calm Chinese typography strong weight token');

    // Core UI landmarks exist in rendered HTML (including always-available self-reload entry)
    assert.match(html, /class=["'][^"']*topbar/);
    const tab = html.match(/<link[^>]*rel="icon"[^>]*href="data:image\/svg\+xml,([^"]+)"/);
    assert.ok(tab, 'The standalone viewer needs its own embedded tab icon');
    const header = html.match(/<svg class="brand-mark"[^>]*>[\s\S]*?<\/svg>/);
    assert.ok(header);
    for (const mark of [header[0], decodeURIComponent(tab[1])]) {
      assert.match(mark, /viewBox="0 0 24 24"/);
      assert.match(mark, /A11\.5 11\.5 /, 'Methods uses the curved Desk cutout');
    }
    assert.match(html, /id=["']reloadBtn["']/);
    assert.match(html, /id=["']searchInput["']/);
    assert.match(html, /id=["']inspectorPanel["']/);
    assert.match(html, /id=["']shortcutSheet["']/);
  } finally {
    sb.cleanup();
  }
});

test('render embeds complete payload: wiki/cases/inbox/archived, graph outgoing & backlinks, case provenance, emergent types, and stale / stale_human_page governance', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = join(sb.dir, 'rich-bundle');
    assert.equal(runCli(['init', bundleDir, '--name', 'Rich Strategy Wiki'], { configPath: sb.configPath }).status, 0);

    writeRel(
      bundleDir,
      'cases/case-one.md',
      `---
type: case
title: 案例一：渠道重构解码
status: active
authority: synthesized
raw_sources:
  - channel-deck.pdf
  - interviews.md
last_verified: 2026-11-15
---

# 案例一：渠道重构解码

提炼产出：[价格带定位法](../wiki/pricing-ladder.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/pricing-ladder.md',
      `---
type: method
title: 价格带定位法
status: active
authority: human
applies_to: [proposal, bypage]
tags: [定价, 定位]
sources:
  - cases/case-one.md
last_verified: 2020-01-01
stale_after: 2021-01-01
---

# 价格带定位法

## 误用红线
不要把提价当成升级。

关联：[私域节奏仪式](ritual-cadence.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/ritual-cadence.md',
      `---
type: ritual
title: 私域节奏仪式
status: draft
authority: synthesized
applies_to: [proposal]
sources:
  - cases/case-one.md
stale_after: 2021-06-01
---

# 私域节奏仪式

回链：[价格带定位法](pricing-ladder.md)
`,
    );

    writeRel(
      bundleDir,
      'wiki/old-tactic.md',
      `---
type: platform
title: 过时平台旧打法
status: archived
authority: synthesized
sources:
  - cases/case-one.md
---

# 过时平台旧打法

已退场。
`,
    );

    writeRel(
      bundleDir,
      'inbox/2026-12-05-field-note.md',
      `---
title: 新渠道投放反思
date: 2026-12-05
---

# 新渠道投放反思

建议更新 \`wiki/pricing-ladder.md\` 的边界说明。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Rich Strategy Wiki · 活页目录

- [价格带定位法](wiki/pricing-ladder.md)
- [私域节奏仪式](wiki/ritual-cadence.md)
`,
    );

    writeRel(
      bundleDir,
      'archive-index.md',
      `# Rich Strategy Wiki · 归档退场目录

- [过时平台旧打法](wiki/old-tactic.md)
`,
    );

    const outPath = join(sb.dir, 'rich-viewer.html');
    const res = runCli(['render', '--wiki-dir', bundleDir, '--output', outPath], {
      configPath: sb.configPath,
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.json?.ok, true);

    const html = readFileSync(outPath, 'utf8');
    const payload = extractEmbeddedJson(html);

    assert.equal(payload.title, 'Rich Strategy Wiki');
    assert.equal(payload.watermark, '阿祖不看 TVC · demyth.info');

    // Layers & counts
    const byPath = new Map(payload.pages.map((p) => [p.rel_path, p]));
    assert.equal(payload.pages.length, 4); // 3 wiki + 1 case
    assert.equal(payload.inbox.length, 1);
    assert.equal(payload.stats.wiki_active, 2);
    assert.equal(payload.stats.wiki_archived, 1);
    assert.equal(payload.stats.cases, 1);
    assert.equal(payload.stats.inbox, 1);

    // Graph outgoing & backlinks
    const pricing = byPath.get('wiki/pricing-ladder.md');
    const ritual = byPath.get('wiki/ritual-cadence.md');
    const archived = byPath.get('wiki/old-tactic.md');
    const caseOne = byPath.get('cases/case-one.md');

    assert.ok(pricing && ritual && archived && caseOne);
    assert.deepEqual(
      pricing.outgoing.map((x) => x.rel_path),
      ['wiki/ritual-cadence.md'],
    );
    assert.deepEqual(
      pricing.backlinks.map((x) => x.rel_path).sort(),
      ['cases/case-one.md', 'wiki/ritual-cadence.md'],
    );
    assert.deepEqual(
      ritual.outgoing.map((x) => x.rel_path),
      ['wiki/pricing-ladder.md'],
    );
    assert.deepEqual(
      ritual.backlinks.map((x) => x.rel_path),
      ['wiki/pricing-ladder.md'],
    );

    // Provenance card resolution
    assert.equal(pricing.sources.length, 1);
    assert.equal(pricing.sources[0].rel_path, 'cases/case-one.md');
    assert.equal(pricing.sources[0].is_case, true);
    assert.equal(pricing.sources[0].title, '案例一：渠道重构解码');

    // Freshness & human authority stale badges
    assert.equal(pricing.is_stale, true);
    assert.equal(pricing.is_stale_human, true);
    assert.equal(ritual.is_stale, true);
    assert.equal(ritual.is_stale_human, false);
    assert.equal(archived.is_archived, true);
    assert.equal(archived.is_stale, false);

    // Governance summary
    assert.equal(payload.governance.ok, true);
    assert.deepEqual(payload.governance.stale_human_paths, ['wiki/pricing-ladder.md']);
    assert.deepEqual(payload.governance.stale_paths.sort(), [
      'wiki/pricing-ladder.md',
      'wiki/ritual-cadence.md',
    ]);
    assert.deepEqual(payload.governance.singleton_custom_types, ['ritual']);
    assert.equal(payload.governance.type_distribution.ritual, 1);

    // Inbox backlink/mention discovery
    assert.equal(payload.inbox[0].title, '新渠道投放反思');
    assert.deepEqual(payload.inbox[0].mentioned_pages, ['wiki/pricing-ladder.md']);
  } finally {
    sb.cleanup();
  }
});

test('render safely escapes </script>, HTML tags, and untrusted payloads in embedded JSON', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = join(sb.dir, 'xss-bundle');
    assert.equal(runCli(['init', bundleDir, '--name', 'Safe </script> <Test>'], { configPath: sb.configPath }).status, 0);

    const trickyBody = `包含闭合脚本标签：\`</script><script>window.__pwned=1</script>\`

<!-- HTML 注释 --> 与 <img src=x onerror=alert(1)> 以及 [危险链接](javascript:alert(1))。`;

    writeRel(
      bundleDir,
      'wiki/escape-test.md',
      `---
type: heuristic
title: 逃逸测试 </script> & <b>Bold</b>
status: active
authority: human
---

# 逃逸测试 </script> & <b>Bold</b>

${trickyBody}
`,
    );
    writeRel(
      bundleDir,
      'index.md',
      `# Safe </script> <Test> · 活页目录

- [逃逸测试](wiki/escape-test.md)
`,
    );

    const outPath = join(sb.dir, 'safe-viewer.html');
    const res = runCli(['render', '--wiki-dir', bundleDir, '--output', outPath], {
      configPath: sb.configPath,
    });
    assert.equal(res.status, 0, res.stderr);

    const html = readFileSync(outPath, 'utf8');

    // No raw </script> injection inside JSON block; exactly one pm-bundle-data script + one viewer script
    const scriptCloseCount = (html.match(/<\/script>/gi) || []).length;
    assert.equal(scriptCloseCount, 2, `Expected exactly 2 </script> closing tags (data + app), got ${scriptCloseCount}`);
    assert.doesNotMatch(html, /<title>[^<]*<\/script>/i);
    assert.match(html, /<title>Safe &lt;\/script&gt; &lt;Test&gt;<\/title>/);

    // JSON parses back to exact original strings
    const payload = extractEmbeddedJson(html);
    assert.equal(payload.title, 'Safe </script> <Test>');
    assert.equal(payload.pages.length, 1);
    assert.equal(payload.pages[0].title, '逃逸测试 </script> & <b>Bold</b>');
    assert.ok(payload.pages[0].body.includes('</script><script>window.__pwned=1</script>'));
  } finally {
    sb.cleanup();
  }
});

test('render handles empty initialized bundle and honors three-layer discovery (env & config)', () => {
  const sb = makeSandbox();
  try {
    const bundleCfg = join(sb.dir, 'empty-cfg');
    const bundleEnv = join(sb.dir, 'empty-env');
    assert.equal(
      runCli(['init', bundleCfg, '--name', 'Empty Config Wiki', '--use'], { configPath: sb.configPath }).status,
      0,
    );
    assert.equal(
      runCli(['init', bundleEnv, '--name', 'Empty Env Wiki'], { configPath: sb.configPath }).status,
      0,
    );

    // Layer 3: isolated config binding without --wiki-dir
    const resCfg = runCli(['render'], { configPath: sb.configPath });
    assert.equal(resCfg.status, 0, resCfg.stderr);
    assert.equal(resCfg.json?.out_path, join(bundleCfg, 'wiki-viewer.html'));
    const cfgPayload = extractEmbeddedJson(readFileSync(resCfg.json.out_path, 'utf8'));
    assert.equal(cfgPayload.title, 'Empty Config Wiki');
    assert.deepEqual(cfgPayload.pages, []);
    assert.deepEqual(cfgPayload.inbox, []);

    // Layer 2: PLANNERS_METHODS_DIR overrides bound config
    const resEnv = runCli(['render'], {
      configPath: sb.configPath,
      env: { PLANNERS_METHODS_DIR: bundleEnv },
    });
    assert.equal(resEnv.status, 0, resEnv.stderr);
    assert.equal(resEnv.json?.out_path, join(bundleEnv, 'wiki-viewer.html'));
    const envPayload = extractEmbeddedJson(readFileSync(resEnv.json.out_path, 'utf8'));
    assert.equal(envPayload.title, 'Empty Env Wiki');
  } finally {
    sb.cleanup();
  }
});

/**
 * Minimal zero-dependency DOM harness to execute the compiled offline HTML's
 * inline viewer script and inspect real rendered DOM behavior.
 */
function createMiniDom(html) {
  class MiniClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    _syncFromString(str) {
      this.set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    add(...names) {
      for (const n of names) if (n) this.set.add(n);
    }
    remove(...names) {
      for (const n of names) this.set.delete(n);
    }
    toggle(name, force) {
      if (force === true) {
        this.set.add(name);
        return true;
      }
      if (force === false) {
        this.set.delete(name);
        return false;
      }
      if (this.set.has(name)) {
        this.set.delete(name);
        return false;
      }
      this.set.add(name);
      return true;
    }
    contains(name) {
      return this.set.has(name);
    }
    toString() {
      return [...this.set].join(' ');
    }
  }

  class MiniNode {
    constructor(nodeType, text = '') {
      this.nodeType = nodeType;
      this._text = text;
      this.parentNode = null;
      this.childNodes = [];
    }
    get textContent() {
      if (this.nodeType === 3) return this._text;
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      if (this.nodeType === 3) {
        this._text = String(v ?? '');
      } else {
        this.childNodes = v === '' || v == null ? [] : [new MiniNode(3, String(v))];
      }
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const c of [...child.childNodes]) this.appendChild(c);
        child.childNodes = [];
        return child;
      }
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      this.childNodes = [];
      for (const n of nodes) {
        if (n == null) continue;
        this.appendChild(typeof n === 'string' ? new MiniNode(3, n) : n);
      }
    }
  }

  function camelToKebab(k) {
    return k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
  }

  class MiniElement extends MiniNode {
    constructor(tagName) {
      super(1);
      this.tagName = String(tagName).toUpperCase();
      this.attributes = new Map();
      this.classList = new MiniClassList(this);
      this.style = {};
      this.listeners = new Map();
      this.hidden = false;
      this.value = '';
      this.clientWidth = 1280;
      const self = this;
      this.dataset = new Proxy(
        {},
        {
          get(_, prop) {
            return self.attributes.get(`data-${camelToKebab(String(prop))}`);
          },
          set(_, prop, val) {
            self.attributes.set(`data-${camelToKebab(String(prop))}`, String(val));
            return true;
          },
          deleteProperty(_, prop) {
            self.attributes.delete(`data-${camelToKebab(String(prop))}`);
            return true;
          },
        },
      );
    }
    get id() {
      return this.attributes.get('id') || '';
    }
    set id(v) {
      this.attributes.set('id', String(v));
    }
    get className() {
      return this.classList.toString();
    }
    set className(v) {
      this.classList._syncFromString(v);
      this.attributes.set('class', this.classList.toString());
    }
    get children() {
      return this.childNodes.filter((c) => c.nodeType === 1);
    }
    get lastElementChild() {
      const ch = this.children;
      return ch.length ? ch[ch.length - 1] : null;
    }
    setAttribute(k, v) {
      if (k === 'class') this.className = v;
      else if (k === 'hidden') this.hidden = true;
      else this.attributes.set(k, String(v));
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    removeAttribute(k) {
      if (k === 'hidden') this.hidden = false;
      this.attributes.delete(k);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatchEvent(ev) {
      const event = { target: this, preventDefault() {}, ...ev };
      for (const fn of this.listeners.get(event.type) || []) fn(event);
    }
    click() {
      this.dispatchEvent({ type: 'click' });
    }
    focus() {}
    blur() {}
    select() {}
    scrollIntoView() {}
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 40, bottom: 32, width: 40, height: 32 };
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSimpleSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchesSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  function matchesSimpleSelector(el, sel) {
    const s = sel.trim();
    if (!s) return false;
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    if (s.startsWith('#')) return el.id === s.slice(1);
    const attrEq = s.match(/^\[([a-z0-9_-]+)=["']([^"']*)["']\]$/i);
    if (attrEq) return el.getAttribute(attrEq[1]) === attrEq[2];
    const attrHas = s.match(/^\[([a-z0-9_-]+)\]$/i);
    if (attrHas) return el.getAttribute(attrHas[1]) !== null;
    return el.tagName === s.toUpperCase();
  }

  function matchesSelector(el, selector) {
    const parts = selector.trim().split(/\s+/);
    if (parts.length === 1) return matchesSimpleSelector(el, parts[0]);
    if (!matchesSimpleSelector(el, parts[parts.length - 1])) return false;
    let cur = el.parentNode;
    let idx = parts.length - 2;
    while (cur && cur.nodeType === 1 && idx >= 0) {
      if (matchesSimpleSelector(cur, parts[idx])) idx -= 1;
      cur = cur.parentNode;
    }
    return idx < 0;
  }

  const byId = new Map();
  const body = new MiniElement('body');
  const dataEl = new MiniElement('script');
  dataEl.id = 'pm-bundle-data';
  const jsonMatch = html.match(/<script\s+id=["']pm-bundle-data["'][^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(jsonMatch, 'Expected embedded pm-bundle-data');
  dataEl.textContent = jsonMatch[1];
  byId.set('pm-bundle-data', dataEl);

  // Extract all id="..." elements present in the rendered HTML body
  const tagRe = /<([a-z][a-z0-9]*)\b([^>]*)>/gi;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'meta' || tag === 'head' || tag === 'html' || tag === 'title') continue;
    const attrsRaw = m[2];
    const idMatch = attrsRaw.match(/\bid=["']([^"']+)["']/i);
    if (!idMatch) continue;
    const node = new MiniElement(tag);
    node.id = idMatch[1];
    const clsMatch = attrsRaw.match(/\bclass=["']([^"']+)["']/i);
    if (clsMatch) node.className = clsMatch[1];
    const titleMatch = attrsRaw.match(/\btitle=["']([^"']+)["']/i);
    if (titleMatch) node.setAttribute('title', titleMatch[1]);
    if (/\bhidden\b/i.test(attrsRaw)) node.hidden = true;
    byId.set(node.id, node);
    body.appendChild(node);
  }

  let reloadCount = 0;
  const docListeners = new Map();
  const document = {
    body,
    activeElement: null,
    getElementById(id) {
      return byId.get(id) || null;
    },
    createElement(tag) {
      return new MiniElement(tag);
    },
    createTextNode(text) {
      return new MiniNode(3, String(text));
    },
    createDocumentFragment() {
      return new MiniNode(11);
    },
    querySelectorAll(sel) {
      return body.querySelectorAll(sel);
    },
    querySelector(sel) {
      return body.querySelector(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  const windowObj = {
    innerWidth: 1280,
    location: {
      hash: '',
      reload() {
        reloadCount += 1;
      },
    },
    history: {
      pushState(_s, _t, url) {
        windowObj.location.hash = String(url || '');
      },
    },
    scrollTo() {},
    addEventListener() {},
  };

  const sandbox = {
    document,
    window: windowObj,
    CSS: { escape: (s) => String(s) },
    navigator: {},
    requestAnimationFrame: (fn) => fn(),
    setTimeout: () => 1,
    clearTimeout() {},
    Date,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    JSON,
    Math,
    encodeURIComponent,
    decodeURIComponent,
  };

  for (const js of extractInlineScripts(html)) {
    vm.runInNewContext(js, sandbox);
  }

  return {
    document,
    window: windowObj,
    getReloadCount: () => reloadCount,
  };
}

test('viewer runtime: self-reload button, localized untyped/layer labels, empty-graph auto-collapse with inline metadata, hard-error popover rendering, and no [[wikilink]] rendering', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = join(sb.dir, 'viewer-behavior-bundle');
    assert.equal(runCli(['init', bundleDir, '--name', 'Viewer Behavior Wiki'], { configPath: sb.configPath }).status, 0);

    // 1. Isolated page WITH last_verified / stale_after / applies_to / extra_meta,
    //    but ZERO outgoing links, ZERO backlinks, ZERO sources -> right inspector MUST auto-collapse!
    writeRel(
      bundleDir,
      'wiki/01-isolated.md',
      `---
type: method
title: 孤立但含元数据页
status: active
authority: human
applies_to: [proposal]
last_verified: 2026-12-01
stale_after: 2027-06-01
owner_team: strategy-core
---

# 孤立但含元数据页

这里出现 [[02-untyped-target]] 不应渲染为链接，仅保留纯文本。
`,
    );

    // 2. Untyped page (triggers missing_type hard error!) that links to another untyped page AND a broken link
    writeRel(
      bundleDir,
      'wiki/02-untyped-target.md',
      `---
title: 无页型目标页
status: active
authority: synthesized
---

# 无页型目标页

待补页型的目标页面。
`,
    );

    writeRel(
      bundleDir,
      'wiki/03-linked-page.md',
      `---
type: platform
title: 有图谱链接页
status: active
authority: human
---

# 有图谱链接页

关联：[无页型目标页](02-untyped-target.md) 与 [缺失目标](ghost-missing.md)。
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# Viewer Behavior Wiki · 活页目录

- [孤立但含元数据页](wiki/01-isolated.md)
- [无页型目标页](wiki/02-untyped-target.md)
- [有图谱链接页](wiki/03-linked-page.md)
`,
    );

    const outPath = join(sb.dir, 'behavior-viewer.html');
    const res = runCli(['render', '--wiki-dir', bundleDir, '--output', outPath], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stderr);

    const html = readFileSync(outPath, 'utf8');
    const payload = extractEmbeddedJson(html);

    // Payload keeps governance.errors and omits unread governance.warnings bloat
    assert.equal(payload.governance.ok, false);
    assert.ok(payload.governance.errors.length >= 2, 'Expected missing_type and broken_link hard errors in payload');
    assert.equal('warnings' in payload.governance, false, 'Unread governance.warnings bloat should be omitted from viewer payload');

    const dom = createMiniDom(html);

    // 1. Self-reload button exists and invokes window.location.reload()
    const reloadBtn = dom.document.getElementById('reloadBtn');
    assert.ok(reloadBtn, 'Expected #reloadBtn in rendered HTML');
    assert.equal(dom.getReloadCount(), 0);
    reloadBtn.click();
    assert.equal(dom.getReloadCount(), 1, 'Clicking #reloadBtn must trigger window.location.reload()');

    // 2. Untyped page renders localized "未分类" filter chip and ZERO raw "untyped" token,
    //    and clicking "未分类" filters down to the untyped page cleanly
    const typeFilterEl = dom.document.getElementById('typeFilters');
    const typeFilterText = typeFilterEl.textContent;
    assert.match(typeFilterText, /未分类/);
    assert.doesNotMatch(typeFilterText, /\buntyped\b/i, 'Filter chips must not leak raw "untyped" token');
    const untypedChip = typeFilterEl.querySelector('[data-type-value="未分类"]');
    assert.ok(untypedChip, 'Expected clickable 未分类 type chip');
    untypedChip.click();
    assert.equal(dom.document.getElementById('pageList').querySelectorAll('.feed-item').length, 1);
    assert.equal(
      dom.document.getElementById('pageList').querySelector('.feed-item').dataset.relPath,
      'wiki/02-untyped-target.md',
    );
    // Toggle off filter to restore full list and re-select 01-isolated.md
    dom.document.getElementById('typeFilters').querySelector('[data-type-value="未分类"]').click();
    dom.document.getElementById('pageList').querySelector('[data-rel-path="wiki/01-isolated.md"]').click();

    // 3. Initial selected page is 01-isolated.md (zero outgoing, zero backlinks, zero sources)
    //    -> right inspector MUST auto-collapse (is-inspector-empty), while metadata shows inline in #pageView!
    assert.equal(
      dom.document.body.classList.contains('is-inspector-empty'),
      true,
      'Page with zero outgoing/backlinks/sources must auto-collapse right inspector (is-inspector-empty)',
    );
    const isolatedHtmlText = dom.document.getElementById('pageView').textContent;
    assert.match(isolatedHtmlText, /2026-12-01/, 'last_verified should appear inline in article header');
    assert.match(isolatedHtmlText, /2027-06-01/, 'stale_after should appear inline in article header');
    assert.match(isolatedHtmlText, /@proposal/, 'applies_to should appear inline in article header');

    // 4. [[02-untyped-target]] in 01-isolated.md renders as literal text, NOT an internal anchor or unresolved link
    assert.match(isolatedHtmlText, /\[\[02-untyped-target\]\]/, '[[wikilink]] syntax should render as literal plain text');
    assert.equal(
      dom.document.getElementById('pageView').querySelectorAll('.md-internal-link').length,
      0,
      '[[wikilink]] must not create .md-internal-link',
    );
    assert.equal(
      dom.document.getElementById('pageView').querySelectorAll('.md-unresolved-link').length,
      0,
      '[[wikilink]] must not create .md-unresolved-link',
    );

    // 5. Switch to 03-linked-page.md (has outgoing link to untyped wiki/02-untyped-target.md)
    //    -> right inspector opens (is-inspector-empty === false), and outgoing sub-label uses LAYER_LABELS ("活方法页"), NOT raw "wiki"!
    const linkedBtn = dom.document.getElementById('pageList').querySelector('[data-rel-path="wiki/03-linked-page.md"]');
    assert.ok(linkedBtn, 'Expected feed button for wiki/03-linked-page.md');
    linkedBtn.click();

    assert.equal(
      dom.document.body.classList.contains('is-inspector-empty'),
      false,
      'Page with outgoing links must open right inspector',
    );
    const subLabels = dom.document.getElementById('inspectorBody').querySelectorAll('.graph-link-sub').map((n) => n.textContent);
    assert.ok(subLabels.length >= 1, 'Expected outgoing .graph-link-sub');
    assert.ok(subLabels.some((t) => t.includes('活方法页')), `Expected localized layer label 活方法页, got: ${JSON.stringify(subLabels)}`);
    for (const label of subLabels) {
      assert.doesNotMatch(label, /\b(wiki|cases|untyped)\b/i, `Inspector leaked raw internal token: ${label}`);
    }
    assert.ok(
      dom.document.getElementById('pageView').querySelectorAll('.md-internal-link').length >= 1,
      'Standard relative Markdown link [无页型目标页](02-untyped-target.md) must render as .md-internal-link',
    );

    // 6. Open Governance Popover -> MUST render actual hard error entries (message & file)
    const govBtn = dom.document.getElementById('govBtn');
    const govPopover = dom.document.getElementById('govPopover');
    assert.equal(govPopover.hidden, true);
    govBtn.click();
    assert.equal(govPopover.hidden, false);
    const govText = govPopover.textContent;
    assert.match(govText, /wiki\/02-untyped-target\.md/, 'Hard error file must render inside governance popover');
    assert.match(govText, /缺少必填字段|type/, 'Hard error message must render inside governance popover');
    assert.match(govText, /ghost-missing\.md/, 'Broken link hard error message must render inside governance popover');
  } finally {
    sb.cleanup();
  }
});

test('v1.1 render embeds domain & source_count (not in extra_meta), renders 5-seed localized labels, domain tags, and honest sample-base badges', () => {
  const sb = makeSandbox();
  try {
    const bundleDir = join(sb.dir, 'v11-render-bundle');
    assert.equal(runCli(['init', bundleDir, '--name', 'v1.1 Methods Viewer'], { configPath: sb.configPath }).status, 0);

    writeRel(bundleDir, 'cases/c1.md', '---\ntype: case\ntitle: 案例一\nstatus: active\n---\n\n# 案例一\n');
    writeRel(bundleDir, 'cases/c2.md', '---\ntype: case\ntitle: 案例二\nstatus: active\n---\n\n# 案例二\n');

    writeRel(
      bundleDir,
      'wiki/01-method.md',
      `---
type: method
title: 单点方法示例
status: active
authority: human
sources:
  - cases/c1.md
  - cases/c2.md
---

# 单点方法示例

关联：[叙事配方示例](02-recipe.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/02-recipe.md',
      `---
type: recipe
title: 叙事配方示例
status: active
authority: synthesized
---

# 叙事配方示例

关联：[单点方法示例](01-method.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/03-expression.md',
      `---
type: expression
title: 页面表达示例
status: draft
authority: synthesized
sources:
  - cases/c1.md
---

# 页面表达示例

关联：[单点方法示例](01-method.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/04-platform.md',
      `---
type: platform
domain: [小红书]
title: 小红书平台实战
status: active
authority: human
sources:
  - cases/c1.md
---

# 小红书平台实战

关联：[单点方法示例](01-method.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/05-category.md',
      `---
type: category
domain: [大健康-骨关节]
title: 骨关节品类认知
status: draft
authority: synthesized
sources:
  - cases/c1.md
---

# 骨关节品类认知

关联：[单点方法示例](01-method.md)
`,
    );
    writeRel(
      bundleDir,
      'wiki/06-custom.md',
      `---
type: ritual
title: 自定义涌现页型
status: active
authority: synthesized
sources:
  - cases/c1.md
---

# 自定义涌现页型

关联：[单点方法示例](01-method.md)
`,
    );

    writeRel(
      bundleDir,
      'index.md',
      `# v1.1 Methods Viewer · 活页目录

- [单点方法示例](wiki/01-method.md)
- [叙事配方示例](wiki/02-recipe.md)
- [页面表达示例](wiki/03-expression.md)
- [小红书平台实战](wiki/04-platform.md)
- [骨关节品类认知](wiki/05-category.md)
- [自定义涌现页型](wiki/06-custom.md)
`,
    );

    const outPath = join(sb.dir, 'v11-viewer.html');
    const res = runCli(['render', '--wiki-dir', bundleDir, '--output', outPath], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stderr);

    const html = readFileSync(outPath, 'utf8');
    assert.doesNotMatch(html, /https?:\/\//i, 'Offline HTML must contain zero external URLs');

    const payload = extractEmbeddedJson(html);
    const byPath = new Map(payload.pages.map((p) => [p.rel_path, p]));

    assert.deepEqual(byPath.get('wiki/04-platform.md').domain, ['小红书']);
    assert.equal(byPath.get('wiki/04-platform.md').source_count, 1);
    assert.equal('domain' in (byPath.get('wiki/04-platform.md').extra_meta || {}), false, 'domain must be first-class, not duplicated in extra_meta');

    assert.deepEqual(byPath.get('wiki/05-category.md').domain, ['大健康-骨关节']);
    assert.equal(byPath.get('wiki/05-category.md').source_count, 1);
    assert.deepEqual(byPath.get('wiki/01-method.md').domain, []);
    assert.equal(byPath.get('wiki/01-method.md').source_count, 2);
    assert.equal(byPath.get('wiki/02-recipe.md').source_count, 0);

    // Execute viewer JS in MiniDom to verify localized 5-seed labels, domain tags & sample badges
    const dom = createMiniDom(html);

    const typeFilterText = dom.document.getElementById('typeFilters').textContent;
    for (const label of ['方法', '叙事配方', '页面表达', '平台实战', '品类认知', 'ritual']) {
      assert.ok(typeFilterText.includes(label), `Expected type filter label "${label}" in "${typeFilterText}"`);
    }

    // Feed items show localized type labels, domain tags, and sample indicators
    const feedText = dom.document.getElementById('pageList').textContent;
    assert.match(feedText, /方法/);
    assert.match(feedText, /叙事配方/);
    assert.match(feedText, /页面表达/);
    assert.match(feedText, /平台实战/);
    assert.match(feedText, /品类认知/);
    assert.match(feedText, /小红书/);
    assert.match(feedText, /大健康-骨关节/);
    assert.match(feedText, /2 案验证/);
    assert.match(feedText, /1 案样本/);

    // Article header of 01-method.md shows "方法" and "2 案验证"
    const methodViewText = dom.document.getElementById('pageView').textContent;
    assert.match(methodViewText, /方法/);
    assert.match(methodViewText, /2 案验证/);

    // Switch to 02-recipe.md (0 sources) -> shows "叙事配方" and NO "0 案" badge
    dom.document.getElementById('pageList').querySelector('[data-rel-path="wiki/02-recipe.md"]').click();
    const recipeViewText = dom.document.getElementById('pageView').textContent;
    assert.match(recipeViewText, /叙事配方/);
    assert.doesNotMatch(recipeViewText, /0 案/);

    // Switch to 05-category.md -> shows "品类认知", "大健康-骨关节", and "1 案样本"
    dom.document.getElementById('pageList').querySelector('[data-rel-path="wiki/05-category.md"]').click();
    const catViewText = dom.document.getElementById('pageView').textContent;
    assert.match(catViewText, /品类认知/);
    assert.match(catViewText, /大健康-骨关节/);
    assert.match(catViewText, /1 案样本/);
  } finally {
    sb.cleanup();
  }
});
