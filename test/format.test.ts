import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendBlock, applyEdit, deleteBlock, detachBlock, escapeMarkdown, guessSource, newNote, parseBlocks, pdfOfNote, restyleBlock, setNotes, shortTitle } from '../src/format';
import { joinLines } from '../src/quote';
import { mergeBoxes } from '../src/boxes';
import type { NewHighlight } from '../src/protocol';

const FILE = 'Yang 2026 - Verifiable Knowledge Expansion through Retrieval-Grounded Formal Concept Analysis.pdf';
const T = '2026-12-29T15:07';
const h = (quote: string, page = 4): NewHighlight => ({
  quote, color: 'yellow', style: 'highlight', position: [{ page, rects: [[72, 510.04, 301.26, 522], [72, 498, 200, 510]] }],
});
const source = guessSource(FILE, {
  title: 'Verifiable Knowledge Expansion through Retrieval-Grounded Formal Concept Analysis',
  author: 'Yujin Yang; Heejung Lee', arxiv: '2607.01773v1',
});
const empty = newNote(source, 'Notes', 'Quotes');
const add = (text: string, quote: string, id: string) => applyEdit(text, appendBlock(text, h(quote), id, T, 'Quotes'));

test('source fields come from the file name and the PDF', () => {
  assert.equal(source.citekey, 'yang2026verifiable');
  assert.equal(source.author, 'Yujin Yang and Heejung Lee');
  assert.equal(pdfOfNote(empty), FILE);
  assert.equal(guessSource('Bian 2025 - LLM-Empowered KG.pdf', { title: 'Microsoft Word - x', author: 'admin' }).author, 'Bian');
  assert.equal(guessSource('Müller 2020 - The Œuvre.pdf', {}).citekey, 'muller2020œuvre');
});

test('a block survives writing and reading', () => {
  const text = add(add(empty, 'First quote', 'h-aaaa'), 'Second quote', 'h-bbbb');
  const blocks = parseBlocks(text);
  assert.deepEqual(blocks.map(b => b.id), ['h-aaaa', 'h-bbbb']);
  assert.deepEqual(blocks[0].position, [{ page: 4, rects: [[72, 510, 301.3, 522], [72, 498, 200, 510]] }]);
  assert.equal(blocks[0].title, 'First quote');
  assert.equal(blocks[0].notes, '');
  assert.ok(text.endsWith('> ^h-bbbb\n'));
});

test('a quote across pages keeps its pages', () => {
  const two: NewHighlight = { ...h('x'), position: [{ page: 4, rects: [[1, 2, 3, 4]] }, { page: 5, rects: [[5, 6, 7, 8], [9, 1, 10, 2]] }] };
  const text = applyEdit(empty, appendBlock(empty, two, 'h-cccc', T, 'Quotes'));
  assert.deepEqual(parseBlocks(text)[0].position, two.position);
});

test("the user's text is never touched", () => {
  let text = add(empty, 'First', 'h-aaaa');
  text = text.replace('## Notes\n', '## Notes\n\na general thought\n').replace('> ^h-aaaa\n', '> ^h-aaaa\n\nmy thought\n\n#### subheading\nmore\n') + '\n## Another section\n\ntail\n';
  const added = add(text, 'Second', 'h-bbbb');
  assert.ok(added.indexOf('h-bbbb') < added.indexOf('## Another section'));
  assert.ok(added.indexOf('h-bbbb') > added.indexOf('#### subheading'));
  const block = parseBlocks(added)[0];
  assert.equal(block.notes, 'my thought\n\n#### subheading\nmore');
  const styled = applyEdit(added, restyleBlock(block, 'blue', 'underline', '2026-12-30T10:00'));
  assert.equal(parseBlocks(styled)[0].color, 'blue');
  assert.equal(parseBlocks(styled)[0].created, T);
  assert.match(styled, /upd 2026-12-30T10:00/);
  const removed = applyEdit(added, deleteBlock(parseBlocks(added)[1]));
  assert.equal(removed.replace(/\n+/g, '\n'), text.replace(/\n+/g, '\n'));
});

test('CRLF files, renamed titles and missing sections work', () => {
  const crlf = add(empty, 'First', 'h-aaaa').replace(/\n/g, '\r\n');
  assert.equal(parseBlocks(crlf)[0].id, 'h-aaaa');
  assert.equal(parseBlocks(crlf)[0].title, 'First');
  assert.match(add('# Just a note\n', 'q', 'h-aaaa'), /## Quotes\n\n### q\n/);
  assert.equal(parseBlocks('```\n' + add(empty, 'q', 'h-aaaa').split('## Quotes')[1] + '```\n').length, 1);
});

test('quotes do not turn into Markdown', () => {
  assert.equal(escapeMarkdown('see [[1]] and object_attribute *x*'), 'see \\[\\[1\\]\\] and object_attribute \\*x\\*');
  assert.ok(!/(?<=^|\s)#\p{L}/u.test(escapeMarkdown('a #tag')));
  assert.equal(escapeMarkdown('1. First'), '1\\. First');
  assert.ok(shortTitle('word '.repeat(40).trim()).length <= 61);
});

test('line ends are joined, real hyphens kept', () => {
  assert.equal(joinLines(['Lan-', 'guage models'], ''), 'Language models');
  assert.equal(joinLines(['A retrieval-', 'grounded SLM'], 'retrieval-grounded runs'), 'A retrieval-grounded SLM');
  assert.equal(joinLines(['F1 of 0.29–', '0.52 and'], ''), 'F1 of 0.29–0.52 and');
});

test('boxes merge along a line, not across columns', () => {
  const box = (left: number, top: number, right: number) => ({ left, top, right, bottom: top + 10 });
  assert.equal(mergeBoxes([box(0, 0, 50), box(53, 0, 100), box(0, 12, 100)]).length, 2);
  assert.equal(mergeBoxes([box(0, 0, 100), box(120, 0, 200)]).length, 2);
  const getters = Object.create({ get left() { return 1; }, get top() { return 2; }, get right() { return 3; }, get bottom() { return 4; } });
  assert.deepEqual(mergeBoxes([getters]), [{ left: 1, top: 2, right: 3, bottom: 4 }]);
});

test('notes are written, changed and cleared without touching the rest', () => {
  const text = add(add(empty, 'First', 'h-aaaa'), 'Second', 'h-bbbb') + '\n## After\n\ntail\n';
  const set = (t: string, i: number, notes: string) => applyEdit(t, setNotes(t, parseBlocks(t)[i], notes, T));
  for (const i of [0, 1]) {
    const written = set(text, i, 'one\n\ntwo');
    assert.equal(parseBlocks(written)[i].notes, 'one\n\ntwo');
    assert.equal(set(written, i, ''), text);
    assert.equal(set(written, i, 'one\n\ntwo'), written);
  }
  assert.match(applyEdit(text, setNotes(text, parseBlocks(text)[0], 'x', '2026-12-30T10:00')), /upd 2026-12-30T10:00/);
  const crlf = text.replace(/\n/g, '\r\n');
  assert.equal(parseBlocks(set(crlf, 0, 'one\ntwo'))[0].notes, 'one\ntwo');
});

test('odd notes cannot break the blocks after them', () => {
  const text = add(add(empty, 'First', 'h-aaaa'), 'Second', 'h-bbbb');
  const meta = /^`p1.*|^`p4.*/m.exec(text)![0];
  for (const notes of ['# big', '```\ncode', '~~~~\n# x', '---\na: b\n---', '> ^h-cccc', meta, '^foo']) {
    const once = applyEdit(text, setNotes(text, parseBlocks(text)[0], notes, T));
    const blocks = parseBlocks(once);
    assert.deepEqual(blocks.map(b => b.id), ['h-aaaa', 'h-bbbb'], notes);
    assert.equal(applyEdit(once, setNotes(once, blocks[0], blocks[0].notes, T)), once, notes);
  }
});

test('a highlight can go while its quote and notes stay', () => {
  let text = add(add(empty, 'First', 'h-aaaa'), 'Second', 'h-bbbb');
  text = applyEdit(text, setNotes(text, parseBlocks(text)[1], 'keep me', T));
  const detached = applyEdit(text, detachBlock(text, parseBlocks(text)[1]));
  assert.deepEqual(parseBlocks(detached).map(b => [b.id, b.notes]), [['h-aaaa', '']]);
  assert.match(detached, /### Second\n\n> Second\n> \^h-bbbb\n\nkeep me\n$/);
});
