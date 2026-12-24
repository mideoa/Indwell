import {
  collectRows,
  findPlace,
  hashRows,
  isReadable,
  type ListRows,
  markRows,
  type Rows,
  readPage,
} from './rows';

export interface ScrollRowsOptions {
  /** Which end of the list to load more rows at. Defaults to 'down'. */
  direction?: 'down' | 'up';
  /** The most tokens to use, estimated from the text's length. Defaults to 2,000. */
  maxTokens?: number;
  /** How long to wait for new rows, in milliseconds. Defaults to 2,000. */
  timeout?: number;
}

const pollEvery = 16;
/** Rows often arrive in several steps, so wait until this many checks in a row look the same. */
const steadyChecks = 3;

/**
 * Scrolls a list that loads rows as you scroll, waits for new rows, and reads only those.
 * This moves the user's screen, so read everything that is already loaded with `readRows` first.
 */
export async function scrollRows(
  list: Element,
  { direction = 'down', maxTokens = 2000, timeout = 2000 }: ScrollRowsOptions = {},
): Promise<Rows> {
  const unreadable: Rows = {
    text: 'This list cannot be read now.',
    elements: new Map(),
    total: 0,
    loaded: 0,
    next: undefined,
    changed: false,
  };
  if (!isReadable(list)) return unreadable;

  const isDown = direction === 'down';
  // Going up is the same as going down with the rows the other way round.
  const ordered = (rows: Element[]) => (isDown ? rows : [...rows].reverse());
  const before = ordered(collectRows(list).rows);
  const mark = markRows(before, 0, before.length);
  // Keeping the last row in view means lists that drop rows still overlap with what was read.
  boxOf(before.at(-1) ?? list).scrollIntoView({
    block: isDown ? 'start' : 'end',
    inline: 'nearest',
    behavior: 'instant',
  });

  const deadline = performance.now() + timeout;
  let now: ListRows;
  let known: number | undefined;
  let hasNew = false;
  let hash: number | undefined;
  let steady = 0;
  do {
    await new Promise((resolve) => setTimeout(resolve, pollEvery));
    if (!isReadable(list)) return unreadable;
    now = collectRows(list);
    const rows = ordered(now.rows);
    const newHash = hashRows(rows, rows.length);
    steady = newHash === hash ? steady + 1 : 1;
    if (newHash !== hash) known = findPlace(mark, rows).position;
    hash = newHash;
    hasNew = rows.length > (known ?? 0);
  } while (
    performance.now() < deadline &&
    !(hasNew && steady >= steadyChecks && list.getAttribute('aria-busy') !== 'true')
  );

  const { total, offset } = now;
  const loaded = now.rows.length;
  if (!hasNew) {
    const left = isDown ? total - offset - loaded : offset;
    let text = `No more rows loaded ${isDown ? 'below' : 'above'}.`;
    if (left > 0)
      text += ` The app says there are ${left} more, so they may still be on their way.`;
    return { ...unreadable, text, total, loaded };
  }
  const missed = known === undefined;
  const notice = missed ? '(Some rows before or after these may have been missed.)' : undefined;
  // Going up, stop where the rows that were already loaded begin.
  const [start, end] = isDown ? [(known ?? 0) + 1, loaded] : [1, loaded - (known ?? 0)];
  return { ...readPage(list, now, start, maxTokens, notice, end), changed: missed };
}

/** Some grids put cells in rows that have no size of their own, and those cannot be scrolled to. */
function boxOf(row: Element): Element {
  if (row.getBoundingClientRect().height > 0) return row;
  return [...row.children].find((cell) => cell.getBoundingClientRect().height > 0) ?? row;
}
