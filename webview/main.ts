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

// ---- popup: a palette for new text, a note card for a highlight ----------

interface Anchor {
  left: number;
  top: number;
  bottom: number;
}

/** The highlight whose card is open, and the note text as last sent to the host. */
let card: { id: string; saved: string; editor?: HTMLTextAreaElement } | undefined;
let saveTimer = 0;
const PREVIEW = 400;

const button = (label: string, title: string, onClick: () => void, className = '') => {
  const b = document.createElement('button');
  b.textContent = label;
  b.title = title;
  b.className = className;
  b.addEventListener('click', onClick);
  return b;
};

const element = (className: string, ...children: Node[]) => {
  const e = document.createElement('div');
  e.className = className;
  e.append(...children);
  return e;
};

function saveCard(): void {
  clearTimeout(saveTimer);
  const text = card?.editor?.value;
  if (!card || text === undefined || text === card.saved) return;
  vscode.postMessage({ type: 'notes', id: card.id, base: card.saved, text });
  card.saved = text;
}

function hidePopup(): void {
  saveCard();
  card = undefined;
  popup.hidden = true;
}

/** The popup lives in the scrolled area, so it moves with the page. */
function place(anchor: Anchor): void {
  popup.hidden = false;
  const box = container.getBoundingClientRect();
  const { width, height } = popup.getBoundingClientRect();
  const maxTop = box.bottom - height - 4;
  const top = anchor.bottom + 6 <= maxTop ? anchor.bottom + 6 : anchor.top - height - 6;
  const left = Math.max(box.left + 4, Math.min(anchor.left, box.left + container.clientWidth - width - 4));
  popup.style.left = `${left - box.left + container.scrollLeft}px`;
  popup.style.top = `${Math.max(box.top + 4, Math.min(top, maxTop)) - box.top + container.scrollTop}px`;
}

function palette(pick: (c: Color, s: Style) => void): HTMLElement {
  return element('palette', ...STYLES.map(style =>
    element('row', ...COLORS.map(color => {
      const b = button('Aa', `${style === 'highlight' ? 'Highlight' : 'Underline'}, ${color}`, () => pick(color, style), `swatch ${style}`);
      b.style.setProperty('--mark', `var(--${color})`);
      b.dataset.pick = `${style}-${color}`;
      return b;
    }))
  ));
}

function openCard(h: Highlight, anchor: Anchor, edit: boolean): void {
  hidePopup();
  const current: NonNullable<typeof card> = { id: h.id, saved: h.notes };
  card = current;
  const body = element('body');

  const startEditing = () => {
    const editor = document.createElement('textarea');
    editor.placeholder = 'Your note… (Enter saves, Ctrl+Enter adds a line)';
    editor.value = current.saved;
    editor.addEventListener('input', () => {
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(saveCard, 800);
    });
    editor.addEventListener('keydown', e => {
      // While an input method is composing, Enter picks a word.
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) document.execCommand('insertText', false, '\n');
      else hidePopup();
    });
    current.editor = editor;
    body.replaceChildren(editor);
    done.textContent = 'Done';
    done.title = 'Save and close (Enter)';
    editor.focus();
  };
  const done = button('Edit', 'Edit the note', () => (current.editor ? hidePopup() : startEditing()), 'text done');

  const colors = palette((color, style) => {
    colors.hidden = true;
    vscode.postMessage({ type: 'restyle', id: h.id, color, style });
  });
  colors.hidden = true;
  const colorButton = button('Colour', 'Change colour or type', () => {
    colors.hidden = !colors.hidden;
  }, 'text colour');

  popup.replaceChildren(body, colors, element('row',
    colorButton,
    button('Go to note', 'Open this quote in the .md file', () => {
      hidePopup();
      vscode.postMessage({ type: 'openNote', id: h.id });
    }, 'text open'),
    button('Delete', 'Delete this highlight', () => {
      hidePopup();
      vscode.postMessage({ type: 'delete', id: h.id });
    }, 'text delete'),
    element('grow'),
    done
  ));
  popup.className = 'card';
  if (edit || !h.notes) {
    popup.hidden = false;
    startEditing();
  } else {
    const text = element('preview');
    text.textContent = h.notes.length > PREVIEW ? `${h.notes.slice(0, PREVIEW).trimEnd()}…` : h.notes;
    text.title = 'Click to edit';
    text.addEventListener('click', startEditing);
    body.append(text);
  }
  place(anchor);
}

/** Where a highlight ends on the screen. */
function anchorOf(h: Highlight): Anchor {
  const { page, rects } = h.position[h.position.length - 1];
  const view = viewer.getPageView(page - 1) as PDFPageView;
  const box = pageBox(view);
  const [x1, y1, x2, y2] = rects[rects.length - 1];
  const [ax, ay] = view.viewport.convertToViewportPoint(x1, y1) as number[];
  const [bx, by] = view.viewport.convertToViewportPoint(x2, y2) as number[];
  return { left: box.left + Math.min(ax, bx), top: box.top + Math.min(ay, by), bottom: box.top + Math.max(ay, by) };
}

document.addEventListener('pointerdown', e => {
  if (!popup.hidden && !popup.contains(e.target as Node)) hidePopup();
});
// Keeps the text selected while a colour is being picked.
popup.addEventListener('mousedown', e => {
  if (!popup.classList.contains('card')) e.preventDefault();
});

document.addEventListener('mouseup', e => {
  const target = e.target as HTMLElement;
  if (e.button !== 0 || !container.contains(target) || popup.contains(target)) return;
  // The browser clears an old selection only after mouseup.
  setTimeout(() => {
    const selected = readSelection(viewer, viewer.pagesCount);
    if (selected) {
      const { quote, position, anchor } = selected;
      popup.className = '';
      popup.replaceChildren(palette((color, style) => {
        hidePopup();
        getSelection()?.removeAllRanges();
        vscode.postMessage({ type: 'add', highlight: { quote, position, color, style }, info });
      }));
      place(anchor);
      return;
    }
    if (target.closest?.('a')) return;
    const h = highlightAt(e.clientX, e.clientY);
    if (h) openCard(h, { left: e.clientX, top: e.clientY, bottom: e.clientY }, false);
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
eventBus.on('scalechanging', ({ scale }: { scale: number }) => {
  hidePopup();
  $('zoom').textContent = `${Math.round(scale * 100)}%`;
});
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
  } else if (e.data.type === 'edit') {
    const { id } = e.data;
    const h = highlights.find(x => x.id === id);
    if (h) openCard(h, anchorOf(h), true);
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
