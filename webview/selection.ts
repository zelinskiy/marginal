import type { PDFPageView, PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs';
import { mergeBoxes, type Box } from '../src/boxes';
import { joinLines } from '../src/quote';
import type { PageRects, Rect } from '../src/protocol';

export interface Selected {
  quote: string;
  position: PageRects[];
  /** Where to put the popup, in client coordinates. */
  anchor: Box;
}

export function readSelection(viewer: PDFViewer, pageCount: number): Selected | undefined {
  const selection = getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return undefined;
  const range = selection.getRangeAt(0);
  const position: PageRects[] = [];
  const lines: string[] = [];
  let pageText = '';
  let anchor: Box | undefined;

  for (let i = 0; i < pageCount; i++) {
    const view = viewer.getPageView(i) as PDFPageView | undefined;
    const layer = view?.div.querySelector('.textLayer');
    if (!view || !layer || !range.intersectsNode(layer)) continue;
    pageText += `\n${linesOf(layer)}`;
    const boxes: Box[] = [];
    let line = '';
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      if (node instanceof HTMLElement) {
        if (node.tagName === 'BR') {
          lines.push(line);
          line = '';
        }
        continue;
      }
      const part = document.createRange();
      part.selectNodeContents(node);
      if (node === range.startContainer) part.setStart(node, range.startOffset);
      if (node === range.endContainer) part.setEnd(node, range.endOffset);
      const text = part.toString();
      if (!text) continue;
      line += text;
      if (text.trim()) boxes.push(...part.getClientRects());
    }
    lines.push(line);

    const merged = mergeBoxes(boxes);
    if (!merged.length) continue;
    const page = pageBox(view);
    const rects = merged.map((b): Rect => {
      const [x1, y1] = view.viewport.convertToPdfPoint(b.left - page.left, b.top - page.top) as number[];
      const [x2, y2] = view.viewport.convertToPdfPoint(b.right - page.left, b.bottom - page.top) as number[];
      return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
    });
    position.push({ page: i + 1, rects });
    anchor = merged[merged.length - 1];
  }
  const quote = joinLines(lines, pageText);
  // Pages in a position are consecutive; a hole means a page without text in between.
  const contiguous = position.every((p, i) => p.page === position[0].page + i);
  return quote && anchor && contiguous ? { quote, position, anchor } : undefined;
}

function linesOf(layer: Element): string {
  let text = '';
  for (const e of layer.querySelectorAll('span, br')) {
    if (e.tagName === 'BR') text += '\n';
    else if (!e.childElementCount) text += e.textContent;
  }
  return text;
}

/** The page's drawing area, inside its border. */
export function pageBox(view: PDFPageView): { left: number; top: number } {
  const r = view.div.getBoundingClientRect();
  return { left: r.left + view.div.clientLeft, top: r.top + view.div.clientTop };
}
