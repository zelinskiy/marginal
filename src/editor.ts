import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import * as notes from './notes';
import type { ToHost, ToWebview } from './protocol';

export const VIEW_TYPE = 'marginal.pdf';

interface Viewer {
  pdf: vscode.Uri;
  note?: vscode.Uri;
  panel: vscode.WebviewPanel;
  ready: boolean;
  reveal?: string;
}

export class PdfEditorProvider implements vscode.CustomReadonlyEditorProvider {
  private readonly viewers = new Set<Viewer>();
  /** Changes to notes run one after another, so two quick highlights can't race. */
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly context: vscode.ExtensionContext) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.md');
    const timers = new Map<string, NodeJS.Timeout>();
    const changed = (uri: vscode.Uri, search: boolean) => {
      const key = uri.toString();
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => {
        timers.delete(key);
        void this.noteChanged(uri, search);
      }, 150));
    };
    context.subscriptions.push(
      watcher,
      watcher.onDidChange(u => changed(u, false)),
      watcher.onDidCreate(u => changed(u, true)),
      watcher.onDidDelete(u => changed(u, true)),
      vscode.workspace.onDidChangeTextDocument(e => {
        if (e.document.languageId === 'markdown' && e.contentChanges.length) changed(e.document.uri, false);
      })
    );
  }

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): void {
    const viewer: Viewer = { pdf: document.uri, panel, ready: false };
    this.viewers.add(viewer);
    panel.onDidDispose(() => this.viewers.delete(viewer));
    const dist = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [dist, vscode.Uri.joinPath(document.uri, '..')],
    };
    panel.webview.onDidReceiveMessage((m: ToHost) => {
      this.queue = this.queue
        .then(() => this.receive(viewer, m))
        .catch(e => void vscode.window.showErrorMessage(`Marginal: ${e instanceof Error ? e.message : e}`));
    });
    panel.webview.html = this.html(panel.webview, document.uri, dist);
  }

  /** Opens the PDF, or brings it forward, and scrolls to a highlight. */
  async reveal(pdf: vscode.Uri, id: string): Promise<void> {
    let viewer = [...this.viewers].find(v => notes.samePath(v.pdf, pdf));
    if (viewer) {
      viewer.panel.reveal();
    } else {
      await vscode.commands.executeCommand('vscode.openWith', pdf, VIEW_TYPE, vscode.ViewColumn.Beside);
      viewer = [...this.viewers].find(v => notes.samePath(v.pdf, pdf));
    }
    if (!viewer) return;
    if (viewer.ready) this.post(viewer, { type: 'reveal', id });
    else viewer.reveal = id;
  }

  async openActiveNote(): Promise<void> {
    const viewer = [...this.viewers].find(v => v.panel.active);
    if (viewer) await this.openNote(viewer);
  }

  private async openNote(viewer: Viewer, id?: string): Promise<void> {
    viewer.note = await notes.findNote(viewer.pdf);
    if (viewer.note) await notes.showInNote(viewer.note, id);
    else void vscode.window.showInformationMessage('There is no note yet. Your first highlight creates it.');
  }

  private async receive(viewer: Viewer, m: ToHost): Promise<void> {
    switch (m.type) {
      case 'ready':
        viewer.note = await notes.findNote(viewer.pdf);
        await this.refresh(viewer);
        viewer.ready = true;
        if (viewer.reveal) this.post(viewer, { type: 'reveal', id: viewer.reveal });
        viewer.reveal = undefined;
        return;
      case 'openNote':
        return this.openNote(viewer, m.id);
      case 'add':
        if (!viewer.note || !(await notes.exists(viewer.note))) {
          viewer.note = (await notes.findNote(viewer.pdf)) ?? (await notes.createNote(viewer.pdf, m.info));
        }
        if (viewer.note) {
          const id = await notes.addHighlight(viewer.note, m.highlight);
          await this.refresh(viewer);
          // The citekey prompt takes the focus away from the PDF.
          viewer.panel.reveal();
          this.post(viewer, { type: 'edit', id });
        }
        return;
      case 'notes':
        if (viewer.note) await notes.saveNotes(viewer.note, m.id, m.base, m.text);
        break;
      case 'restyle':
        if (viewer.note) await notes.restyle(viewer.note, m.id, m.color, m.style);
        break;
      case 'delete':
        if (viewer.note) await notes.remove(viewer.note, m.id);
        break;
    }
    await this.refresh(viewer);
  }

  private async noteChanged(uri: vscode.Uri, search: boolean): Promise<void> {
    for (const viewer of this.viewers) {
      if (search) viewer.note = await notes.findNote(viewer.pdf);
      else if (!viewer.note || !notes.samePath(viewer.note, uri)) continue;
      await this.refresh(viewer);
    }
  }

  private async refresh(viewer: Viewer): Promise<void> {
    const highlights = viewer.note ? await notes.readHighlights(viewer.note).catch(() => []) : [];
    this.post(viewer, { type: 'highlights', highlights });
  }

  private post(viewer: Viewer, m: ToWebview): void {
    if (this.viewers.has(viewer)) void viewer.panel.webview.postMessage(m);
  }

  private html(webview: vscode.Webview, pdf: vscode.Uri, dist: vscode.Uri): string {
    const nonce = randomBytes(16).toString('hex');
    const uri = (...p: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(dist, ...p)).toString();
    const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const csp = [
      `default-src 'none'`,
      `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'`,
      `worker-src blob:`,
      `connect-src ${webview.cspSource} blob: data:`,
      `img-src ${webview.cspSource} blob: data:`,
      `font-src ${webview.cspSource} blob: data:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<link rel="stylesheet" href="${uri('viewer.css')}">
</head>
<body data-pdf="${attr(webview.asWebviewUri(pdf).toString())}" data-pdfjs="${uri('pdfjs')}/">
<div id="toolbar">
  <button id="prev" title="Previous page">‹</button>
  <input id="page" inputmode="numeric" aria-label="Page"><span id="pages"></span>
  <button id="next" title="Next page">›</button>
  <span class="gap"></span>
  <button id="out" title="Zoom out">−</button><span id="zoom"></span><button id="in" title="Zoom in">+</button>
  <button id="fit" title="Fit width">↔</button>
  <span class="gap"></span>
  <input id="find" type="search" placeholder="Find" aria-label="Find"><span id="found"></span>
  <span class="grow"></span>
  <button id="note" title="Open source note">Note</button>
</div>
<div id="container"><div id="viewer" class="pdfViewer"></div><div id="popup" hidden></div></div>
<div id="message">Loading PDF…</div>
<script type="module" nonce="${nonce}" src="${uri('viewer.js')}"></script>
</body>
</html>`;
  }
}
