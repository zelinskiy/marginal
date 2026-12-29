/** Shared between the extension host and the webview. */

export const COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;
export type Color = (typeof COLORS)[number];
export const STYLES = ['highlight', 'underline'] as const;
export type Style = (typeof STYLES)[number];

/** x1, y1, x2, y2 in PDF points, origin at the bottom left of the page. */
export type Rect = [number, number, number, number];
export interface PageRects {
  page: number;
  rects: Rect[];
}

export interface Highlight {
  id: string;
  title: string;
  color: string;
  style: Style;
  position: PageRects[];
  /** The user's own text under the quote. */
  notes: string;
}

export interface NewHighlight {
  quote: string;
  color: Color;
  style: Style;
  position: PageRects[];
}

/** What the viewer can read from the PDF to prefill a new source note. */
export interface PdfInfo {
  title?: string;
  author?: string;
  arxiv?: string;
}

export type ToHost =
  | { type: 'ready' }
  | { type: 'add'; highlight: NewHighlight; info: PdfInfo }
  | { type: 'restyle'; id: string; color: Color; style: Style }
  /** `base` is the text the edit started from, to notice changes made elsewhere meanwhile. */
  | { type: 'notes'; id: string; base: string; text: string }
  | { type: 'delete'; id: string }
  | { type: 'openNote'; id?: string };

export type ToWebview =
  | { type: 'highlights'; highlights: Highlight[] }
  | { type: 'reveal'; id: string }
  /** Opens the note card of a highlight that was just added. */
  | { type: 'edit'; id: string };
