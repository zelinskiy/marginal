export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Joins the boxes of words that sit next to each other on one line. */
export function mergeBoxes(boxes: Box[]): Box[] {
  const out: Box[] = [];
  for (const b of boxes) {
    const height = b.bottom - b.top;
    if (b.right - b.left < 0.5 || height < 0.5) continue;
    const last = out[out.length - 1];
    if (last) {
      const overlap = Math.min(last.bottom, b.bottom) - Math.max(last.top, b.top);
      const lastHeight = last.bottom - last.top;
      const gap = Math.max(b.left - last.right, last.left - b.right);
      if (overlap > 0.5 * Math.min(height, lastHeight) && gap < Math.max(height, lastHeight)) {
        last.left = Math.min(last.left, b.left);
        last.right = Math.max(last.right, b.right);
        last.top = Math.min(last.top, b.top);
        last.bottom = Math.max(last.bottom, b.bottom);
        continue;
      }
    }
    // Spreading a DOMRect gives {}: its sides are getters.
    out.push({ left: b.left, top: b.top, right: b.right, bottom: b.bottom });
  }
  return out;
}
