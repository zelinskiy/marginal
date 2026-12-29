/**
 * The Markdown format of a source note. Pure functions: text in, text or edits
 * out. The user's own lines change only in `setNotes`, which is how they edit
 * them from the PDF.
 *
 *   ### title
 *   `p4 · yellow · highlight · 2026-12-29T15:07 · upd 2026-12-29T16:10 · [[72,510,301,522]]`
 *
 *   > quote
 *   > ^h-7k2q
 *
 *   my notes
 */
import type { Highlight, NewHighlight, PageRects, PdfInfo, Rect, Style } from './protocol';

export interface Block extends Highlight {
  /** Offsets into the note's text. */
  start: number;
  end: number;
  metaStart: number;
  metaEnd: number;
  metaLine: number;
  hasHeading: boolean;
  /** End of the anchor line, where the user's notes begin. */
  notesStart: number;
  created: string;
}

export interface Edit {
  start: number;
  end: number;
  text: string;
}

export const applyEdit = (text: string, e: Edit) => text.slice(0, e.start) + e.text + text.slice(e.end);

const META =
  /^`p(\d+)(?:-(\d+))? · ([\w#-]+) · (highlight|underline) · (\S+)(?: · upd (\S+))? · (\[\[[-\d.,[\]\s]*\]\])`\s*$/;
const ANCHOR = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;

interface Line {
  text: string;
  start: number;
  end: number;
  /** Heading level, or 0. */
  level: number;
}

function toLines(text: string, onOpenFence?: (fence: string) => void): Line[] {
  const lines: Line[] = [];
  let start = 0;
  let fence: string | undefined;
  let frontmatter = /^---\r?\n/.test(text);
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    let level = 0;
    if (frontmatter) {
      if (start > 0 && /^---\s*$/.test(line)) frontmatter = false;
    } else {
      const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (f && f[1].startsWith(fence) && !f[2].trim()) fence = undefined;
      } else if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
        fence = f[1];
      } else {
        level = /^(#{1,6})(?:\s|$)/.exec(line)?.[1].length ?? 0;
      }
    }
    lines.push({ text: line, start, end: start + line.length, level });
    start += raw.length + 1;
  }
  if (fence) onOpenFence?.(fence);
  return lines;
}

export function formatPosition(position: PageRects[]): string {
  const n = (x: number) => String(Math.round(x * 10) / 10);
  return position.map(p => `[${p.rects.map(r => `[${r.map(n).join(',')}]`).join(',')}]`).join(' ');
}

function parsePosition(firstPage: number, source: string): PageRects[] | undefined {
  try {
    const groups = JSON.parse(`[${source.replace(/\]\]\s+\[\[/g, ']],[[')}]`) as unknown[][];
    return groups.map((rects, i) => {
      if (!rects.every(r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite))) throw new Error('rect');
      return { page: firstPage + i, rects: rects as Rect[] };
    });
  } catch {
    return undefined;
  }
}

function formatMeta(b: Pick<Block, 'position' | 'color' | 'style' | 'created'>, updated?: string): string {
  const first = b.position[0].page;
  const last = b.position[b.position.length - 1].page;
  const pages = first === last ? `p${first}` : `p${first}-${last}`;
  const upd = updated && updated !== b.created ? ` · upd ${updated}` : '';
  return `\`${pages} · ${b.color} · ${b.style} · ${b.created}${upd} · ${formatPosition(b.position)}\``;
}

export function parseBlocks(text: string): Block[] {
  const lines = toLines(text);
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = META.exec(lines[i].text);
    const position = m && parsePosition(Number(m[1]), m[7]);
    if (!m || !position) continue;

    let head = i;
    while (head > 0 && !lines[head - 1].text.trim()) head--;
    const hasHeading = head > 0 && lines[head - 1].level > 0;
    const first = hasHeading ? head - 1 : i;
    const level = hasHeading ? lines[first].level : 3;

    let next = i + 1;
    while (next < lines.length) {
      const l = lines[next];
      if ((l.level > 0 && l.level <= level) || META.test(l.text)) break;
      next++;
    }

    // The anchor closes the quote; everything after it is the user's.
    let id = '';
    let notesFrom = i + 1;
    for (let j = i + 1; j < next; j++) {
      const l = lines[j].text;
      const quoted = /^\s*>/.test(l);
      if (l.trim() && !quoted && !/^\^[\w-]+\s*$/.test(l)) break;
      if (l.trim()) notesFrom = j + 1;
      const a = ANCHOR.exec(l);
      if (a) {
        id = a[1];
        break;
      }
    }
    if (!id) continue;

    blocks.push({
      id,
      title: hasHeading ? unescape(lines[first].text.replace(/^#+\s*/, '')) : '',
      color: m[3],
      style: m[4] as Style,
      created: m[5],
      position,
      notes: lines.slice(notesFrom, next).map(l => l.text).join('\n').trim(),
      hasHeading,
      notesStart: lines[notesFrom - 1].end,
      start: lines[first].start,
      end: next < lines.length ? lines[next].start : text.length,
      metaStart: lines[i].start,
      metaEnd: lines[i].end,
      metaLine: i,
    });
    i = next - 1;
  }
  return blocks;
}

/** Keeps quoted text from becoming Markdown, Foam links or Foam tags. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/[\\`*[\]<$|]/g, '\\$&')
    .replace(/(^|[^\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, m => m.replace('_', '\\_'))
    // Foam reads tags after unescaping, so `\#tag` would still be one: a word joiner hides it.
    .replace(/(^|\s)#(?=\S)/g, '$1#\u2060')
    .replace(/^([>#+=-])/, '\\$1')
    .replace(/^(\d+)([.)])(?=\s)/, '$1\\$2')
    // A trailing ^word would be read as a block anchor.
    .replace(/\^(?=[A-Za-z0-9-]+$)/, '\\^');
}

const unescape = (text: string) => text.replace(/\\([\\`*[\]<$|_>#+=.)^-])/g, '$1').replace(/\u2060/g, '');

export function shortTitle(quote: string, max = 60): string {
  if (quote.length <= max) return quote;
  const cut = quote.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > 20 ? space : max).replace(/[\s,;:.(–-]+$/, '')}…`;
}

const ID_CHARS = '23456789abcdefghjkmnpqrstuvwxyz';

/** Random rather than sequential, so a deleted quote's id never points at a new one. */
export function newId(text: string, random: () => number = Math.random): string {
  for (;;) {
    let id = 'h-';
    for (let i = 0; i < 4; i++) id += ID_CHARS[Math.floor(random() * ID_CHARS.length)];
    if (!text.includes(id)) return id;
  }
}

export function appendBlock(text: string, h: NewHighlight, id: string, now: string, quotesHeading: string): Edit {
  const block = [
    `### ${escapeMarkdown(shortTitle(h.quote))}`,
    formatMeta({ ...h, created: now }),
    '',
    `> ${escapeMarkdown(h.quote)}`,
    `> ^${id}`,
  ].join('\n');

  const lines = toLines(text);
  const section = lines.findIndex(l => l.level > 0 && l.text.replace(/^#+\s*|\s+$/g, '') === quotesHeading);
  let end = lines.length;
  let lead = '';
  if (section < 0) {
    lead = `## ${quotesHeading}\n\n`;
  } else {
    const next = lines.findIndex((l, i) => i > section && l.level > 0 && l.level <= lines[section].level);
    if (next >= 0) end = next;
  }
  let last = end - 1;
  while (last > 0 && !lines[last].text.trim()) last--;
  const at = lines[last].end;
  const tail = end < lines.length ? '' : text.slice(at).trim() === '' && at === text.length ? '\n' : '';
  return { start: at, end: at, text: `${at > 0 ? '\n\n' : ''}${lead}${block}${tail}` };
}

export function restyleBlock(b: Block, color: string, style: Style, now: string): Edit {
  return { start: b.metaStart, end: b.metaEnd, text: formatMeta({ ...b, color, style }, now) };
}

/** Keeps notes inside their block: a big heading or an unclosed code fence would swallow what follows. */
export function normalizeNotes(notes: string): string {
  // A leading newline keeps a first line of `---` from being read as frontmatter.
  let close = '';
  const lines = toLines(`\n${notes.replace(/\r\n?/g, '\n')}`, fence => (close = `\n${fence}`));
  const text = lines.map(l => (l.level > 0 && l.level < 4 ? l.text.replace(/^#+/, '####') : META.test(l.text) ? `\\${l.text}` : l.text));
  return (text.join('\n') + close).trim();
}

export function setNotes(text: string, b: Block, notes: string, now: string): Edit {
  const body = normalizeNotes(notes);
  const after = b.end < text.length ? '\n\n' : '\n';
  return {
    start: b.metaStart,
    end: b.end,
    text: formatMeta(b, now) + text.slice(b.metaEnd, b.notesStart) + (body ? `\n\n${body}` : '') + after,
  };
}

/** Removes the highlight from the PDF view; title, quote, anchor and notes stay. */
export function detachBlock(text: string, b: Block): Edit {
  if (!b.hasHeading) return { start: b.metaStart, end: b.metaEnd, text: '### Quote' };
  return { start: b.metaStart, end: b.metaEnd + (/^\r?\n/.exec(text.slice(b.metaEnd))?.[0].length ?? 0), text: '' };
}

export const deleteBlock = (b: Block): Edit => ({ start: b.start, end: b.end, text: '' });

// ---- source note -------------------------------------------------------

export interface Source {
  citekey: string;
  title: string;
  author: string;
  year?: string;
  arxiv?: string;
  file: string;
}

const STOP_WORDS = new Set(['a', 'an', 'the', 'on', 'of', 'in', 'for', 'to', 'and', 'from', 'with', 'by', 'towards', 'toward']);

const letters = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function toBibtexAuthors(author: string): string {
  let names = author.split(/\s*;\s*|\s+and\s+/).filter(Boolean);
  if (names.length === 1) {
    const byComma = author.split(/\s*,\s*/).filter(Boolean);
    // "Yujin Yang, Heejung Lee" is a list, "Yang, Yujin" is one person.
    if (byComma.length > 1 && byComma.every(n => n.includes(' '))) names = byComma;
  }
  return names.join(' and ');
}

/** File names look like "Yang 2026 - Title.pdf"; the PDF's own metadata fills in what a file name can't hold. */
export function guessSource(fileName: string, info: PdfInfo): Source {
  const base = fileName.replace(/\.pdf$/i, '');
  const m = /^(.+?)\s+(\d{4})\s*-\s*(.+)$/.exec(base);
  const surname = m?.[1] ?? '';
  const year = m?.[2];
  let title = m?.[3] ?? base;
  const same = (a: string, b: string) => letters(a).join('') === letters(b).join('');
  if (info.title && (same(info.title, title) || !m)) title = info.title.trim();
  let author = surname;
  const known = info.author && letters(info.author).join(' ').includes(letters(surname).join(' '));
  if (info.author && known) author = toBibtexAuthors(info.author.trim());
  const word = letters(title).find(w => !STOP_WORDS.has(w)) ?? '';
  const key = m ? letters(surname).join('') + year + word : letters(base).slice(0, 4).join('_');
  return { citekey: key, title, author, year, arxiv: info.arxiv, file: fileName };
}

export function newNote(s: Source, notesHeading: string, quotesHeading: string): string {
  const q = (v: string) => JSON.stringify(v);
  const fields = [
    `entrytype: misc`,
    `citekey: ${q(s.citekey)}`,
    `title: ${q(s.title)}`,
    `author: ${q(s.author)}`,
    ...(s.year ? [`year: ${s.year}`] : []),
    ...(s.arxiv ? [`eprint: ${q(s.arxiv)}`, `archiveprefix: arXiv`] : []),
    `file: ${q(s.file)}`,
  ];
  return `---\n${fields.join('\n')}\n---\n# ${escapeMarkdown(s.title)}\n\n## ${notesHeading}\n\n## ${quotesHeading}\n`;
}

/** The `file` field of a note's frontmatter, if it names a PDF. */
export function pdfOfNote(text: string): string | undefined {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(text)?.[1];
  const raw = fm && /^file:[ \t]*(.+?)[ \t]*\r?$/m.exec(fm)?.[1];
  if (!raw) return undefined;
  let value = raw;
  if (raw.startsWith('"')) {
    try {
      value = JSON.parse(raw);
    } catch {
      return undefined;
    }
  } else if (raw.startsWith("'")) {
    value = raw.slice(1, -1).replace(/''/g, "'");
  }
  return /\.pdf$/i.test(value) ? value : undefined;
}
