import * as vscode from 'vscode';
import { PdfEditorProvider, VIEW_TYPE } from './editor';
import { parseBlocks, pdfOfNote } from './format';
import { pdfUriOf } from './notes';

export function activate(context: vscode.ExtensionContext): void {
  const provider = new PdfEditorProvider(context);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    }),
    vscode.commands.registerCommand('marginal.openNote', () => provider.openActiveNote()),
    vscode.commands.registerCommand('marginal.reveal', async (note: vscode.Uri, id: string) => {
      const text = (await vscode.workspace.openTextDocument(note)).getText();
      const pdf = await pdfUriOf(note, text);
      if (pdf) await provider.reveal(pdf, id);
      else void vscode.window.showErrorMessage(`Marginal: can't find the PDF “${pdfOfNote(text) ?? '?'}”.`);
    }),
    vscode.languages.registerCodeLensProvider({ language: 'markdown' }, {
      provideCodeLenses(doc) {
        const text = doc.getText();
        if (!pdfOfNote(text)) return [];
        return parseBlocks(text).map(b =>
          new vscode.CodeLens(new vscode.Range(b.metaLine, 0, b.metaLine, 0), {
            title: `Show in PDF, p. ${b.position[0].page}`,
            command: 'marginal.reveal',
            arguments: [doc.uri, b.id],
          })
        );
      },
    })
  );
}
