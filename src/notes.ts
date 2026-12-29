import * as vscode from 'vscode';
import { appendBlock, deleteBlock, detachBlock, guessSource, newId, newNote, normalizeNotes, parseBlocks, pdfOfNote, restyleBlock, setNotes, type Block, type Edit } from './format';
import type { Color, NewHighlight, PdfInfo, Style } from './protocol';

const baseName = (uri: vscode.Uri) => uri.path.split('/').pop()!;
const dirOf = (uri: vscode.Uri) => vscode.Uri.joinPath(uri, '..');
export const samePath = (a: vscode.Uri, b: vscode.Uri) =>
  process.platform === 'win32' ? a.fsPath.toLowerCase() === b.fsPath.toLowerCase() : a.fsPath === b.fsPath;

const config = () => vscode.workspace.getConfiguration('marginal');
const notesHeading = () => config().get('notesHeading', 'Notes');
const quotesHeading = () => config().get('quotesHeading', 'Quotes');

function now(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

async function readText(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find(d => samePath(d.uri, uri));
  return open ? open.getText() : new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
}

export async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/** Resolves the `file` field of a note, which is relative to the note. */
export async function pdfUriOf(note: vscode.Uri, text: string): Promise<vscode.Uri | undefined> {
  const file = pdfOfNote(text);
  if (!file) return undefined;
  const direct = vscode.Uri.joinPath(dirOf(note), file);
  if (await exists(direct)) return direct;
  const name = file.split(/[\\/]/).pop()!;
  const found = (await vscode.workspace.findFiles('**/*.pdf', '**/node_modules/**')).filter(u => baseName(u) === name);
  return found.length === 1 ? found[0] : undefined;
}

/** The source note of a PDF: the one whose `file` field points at it. */
export async function findNote(pdf: vscode.Uri): Promise<vscode.Uri | undefined> {
  const siblings = (await vscode.workspace.fs.readDirectory(dirOf(pdf)))
    .filter(([name, type]) => type & vscode.FileType.File && /\.md$/i.test(name))
    .map(([name]) => vscode.Uri.joinPath(dirOf(pdf), name));
  const others = (await vscode.workspace.findFiles('**/*.md', '**/node_modules/**')).filter(
    u => !siblings.some(s => samePath(s, u))
  );
  const byName: vscode.Uri[] = [];
  for (const group of [siblings, others]) {
    const files = await Promise.all(group.map(async u => pdfOfNote(await readText(u).catch(() => ''))));
    for (const [i, file] of files.entries()) {
      if (!file) continue;
      if (samePath(vscode.Uri.joinPath(dirOf(group[i]), file), pdf)) return group[i];
      if (file.split(/[\\/]/).pop() === baseName(pdf)) byName.push(group[i]);
    }
  }
  // The note or the PDF was moved: accept the only note that names this file.
  return byName.length === 1 ? byName[0] : undefined;
}

async function edit(uri: vscode.Uri, make: (text: string) => Edit | undefined): Promise<void> {
  const doc = await vscode.workspace.openTextDocument(uri);
  const e = make(doc.getText());
  if (!e) return;
  const wasDirty = doc.isDirty;
  const change = new vscode.WorkspaceEdit();
  change.replace(uri, new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.text);
  if (!(await vscode.workspace.applyEdit(change))) throw new Error(`could not edit ${baseName(uri)}`);
  // Unsaved edits of the user stay theirs to save.
  if (!wasDirty && !(await doc.save())) throw new Error(`could not save ${baseName(uri)}`);
}

/** Asks for a citekey, which is also the file name, and creates the note. Undefined if cancelled. */
export async function createNote(pdf: vscode.Uri, info: PdfInfo): Promise<vscode.Uri | undefined> {
  const source = guessSource(baseName(pdf), info);
  const at = (key: string) => vscode.Uri.joinPath(dirOf(pdf), `${key}.md`);
  const citekey = await vscode.window.showInputBox({
    title: 'New source note',
    prompt: 'Citekey. The note file gets the same name.',
    value: source.citekey,
    ignoreFocusOut: true,
    validateInput: async v => {
      const key = v.trim();
      if (!key) return 'Enter a citekey';
      if (/[\\/:*?"<>|#^[\]\s{},%~]/.test(key)) return 'No spaces and none of \\ / : * ? " < > | # ^ [ ] { } , % ~';
      if (await exists(at(key))) return `${key}.md already exists. To link it to this PDF, add a file field to it.`;
      return undefined;
    },
  });
  if (!citekey) return undefined;
  const note = at(citekey.trim());
  const text = newNote({ ...source, citekey: citekey.trim() }, notesHeading(), quotesHeading());
  await vscode.workspace.fs.writeFile(note, new TextEncoder().encode(text));
  return note;
}

export async function addHighlight(note: vscode.Uri, h: NewHighlight): Promise<string> {
  let id = '';
  await edit(note, text => appendBlock(text, h, (id = newId(text)), now(), quotesHeading()));
  return id;
}

export async function restyle(note: vscode.Uri, id: string, color: Color, style: Style): Promise<void> {
  await edit(note, text => {
    const block = parseBlocks(text).find(b => b.id === id);
    return block && restyleBlock(block, color, style, now());
  });
}

export async function saveNotes(note: vscode.Uri, id: string, base: string, notes: string): Promise<void> {
  let merged = false;
  let found = false;
  await edit(note, text => {
    const b = parseBlocks(text).find(x => x.id === id);
    if (!b) return undefined;
    found = true;
    const mine = normalizeNotes(notes);
    if (b.notes === mine) return undefined;
    // Changed in the .md meanwhile: keep both versions.
    merged = b.notes !== '' && b.notes !== normalizeNotes(base);
    return setNotes(text, b, merged ? `${b.notes}\n\n${mine}` : mine, now());
  });
  if (merged) {
    void vscode.window.showWarningMessage('Marginal: this note was also changed in the .md file, so both versions were kept.');
  } else if (!found) {
    await vscode.env.clipboard.writeText(notes);
    throw new Error('this quote is no longer in the note. Your text was copied to the clipboard.');
  }
}

export async function remove(note: vscode.Uri, id: string): Promise<void> {
  const block = parseBlocks(await readText(note)).find(b => b.id === id);
  if (!block) return;
  let make = (_text: string, b: Block) => deleteBlock(b);
  if (block.notes) {
    const all = 'Delete all';
    const keep = 'Remove highlight, keep notes';
    const answer = await vscode.window.showWarningMessage('This quote has your notes under it.', { modal: true }, keep, all);
    if (!answer) return;
    if (answer === keep) make = detachBlock;
  }
  await edit(note, text => {
    const b = parseBlocks(text).find(x => x.id === id);
    return b && make(text, b);
  });
}

export async function readHighlights(note: vscode.Uri) {
  return parseBlocks(await readText(note)).map(({ id, title, color, style, position, notes }) => ({
    id, title, color, style, position, notes,
  }));
}

export async function showInNote(note: vscode.Uri, id?: string): Promise<void> {
  const doc = await vscode.workspace.openTextDocument(note);
  const block = id ? parseBlocks(doc.getText()).find(b => b.id === id) : undefined;
  const open = vscode.window.tabGroups.all.find(g =>
    g.tabs.some(t => t.input instanceof vscode.TabInputText && samePath(t.input.uri, note))
  );
  const editor = await vscode.window.showTextDocument(doc, open?.viewColumn ?? vscode.ViewColumn.Beside);
  if (block) {
    const start = doc.positionAt(block.start);
    editor.selection = new vscode.Selection(start, start);
    editor.revealRange(new vscode.Range(start, doc.positionAt(block.end)), vscode.TextEditorRevealType.AtTop);
  }
}
