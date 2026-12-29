// pdf_viewer.mjs takes pdf.js from this global, so this module must be imported before it.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
(globalThis as unknown as { pdfjsLib: unknown }).pdfjsLib = pdfjsLib;
export { pdfjsLib };
