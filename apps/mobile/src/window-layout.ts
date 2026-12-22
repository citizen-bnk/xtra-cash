export type FoldRegion = { axis: 'vertical' | 'horizontal'; start: number; size: number };
type Span = { start: number; size: number };

const foldClearance = 12;

export function splitSpan(start: number, size: number, fold: FoldRegion): [Span, Span] | undefined {
  if (!Number.isFinite(fold.start) || !Number.isFinite(fold.size) || fold.size < 0) return;
  const end = start + size;
  const before = Math.min(end, Math.max(start, fold.start - foldClearance));
  const after = Math.max(start, Math.min(end, fold.start + fold.size + foldClearance));
  if (before === end || after === start) return;
  return [{ start, size: before - start }, { start: after, size: end - after }];
}

function larger([first, second]: [Span, Span]): Span {
  return first.size >= second.size ? first : second;
}

export function tabletopInsets(height: number, fold?: FoldRegion | null) {
  const spans = fold?.axis === 'horizontal' ? splitSpan(0, height, fold) : undefined;
  if (!spans) return { top: 0, bottom: 0 };
  const pane = larger(spans);
  return { top: pane.start, bottom: height - pane.start - pane.size };
}

export function contentLayout(
  x: number, width: number, fontScale: number, maxWidth: number, paired: boolean, fold?: FoldRegion | null,
) {
  const spans = fold?.axis === 'vertical' ? splitSpan(x, width, fold) : undefined;
  const minPane = 250 * Math.min(Math.max(fontScale, 1), 1.5);
  if (paired && spans && spans.every(pane => pane.size >= minPane)) {
    const [left, right] = spans;
    return {
      left: 0, width, columns: [left.size, right.size] as const,
      gap: right.start - (left.start + left.size),
    };
  }
  if (paired && !spans && width >= Math.max(650, minPane * 2 + 20)) {
    const total = Math.min(width, maxWidth);
    const column = (total - 20) / 2;
    return { left: (width - total) / 2, width: total, columns: [column, column] as const, gap: 20 };
  }
  const pane = spans ? larger(spans) : { start: x, size: width };
  const total = Math.min(pane.size, maxWidth, paired ? 680 : maxWidth);
  return { left: pane.start - x + (pane.size - total) / 2, width: total, columns: undefined, gap: 0 };
}
