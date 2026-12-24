import { isRendered } from './find';
import { charactersPerToken, isRow, textOf, topModal, Walker } from './outline';
import { beginAriaCaches, endAriaCaches } from './playwright/role-utils';
import { isSecret } from './secret';

export interface ReadRowsOptions {
  /** The number of the first row to read. Defaults to 1. */
  from?: number;
  /** The `next` of an earlier page, to carry on after it even if rows have moved. Beats `from`. */
  after?: string;
  /** The most tokens to use, estimated from the text's length. Defaults to 2,000. */
  maxTokens?: number;
}

export interface Rows {
  /** One page of rows, written like the outline, with refs on things that can be used. */
  text: string;
  /** The element behind each ref in the text. */
  elements: Map<string, Element>;
  /** How many rows are in the list now, not counting its header. */
  total: number;
  /** Pass this as `after` to read the next page. Undefined when there is nothing to carry on to. */
  next: string | undefined;
  /** Whether earlier rows were added, removed or changed since the page that `after` came from. */
  changed: boolean;
}

/** Where a page ended, and enough about its rows to find that place again. */
interface Mark {
  /** How many rows came before the next page. */
  position: number;
  /** A hash of the text of all those rows. */
  hash: number;
  /** The rows on the page. */
  rows: Array<{ element: Element; text: string }>;
}

const marks = new WeakMap<Element, Map<string, Mark>>();
const maxMarks = 20;
let nextMark = 1;

/** Kept free for the lines that say which rows these are. */
const reservedCharacters = 170;

/**
 * Reads the rows of a list or table a page at a time, without scrolling.
 * To read on, pass `next` as `after`. It follows the rows themselves, not their numbers.
 */
export function readRows(
  list: Element,
  { from = 1, after, maxTokens = 2000 }: ReadRowsOptions = {},
): Rows {
  const elements = new Map<string, Element>();
  const empty = { elements, next: undefined, changed: false };
  if (!isReadable(list)) return { ...empty, text: 'This list cannot be read now.', total: 0 };

  const { header, rows } = collectRows(list);
  const total = rows.length;
  let start = Math.max(1, Math.floor(from) || 1);
  let changed = false;
  if (after !== undefined) {
    const mark = marks.get(list)?.get(after);
    if (!mark) return { ...empty, text: `Unknown place "${after}". Read from row 1.`, total };
    const place = findPlace(mark, rows);
    changed = place.changed;
    if (place.position === undefined) {
      const text =
        'The list changed and the rows on the last page are gone. ' +
        `Read again from row 1, or from row ${mark.position + 1} to carry on by number.`;
      return { ...empty, text, total, changed };
    }
    start = place.position + 1;
  }
  const notice = '(The list changed since the last page. Earlier rows may be new or different.)';
  if (start > total) {
    let text = total === 0 ? 'No rows.' : `No row ${start}. The last row is ${total}.`;
    if (changed) text += `\n${notice}`;
    return { ...empty, text, total, changed };
  }

  const units = new Set([...rows, ...(header ? [header] : [])]);
  const lines: string[] = [];
  let left = Math.max(0, maxTokens * charactersPerToken - reservedCharacters);
  const add = (line: string, found: Map<string, Element>) => {
    lines.push(line);
    left -= line.length + 1;
    for (const [ref, element] of found) if (line.includes(`[${ref}]`)) elements.set(ref, element);
  };

  let next = start;
  beginAriaCaches();
  try {
    if (header) {
      const walker = new Walker();
      const line = `- Header: ${walker.describe(header, units)}`;
      // A header that would crowd out the rows is not worth repeating.
      if (line.length < left / 2) add(line, walker.elements);
    }
    const linesBeforeRows = lines.length;
    for (; next <= total; next++) {
      const walker = new Walker();
      const row = walker.describe(rows[next - 1] as Element, units);
      if (!row) continue;
      const line = `- ${row}`;
      if (line.length + 1 <= left) {
        add(line, walker.elements);
      } else if (lines.length === linesBeforeRows) {
        // A row too long for a whole page is cut, or reading could never get past it.
        add(`${line.slice(0, Math.max(0, left - 2))}…`, walker.elements);
        next++;
        break;
      } else {
        break;
      }
    }
  } finally {
    endAriaCaches();
  }

  const last = next - 1;
  if (changed) lines.unshift(notice);
  lines.unshift(
    start === last ? `Row ${start} of ${total}:` : `Rows ${start}-${last} of ${total}:`,
  );
  if (last === total) return { text: lines.join('\n'), elements, total, next: undefined, changed };
  const mark = addMark(list, rows, start - 1, last);
  lines.push(`(${total - last} more, after ${mark})`);
  return { text: lines.join('\n'), elements, total, next: mark, changed };
}

function addMark(list: Element, rows: Element[], start: number, end: number): string {
  const listMarks = marks.get(list) ?? new Map<string, Mark>();
  marks.set(list, listMarks);
  const hash = hashRows(rows, end);
  // Reading the same page again gives the same mark, so it cannot push out the others.
  let mark = `r${nextMark}`;
  for (const [name, known] of listMarks) {
    const samePage = known.position === end && known.rows.length === end - start;
    if (samePage && known.hash === hash) mark = name;
  }
  if (!listMarks.has(mark)) nextMark++;
  listMarks.set(mark, {
    position: end,
    hash,
    rows: rows.slice(start, end).map((element) => ({ element, text: rowText(element) })),
  });
  const oldest = listMarks.keys().next().value;
  if (listMarks.size > maxMarks && oldest) listMarks.delete(oldest);
  return mark;
}

/** Finds how many rows now come before the next page. */
function findPlace(mark: Mark, rows: Element[]): { position?: number; changed: boolean } {
  if (rows.length >= mark.position && hashRows(rows, mark.position) === mark.hash) {
    return { position: mark.position, changed: false };
  }
  // Something moved, so carry on after the last row read that is still here. The text has to
  // match too, because some lists reuse the same elements to show different rows.
  const places = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const text = rowText(row);
    const same = places.get(text);
    if (same) same.push(index);
    else places.set(text, [index]);
  });
  for (const { element, text } of [...mark.rows].reverse()) {
    const same = places.get(text) ?? [];
    const index = same.length === 1 ? same[0] : same.find((place) => rows[place] === element);
    if (index !== undefined) return { position: index + 1, changed: true };
  }
  return { changed: true };
}

function rowText(row: Element): string {
  // Text inside shadow DOM is slower to reach, so it is only read when there is nothing else.
  return row.textContent?.trim() || textOf(row);
}

function hashRows(rows: Element[], count: number): number {
  let hash = 0;
  for (let index = 0; index < count; index++) {
    const text = rowText(rows[index] as Element);
    for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
    hash = (Math.imul(hash, 31) + 1) | 0;
  }
  return hash;
}

/** Whether the outline could show this list too: on the page, not hidden, secret or behind a dialog. */
function isReadable(list: Element): boolean {
  if (!list.isConnected) return false;
  const modal = topModal();
  let inFront = !modal;
  for (let element: Element | null = list; element; element = parentOf(element)) {
    if (element === modal) inFront = true;
    if (isSecret(element) || element.getAttribute('aria-hidden') === 'true') return false;
  }
  return inFront;
}

/** The parent as shown on screen, which can be outside a shadow root. */
function parentOf(element: Element): Element | null {
  if (element.assignedSlot) return element.assignedSlot;
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/** Rows in page order. Nested list items are rows too, except inside a table row. */
function collectRows(list: Element): { header: Element | undefined; rows: Element[] } {
  const rows: Element[] = [];
  let header: Element | undefined;

  const visit = (parent: Element, inTableRow: boolean) => {
    const slotted = parent instanceof HTMLSlotElement ? parent.assignedElements() : [];
    const children = slotted.length > 0 ? slotted : (parent.shadowRoot ?? parent).children;
    for (const element of children) {
      if (element.getAttribute('aria-hidden') === 'true') continue;
      const isTableRow = element.tagName === 'TR' || element.getAttribute('role') === 'row';
      if ((isTableRow || (!inTableRow && isRow(element))) && isRendered(element)) {
        if (isTableRow && !header && rows.length === 0 && isHeader(element)) header = element;
        else rows.push(element);
      }
      if (!element.hasAttribute('data-indwell-secret')) visit(element, inTableRow || isTableRow);
    }
  };
  visit(list, false);
  return { header, rows };
}

function isHeader(row: Element): boolean {
  if (row.parentElement?.tagName === 'THEAD') return true;
  const cells = [...row.children];
  return (
    cells.length > 0 &&
    cells.every((cell) => cell.tagName === 'TH' || cell.getAttribute('role') === 'columnheader')
  );
}
