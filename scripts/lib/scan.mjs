import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { loadBundle } from './bundle.mjs';

const IGNORE_DIRS = new Set([
  '.git', '.svn', '.hg', '.venv', 'venv', 'node_modules', '__pycache__',
  '.obsidian', '.scratch', '.ds_store', '.next', '.nuxt', '.turbo', '.cache',
  'dist', 'build', 'coverage', 'cache',
  '_archive', '_method-wiki', 'redpic', 'logos', 'images', 'img', 'imgs',
  'screenshots', 'renders', 'frames', 'thumbnails', 'fonts', 'attachments',
  'media', 'audio', 'video', 'html-templates',
]);

const NOISE_EXTS = new Set([
  '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.ico', '.bmp', '.tif', '.tiff',
  '.heic', '.heif', '.psd', '.ai', '.eps', '.sketch', '.fig', '.xd', '.indd',
  '.mp4', '.mov', '.mkv', '.avi', '.webm', '.mp3', '.wav', '.m4a', '.aac', '.flac',
  '.zip', '.tar', '.gz', '.tgz', '.7z', '.rar', '.dmg', '.pkg', '.exe', '.app',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pyc', '.pyo', '.so', '.dylib', '.dll', '.log', '.lock', '.sqlite', '.db',
  '.tmp', '.bak', '.swp', '.css', '.map', '.key', '.pages', '.numbers',
]);

const DELIVERABLE_EXTS = new Set(['.pdf', '.pptx', '.ppt']);
const PROCESS_EXTS = new Set(['.md', '.txt', '.docx', '.doc', '.rtf']);
const DATA_EXTS = new Set(['.csv', '.tsv', '.xlsx', '.xls']);
const REPORT_EXTS = new Set(['.html', '.htm']);

const PROCESS_HINT_RE = /(storyline|by-?page|project-memory|brief|research|quali|quanti|interview|fgd|insight|strategy|proposal|复盘|调研|访谈|定性|定量|策略|方案|沟通|笔记|提纲|纪要)/i;
const SKIP_FILENAME_RE = /^(package(-lock)?\.json|tsconfig\.json|source-index\.json|by-page\.assets\.json|review-surface\.json|manifest\.json|.*-lock\.json|README\.md)$/i;

/**
 * macOS / OneDrive cloud-only (dataless) detection without triggering downloads.
 * A non-empty regular file with 0 allocated 512-byte blocks is almost always a cloud placeholder.
 */
export function isCloudOnlyPlaceholder(st) {
  return st.size > 0 && typeof st.blocks === 'number' && st.blocks === 0;
}

function classifyFile(filePath, relPath, size) {
  const name = basename(filePath);
  const ext = extname(name).toLowerCase();
  if (NOISE_EXTS.has(ext) || SKIP_FILENAME_RE.test(name)) return null;
  if (name.startsWith('~$') || name.startsWith('.')) return null;

  if (DELIVERABLE_EXTS.has(ext)) {
    return { tier: 'deliverable', ext, score: 10 + (PROCESS_HINT_RE.test(name) ? 3 : 0) };
  }
  if (PROCESS_EXTS.has(ext)) {
    const hinted = PROCESS_HINT_RE.test(relPath);
    return { tier: 'process', ext, score: hinted ? 9 : 6 };
  }
  if (REPORT_EXTS.has(ext)) {
    if (PROCESS_HINT_RE.test(relPath) || size > 4096) {
      return { tier: 'deliverable', ext, score: 5 };
    }
    return null;
  }
  if (DATA_EXTS.has(ext)) {
    return { tier: 'data', ext, score: 3 };
  }
  return null;
}

function stemKey(name) {
  return basename(name, extname(name)).toLowerCase().replace(/\s+/g, ' ').trim();
}

function normalizePosix(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function collectIngestedSources(wikiDir) {
  const index = {
    absPaths: new Set(),
    qualifiedPaths: new Set(),
    bareNames: new Set(),
  };
  if (!wikiDir || !existsSync(join(wikiDir, 'cases'))) return index;
  try {
    const bundle = loadBundle(wikiDir);
    for (const c of bundle.casePages) {
      for (const raw of [...c.rawSources, ...c.sources]) {
        const norm = normalizePosix(raw);
        if (!norm) continue;
        if (norm.includes('/')) {
          if (norm.startsWith('/')) {
            index.absPaths.add(normalizePosix(resolve(norm)).toLowerCase());
          }
          const lower = norm.replace(/^\/+/, '').toLowerCase();
          index.qualifiedPaths.add(lower);
        } else {
          index.bareNames.add(norm.toLowerCase());
        }
      }
    }
  } catch {
    // Tolerate uninitialized bundle during scan
  }
  return index;
}

function isSourceIngested(ingested, absPath, relPath) {
  const absNorm = normalizePosix(absPath).toLowerCase();
  const relNorm = normalizePosix(relPath).toLowerCase();
  const baseLower = basename(absPath).toLowerCase();

  if (ingested.absPaths.has(absNorm)) return true;
  if (ingested.qualifiedPaths.has(relNorm)) return true;
  for (const q of ingested.qualifiedPaths) {
    if (absNorm.endsWith(`/${q}`)) return true;
  }
  if (ingested.bareNames.has(baseLower)) return true;
  return false;
}

export function scanWorkspaces(
  rootPaths,
  { wikiDir = null, maxDepth = 4, limit = 80, maxFilesPerProject = 60, onlyPending = false } = {},
) {
  const resolvedWikiDir = wikiDir ? resolve(wikiDir) : null;
  const ingested = collectIngestedSources(resolvedWikiDir);
  const roots = [...new Set(rootPaths.map((p) => resolve(p)))];
  const items = [];
  let ignoredFiles = 0;
  let cloudOnlyCount = 0;
  const missingRoots = [];

  for (const root of roots) {
    if (!existsSync(root)) {
      missingRoots.push(root);
      continue;
    }
    const rootStat = lstatSync(root);
    if (rootStat.isFile()) {
      const cls = classifyFile(root, basename(root), rootStat.size);
      if (cls) {
        const cloudOnly = isCloudOnlyPlaceholder(rootStat);
        if (cloudOnly) cloudOnlyCount += 1;
        items.push({
          root,
          project: basename(root, extname(root)),
          rel_path: basename(root),
          abs_path: root,
          tier: cls.tier,
          ext: cls.ext,
          score: cls.score,
          size: rootStat.size,
          mtime: rootStat.mtime.toISOString().slice(0, 10),
          cloud_only: cloudOnly,
          ingested: isSourceIngested(ingested, root, basename(root)),
        });
      } else {
        ignoredFiles += 1;
      }
      continue;
    }

    function walk(dir, depth) {
      if (depth > maxDepth) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = join(dir, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          if (IGNORE_DIRS.has(entry.name.toLowerCase())) continue;
          walk(full, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;
        let st;
        try {
          st = lstatSync(full);
        } catch {
          continue;
        }
        const rel = relative(root, full).split(sep).join('/');
        const cls = classifyFile(full, rel, st.size);
        if (!cls) {
          ignoredFiles += 1;
          continue;
        }
        const cloudOnly = isCloudOnlyPlaceholder(st);
        if (cloudOnly) cloudOnlyCount += 1;
        const parts = rel.split('/');
        const project = parts.length > 1 ? parts[0] : basename(root);
        items.push({
          root,
          project,
          rel_path: rel,
          abs_path: full,
          tier: cls.tier,
          ext: cls.ext,
          score: cls.score,
          size: st.size,
          mtime: st.mtime.toISOString().slice(0, 10),
          cloud_only: cloudOnly,
          ingested: isSourceIngested(ingested, full, rel),
        });
      }
    }
    walk(root, 0);
  }

  // Detect pre-extracted Markdown companions for PDFs (e.g., pdf_text_extracts/<stem>.md)
  // Allow ONLY: same directory (0) > same project (1) > extract-named dir in same root (2) > extract-named dir in another root (3).
  // Never cross-pair unrelated non-extract project notes with PDFs in another project.
  const EXTRACT_DIR_HINT_RE = /(extract|text|ocr|markdown|transcript|pdf_text)/i;
  const isInExtractDir = (item) => {
    const relDir = dirname(item.rel_path);
    if (relDir && relDir !== '.' && EXTRACT_DIR_HINT_RE.test(relDir)) return true;
    return EXTRACT_DIR_HINT_RE.test(basename(item.root));
  };
  const mdByStem = new Map();
  for (const it of items) {
    if (it.ext === '.md' && !it.cloud_only) {
      const k = stemKey(it.abs_path);
      if (!mdByStem.has(k)) mdByStem.set(k, []);
      mdByStem.get(k).push(it);
    }
  }
  const rankCompanion = (pdf, md) => {
    if (dirname(md.abs_path) === dirname(pdf.abs_path)) return 0;
    if (md.root === pdf.root && md.project === pdf.project) return 1;
    const inExtractDir = isInExtractDir(md);
    if (md.root === pdf.root && inExtractDir) return 2;
    if (inExtractDir) return 3;
    return null;
  };
  const consumedCompanions = new Set();
  for (const it of items) {
    if (it.ext !== '.pdf') continue;
    const candidates = mdByStem.get(stemKey(it.abs_path));
    if (!candidates || candidates.length === 0) continue;
    const ranked = candidates
      .map((md) => ({ md, rank: rankCompanion(it, md) }))
      .filter((entry) => entry.rank !== null)
      .sort((a, b) => a.rank - b.rank || a.md.abs_path.localeCompare(b.md.abs_path));
    if (ranked.length === 0) continue;
    const companion = ranked[0].md;
    it.pre_extracted_md = companion.abs_path;
    if (it.ingested || companion.ingested) {
      it.ingested = true;
      companion.ingested = true;
    }
    if (isInExtractDir(companion)) {
      consumedCompanions.add(companion);
    }
  }

  // Group into project summaries (omitting paired extract-dir companions to avoid duplicate notes-only projects)
  const visibleItems = items.filter((it) => !consumedCompanions.has(it));
  const projectMap = new Map();
  for (const it of visibleItems) {
    const key = `${it.root}::${it.project}`;
    if (!projectMap.has(key)) {
      projectMap.set(key, {
        project: it.project,
        root: it.root,
        deliverables: [],
        process_files: [],
        data_files: [],
        cloud_only_files: 0,
        ingested_files: 0,
        total_candidates: 0,
      });
    }
    const grp = projectMap.get(key);
    grp.total_candidates += 1;
    if (it.cloud_only) grp.cloud_only_files += 1;
    if (it.ingested) grp.ingested_files += 1;
    if (it.tier === 'deliverable') grp.deliverables.push(it);
    else if (it.tier === 'process') grp.process_files.push(it);
    else grp.data_files.push(it);
  }

  let projects = [...projectMap.values()].map((g) => {
    const sortByScore = (a, b) => b.score - a.score || b.mtime.localeCompare(a.mtime) || a.rel_path.localeCompare(b.rel_path);
    g.deliverables.sort(sortByScore);
    g.process_files.sort(sortByScore);
    g.data_files.sort(sortByScore);
    const allIngested = g.total_candidates > 0 && g.ingested_files === g.total_candidates;
    const status = allIngested ? 'ingested' : g.ingested_files > 0 ? 'partial' : 'pending';
    const profile = g.process_files.length >= 3 && g.deliverables.length > 0
      ? 'process-rich'
      : g.deliverables.length > 0
        ? 'deliverable-led'
        : 'notes-only';
    const topDeliverables = g.deliverables.slice(0, maxFilesPerProject);
    const topProcess = g.process_files.slice(0, maxFilesPerProject);
    return {
      project: g.project,
      root: g.root,
      profile,
      status,
      total_candidates: g.total_candidates,
      ingested_files: g.ingested_files,
      cloud_only_files: g.cloud_only_files,
      deliverable_count: g.deliverables.length,
      process_count: g.process_files.length,
      truncated_deliverables: Math.max(0, g.deliverables.length - topDeliverables.length),
      truncated_process: Math.max(0, g.process_files.length - topProcess.length),
      top_deliverables: topDeliverables,
      top_process: topProcess,
      data_count: g.data_files.length,
    };
  });

  const STATUS_ORDER = { pending: 0, partial: 1, ingested: 2 };
  if (onlyPending) projects = projects.filter((p) => p.status !== 'ingested');
  projects.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
      || b.total_candidates - a.total_candidates
      || a.project.localeCompare(b.project),
  );

  return {
    ok: true,
    wiki_dir: resolvedWikiDir,
    scanned_roots: roots,
    missing_roots: missingRoots,
    total_candidate_files: visibleItems.length,
    ignored_noise_files: ignoredFiles,
    cloud_only_files: cloudOnlyCount,
    total_projects: projects.length,
    returned_projects: Math.min(limit, projects.length),
    projects: projects.slice(0, limit),
  };
}

function decodeHtmlEntities(str) {
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  };
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    const lower = code.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(named, lower)) return named[lower];
    if (lower.startsWith('#x')) {
      const cp = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    if (lower.startsWith('#')) {
      const cp = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    return match;
  });
}

function stripHtml(raw) {
  const cleaned = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(?:p|div|section|article|header|footer|main|aside|nav|li|tr|td|th|h[1-6]|br|hr|blockquote|pre|dt|dd|figcaption)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(cleaned)
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function formatSubprocessReason(err) {
  const stderr = typeof err?.stderr === 'string' ? err.stderr.trim() : '';
  if (stderr) {
    const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return lines[lines.length - 1] || stderr;
  }
  return err?.message || String(err);
}

function extractPdfText(abs) {
  const execOpts = { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] };
  let lastParseFailure = null;

  // 1. Primary: poppler pdftotext
  try {
    const text = execFileSync('pdftotext', [abs, '-'], execOpts);
    return { extractor: 'pdftotext', text };
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      lastParseFailure = `pdftotext: ${formatSubprocessReason(err)}`;
    }
  }

  // 2. Python fallback chain: fitz (PyMuPDF) -> pypdf -> macOS Quartz PDFKit
  const py = `
import sys, json
path = sys.argv[1]

def emit(name, text):
    sys.stdout.write(json.dumps({"extractor": name, "text": text}, ensure_ascii=False))
    sys.exit(0)

parse_err = None

try:
    import fitz
    try:
        doc = fitz.open(path)
        out = [f"--- Page {i+1} ---\\n" + p.get_text("text").strip() for i, p in enumerate(doc)]
        emit("python-fitz", "\\n\\n".join(out))
    except Exception as e:
        parse_err = f"fitz: {e}"
except ImportError:
    pass

try:
    from pypdf import PdfReader
    try:
        r = PdfReader(path)
        out = [f"--- Page {i+1} ---\\n" + (p.extract_text() or "").strip() for i, p in enumerate(r.pages)]
        emit("python-pypdf", "\\n\\n".join(out))
    except Exception as e:
        parse_err = parse_err or f"pypdf: {e}"
except ImportError:
    pass

try:
    import Quartz
    from Foundation import NSURL
    url = NSURL.fileURLWithPath_(path)
    pdf = Quartz.PDFDocument.alloc().initWithURL_(url)
    if pdf is not None:
        out = []
        for i in range(pdf.pageCount()):
            page = pdf.pageAtIndex_(i)
            txt = (page.string() or "").strip() if page else ""
            out.append(f"--- Page {i+1} ---\\n" + txt)
        emit("macos-quartz", "\\n\\n".join(out))
    else:
        parse_err = parse_err or "Quartz: unable to open PDF"
except ImportError:
    pass
except Exception as e:
    parse_err = parse_err or f"Quartz: {e}"

if parse_err:
    sys.stderr.write(parse_err + "\\n")
    sys.exit(4)
sys.stderr.write("NO_EXTRACTOR\\n")
sys.exit(3)
`;
  try {
    const raw = execFileSync('python3', ['-c', py, abs], execOpts);
    const parsed = JSON.parse(raw);
    return { extractor: parsed.extractor, text: parsed.text };
  } catch (err) {
    if (err?.code !== 'ENOENT' && err?.status === 4) {
      lastParseFailure = formatSubprocessReason(err);
    }
  }

  // 3. macOS Spotlight mdls fallback (only if Spotlight indexed non-empty text)
  if (!lastParseFailure && process.platform === 'darwin') {
    try {
      const mdlsOut = execFileSync('mdls', ['-raw', '-name', 'kMDItemTextContent', abs], execOpts).trim();
      if (mdlsOut && mdlsOut !== '(null)') {
        return { extractor: 'macos-mdls', text: mdlsOut };
      }
    } catch {
      // mdls unavailable or unindexed
    }
  }

  if (lastParseFailure) {
    throw new Error(`PDF 解析失败（文件可能已损坏或加密）：${abs}（${lastParseFailure}）`);
  }
  throw new Error(
    `无法提取 PDF 文本（未找到可用解析器；请安装 poppler pdftotext、pymupdf/fitz 或 pypdf）：${abs}`,
  );
}

/**
 * Lightweight deterministic text extraction for .md, .txt, .csv, .tsv, .json, .html, .pptx, .docx, .pdf.
 * Zero npm deps: uses Node fs for text/HTML and Python stdlib / pdftotext / PDF fallback chain for Office & PDF.
 */
export function extractText(filePath, { maxChars = 60000, allowCloud = false } = {}) {
  const abs = resolve(filePath);
  if (!existsSync(abs)) throw new Error(`文件不存在：${abs}`);
  const lst = lstatSync(abs);
  const st = lst.isSymbolicLink() ? statSync(abs) : lst;
  if (!st.isFile()) throw new Error(`目标不是文件：${abs}`);
  const cloudOnly = isCloudOnlyPlaceholder(st);
  if (cloudOnly && !allowCloud) {
    throw new Error(`文件为云端占位符（未下载到本地）：${abs}。请先在云盘下载或传 --allow-cloud`);
  }

  const ext = extname(abs).toLowerCase();
  const execOpts = { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] };
  let text = '';
  let extractor = 'utf8';

  if (['.md', '.txt', '.csv', '.tsv', '.json', '.html', '.htm'].includes(ext)) {
    text = readFileSync(abs, 'utf8').replace(/^\uFEFF/, '');
    if (ext === '.html' || ext === '.htm') {
      extractor = 'html-strip';
      text = stripHtml(text);
    }
  } else if (ext === '.pptx') {
    extractor = 'python-pptx-zip';
    const py = `
import sys, zipfile, re, xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as z:
    slides = sorted(
        [n for n in z.namelist() if re.match(r'^ppt/slides/slide\\d+\\.xml$', n)],
        key=lambda n: int(re.search(r'(\\d+)\\.xml$', n).group(1))
    )
    out = []
    for idx, name in enumerate(slides, 1):
        root = ET.fromstring(z.read(name))
        paras = []
        for p in root.iter():
            if p.tag.endswith('}p'):
                line = "".join(el.text for el in p.iter() if el.tag.endswith('}t') and el.text).strip()
                if line:
                    paras.append(line)
        if not paras:
            paras = [el.text.strip() for el in root.iter() if el.tag.endswith('}t') and el.text and el.text.strip()]
        if paras:
            out.append(f"--- Slide {idx} ---\\n" + "\\n".join(paras))
    sys.stdout.write("\\n\\n".join(out))
`;
    try {
      text = execFileSync('python3', ['-c', py, abs], execOpts);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        throw new Error(`无法提取 PPTX（未找到 python3）：${abs}`);
      }
      throw new Error(`PPTX 解析失败（文件可能已损坏或非有效 OOXML）：${abs}（${formatSubprocessReason(err)}）`);
    }
  } else if (ext === '.docx') {
    extractor = 'python-docx-zip';
    const py = `
import sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as z:
    root = ET.fromstring(z.read('word/document.xml'))
    paras = []
    for p in root.iter():
        if p.tag.endswith('}p'):
            line = "".join(el.text for el in p.iter() if el.tag.endswith('}t') and el.text).strip()
            if line: paras.append(line)
    sys.stdout.write("\\n".join(paras))
`;
    try {
      text = execFileSync('python3', ['-c', py, abs], execOpts);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        throw new Error(`无法提取 DOCX（未找到 python3）：${abs}`);
      }
      throw new Error(`DOCX 解析失败（文件可能已损坏或非有效 OOXML）：${abs}（${formatSubprocessReason(err)}）`);
    }
  } else if (ext === '.pdf') {
    const pdfRes = extractPdfText(abs);
    extractor = pdfRes.extractor;
    text = pdfRes.text;
  } else {
    throw new Error(`不支持直接抽取的格式（${ext || '无扩展名'}）：${abs}`);
  }

  const truncated = text.length > maxChars;
  return {
    ok: true,
    file: abs,
    ext,
    extractor,
    cloud_only: cloudOnly,
    total_chars: text.length,
    truncated,
    text: truncated ? text.slice(0, maxChars) : text,
  };
}
