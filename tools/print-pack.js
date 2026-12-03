#!/usr/bin/env node
/**
 * Build printable (A4 landscape, two A5 halves) study documents from app/data/questions/*.json
 *
 * Output (two separate documents):
 *   docs/print/Life_in_UK_Question_Pack.html  — questions by category, numbered
 *   docs/print/Life_in_UK_Answer_Sheet.html   — matching answer grid
 * Same base names with .pdf are also produced via headless Chrome when available,
 * then normalized with Ghostscript so Adobe Acrobat Reader opens them reliably.
 *
 * Usage:  node tools/print-pack.js
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CATEGORIES = [
  { id: 'values_principles', name: 'The Values and Principles of the UK', file: 'values_principles.json' },
  { id: 'what_is_uk', name: 'What is the UK?', file: 'what_is_uk.json' },
  { id: 'history', name: 'A Long and Illustrious History', file: 'history.json' },
  { id: 'modern_society', name: 'A Modern, Thriving Society', file: 'modern_society.json' },
  { id: 'government_law', name: 'The UK Government, the Law and Your Role', file: 'government_law.json' },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const titleize = (s) => s.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

const STYLE = `
  @page { size: A4 landscape; margin: 9mm 12mm 10mm; }
  * { box-sizing: border-box; }
  html { font-size: 10pt; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
         color: #111; line-height: 1.22; }
  h1 { font-size: 15pt; margin: 0 0 2px; }
  h2.cat { font-size: 12.5pt; margin: 0 0 3px; border-bottom: 1.5pt solid #111; break-after: avoid; }
  h2 { font-size: 11.5pt; margin: 7px 0 3px; break-after: avoid; }
  h3 { font-size: 8.2pt; margin: 5px 0 1px; text-transform: uppercase; letter-spacing: .4pt;
       color: #333; break-after: avoid; }
  .range { font-size: 8.5pt; font-weight: normal; color: #555; }
  .meta { font-size: 8.5pt; color: #444; margin-bottom: 6px; }
  .rule { font-size: 8pt; margin: 3px 0 6px; padding: 3px 6px; border: .5pt solid #999; background: #f7f7f7; }
  section { break-before: page; }
  section:first-of-type { break-before: auto; }
  /* A4 landscape = three equal panels; dashed rules mark the cut/fold lines */
  .cols { column-count: 3; column-fill: auto; column-gap: 8mm; column-rule: .4pt dashed #aaa; }
  .q { break-inside: avoid; margin: 0 0 3.2pt; padding-left: 18pt; position: relative; }
  .qt { margin: 0; font-size: 7.9pt; font-weight: 600; }
  .tag { font-weight: normal; font-style: italic; color: #9d2a2a; white-space: nowrap; }
  .qnum { position: absolute; left: 0; top: 0; width: 17pt; text-align: left; font-weight: 700; }
  .opts { margin: 0.5pt 0 0; font-size: 7.7pt; padding-left: 0; }
  .opt { display: inline-block; margin-right: 5pt; }
  .opt b { font-weight: 700; }
  /* Answer sheet: one full row per answer, inside each panel */
  .alist { }
  .arow { display: flex; justify-content: space-between; align-items: baseline;
          border-bottom: .4pt solid #ccc; font-size: 9pt; padding: 1.2pt 2pt; }
  .arow .anum { font-weight: 600; }
  .arow .aans { font-weight: 700; letter-spacing: .5pt; }
  .answerpart h2.cat { break-before: column; }
`;

const page = (title, body) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>`;

// ---------- Build sections (numbering restarts at 1 in each category) ----------
let qSections = '';
let total = 0;

for (const cat of CATEGORIES) {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/data/questions', cat.file), 'utf8'));

  // Group questions by subcategory for study flow
  const bySub = new Map();
  for (const q of data) {
    const sub = q.subcategory || 'general';
    if (!bySub.has(sub)) bySub.set(sub, []);
    bySub.get(sub).push(q);
  }

  let items = '';
  let qn = 0;
  for (const [sub, qs] of bySub) {
    items += `<h3>${esc(titleize(sub))}</h3>`;
    for (const q of qs) {
      qn++;
      const count = q.answer.length;
      const tag = count > 1 ? ` <span class="tag">Choose ${count === 2 ? 'TWO' : count === 3 ? 'THREE' : count}</span>` : '';
      const opts = q.options.map((o, i) =>
        `<span class="opt"><b>${String.fromCharCode(65 + i)}</b> ${esc(o)}</span>`).join('');
      items += `<div class="q"><p class="qt"><span class="qnum">${qn}.</span> ${esc(q.question)}${tag}</p><p class="opts">${opts}</p></div>`;
    }
  }
  qSections += `<section><h2 class="cat">${esc(cat.name)} <span class="range">Questions 1–${qn}</span></h2><div class="cols">${items}</div></section>`;
  total += qn;
}

// ---------- Answer sheet (same per-category numbering) ----------
let answersHtml = '';
let n2 = 0;
for (const cat of CATEGORIES) {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/data/questions', cat.file), 'utf8'));
  const rows = [];
  let an = 0;
  for (const q of data) {
    an++;
    const letters = q.answer.map(i => String.fromCharCode(65 + i)).join(' ');
    rows.push(`<div class="arow"><span class="anum">${an}</span><span class="aans">${letters}</span></div>`);
  }
  answersHtml += `<h2 class="cat">${esc(cat.name)} <span class="range">Answers 1–${an}</span></h2><div class="alist">${rows.join('')}</div>`;
  n2 += an;
}

// ---------- Write documents ----------
const today = new Date().toISOString().slice(0, 10);
const outDir = path.join(ROOT, 'docs/print');
fs.mkdirSync(outDir, { recursive: true });

const PRINT_NOTE = `Print: A4 <b>landscape</b>, margins <b>default</b>, scale 100% · each sheet splits into 3 panels — cut along the dashed lines`;

const qHtml = page(
  `Life in the UK Test — Print Questions (${today})`,
  `<h1>Life in the UK Test — Question Pack</h1>
   <p class="meta">Edition ${today} · ${total} questions · Numbering restarts at 1 in each category · ${PRINT_NOTE}</p>
   <div class="rule"><b>How to use:</b> Read each category, write your chosen letter(s) next to every question (some need <i>two</i> letters — marked “Choose TWO”). Check your marks in the separate <b>Answer Sheet</b> — it uses the same per-category numbering.</div>
   ${qSections}`
);

const aHtml = page(
  `Life in the UK Test — Print Answer Sheet (${today})`,
  `<h1>Life in the UK Test — Answer Sheet</h1>
   <p class="meta">Edition ${today} · ${total} answers · Numbering restarts at 1 in each category · ${PRINT_NOTE}</p>
   <div class="rule"><b>Keep this sheet separate:</b> after answering a category in the Question Pack, mark your letters here and compare.</div>
   <div class="cols answerpart">${answersHtml}</div>`
);

const outQ = path.join(outDir, 'Life_in_UK_Question_Pack.html');
const outA = path.join(outDir, 'Life_in_UK_Answer_Sheet.html');
fs.writeFileSync(outQ, qHtml);
fs.writeFileSync(outA, aHtml);
console.log(`Wrote ${outQ} — ${total} questions`);
console.log(`Wrote ${outA} — ${total} answers`);

// Chrome's Skia/PDF output is valid for many viewers but Adobe Reader often reports
// "not supported or damaged" on its tagged PDFs. Ghostscript rewrites to PDF 1.7.
function repairPdf(pdfPath) {
  const tmp = `${pdfPath}.repair-tmp.pdf`;
  try {
    execFileSync('gs', [
      '-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.4',
      '-dUseObjectStreams=false',
      '-dPDFSETTINGS=/prepress',
      `-sOutputFile=${tmp}`,
      pdfPath,
    ], { stdio: 'pipe' });
    fs.renameSync(tmp, pdfPath);
    console.log(`Normalized ${pdfPath} for Adobe Reader`);
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore */
    }
    console.log(`(skipped PDF normalize — install ghostscript: gs)`);
  }
}

// ---------- Optional: PDF via headless Chrome ----------
function toPdf(htmlPath) {
  const pdfPath = htmlPath.replace(/\.html$/, '.pdf');
  try {
    execFileSync('google-chrome', [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--no-pdf-header-footer',
      `--print-to-pdf=${pdfPath}`, `file://${htmlPath}`,
    ], { stdio: 'pipe' });
    if (fs.statSync(pdfPath).size <= 1000) throw new Error('empty pdf');
    repairPdf(pdfPath);
    console.log(`Wrote ${pdfPath}`);
  } catch {
    console.log(`(skipped PDF for ${path.basename(htmlPath)} — open HTML in Chrome, Print to PDF)`);
  }
}
toPdf(outQ);
toPdf(outA);
