# Manual tests

Use a copy of your notes folder, not the real one. You need two PDFs with selectable text, one of them with two columns. Start with no note for either PDF. Run the tests in order.

1. **Open a PDF.** Click a PDF in the Explorer.
   Expect: it opens in Marginal, fitted to the width. The page number, zoom and Find box in the toolbar work.

2. **First highlight.** Select a sentence and pick yellow in the top row. Accept the suggested citekey.
   Expect: `<citekey>.md` appears next to the PDF with the metadata filled in. The sentence turns yellow and an empty note box opens under it with the cursor inside.

3. **Write a note.** Type a line, press Ctrl+Enter, type a second line, press Enter.
   Expect: Ctrl+Enter adds a line, Enter closes the box. Both lines are in the `.md` below the quote's `^h-…` anchor.

4. **Highlight without a note.** Select another sentence, pick an underline colour in the bottom row, then click elsewhere on the page.
   Expect: the text is underlined and the box closes. The `.md` has the quote and nothing below its anchor. No citekey prompt this time.

5. **Cancel the first highlight.** Open the second PDF, select text, pick a colour, and press Esc in the citekey prompt.
   Expect: no note file and no highlight.

6. **Two columns and line breaks.** In the two-column PDF, select three or four lines in one column, including a word split by a hyphen.
   Expect: only that column is highlighted. The quote is one paragraph and the split word is joined.

7. **Read and edit a note.** Click the highlight from test 2. Then click the note text, change it, and press Enter.
   Expect: the card shows your note, without the quote and without the palette. The change is in the `.md`, and `upd` appears in the backtick line (if at least a minute has passed since the highlight was made).

8. **Long note.** Paste more than 400 characters into a note, press Enter, and click the highlight again.
   Expect: the card shows the start of the note, ending in "…". Clicking it opens the full text.

9. **Change colour and type.** Click a highlight, press Colour, and pick another swatch.
   Expect: the page and the backtick line change. The quote and the note do not.

10. **Go to the note and back.** Click a highlight and press Go to note. Then scroll the PDF away and click "Show in PDF" above the quote in the `.md`.
    Expect: the `.md` opens beside the PDF at that quote. "Show in PDF" scrolls back to the highlight and flashes it. Close the PDF tab and try "Show in PDF" again: the PDF reopens at the right place.

11. **Edit the file by hand.** In the `.md`, change a colour word in a backtick line, edit a quote's title, and add text below an anchor.
    Expect: the PDF shows the new colour, and the card shows the new note text. Nothing you typed is changed.

12. **Unsaved file.** Turn auto save off. Type something in the `.md` without saving, then add a highlight in the PDF.
    Expect: the highlight appears and the `.md` tab stays unsaved, with both your text and the new quote in it. Ctrl+Z in the `.md` removes the new quote.

13. **Delete.** Delete a highlight that has a note, once with each button: Cancel, "Remove highlight, keep notes", and "Delete all" on another one. Then delete one without a note.
    Expect: Cancel changes nothing. Keep removes only the backtick line. Delete all removes the whole block. Without a note there is no question.

14. **Restart.** Reload the window and open the PDF again.
    Expect: all highlights are in place, also after zooming in and out. The PDF file's modification date has not changed.

15. **Foam.** With Foam installed, add `[[<citekey>#^h-…]]` to another note, and open the Foam graph.
    Expect: the link leads to the quote. The source is one node in the graph, and its quotes add no extra nodes.
