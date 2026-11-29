// Self-contained so it can be serialized into page.evaluate(); no imports, no closure captures.
export function fitCalendarLayout(root: ParentNode): void {
  const entriesOf = (cell: Element): HTMLElement | null =>
    cell.querySelector('.calendar-print-entries') as HTMLElement | null;
  const grids = Array.from(root.querySelectorAll('.calendar-print-grid')) as HTMLElement[];

  grids.forEach(grid => {
    const cells = Array.from(grid.children);
    if (cells.length === 0) {
      return;
    }
    const rows: Element[][] = [];
    for (let i = 0; i < cells.length; i += 7) {
      rows.push(cells.slice(i, i + 7));
    }

    // Natural content height per cell, measured with the entries box unconstrained.
    const natural = new Map<Element, number>();
    cells.forEach(cell => {
      const box = entriesOf(cell);
      if (!box) {
        natural.set(cell, 0);
        return;
      }
      const prevFlex = box.style.flex;
      const prevHeight = box.style.height;
      // Reset a prior pass's shrink so every measurement starts from the base size.
      box.style.fontSize = '';
      box.style.flex = '0 0 auto';
      box.style.height = 'auto';
      natural.set(cell, box.scrollHeight);
      box.style.flex = prevFlex;
      box.style.height = prevHeight;
    });

    const needOf = (cell: Element): number => {
      const cs = getComputedStyle(cell);
      const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const gap = parseFloat(cs.rowGap || '0') || 0;
      const day = cell.querySelector('.calendar-print-day');
      const dayH = day ? day.getBoundingClientRect().height : 0;
      return pad + gap + dayH + (natural.get(cell) || 0);
    };

    const rowNeed = rows.map(row => Math.max(32, ...row.map(needOf)));
    const available = grid.clientHeight;
    const n = rowNeed.length;
    const uniform = available / n;
    // Big rows keep their need; the rest hold the uniform height and give back just enough.
    const big = rowNeed.map(h => h > uniform);
    let rowHeights = rowNeed.map(h => Math.max(h, uniform));
    const sum = rowHeights.reduce((acc, h) => acc + h, 0);
    if (sum > available) {
      const excess = sum - available;
      const flex = rowHeights
        .map((h, i) => (!big[i] && h > 32 ? i : -1))
        .filter(i => i >= 0);
      const capacity = flex.reduce((acc, i) => acc + (rowHeights[i] - 32), 0);
      if (capacity > 0) {
        const take = Math.min(excess, capacity);
        flex.forEach(i => {
          rowHeights[i] -= (rowHeights[i] - 32) * (take / capacity);
        });
      }
      const remaining = rowHeights.reduce((acc, h) => acc + h, 0);
      if (remaining > available + 0.5) {
        const scale = available / remaining;
        rowHeights = rowHeights.map(h => h * scale);
      }
    }
    grid.style.gridTemplateRows = rowHeights.map(h => h.toFixed(2) + 'px').join(' ');

    // Shrink any stubborn cell instead of clipping it; never drop an entry.
    cells.forEach(cell => {
      const box = entriesOf(cell);
      if (!box) {
        return;
      }
      const base = parseFloat(getComputedStyle(box).fontSize);
      let scale = 1;
      while (box.scrollHeight > box.clientHeight + 0.5 && scale > 0.25) {
        scale -= 0.04;
        box.style.fontSize = (base * scale) + 'px';
      }
    });
  });
}
