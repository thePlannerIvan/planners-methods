import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, rmSync, ftruncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const SKILL_ROOT = resolve(import.meta.dirname, '..');
const CLI_PATH = join(SKILL_ROOT, 'scripts', 'methods.mjs');

function makeSandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'pm-scan-test-'));
  const configPath = join(dir, 'isolated-config.json');
  const lockedFiles = [];
  return {
    dir,
    configPath,
    trackLocked(p) {
      lockedFiles.push(p);
    },
    cleanup() {
      for (const p of lockedFiles) {
        try {
          chmodSync(p, 0o600);
        } catch {
          // ignore
        }
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function writeRel(root, relPath, content = 'sample content\n') {
  const full = join(root, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, typeof content === 'string' ? 'utf8' : undefined);
  return full;
}

function createCloudPlaceholder(fullPath, sizeBytes = 65536) {
  mkdirSync(dirname(fullPath), { recursive: true });
  const fd = openSync(fullPath, 'w');
  try {
    ftruncateSync(fd, sizeBytes);
  } finally {
    closeSync(fd);
  }
  const st = lstatSync(fullPath);
  assert.equal(st.size, sizeBytes, 'Sparse placeholder should report non-zero logical size');
  assert.equal(st.blocks, 0, 'Sparse placeholder should report 0 allocated blocks on APFS/POSIX');
  return fullPath;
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

test('scan requires roots or configured source_roots, deduplicates multiple roots, falls back to config, and rejects invalid --wiki-dir', () => {
  const sb = makeSandbox();
  try {
    // 1. Neither explicit roots nor configured source_roots -> exit 2 with clear diagnostic
    const noRoots = runCli(['scan'], { configPath: sb.configPath });
    assert.equal(noRoots.status, 2);
    assert.ok(noRoots.stderr.length > 0, 'Expected actionable stderr when no roots provided');

    // 2. Multi-root explicit scan (positional + --root + duplicate root + missing root)
    const rootA = join(sb.dir, 'root-a');
    const rootB = join(sb.dir, 'root-b');
    const missingRoot = join(sb.dir, 'does-not-exist-root');
    writeRel(rootA, '202501-Alpha/final-proposal.pdf', '%PDF-1.4\nplaceholder\n');
    writeRel(rootB, '202502-Beta/research-notes.md', '# Beta Research\n');

    const multiRes = runCli(
      ['scan', rootA, '--root', rootB, '--root', rootA, missingRoot],
      { configPath: sb.configPath },
    );
    assert.equal(multiRes.status, 0, multiRes.stderr);
    assert.equal(multiRes.json?.ok, true);
    assert.equal(multiRes.json?.scanned_roots?.length, 3, 'Duplicate roots must be deduplicated');
    assert.deepEqual([...multiRes.json.scanned_roots].sort(), [rootA, rootB, missingRoot].sort());
    assert.deepEqual(multiRes.json?.missing_roots, [missingRoot]);
    assert.equal(multiRes.json?.total_candidate_files, 2, 'Duplicate roots must not double-count candidates');
    assert.equal(multiRes.json?.total_projects, 2);

    // 3. Fallback to configured source_roots from bound bundle when no roots passed
    const bundleDir = join(sb.dir, 'bound-bundle');
    const initRes = runCli(
      ['init', bundleDir, '--use', '--source-root', rootA, '--source-root', rootB],
      { configPath: sb.configPath },
    );
    assert.equal(initRes.status, 0, initRes.stderr);

    const cfgFallback = runCli(['scan'], { configPath: sb.configPath });
    assert.equal(cfgFallback.status, 0, cfgFallback.stderr);
    assert.deepEqual(cfgFallback.json?.scanned_roots, [rootA, rootB]);
    assert.equal(cfgFallback.json?.total_projects, 2);
    assert.equal(cfgFallback.json?.wiki_dir, bundleDir);

    // 4. --text output mode works cleanly
    const textRes = runCli(['scan', '--text'], { configPath: sb.configPath });
    assert.equal(textRes.status, 0, textRes.stderr);
    assert.match(textRes.stdout, /202501-Alpha/);
    assert.match(textRes.stdout, /202502-Beta/);

    // 5. Explicit invalid --wiki-dir fails with exit 2 instead of silently ignoring
    const badWiki = runCli(['scan', rootA, '--wiki-dir', join(sb.dir, 'not-a-bundle')], {
      configPath: sb.configPath,
    });
    assert.equal(badWiki.status, 2);
    assert.ok(badWiki.stderr.length > 0);
  } finally {
    sb.cleanup();
  }
});

test('scan filters visual/media/build/cache noise, counts ignored_noise_files, and classifies project density profiles', () => {
  const sb = makeSandbox();
  try {
    const ws = join(sb.dir, 'workspace');

    // Project 1: process-rich (>=3 process files + >=1 deliverable + data + mixed noise)
    writeRel(ws, '202501-ProcessRich/final-strategy-deck.pdf', '%PDF-1.4\nfinal deck\n');
    writeRel(ws, '202501-ProcessRich/01-brief.md', '# Brief\n');
    writeRel(ws, '202501-ProcessRich/02-interviews.md', '# Consumer Interviews\n');
    writeRel(ws, '202501-ProcessRich/03-storyline.docx', 'fake docx placeholder');
    writeRel(ws, '202501-ProcessRich/04-notes.txt', 'workshop notes');
    writeRel(ws, '202501-ProcessRich/survey-data.csv', 'q,a\n1,2\n');

    // Noise files directly inside Project 1 (must be filtered and counted in ignored_noise_files)
    writeRel(ws, '202501-ProcessRich/hero-icon.svg', '<svg></svg>');
    writeRel(ws, '202501-ProcessRich/cover.png', 'pngbytes');
    writeRel(ws, '202501-ProcessRich/moodboard.jpg', 'jpgbytes');
    writeRel(ws, '202501-ProcessRich/banner.webp', 'webpbytes');
    writeRel(ws, '202501-ProcessRich/teaser.mp4', 'mp4bytes');
    writeRel(ws, '202501-ProcessRich/debug.log', 'log line');
    writeRel(ws, '202501-ProcessRich/~$03-storyline.docx', 'lockfile');
    writeRel(ws, '202501-ProcessRich/package.json', '{"name":"x"}');
    writeRel(ws, '202501-ProcessRich/README.md', '# readme');
    writeRel(ws, '202501-ProcessRich/tiny-stub.html', '<html><body>hi</body></html>');

    // Ignored noise directories (including capitalized Images/ and Renders/, node_modules/, .git/, __pycache__/)
    // Put .md/.pdf inside them to prove the entire directory subtree is skipped!
    writeRel(ws, '202501-ProcessRich/node_modules/some-pkg/docs.md', '# inside node_modules');
    writeRel(ws, '202501-ProcessRich/.git/notes.md', '# inside .git');
    writeRel(ws, '202501-ProcessRich/renders/frame-01.png', 'png');
    writeRel(ws, '202501-ProcessRich/renders/render-notes.md', '# inside renders');
    writeRel(ws, '202501-ProcessRich/Images/board-caption.md', '# inside capitalized Images');
    writeRel(ws, '202501-ProcessRich/Renders/draft-export.pdf', '%PDF-1.4\ninside capitalized Renders');
    writeRel(ws, '202501-ProcessRich/__pycache__/cache.txt', 'cache');

    // Project 2: deliverable-led (deliverables + <3 process files)
    writeRel(ws, '202502-DeliverableLed/brand-launch.pptx', 'fake pptx');
    writeRel(ws, '202502-DeliverableLed/brand-launch.pdf', '%PDF-1.4\nlaunch');
    writeRel(ws, '202502-DeliverableLed/one-brief.md', '# Brief');

    // Project 3: notes-only (no deliverables)
    writeRel(ws, '202503-NotesOnly/fgd-transcript.md', '# FGD');
    writeRel(ws, '202503-NotesOnly/call-notes.txt', 'notes');

    // Project 4: noise-only project -> should NOT appear in projects list
    writeRel(ws, '202504-PureNoise/logo.svg', '<svg/>');
    writeRel(ws, '202504-PureNoise/photo.webp', 'webp');
    writeRel(ws, '202504-PureNoise/error.log', 'err');

    const res = runCli(['scan', ws], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.json?.ok, true);

    // 10 visible noise files in Project 1 + 3 visible noise files in Project 4 = 13
    assert.equal(res.json?.ignored_noise_files, 13, `Unexpected ignored_noise_files: ${JSON.stringify(res.json)}`);

    const byName = new Map(res.json.projects.map((p) => [p.project, p]));
    assert.equal(byName.size, 3, `PureNoise project must be omitted; got: ${[...byName.keys()].join(', ')}`);

    const p1 = byName.get('202501-ProcessRich');
    assert.equal(p1.profile, 'process-rich');
    assert.equal(p1.data_count, 1);
    assert.equal(p1.top_deliverables.length, 1);
    assert.equal(p1.top_process.length, 4);
    assert.equal(p1.total_candidates, 6);

    // Confirm nothing from ignored dirs leaked into p1 candidates
    const allP1Paths = [...p1.top_deliverables, ...p1.top_process].map((f) => f.rel_path);
    for (const rel of allP1Paths) {
      assert.doesNotMatch(rel, /(node_modules|\.git|renders|Images|__pycache__)/i, `Noise dir leaked: ${rel}`);
    }

    const p2 = byName.get('202502-DeliverableLed');
    assert.equal(p2.profile, 'deliverable-led');
    assert.equal(p2.top_deliverables.length, 2);
    assert.equal(p2.top_process.length, 1);

    const p3 = byName.get('202503-NotesOnly');
    assert.equal(p3.profile, 'notes-only');
    assert.equal(p3.top_deliverables.length, 0);
    assert.equal(p3.top_process.length, 2);
  } finally {
    sb.cleanup();
  }
});

test('scan detects cloud-only placeholders without reading file contents and pairs pre-extracted Markdown companions cleanly', () => {
  const sb = makeSandbox();
  try {
    const ws = join(sb.dir, 'portfolio');
    const extRoot = join(sb.dir, 'external-extracts');

    // 1. Sibling extract dir layout: project_pdfs/<stem>.pdf + pdf_text_extracts/<stem>.md
    const alphaPdf = writeRel(ws, 'project_pdfs/brand-alpha.pdf', '%PDF-1.4\nalpha\n');
    const alphaMd = writeRel(ws, 'pdf_text_extracts/brand-alpha.md', '# Extracted Alpha\n');

    // 2. Cloud-only (blocks=0, size>0) PDF paired with LOCAL pre-extracted Markdown;
    // chmod 0o000 proves scan uses lstatSync only and NEVER opens/reads file contents!
    const cloudPdf = createCloudPlaceholder(join(ws, 'project_pdfs/brand-cloud.pdf'), 131072);
    chmodSync(cloudPdf, 0o000);
    sb.trackLocked(cloudPdf);
    const cloudLocalMd = writeRel(ws, 'pdf_text_extracts/brand-cloud.md', '# Local extract of cloud PDF\n');

    // 3. Cloud-only Markdown companion MUST NOT be attached as pre_extracted_md
    const noExtractPdf = writeRel(ws, 'project_pdfs/brand-remote-md.pdf', '%PDF-1.4\nremote md\n');
    const remoteMd = createCloudPlaceholder(join(ws, 'pdf_text_extracts/brand-remote-md.md'), 16384);
    chmodSync(remoteMd, 0o000);
    sb.trackLocked(remoteMd);

    // 4. Scoped pairing when two projects share an identical stem (`deck`)
    writeRel(ws, 'proj-x/deck.pdf', '%PDF-1.4\nx\n');
    const projXMd = writeRel(ws, 'proj-x/deck.md', '# Proj X Deck\n');
    writeRel(ws, 'proj-y/deck.pdf', '%PDF-1.4\ny\n');
    const projYMd = writeRel(ws, 'proj-y/deck.md', '# Proj Y Deck\n');

    // 5. Cross-root pairing (PDF in ws, extracted MD in separate root) + an unpaired MD that must stay visible
    writeRel(ws, 'project_pdfs/cross-root-case.pdf', '%PDF-1.4\ncross\n');
    const crossMd = writeRel(extRoot, 'pdf_text_extracts/cross-root-case.md', '# Cross Root Extract\n');
    writeRel(extRoot, 'pdf_text_extracts/unpaired-note.md', '# Unpaired Extract Note\n');

    const res = runCli(['scan', ws, extRoot], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.json?.ok, true);
    assert.equal(res.json?.cloud_only_files, 2, 'Expected 2 cloud-only placeholders (PDF + MD)');

    const byProject = new Map(res.json.projects.map((p) => [`${p.root}::${p.project}`, p]));
    const pdfsProj = byProject.get(`${ws}::project_pdfs`);
    assert.ok(pdfsProj, 'Expected project_pdfs group');
    assert.equal(pdfsProj.cloud_only_files, 1);

    // Paired local companions in ws/pdf_text_extracts must be consumed (leaving ONLY the unpaired cloud-only MD)
    const wsExtractsProj = byProject.get(`${ws}::pdf_text_extracts`);
    assert.ok(wsExtractsProj, 'Unpaired cloud-only MD in ws/pdf_text_extracts should remain visible');
    assert.equal(wsExtractsProj.total_candidates, 1);
    assert.equal(wsExtractsProj.top_process[0].rel_path, 'pdf_text_extracts/brand-remote-md.md');

    // Paired cross-root companion in extRoot/pdf_text_extracts must be consumed, while unpaired-note.md remains visible
    const extExtractsProj = byProject.get(`${extRoot}::pdf_text_extracts`);
    assert.ok(extExtractsProj, 'Unpaired MD in extRoot/pdf_text_extracts must remain visible');
    assert.equal(extExtractsProj.total_candidates, 1);
    assert.equal(extExtractsProj.top_process[0].rel_path, 'pdf_text_extracts/unpaired-note.md');

    const pdfByName = new Map(pdfsProj.top_deliverables.map((f) => [f.rel_path, f]));
    assert.equal(pdfByName.get('project_pdfs/brand-alpha.pdf')?.cloud_only, false);
    assert.equal(pdfByName.get('project_pdfs/brand-alpha.pdf')?.pre_extracted_md, alphaMd);
    assert.equal(pdfByName.get('project_pdfs/brand-alpha.pdf')?.abs_path, alphaPdf);

    assert.equal(pdfByName.get('project_pdfs/brand-cloud.pdf')?.cloud_only, true);
    assert.equal(pdfByName.get('project_pdfs/brand-cloud.pdf')?.pre_extracted_md, cloudLocalMd);

    assert.equal(pdfByName.get('project_pdfs/brand-remote-md.pdf')?.cloud_only, false);
    assert.equal(
      pdfByName.get('project_pdfs/brand-remote-md.pdf')?.pre_extracted_md,
      undefined,
      'Cloud-only .md must not be offered as local pre_extracted_md',
    );
    assert.equal(pdfByName.get('project_pdfs/brand-remote-md.pdf')?.abs_path, noExtractPdf);

    assert.equal(pdfByName.get('project_pdfs/cross-root-case.pdf')?.pre_extracted_md, crossMd);

    // Verify scoped pairing (proj-x pairs with proj-x/deck.md, proj-y pairs with proj-y/deck.md)
    const projX = byProject.get(`${ws}::proj-x`);
    const projY = byProject.get(`${ws}::proj-y`);
    assert.equal(projX.top_deliverables[0].pre_extracted_md, projXMd, 'proj-x/deck.pdf must pair with proj-x/deck.md');
    assert.equal(projY.top_deliverables[0].pre_extracted_md, projYMd, 'proj-y/deck.pdf must pair with proj-y/deck.md');
  } finally {
    sb.cleanup();
  }
});

test('scan computes pending/partial/ingested status from cases raw_sources without cross-project path collisions and supports --only-pending', () => {
  const sb = makeSandbox();
  try {
    const ws = join(sb.dir, 'projects');
    const bundleDir = join(sb.dir, 'wiki-bundle');

    // Workspace projects
    writeRel(ws, 'proj-alpha/final-deck.pdf', '%PDF-1.4\nalpha\n');
    writeRel(ws, 'proj-alpha/brief.md', '# Alpha brief\n');

    writeRel(ws, 'proj-beta/beta-deck.pdf', '%PDF-1.4\nbeta\n');
    writeRel(ws, 'proj-beta/beta-interviews.md', '# Beta interviews\n');

    // Same basename `brief.md` in an UNRELATED project must NOT falsely collide with qualified `proj-alpha/brief.md`
    writeRel(ws, 'proj-gamma/brief.md', '# Gamma brief\n');
    writeRel(ws, 'proj-gamma/gamma-deck.pdf', '%PDF-1.4\ngamma\n');

    // Paired PDF + pre-extracted MD where case records the extracted MD
    writeRel(ws, 'project_pdfs/delta-case.pdf', '%PDF-1.4\ndelta\n');
    writeRel(ws, 'pdf_text_extracts/delta-case.md', '# Delta extracted\n');

    assert.equal(runCli(['init', bundleDir, '--use', '--source-root', ws], { configPath: sb.configPath }).status, 0);

    writeRel(
      bundleDir,
      'cases/alpha.md',
      `---
type: case
title: Alpha Case
status: active
raw_sources:
  - proj-alpha/final-deck.pdf
  - proj-alpha/brief.md
---
# Alpha Case
`,
    );
    writeRel(
      bundleDir,
      'cases/beta.md',
      `---
type: case
title: Beta Case
status: active
raw_sources:
  - beta-deck.pdf
---
# Beta Case
`,
    );
    writeRel(
      bundleDir,
      'cases/delta.md',
      `---
type: case
title: Delta Case
status: active
raw_sources:
  - pdf_text_extracts/delta-case.md
---
# Delta Case
`,
    );

    // Scan with explicit --wiki-dir
    const fullScan = runCli(['scan', ws, '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(fullScan.status, 0, fullScan.stderr);
    const byProject = new Map(fullScan.json.projects.map((p) => [p.project, p]));

    assert.equal(byProject.get('proj-alpha')?.status, 'ingested');
    assert.equal(byProject.get('proj-alpha')?.ingested_files, 2);

    assert.equal(byProject.get('proj-beta')?.status, 'partial');
    assert.equal(byProject.get('proj-beta')?.ingested_files, 1);

    assert.equal(
      byProject.get('proj-gamma')?.status,
      'pending',
      'Qualified proj-alpha/brief.md must not mark proj-gamma/brief.md as ingested',
    );
    assert.equal(byProject.get('proj-gamma')?.ingested_files, 0);

    assert.equal(
      byProject.get('project_pdfs')?.status,
      'ingested',
      'PDF whose paired pre_extracted_md is recorded in raw_sources must be marked ingested',
    );
    assert.equal(
      byProject.get('pdf_text_extracts'),
      undefined,
      'Fully paired extract-named directory must NOT create a duplicate notes-only project',
    );

    // Sort order: pending before partial before ingested
    const statuses = fullScan.json.projects.map((p) => p.status);
    assert.equal(statuses[0], 'pending');
    assert.equal(statuses[1], 'partial');
    assert.ok(statuses.slice(2).every((s) => s === 'ingested'), `Expected ingested last, got: ${statuses.join(', ')}`);

    // --only-pending using active bound bundle & configured source_roots (no positional roots, no --wiki-dir)
    const pendingOnly = runCli(['scan', '--only-pending'], { configPath: sb.configPath });
    assert.equal(pendingOnly.status, 0, pendingOnly.stderr);
    const pendingNames = pendingOnly.json.projects.map((p) => p.project);
    assert.deepEqual(pendingNames, ['proj-gamma', 'proj-beta']);
    assert.equal(pendingOnly.json.total_projects, 2);
  } finally {
    sb.cleanup();
  }
});

function makeMinimalPdf(text) {
  const esc = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = `BT /F1 16 Tf 72 720 Td (${esc}) Tj ET\n`;
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(out, 'ascii'));
    out += o;
  }
  const xrefPos = Buffer.byteLength(out, 'ascii');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i += 1) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, 'ascii');
}

function createRealPptx(destPath) {
  mkdirSync(dirname(destPath), { recursive: true });
  const py = `
import sys, zipfile
slide1 = """<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree><p:sp><p:txBody>
    <a:p><a:r><a:t>核心</a:t></a:r><a:r><a:t>策略</a:t></a:r><a:r><a:t>判断</a:t></a:r></a:p>
    <a:p><a:r><a:t>Opening Tension Frame</a:t></a:r></a:p>
  </p:txBody></p:sp></p:spTree></p:cSld>
</p:sld>"""
slide2 = """<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree><p:sp><p:txBody>
    <a:p><a:r><a:t>Evidence Pillar Two</a:t></a:r></a:p>
  </p:txBody></p:sp></p:spTree></p:cSld>
</p:sld>"""
slide10 = """<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree><p:sp><p:txBody>
    <a:p><a:r><a:t>Final Tenth Slide Summary</a:t></a:r></a:p>
  </p:txBody></p:sp></p:spTree></p:cSld>
</p:sld>"""
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.writestr('ppt/slides/slide10.xml', slide10)
    z.writestr('ppt/slides/slide1.xml', slide1)
    z.writestr('ppt/slides/slide2.xml', slide2)
`;
  execFileSync('python3', ['-c', py, destPath], { stdio: 'pipe' });
  return destPath;
}

function createRealDocx(destPath) {
  mkdirSync(dirname(destPath), { recursive: true });
  const py = `
import sys, zipfile
doc = """<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>消费者</w:t></w:r><w:r><w:t>访谈纪要</w:t></w:r></w:p>
    <w:p><w:r><w:t>Key finding: night ritual beats lab claims.</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Table Cell Metric 42%</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body>
</w:document>"""
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.writestr('word/document.xml', doc)
`;
  execFileSync('python3', ['-c', py, destPath], { stdio: 'pipe' });
  return destPath;
}

test('extract handles text/markdown/csv/tsv/json/html, real PPTX/DOCX/PDF fixtures, PDF fallback, and --max-chars truncation', () => {
  const sb = makeSandbox();
  try {
    // 1. UTF-8 text family (.md with BOM, .txt, .csv, .tsv, .json)
    const mdFile = writeRel(sb.dir, 'notes.md', '\uFEFF# 策略笔记\n\n第一行正文。\n');
    const txtFile = writeRel(sb.dir, 'raw.txt', 'Plain text body');
    const csvFile = writeRel(sb.dir, 'metrics.csv', 'channel,ctr\nxhs,4.2\n');
    const tsvFile = writeRel(sb.dir, 'metrics.tsv', 'channel\tctr\ndouyin\t3.8\n');
    const jsonFile = writeRel(sb.dir, 'data.json', '{"insight":"value-ladder"}');

    const mdRes = runCli(['extract', mdFile], { configPath: sb.configPath });
    assert.equal(mdRes.status, 0, mdRes.stderr);
    assert.equal(mdRes.json?.extractor, 'utf8');
    assert.equal(mdRes.json?.truncated, false);
    assert.ok(mdRes.json.text.startsWith('# 策略笔记'), 'Leading UTF-8 BOM should be stripped cleanly');

    for (const [f, needle] of [
      [txtFile, 'Plain text body'],
      [csvFile, 'xhs,4.2'],
      [tsvFile, 'douyin\t3.8'],
      [jsonFile, 'value-ladder'],
    ]) {
      const r = runCli(['extract', f], { configPath: sb.configPath });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.json?.extractor, 'utf8');
      assert.ok(r.json.text.includes(needle), `Expected ${needle} in ${f}`);
    }

    // 2. HTML stripping (removes script/style/svg/comments, decodes entities, preserves text)
    const htmlFile = writeRel(
      sb.dir,
      'report.html',
      `<!doctype html>
<html>
<head>
  <style>.hidden { color: red; }</style>
  <script>const secretVar = "DO_NOT_LEAK_SCRIPT";</script>
</head>
<body>
  <!-- hidden comment DO_NOT_LEAK_COMMENT -->
  <svg><text>SVG_NOISE_TOKEN</text></svg>
  <h1>Brand &amp; Category Diagnosis</h1>
  <p>Price &lt; 200 &nbsp; holds &quot;mid-tier&quot; share.</p>
</body>
</html>`,
    );
    const htmlRes = runCli(['extract', htmlFile], { configPath: sb.configPath });
    assert.equal(htmlRes.status, 0, htmlRes.stderr);
    assert.equal(htmlRes.json?.extractor, 'html-strip');
    assert.doesNotMatch(htmlRes.json.text, /DO_NOT_LEAK_SCRIPT/);
    assert.doesNotMatch(htmlRes.json.text, /DO_NOT_LEAK_COMMENT/);
    assert.doesNotMatch(htmlRes.json.text, /SVG_NOISE_TOKEN/);
    assert.doesNotMatch(htmlRes.json.text, /\.hidden/);
    assert.match(htmlRes.json.text, /Brand & Category Diagnosis/);
    assert.match(htmlRes.json.text, /Price < 200/);
    assert.match(htmlRes.json.text, /"mid-tier"/);

    // 3. Real PPTX fixture (numeric slide order 1 -> 2 -> 10, multi-run paragraph joined on one line)
    const pptxFile = createRealPptx(join(sb.dir, 'deck.pptx'));
    const pptxRes = runCli(['extract', pptxFile], { configPath: sb.configPath });
    assert.equal(pptxRes.status, 0, pptxRes.stderr);
    assert.equal(pptxRes.json?.extractor, 'python-pptx-zip');
    assert.match(pptxRes.json.text, /核心策略判断/, 'Multi-run PPTX paragraph runs must join on one line');
    assert.match(pptxRes.json.text, /Opening Tension Frame/);
    const idx1 = pptxRes.json.text.indexOf('Opening Tension Frame');
    const idx2 = pptxRes.json.text.indexOf('Evidence Pillar Two');
    const idx10 = pptxRes.json.text.indexOf('Final Tenth Slide Summary');
    assert.ok(idx1 >= 0 && idx2 > idx1 && idx10 > idx2, `Slides must be sorted numerically: ${pptxRes.json.text}`);

    // 4. Real DOCX fixture (multi-run paragraph + table cell text)
    const docxFile = createRealDocx(join(sb.dir, 'interviews.docx'));
    const docxRes = runCli(['extract', docxFile], { configPath: sb.configPath });
    assert.equal(docxRes.status, 0, docxRes.stderr);
    assert.equal(docxRes.json?.extractor, 'python-docx-zip');
    assert.match(docxRes.json.text, /消费者访谈纪要/);
    assert.match(docxRes.json.text, /Key finding: night ritual beats lab claims\./);
    assert.match(docxRes.json.text, /Table Cell Metric 42%/);

    // 5. Real PDF fixture (primary extractor + fallback when pdftotext is unavailable in PATH)
    const pdfFile = writeRel(sb.dir, 'strategy.pdf', makeMinimalPdf('Strategy Diagnosis Method 2026'));
    const pdfRes = runCli(['extract', pdfFile], { configPath: sb.configPath });
    assert.equal(pdfRes.status, 0, pdfRes.stderr);
    assert.match(pdfRes.json.text, /Strategy Diagnosis Method 2026/);

    // Force fallback away from pdftotext by restricting PATH to /usr/bin:/bin (keeps system python3, hides homebrew pdftotext)
    const pdfFallbackRes = runCli(['extract', pdfFile], {
      configPath: sb.configPath,
      env: { PATH: '/usr/bin:/bin' },
    });
    assert.equal(pdfFallbackRes.status, 0, pdfFallbackRes.stderr);
    assert.notEqual(pdfFallbackRes.json?.extractor, 'pdftotext');
    assert.match(pdfFallbackRes.json.text, /Strategy Diagnosis Method 2026/);

    // 6. --max-chars truncation safeguard + --text plain output mode
    const longBody = 'A'.repeat(400) + 'TAIL_MARKER';
    const longFile = writeRel(sb.dir, 'long.md', longBody);
    const truncRes = runCli(['extract', longFile, '--max-chars', '120'], { configPath: sb.configPath });
    assert.equal(truncRes.status, 0, truncRes.stderr);
    assert.equal(truncRes.json?.truncated, true);
    assert.equal(truncRes.json?.total_chars, longBody.length);
    assert.equal(truncRes.json?.text?.length, 120);
    assert.doesNotMatch(truncRes.json.text, /TAIL_MARKER/);

    const plainRes = runCli(['extract', txtFile, '--text'], { configPath: sb.configPath });
    assert.equal(plainRes.status, 0, plainRes.stderr);
    assert.equal(plainRes.stdout.trim(), 'Plain text body');
  } finally {
    sb.cleanup();
  }
});

test('extract refuses cloud-only placeholders by default, allows them with --allow-cloud, and emits crisp exit-2 diagnostics on errors', () => {
  const sb = makeSandbox();
  try {
    // 1. Real sparse cloud-only placeholders (blocks === 0 && size > 0)
    const cloudTxt = createCloudPlaceholder(join(sb.dir, 'remote-note.txt'), 16384);
    const cloudPdf = createCloudPlaceholder(join(sb.dir, 'remote-deck.pdf'), 131072);

    const denyTxt = runCli(['extract', cloudTxt], { configPath: sb.configPath });
    assert.equal(denyTxt.status, 2);
    assert.equal(denyTxt.stdout.trim(), '');
    assert.match(denyTxt.stderr, /--allow-cloud/);
    assert.match(denyTxt.stderr, /云端占位符/);

    const denyPdf = runCli(['extract', cloudPdf], { configPath: sb.configPath });
    assert.equal(denyPdf.status, 2);
    assert.match(denyPdf.stderr, /--allow-cloud/);

    // Explicit --allow-cloud permits reading the placeholder
    const allowTxt = runCli(['extract', cloudTxt, '--allow-cloud'], { configPath: sb.configPath });
    assert.equal(allowTxt.status, 0, allowTxt.stderr);
    assert.equal(allowTxt.json?.ok, true);
    assert.equal(allowTxt.json?.cloud_only, true);

    // 2. Missing file, directory target, unsupported extension -> exit 2
    const missing = runCli(['extract', join(sb.dir, 'ghost.md')], { configPath: sb.configPath });
    assert.equal(missing.status, 2);
    assert.ok(missing.stderr.length > 0);

    const dirRes = runCli(['extract', sb.dir], { configPath: sb.configPath });
    assert.equal(dirRes.status, 2);
    assert.ok(dirRes.stderr.length > 0);

    const pngFile = writeRel(sb.dir, 'image.png', 'not-text');
    const badExt = runCli(['extract', pngFile], { configPath: sb.configPath });
    assert.equal(badExt.status, 2);
    assert.match(badExt.stderr, /\.png/);

    // 3. Corrupted Office & PDF files -> exit 2 with crisp stderr (no Python traceback dump)
    const badPptx = writeRel(sb.dir, 'broken.pptx', 'not-a-zip');
    const badDocx = writeRel(sb.dir, 'broken.docx', 'not-a-zip');
    const badPdf = writeRel(sb.dir, 'broken.pdf', 'definitely-not-a-pdf');

    for (const f of [badPptx, badDocx, badPdf]) {
      const r = runCli(['extract', f], { configPath: sb.configPath });
      assert.equal(r.status, 2, `Expected exit 2 for corrupted ${f}`);
      assert.ok(r.stderr.length > 0);
      assert.doesNotMatch(r.stderr, /Traceback \(most recent call last\)/, `Stderr should be crisp for ${f}: ${r.stderr}`);
    }

    // 4. PDF when NO PDF extractor exists in PATH -> crisp exit 2 mentioning install options
    const validPdf = writeRel(sb.dir, 'valid.pdf', makeMinimalPdf('No Extractor Check'));
    const noExt = runCli(['extract', validPdf], {
      configPath: sb.configPath,
      env: { PATH: '' },
    });
    assert.equal(noExt.status, 2);
    assert.match(noExt.stderr, /pdftotext/);
    assert.match(noExt.stderr, /pypdf/);
  } finally {
    sb.cleanup();
  }
});

test('scan respects --max-depth and --limit bounds cleanly', () => {
  const sb = makeSandbox();
  try {
    const ws = join(sb.dir, 'bounded-ws');
    writeRel(ws, 'proj-1/a.md', '# A\n');
    writeRel(ws, 'proj-2/b.md', '# B\n');
    writeRel(ws, 'proj-3/c.md', '# C\n');
    writeRel(ws, 'proj-1/level1/level2/deep.md', '# Deep\n');

    const shallow = runCli(['scan', ws, '--max-depth', '1', '--limit', '2'], { configPath: sb.configPath });
    assert.equal(shallow.status, 0, shallow.stderr);
    assert.equal(shallow.json?.total_projects, 3);
    assert.equal(shallow.json?.returned_projects, 2);
    assert.equal(shallow.json?.projects?.length, 2);
    // deep.md is at depth 3 (proj-1=1, level1=2, level2=3), so max-depth 1 excludes it -> only 3 candidates total
    assert.equal(shallow.json?.total_candidate_files, 3);
  } finally {
    sb.cleanup();
  }
});

test('scan isolates bare raw_sources by exact filename without cross-extension or cross-project false ingestion', () => {
  const sb = makeSandbox();
  try {
    const ws = join(sb.dir, 'isolation-ws');
    const bundleDir = join(sb.dir, 'isolation-bundle');

    // Project A has brief.md + brief.docx (same stem, different ext)
    writeRel(ws, 'proj-a/brief.md', '# Brief A\n');
    writeRel(ws, 'proj-a/brief.docx', 'docx placeholder');
    // Project B (unrelated) has brief.pdf + brief.docx (must NOT match bare `brief.md` or pair with proj-a/brief.md!)
    writeRel(ws, 'proj-b/brief.pdf', '%PDF-1.4\nbrief b\n');
    writeRel(ws, 'proj-b/brief.docx', 'docx b placeholder');

    assert.equal(runCli(['init', bundleDir], { configPath: sb.configPath }).status, 0);
    writeRel(
      bundleDir,
      'cases/brief-only.md',
      `---
type: case
title: Bare Brief Case
status: active
raw_sources:
  - brief.md
---
# Bare Brief Case
`,
    );

    const res = runCli(['scan', ws, '--wiki-dir', bundleDir], { configPath: sb.configPath });
    assert.equal(res.status, 0, res.stderr);
    const byProject = new Map(res.json.projects.map((p) => [p.project, p]));

    const projA = byProject.get('proj-a');
    assert.equal(projA.status, 'partial');
    assert.equal(projA.ingested_files, 1);
    const aFiles = new Map(projA.top_process.map((f) => [f.rel_path, f]));
    assert.equal(aFiles.get('proj-a/brief.md')?.ingested, true);
    assert.equal(aFiles.get('proj-a/brief.docx')?.ingested, false, 'brief.md must NOT mark brief.docx ingested');

    const projB = byProject.get('proj-b');
    assert.equal(projB.status, 'pending', 'Bare brief.md must NOT mark unrelated proj-b brief.pdf or brief.docx ingested');
    assert.equal(projB.ingested_files, 0);
    assert.equal(projB.top_deliverables[0].pre_extracted_md, undefined, 'Non-extract proj-a/brief.md must NOT pair with proj-b/brief.pdf');
    assert.equal(projB.top_deliverables[0].ingested, false);
    assert.equal(projB.top_process[0].ingested, false);
  } finally {
    sb.cleanup();
  }
});

test('scan surfaces all deliverables in flat folders up to default --max-files-per-project (60) and reports counts & truncation explicitly', () => {
  const sb = makeSandbox();
  try {
    const flatDir = join(sb.dir, 'flat-50-pdfs');
    for (let i = 1; i <= 50; i += 1) {
      const idx = String(i).padStart(2, '0');
      writeRel(flatDir, `deck-${idx}.pdf`, `%PDF-1.4\ndeck ${idx}\n`);
    }
    for (let i = 1; i <= 12; i += 1) {
      const idx = String(i).padStart(2, '0');
      writeRel(flatDir, `note-${idx}.md`, `# Note ${idx}\n`);
    }

    // Default cap (60) shows ALL 50 PDFs and ALL 12 notes with zero silent truncation
    const defRes = runCli(['scan', flatDir], { configPath: sb.configPath });
    assert.equal(defRes.status, 0, defRes.stderr);
    assert.equal(defRes.json?.projects?.length, 1);
    const proj = defRes.json.projects[0];
    assert.equal(proj.deliverable_count, 50);
    assert.equal(proj.process_count, 12);
    assert.equal(proj.top_deliverables.length, 50, 'All 50 PDFs must be visible under default cap 60');
    assert.equal(proj.top_process.length, 12, 'All 12 process files must be visible under default cap 60');
    assert.equal(proj.truncated_deliverables, 0);
    assert.equal(proj.truncated_process, 0);

    // Explicit --max-files-per-project 10 caps output cleanly and reports exact truncated counts
    const cappedRes = runCli(['scan', flatDir, '--max-files-per-project', '10'], { configPath: sb.configPath });
    assert.equal(cappedRes.status, 0, cappedRes.stderr);
    const capped = cappedRes.json.projects[0];
    assert.equal(capped.deliverable_count, 50);
    assert.equal(capped.process_count, 12);
    assert.equal(capped.top_deliverables.length, 10);
    assert.equal(capped.top_process.length, 10);
    assert.equal(capped.truncated_deliverables, 40);
    assert.equal(capped.truncated_process, 2);

    // Invalid --max-files-per-project exits 2
    const badCap = runCli(['scan', flatDir, '--max-files-per-project', '0'], { configPath: sb.configPath });
    assert.equal(badCap.status, 2);
    assert.ok(badCap.stderr.length > 0);
  } finally {
    sb.cleanup();
  }
});
