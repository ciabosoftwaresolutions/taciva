/**
 * Turns a single reply into a CSV or a PDF, entirely on the device.
 *
 * Replies are Markdown-ish text from the on-device model, so both formats
 * start from the same small block parser: headings, paragraphs, bullet and
 * numbered lists, and pipe tables.
 */
import type { jsPDF } from 'jspdf';

type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'item'; text: string; marker: string }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'code'; text: string };

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (!line.trim()) continue;

    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
      blocks.push({ kind: 'code', text: code.join('\n').replace(/\s+$/, '') });
      continue;
    }

    if (TABLE_ROW.test(line)) {
      const rows: string[][] = [];
      for (; i < lines.length && TABLE_ROW.test(lines[i]); i++) {
        if (!TABLE_RULE.test(lines[i])) rows.push(splitRow(lines[i]));
      }
      i--;
      blocks.push({ kind: 'table', rows });
      continue;
    }
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (heading) blocks.push({ kind: 'heading', text: heading[1] });
    else if (bullet) blocks.push({ kind: 'item', text: bullet[1], marker: '•' });
    else if (numbered) blocks.push({ kind: 'item', text: numbered[2], marker: `${numbered[1]}.` });
    else blocks.push({ kind: 'para', text: line.trim() });
  }
  return blocks;
}

function splitRow(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
}

/** Markdown emphasis/code markers removed — for CSV cells. */
function plain(s: string): string {
  return s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s.,;:!?)]|$)/g, '$1$2').replace(/`([^`]+)`/g, '$1');
}

// ── CSV ─────────────────────────────────────────────────────

/**
 * The most useful table in the reply:
 * - a Markdown table → its rows, as is;
 * - otherwise list items → one row each, split into two columns when they
 *   read "Label: description" (very common in model replies);
 * - otherwise one row per paragraph.
 */
export function toCsv(src: string, headers: { item: string; detail: string; text: string }): string {
  const blocks = parseBlocks(src);
  let rows: string[][];

  const tables = blocks.filter((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table');
  const items = blocks.filter((b): b is Extract<Block, { kind: 'item' }> => b.kind === 'item');
  if (tables.length) {
    rows = tables.flatMap((t, i) => (i === 0 ? t.rows : [[], ...t.rows]));
  } else if (items.length) {
    const split = items.map(it => /^\s*\*\*([^*]+?)\*\*\s*[:–—-]\s*(.+)$/.exec(it.text) ?? /^([^:]{1,60}):\s+(.+)$/.exec(plain(it.text)));
    rows = split.filter(Boolean).length >= Math.ceil(items.length / 2)
      ? [[headers.item, headers.detail], ...items.map((it, i) => (split[i] ? [plain(split[i]![1]), plain(split[i]![2])] : [plain(it.text), '']))]
      : [[headers.item], ...items.map(it => [plain(it.text)])];
  } else {
    rows = [[headers.text], ...blocks.map(b => [plain('text' in b ? b.text : '')])];
  }
  // BOM so Excel opens accents correctly.
  return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// ── PDF ─────────────────────────────────────────────────────

const PAGE = { margin: 56, body: 11, lead: 1.45 };
const INK = { text: [23, 20, 43], muted: [120, 116, 140], accent: [109, 93, 245], rule: [225, 222, 235] } as const;

/** A4 PDF of one reply with a small title block and page footers. */
export async function toPdf(src: string, meta: { title: string; subtitle: string; footer: string }): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const width = W - PAGE.margin * 2;
  let y = PAGE.margin;

  const ensure = (h: number) => {
    if (y + h <= H - PAGE.margin - 16) return;
    doc.addPage();
    y = PAGE.margin;
  };

  // Title block
  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...INK.text);
  for (const l of doc.splitTextToSize(safe(meta.title), width) as string[]) {
    doc.text(l, PAGE.margin, y + 14);
    y += 22;
  }
  doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...INK.muted);
  doc.text(safe(meta.subtitle), PAGE.margin, y + 6);
  y += 16;
  doc.setDrawColor(...INK.rule).setLineWidth(0.8).line(PAGE.margin, y, W - PAGE.margin, y);
  y += 18;

  for (const b of parseBlocks(src)) {
    switch (b.kind) {
      case 'heading':
        y += 4;
        y = rich(doc, b.text, PAGE.margin, y, width, 13, ensure, true);
        y += 4;
        break;
      case 'para':
        y = rich(doc, b.text, PAGE.margin, y, width, PAGE.body, ensure);
        y += 6;
        break;
      case 'item': {
        const indent = 18;
        ensure(PAGE.body * PAGE.lead);
        doc.setFillColor(...INK.accent).setTextColor(...INK.accent);
        if (b.marker === '•') doc.circle(PAGE.margin + 5, y + PAGE.body * 0.68, 2, 'F');
        else doc.setFont('helvetica', 'bold').setFontSize(PAGE.body).text(b.marker, PAGE.margin, y + PAGE.body);
        y = rich(doc, b.text, PAGE.margin + indent, y, width - indent, PAGE.body, ensure);
        y += 3;
        break;
      }
      case 'code':
        y += 4;
        y = codeBox(doc, b.text, PAGE.margin, y, width, ensure);
        y += 10;
        break;
      case 'table':
        y += 4;
        y = table(doc, b.rows, PAGE.margin, y, width, ensure);
        y += 10;
        break;
    }
  }

  // Footers
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...INK.muted);
    doc.text(safe(meta.footer), PAGE.margin, H - 28);
    if (pages > 1) doc.text(`${p} / ${pages}`, W - PAGE.margin, H - 28, { align: 'right' });
  }
  return doc.output('blob');
}

/** Wrapped text with **bold** runs. Returns the new y. */
function rich(
  doc: jsPDF, text: string, x: number, y: number, width: number, size: number,
  ensure: (h: number) => void, allBold = false,
): number {
  const lineH = size * PAGE.lead;
  // Words keep whether a space came before them, so "**Label**:" stays
  // "Label:" rather than "Label :".
  const words: { w: string; bold: boolean; gap: boolean }[] = [];
  let pendingGap = false;
  safe(text).split(/(\*\*[^*]+\*\*|__[^_]+__)/).forEach(part => {
    if (!part) return;
    const bold = allBold || /^(\*\*|__).*(\*\*|__)$/.test(part);
    const clean = plain(bold && !allBold ? part.slice(2, -2) : part);
    clean.split(/(\s+)/).forEach(seg => {
      if (!seg) return;
      if (/^\s+$/.test(seg)) { pendingGap = true; return; }
      words.push({ w: seg, bold, gap: pendingGap });
      pendingGap = false;
    });
  });

  doc.setFontSize(size).setTextColor(...INK.text);
  const space = () => doc.setFont('helvetica', 'normal').getTextWidth(' ');
  let line: typeof words = [];
  let used = 0;
  const flush = () => {
    if (!line.length) return;
    ensure(lineH);
    let cx = x;
    line.forEach((t, i) => {
      if (i > 0 && t.gap) cx += space();
      doc.setFont('helvetica', t.bold ? 'bold' : 'normal');
      doc.text(t.w, cx, y + size);
      cx += doc.getTextWidth(t.w);
    });
    y += lineH;
    line = [];
    used = 0;
  };
  for (const t of words) {
    doc.setFont('helvetica', t.bold ? 'bold' : 'normal');
    const w = doc.getTextWidth(t.w);
    const gap = used && t.gap ? space() : 0;
    if (used && used + gap + w > width) flush();
    line.push(t);
    used += (line.length > 1 && t.gap ? space() : 0) + w;
  }
  flush();
  return y;
}

function table(doc: jsPDF, rows: string[][], x: number, y: number, width: number, ensure: (h: number) => void): number {
  if (!rows.length) return y;
  const cols = Math.max(...rows.map(r => r.length));
  const colW = width / cols;
  const pad = 6;
  const size = 9.5;
  const lineH = size * 1.35;
  rows.forEach((row, ri) => {
    doc.setFont('helvetica', ri === 0 ? 'bold' : 'normal').setFontSize(size);
    const cells = Array.from({ length: cols }, (_, c) => doc.splitTextToSize(plain(safe(row[c] ?? '')), colW - pad * 2) as string[]);
    const h = Math.max(...cells.map(c => c.length)) * lineH + pad * 2;
    ensure(h);
    if (ri === 0) doc.setFillColor(243, 241, 252).rect(x, y, width, h, 'F');
    doc.setTextColor(...INK.text);
    cells.forEach((lines, c) => lines.forEach((l, li) => doc.text(l, x + c * colW + pad, y + pad + size + li * lineH)));
    doc.setDrawColor(...INK.rule).setLineWidth(0.6).line(x, y + h, x + width, y + h);
    y += h;
  });
  return y;
}

/** Monospace lines on a light panel; long lines wrap. */
function codeBox(doc: jsPDF, code: string, x: number, y: number, width: number, ensure: (h: number) => void): number {
  const size = 9;
  const lineH = size * 1.4;
  const pad = 8;
  doc.setFont('courier', 'normal').setFontSize(size);
  const lines = code.split('\n').flatMap(l => (doc.splitTextToSize(l.replace(/\t/g, '    ').replace(/[^\x20-\x7E\xA0-\xFF€]/g, '') || ' ', width - pad * 2) as string[]));
  // Drawn in page-sized slices so a long block can continue on the next page.
  let i = 0;
  while (i < lines.length) {
    ensure(lineH + pad * 2);
    const room = Math.max(1, Math.floor((doc.internal.pageSize.getHeight() - PAGE.margin - 16 - y - pad * 2) / lineH));
    const slice = lines.slice(i, i + room);
    const h = slice.length * lineH + pad * 2;
    doc.setFillColor(245, 244, 250).setDrawColor(...INK.rule).roundedRect(x, y, width, h, 4, 4, 'FD');
    doc.setFont('courier', 'normal').setFontSize(size).setTextColor(...INK.text);
    slice.forEach((l, li) => doc.text(l, x + pad, y + pad + size + li * lineH));
    y += h;
    i += slice.length;
  }
  return y;
}

/** jsPDF's built-in fonts only cover Latin-1 (fine for English/Spanish):
 *  map common typography to it and drop what it can't draw (emoji, etc.). */
function safe(s: string): string {
  return s
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/•/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF€]/g, '')
    .replace(/ {2,}/g, ' ')
    .replace(/ ([.,;:!?)])/g, '$1');
}
