/** Turns lines of selected PDF text into one paragraph. `pageText` decides which end-of-line hyphens are real. */
export function joinLines(lines: string[], pageText: string): string {
  const known = pageText.toLowerCase();
  let out = '';
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const left = /([\p{L}\p{N}]+)[-\u00ad\u2010]$/u.exec(out)?.[1];
    const right = /^\p{Ll}[\p{L}\p{N}]*/u.exec(line)?.[0];
    if (left && right) {
      const hyphenated = known.includes(`${left}-${right}`.toLowerCase());
      out = (hyphenated ? out : out.slice(0, -1)) + line;
    } else if (/[\p{L}\p{N}][-\u2010–]$/u.test(out)) {
      out += line;
    } else {
      out += (out ? ' ' : '') + line;
    }
  }
  return out;
}
