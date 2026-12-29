import { pdfjsLib } from './pdfjs';
import { EventBus, PDFFindController, PDFLinkService, PDFViewer, type PDFPageView } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs';
import 'pdfjs-dist/legacy/web/pdf_viewer.css';
import './style.css';
import { COLORS, STYLES, type Color, type Highlight, type PdfInfo, type Style, type ToHost, type ToWebview } from '../src/protocol';
import { pageBox, readSelection } from './selection';

declare function acquireVsCodeApi(): {
  postMessage(m: ToHost): void;
  getState(): { scale?: string; page?: number; top?: number } | undefined;
  setState(s: object): void;
};
const vscode = acquireVsCodeApi();
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const container = $<HTMLDivElement>('container');
const popup = $('popup');
const pageInput = $<HTMLInputElement>('page');
const findInput = $<HTMLInputElement>('find');
const { pdf, pdfjs } = document.body.dataset as { pdf: string; pdfjs: string };

const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus, externalLinkTarget: 2 });
const findController = new PDFFindController({ eventBus, linkService });
const viewer = new PDFViewer({ container, eventBus, linkService, findController, annotationEditorMode: -1 });
linkService.setViewer(viewer);

let highlights: Highlight[] = [];
let info: PdfInfo = {};
let flash: string | undefined;

// ---- drawing -----------------------------------------------------------

function drawPage(index: number): void {
  const view = viewer.getPageView(index) as PDFPageView | undefined;
  if (!view?.div.querySelector('canvas')) return;
  let layer = view.div.querySelector<HTMLElement>('.marginal-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'marginal-layer';
    view.div.querySelector('.canvasWrapper')!.after(layer);
  }
  layer.replaceChildren();
  const { width, height } = view.viewport;
  for (const h of highlights) {
    for (const p of h.position) {
      if (p.page !== index + 1) continue;
      for (const rect of p.rects) {
        const [ax, ay] = view.viewport.convertToViewportPoint(rect[0], rect[1]) as number[];
        const [bx, by] = view.viewport.convertToViewportPoint(rect[2], rect[3]) as number[];
        const mark = document.createElement('div');
        mark.className = `mark ${h.style}${h.id === flash ? ' flash' : ''}`;
        mark.dataset.id = h.id;
        mark.style.setProperty('--mark', cssColor(h.color));
        mark.style.left = `${(Math.min(ax, bx) / width) * 100}%`;
        mark.style.top = `${(Math.min(ay, by) / height) * 100}%`;
        mark.style.width = `${(Math.abs(bx - ax) / width) * 100}%`;
        mark.style.height = `${(Math.abs(by - ay) / height) * 100}%`;
        layer.append(mark);
      }
    }
  }
}

const drawAll = () => {
  for (let i = 0; i < viewer.pagesCount; i++) drawPage(i);
};

/** A colour typed by hand into the note may be any CSS colour. */
const cssColor = (c: string) =>
  (COLORS as readonly string[]).includes(c) ? `var(--${c})` : CSS.supports('color', c) ? c : 'var(--yellow)';

function highlightAt(x: number, y: number): Highlight | undefined {
  for (let i = 0; i < viewer.pagesCount; i++) {
    const view = viewer.getPageView(i) as PDFPageView | undefined;
    const r = view?.div.getBoundingClientRect();
    if (!view || !r || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    const box = pageBox(view);
    const [px, py] = view.viewport.convertToPdfPoint(x - box.left, y - box.top) as number[];
    // The newest one is drawn on top.
    return highlights.findLast(h =>
      h.position.some(p => p.page === i + 1 && p.rects.some(([x1, y1, x2, y2]) => px >= x1 && px <= x2 && py >= y1 && py <= y2))
    );
  }
  return undefined;
}

function reveal(id: string): void {
  const h = highlights.find(x => x.id === id);
  if (!h) return;
  const { page, rects } = h.position[0];
  const view = viewer.getPageView(page - 1) as PDFPageView;
  const [, ay] = view.viewport.convertToViewportPoint(rects[0][0], rects[0][1]) as number[];
  const [, by] = view.viewport.convertToViewportPoint(rects[0][2], rects[0][3]) as number[];
  container.scrollTop = view.div.offsetTop + view.div.clientTop + Math.min(ay, by) - container.clientHeight / 3;
  flash = id;
  drawAll();
  setTimeout(() => {
    if (flash === id) flash = undefined;
    drawAll();
  }, 1600);
}

// ---- popup -------------------------------------------------------------

const button = (label: string, title: string, onClick: () => void, className = '') => {
  const b = document.createElement('button');
  b.textContent = label;
  b.title = title;
  b.className = className;
  b.addEventListener('click', onClick);
  return b;
};

function hidePopup(): void {
  popup.hidden = true;
}

function showPopup(anchor: { left: number; right: number; bottom: number; top: number }, pick: (c: Color, s: Style) => void, extra: HTMLElement[] = [], title = ''): void {
  popup.replaceChildren();
  if (title) {
    const t = document.createElement('div');
    t.className = 'title';
    t.textContent = title;
    popup.append(t);
  }
  for (const style of STYLES) {
    const row = document.createElement('div');
    row.className = 'row';
    for (const color of COLORS) {
      const name = `${style === 'highlight' ? 'Highlight' : 'Underline'}, ${color}`;
      const b = button('Aa', name, () => {
        hidePopup();
        pick(color, style);
      }, `swatch ${style}`);
      b.style.setProperty('--mark', `var(--${color})`);
      b.dataset.pick = `${style}-${color}`;
      row.append(b);
    }
    popup.append(row);
  }
  if (extra.length) {
    const row = document.createElement('div');
    row.className = 'row';
    row.append(...extra);
    popup.append(row);
  }
  popup.hidden = false;
  const { width, height } = popup.getBoundingClientRect();
  const maxTop = innerHeight - height - 4;
  const below = anchor.bottom + 6 <= maxTop;
  popup.style.left = `${Math.max(4, Math.min(anchor.left, innerWidth - width - 4))}px`;
  popup.style.top = `${Math.max(4, Math.min(below ? anchor.bottom + 6 : anchor.top - height - 6, maxTop))}px`;
}

document.addEventListener('pointerdown', e => {
  if (!popup.contains(e.target as Node)) hidePopup();
});
// Keeps the text selected while a colour is being picked.
popup.addEventListener('mousedown', e => e.preventDefault());
container.addEventListener('scroll', hidePopup);

document.addEventListener('mouseup', e => {
  if (e.button !== 0 || !container.contains(e.target as Node)) return;
  // The browser clears an old selection only after mouseup.
  setTimeout(() => {
    const selected = readSelection(viewer, viewer.pagesCount);
    if (selected) {
      const { quote, position, anchor } = selected;
      showPopup(anchor, (color, style) => {
        getSelection()?.removeAllRanges();
        vscode.postMessage({ type: 'add', highlight: { quote, position, color, style }, info });
      });
      return;
    }
    if ((e.target as HTMLElement).closest?.('a')) return;
    const h = highlightAt(e.clientX, e.clientY);
    if (!h) return;
    showPopup(
      { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY },
      (color, style) => vscode.postMessage({ type: 'restyle', id: h.id, color, style }),
      [
        button('Go to note', 'Open this quote in the note', () => {
          hidePopup();
          vscode.postMessage({ type: 'openNote', id: h.id });
        }, 'text open'),
        button('Delete', 'Delete the quote from the note', () => {
          hidePopup();
          vscode.postMessage({ type: 'delete', id: h.id });
        }, 'text delete'),
      ],
      h.title
    );
  });
});

// ---- toolbar -----------------------------------------------------------

$('prev').addEventListener('click', () => viewer.previousPage());
$('next').addEventListener('click', () => viewer.nextPage());
$('in').addEventListener('click', () => viewer.increaseScale());
$('out').addEventListener('click', () => viewer.decreaseScale());
$('fit').addEventListener('click', () => (viewer.currentScaleValue = 'page-width'));
$('note').addEventListener('click', () => vscode.postMessage({ type: 'openNote' }));
pageInput.addEventListener('change', () => {
  const n = Number(pageInput.value);
  if (Number.isInteger(n) && n >= 1 && n <= viewer.pagesCount) viewer.currentPageNumber = n;
  pageInput.value = String(viewer.currentPageNumber);
});

const find = (type: '' | 'again', findPrevious = false) =>
  eventBus.dispatch('find', {
    source: window, type, query: findInput.value, caseSensitive: false, entireWord: false,
    highlightAll: true, findPrevious, matchDiacritics: false,
  });
findInput.addEventListener('input', () => find(''));
findInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') find('again', e.shiftKey);
  if (e.key === 'Escape') {
    findInput.value = '';
    find('');
    container.focus();
  }
});
const showMatches = ({ matchesCount: m }: { matchesCount: { current: number; total: number } }) => {
  $('found').textContent = findInput.value ? `${m.current}/${m.total}` : '';
};
eventBus.on('updatefindmatchescount', showMatches);
eventBus.on('updatefindcontrolstate', showMatches);

addEventListener('keydown', e => {
  if (e.key === 'Escape') hidePopup();
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.code === 'KeyF') {
    e.preventDefault();
    findInput.select();
  }
});
container.addEventListener('wheel', e => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  viewer.updateScale({ drawingDelay: 200, scaleFactor: Math.exp(-e.deltaY / 400), origin: [e.clientX, e.clientY] });
}, { passive: false });

// ---- state and messages --------------------------------------------------

eventBus.on('pagerendered', ({ pageNumber }: { pageNumber: number }) => drawPage(pageNumber - 1));
eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => (pageInput.value = String(pageNumber)));
eventBus.on('scalechanging', ({ scale }: { scale: number }) => ($('zoom').textContent = `${Math.round(scale * 100)}%`));
eventBus.on('updateviewarea', ({ location }: { location: { pageNumber: number; top: number } }) =>
  vscode.setState({ scale: viewer.currentScaleValue, page: location.pageNumber, top: location.top })
);
new ResizeObserver(() => {
  if (viewer.pagesCount && viewer.currentScaleValue === 'page-width') viewer.currentScaleValue = 'page-width';
}).observe(container);

addEventListener('message', (e: MessageEvent<ToWebview>) => {
  if (e.data.type === 'highlights') {
    highlights = e.data.highlights;
    drawAll();
  } else if (e.data.type === 'reveal') {
    reveal(e.data.id);
  }
});

async function readInfo(doc: import('pdfjs-dist').PDFDocumentProxy): Promise<PdfInfo> {
  const text = async () => {
    const content = await (await doc.getPage(1)).getTextContent();
    return content.items.map(i => ('str' in i ? i.str : '')).join(' ');
  };
  const [meta, first] = await Promise.all([doc.getMetadata().catch(() => undefined), text().catch(() => '')]);
  const m = meta?.info as { Title?: string; Author?: string } | undefined;
  return { title: m?.Title, author: m?.Author, arxiv: /arXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)/i.exec(first)?.[1] };
}

async function start(): Promise<void> {
  // A worker can't be loaded across origins, and webview resources are one.
  const worker = await (await fetch(`${pdfjs}pdf.worker.min.mjs`)).blob();
  pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([worker], { type: 'text/javascript' }));
  const response = await fetch(pdf);
  if (!response.ok) throw new Error(`can't read the file (${response.status})`);
  const doc = await pdfjsLib.getDocument({
    data: new Uint8Array(await response.arrayBuffer()),
    cMapUrl: `${pdfjs}cmaps/`,
    standardFontDataUrl: `${pdfjs}standard_fonts/`,
    wasmUrl: `${pdfjs}wasm/`,
    iccUrl: `${pdfjs}iccs/`,
    useWorkerFetch: false,
  }).promise;
  eventBus.on('pagesinit', () => {
    const state = vscode.getState();
    viewer.currentScaleValue = state?.scale ?? 'page-width';
    if (state?.page) {
      viewer.scrollPageIntoView({ pageNumber: state.page, destArray: [null, { name: 'XYZ' }, null, state.top ?? null, null] });
    }
    $('message').hidden = true;
    vscode.postMessage({ type: 'ready' });
  }, { once: true });
  $('pages').textContent = ` / ${doc.numPages}`;
  pageInput.value = '1';
  info = await readInfo(doc);
  viewer.setDocument(doc);
  linkService.setDocument(doc, null);
}

start().catch(e => {
  $('message').hidden = false;
  $('message').textContent = `Could not open the PDF: ${e instanceof Error ? e.message : e}`;
});
