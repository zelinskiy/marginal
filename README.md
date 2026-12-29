# Marginal

A VS Code extension for reading PDFs. Select text, and the highlight and the quote are written to the source's Markdown note. The PDF itself is never changed. The notes are made for [Foam](https://foambubble.github.io/foam/) but work without it.

## Install

```
code --install-extension build/marginal-0.2.1.vsix
```

Or in VS Code: Extensions → `…` → Install from VSIX. If another extension opens your PDFs, right-click the file → Open With… → Marginal PDF.

## Use

1. Open a PDF and select some text. A colour picker appears: the top row highlights, the bottom row underlines.
2. On the first highlight Marginal asks for a citekey and creates `<citekey>.md` next to the PDF. The metadata comes from the file name and the PDF itself, so check it.
3. A note box opens under the new highlight. Type your thoughts, or click elsewhere to skip. Enter saves and closes, Ctrl+Enter adds a line. For longer writing, use Go to note.
4. Click a highlight to read or edit its note, change its colour, open it in the `.md` file, or delete it.
5. In the note, each quote has a "Show in PDF" link above it.
6. Ctrl+F searches the PDF, Ctrl+wheel zooms.

## Note format

```markdown
---
entrytype: misc
citekey: "yang2026verifiable"
title: "…"
author: "Yujin Yang and Heejung Lee"
year: 2026
eprint: "2607.01773v1"
archiveprefix: arXiv
file: "Yang 2026 - ….pdf"
---
# Title

## Notes

## Quotes

### Quote title
`p4 · yellow · highlight · 2026-12-29T15:07 · upd 2026-12-29T16:10 · [[72,510,301,522],[72,498,200,510]]`

> The quote
> ^h-7k2q

Your notes on the quote
```

- The `file` field links the note to its PDF (a path relative to the note). You can change the citekey and rename the note.
- The line in backticks holds the page, colour, type (`highlight` or `underline`), time created, time updated (if it was), and one rectangle per line of text, `[x1,y1,x2,y2]`, in PDF points from the bottom left corner of the page. A quote across two pages has `p4-5` and two groups of rectangles.
- `^h-7k2q` is a block anchor. Link to a quote with `[[yang2026verifiable#^h-7k2q]]`, embed its text with `![[yang2026verifiable#^h-7k2q]]`.
- Edit the quote's title and text as you like. Leave the backtick line and the anchor alone: Marginal finds the highlight by them.
- Your notes on a quote are everything between its anchor and the next `#`, `##` or `###` heading. Write them in the PDF or straight in the file. In the note box, big headings become `####` and an open code block gets closed, so they can't swallow the next quote.
- If you change the same note in the file while its box is open, Marginal keeps both versions.
- Delete removes the whole block. If the quote has notes, you can choose to remove only the highlight: the backtick line goes, the quote, its anchor and your notes stay.
- `upd` changes when you edit the highlight or its note in the PDF view, not when you edit the file by hand.

## Foam graph

To show sources as a separate group, add this to `.vscode/settings.json` in your knowledge base:

```json
"foam.graph.views": [
  {
    "name": "Default",
    "groups": [
      {
        "id": "sources",
        "label": "sources",
        "color": "#e0a030",
        "enabled": true,
        "match": { "property": "path", "value": "_sources/" }
      }
    ]
  }
]
```

With `"enabled": false` the sources are hidden in the graph, and links to them keep working.

## Settings

- `marginal.notesHeading` (default `Notes`): heading of the general notes section in a new note.
- `marginal.quotesHeading` (default `Quotes`): heading of the section that quotes are appended to.

## Limitations

- Scans without a text layer can't be highlighted.
- Words hyphenated at a line end are rejoined by a guess, so a quote sometimes needs fixing.
- `p60` is the page number in the PDF file. The number printed in a book is often different.
- A quote across a page break includes the running header or footer. Remove it by hand.
- Positions belong to one exact file. In another version of the PDF the highlights may be off.

## Development

```
npm install
npm test
npm run package   # type check, then build/marginal-<version>.vsix
```

Before a release, go through `MANUAL_TESTS.md`.

To try a build without installing it: `npm run build`, then `code --extensionDevelopmentPath=<path to this folder>`.

- `src/format.ts`: the note format, pure functions covered by tests
- `src/notes.ts`: finding a note and writing to it
- `src/editor.ts`: the PDF tab and its messages
- `webview/index.html`: all markup of the PDF tab, including the popups
- `webview/`: the viewer, built on [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0)
