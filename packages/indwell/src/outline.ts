import { type Cover, findCover } from './cover';
import {
  beginAriaCaches,
  endAriaCaches,
  getAriaChecked,
  getAriaDisabled,
  getAriaExpanded,
  getAriaPressed,
  getAriaRole,
  getAriaSelected,
  getElementAccessibleNameText,
  isTextNodeNotRendered,
} from './playwright/role-utils';
import { refFor } from './refs';
import { hidden, isSecret } from './secret';
import { appTotal, isHeader } from './total';

export interface OutlineOptions {
  /** The most tokens to use, estimated from the text's length. Defaults to 2,000. */
  maxTokens?: number;
}

export interface Outline {
  /** What is on screen, one item per line. Things that can be used end in a ref, like [e12]. */
  text: string;
  /** The element behind each ref in the text. */
  elements: Map<string, Element>;
}

/** Can be used. Its name covers its content, so the walk stops here. */
const controlRoles = new Set([
  'button',
  'checkbox',
  'combobox',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
]);

/** Printed as a parent of what is inside it. The value says whether it needs a name to be printed. */
const groupRoles = new Map([
  ['alert', false],
  ['alertdialog', false],
  ['banner', false],
  ['complementary', false],
  ['contentinfo', false],
  ['dialog', false],
  ['form', true],
  ['grid', false],
  ['group', true],
  ['listbox', false],
  ['main', false],
  ['menu', false],
  ['menubar', false],
  ['navigation', false],
  ['radiogroup', true],
  ['region', true],
  ['search', false],
  ['status', false],
  ['table', false],
  ['tablist', false],
  ['tabpanel', true],
  ['toolbar', true],
  ['tree', false],
  ['treegrid', false],
]);

/** Printed on one line, and the only things shortened when there are too many. */
const rowRoles = new Set(['listitem', 'row', 'treeitem']);
const listSelector =
  'table, ul, ol, [role="grid"], [role="list"], [role="table"], [role="tree"], [role="treegrid"]';
export const dialogs = 'dialog, [role="dialog"], [role="alertdialog"]';
const controlTags = 'a, button, input, select, textarea';
const controlSelector = [
  controlTags,
  ...[...controlRoles].map((role) => `[role="${role}"]`),
].join();
const checkedRoles = new Set(['checkbox', 'menuitemcheckbox', 'menuitemradio', 'radio', 'switch']);
const valueRoles = new Set(['combobox', 'searchbox', 'slider', 'spinbutton', 'textbox']);

/** Other people's words, such as comments, which are quoted so they cannot pass for the app's own. */
const untrusted = '[data-indwell-untrusted]';

const maxNameLength = 120;
/** Low on purpose, so the estimate is more likely to be over than under. */
export const charactersPerToken = 2.5;

interface Box {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const everywhere: Box = {
  top: -Infinity,
  right: Infinity,
  bottom: Infinity,
  left: -Infinity,
};

/** Elements that are described on lines of their own. */
type Units = Pick<ReadonlySet<Element>, 'has'>;

export interface Line {
  text: string;
  /** Set on rows, which can be left out to save space. */
  row?: Element;
}

interface Context {
  depth: number;
  /** The part of the screen that can show this content, after any scroll boxes around it. */
  clip: Box;
  /** Set inside a row, where parts are joined on one line. */
  row?: string[];
  /** Set inside a label, whose text is already its control's name. */
  inLabel: boolean;
  parentHasPointer: boolean;
  /** Set under something that covers the screen, where nothing can be used. */
  covered?: boolean;
  /** Set in an area the app marked as other people's words. */
  untrusted?: boolean;
  /** Set for a row that can be clicked, as well as anything inside it. */
  rowRef?: string;
}

/** Describes what is on screen. Content that is scrolled out of view is skipped, not read. */
export function outline({ maxTokens = 2000 }: OutlineOptions = {}): Outline {
  const walker = readScreen();
  const text = shrink(walker.lines, maxTokens, (row) => walker.listRef(row.parentElement ?? row));
  return { text, elements: walker.elements };
}

export function readScreen(): Walker {
  const walker = new Walker();
  beginAriaCaches();
  try {
    walker.walkPage();
  } finally {
    endAriaCaches();
  }
  return walker;
}

export class Walker {
  readonly lines: Line[] = [];
  readonly elements: Map<string, Element> = new Map();
  #above = false;
  #below = false;
  #listRefs = 0;
  readonly #contexts = new Map<Element, string>();
  #screen: Box = everywhere;
  #cover?: Cover;
  #leftOutCovered = false;
  /** Set when describing one match: other matches have their own line, so they are skipped. */
  #otherUnits?: Units;

  walkPage(): void {
    this.#screen = { top: 0, left: 0, right: innerWidth, bottom: innerHeight };
    this.#cover = findCover();
    const context: Context = {
      depth: 0,
      clip: this.#screen,
      covered: this.#cover !== undefined,
      inLabel: false,
      parentHasPointer: false,
    };
    const start = topModal() ?? document.body;
    context.untrusted = start.closest(untrusted) !== null;
    if (!start.closest(hidden)) this.#visit(start, context);
    else if (start !== document.body) this.#leftOutCovered = true;
    if (this.#above) this.lines.unshift({ text: '(more content above)' });
    if (this.#below) this.lines.push({ text: '(more content below)' });
    if (this.#leftOutCovered) this.lines.push({ text: '(the page behind this is covered)' });
  }

  /** Describes one element on one line, wherever it is on the page. */
  describe(element: Element, units: Units): string {
    this.#otherUnits = units;
    const row: string[] = [];
    this.#visit(
      element,
      {
        depth: 0,
        clip: everywhere,
        row,
        inLabel: false,
        parentHasPointer: false,
        untrusted: element.closest(untrusted) !== null,
      },
      true,
    );
    return row.join(' | ');
  }

  /** A ref for the list or table around some rows, so the rest of it can be read. */
  listRef(parent: Element): string {
    const list = parent.closest(listSelector) ?? parent;
    this.#listRefs++;
    return this.#refTo(list, 'list');
  }

  #visit(element: Element, context: Context, isStart = false): void {
    if (!isStart && this.#otherUnits?.has(element)) return;
    if (isOff(element)) return;
    let style: CSSStyleDeclaration | undefined;
    if (!element.checkVisibility()) {
      // display: contents has no box of its own, but its children do.
      style = getComputedStyle(element);
      if (style.display === 'contents') this.#visitChildren(element, context);
      return;
    }

    const box = element.getBoundingClientRect();
    const hasBox = box.width > 0 && box.height > 0;
    // Libraries hide a real checkbox in a tiny box and draw their own. Its label says if it's on screen.
    const isTiny = hasBox && box.width <= 1 && box.height <= 1;
    const isBehindLabel = isTiny && context.inLabel;
    // Fixed items stay put when what they are in scrolls, so they are only cut off by the screen.
    const isCut = !this.#otherUnits && context.clip !== this.#screen && !isFixed(element);
    const clip = isCut || this.#otherUnits ? context.clip : this.#screen;
    if (hasBox && !isBehindLabel && !overlaps(box, clip)) {
      if (!context.covered) {
        if (box.bottom <= clip.top) this.#above = true;
        else if (box.top >= clip.bottom) this.#below = true;
      }
      this.#visitFixedIn(element, context);
      return;
    }

    const inner = { ...context, clip };
    if (element.matches(untrusted)) inner.untrusted = true;
    if (this.#cover) inner.covered = this.#cover.hides(element) === true;

    if (isBehindLabel) inner.clip = everywhere;
    if (
      element.scrollHeight > element.clientHeight + 1 ||
      element.scrollWidth > element.clientWidth + 1
    ) {
      style = getComputedStyle(element);
      if (hasBox && !isTiny && style.overflow !== 'visible' && !this.#otherUnits)
        inner.clip = intersect(box, inner.clip);
    }

    let role: string = getAriaRole(element) ?? '';
    if (selectLabel(element)) role = 'combobox';
    if (controlRoles.has(role)) {
      if (isShown(element)) this.#addControl(element, role, inner);
      return;
    }
    if (role === 'heading' || role === 'img') {
      const name = isSecret(element) ? '' : nameOf(element);
      if (name && isShown(element)) this.#add(`${from(inner)}${role} ${quote(name)}`, inner);
      if (role === 'img' || !element.querySelector('a, button, input')) return;
    }

    style ??= getComputedStyle(element);
    const hasPointer = style.cursor === 'pointer';
    if (
      !inner.covered &&
      isClickable(element, hasPointer && !context.parentHasPointer) &&
      isShown(element)
    ) {
      if (!rowRoles.has(role) && !element.querySelector(controlSelector)) {
        // Libraries put empty elements around pop-ups to catch the Tab key. Nobody can click those.
        if (hasBox || nameOf(element) || textOf(element).trim()) {
          this.#addControl(element, 'clickable', inner);
        }
        return;
      }
      // There is more inside than one name can say, such as other buttons, so describe that too.
      if (!isSecret(element) && !isWrapper(element)) {
        const ref = this.#refTo(element, `clickable ${shorten(clean(textOf(element)))}`);
        if (rowRoles.has(role) && !context.row) {
          inner.rowRef = ref;
        } else {
          this.#add(`clickable ${ref}`, inner);
          if (!context.row) inner.depth++;
        }
      }
    }
    inner.parentHasPointer = hasPointer;
    if (isSecret(element)) {
      this.#add('[secret]', inner);
      return;
    }
    if (element instanceof HTMLLabelElement && element.control) inner.inLabel = true;

    const listRefs = this.#listRefs;
    if (rowRoles.has(role) && !context.row) {
      this.#visitRow(element, inner);
    } else if (groupRoles.has(role) && !context.row) {
      this.#visitGroup(element, role, inner);
    } else {
      this.#visitChildren(element, inner);
    }
    // Lists made of plain elements have no rows to count, but they can still be read by this ref.
    const isFullList = this.#listRefs === listRefs && !context.row && scrollsDown(element, style);
    if (isFullList) this.#add(`(more in this scroll box) ${this.listRef(element)}`, context);
  }

  /** Finds what is still on screen in something that isn't. Rows are skipped to keep this fast. */
  #visitFixedIn(parent: Element, context: Context): void {
    // Going from one to the next like this is much faster than looping over `children`.
    for (let element = parent.firstElementChild; element; element = element.nextElementSibling) {
      if (isRow(element) || isOff(element)) continue;
      if (isFixed(element)) this.#visit(element, { ...context, clip: this.#screen });
      else if (element.firstElementChild) this.#visitFixedIn(element, context);
    }
  }

  #visitRow(element: Element, context: Context): void {
    const { rowRef, ...inner } = context;
    const row: string[] = rowRef ? [`clickable ${rowRef}`] : [];
    this.#visitChildren(element, { ...inner, row });
    if (row.length === 0) return;
    this.lines.push({ text: `${indent(context.depth)}- ${row.join(' | ')}`, row: element });
  }

  #visitGroup(element: Element, role: string, context: Context): void {
    const name = nameOf(element);
    if (context.covered || (!name && groupRoles.get(role))) {
      this.#visitChildren(element, context);
      return;
    }
    const start = this.lines.length;
    this.#add(`${from(context)}${role}${name && ` ${quote(name)}`}:`, context);
    this.#visitChildren(element, { ...context, depth: context.depth + 1 });
    if (this.lines.length === start + 1) this.lines.pop();
  }

  #visitChildren(element: Element, context: Context): void {
    let text = '';
    const flush = () => {
      const line = clean(text);
      text = '';
      if (line) this.#add(context.untrusted ? `untrusted ${quote(line)}` : line, context);
    };
    let firstRow: Element | undefined;
    let rowCount = 0;
    const addCount = (count: number, where: string) => {
      if (count) this.#add(`(${count} more rows ${where}) ${this.listRef(element)}`, context);
    };
    let rowsAbove = 0;
    let rowsBelow = 0;
    for (const node of childrenOf(element)) {
      if (node instanceof Text) {
        if (!context.inLabel && !isTextNodeNotRendered(node) && isShown(element)) text += node.data;
      } else if (node instanceof Element) {
        const box = !context.row && isRow(node) ? node.getBoundingClientRect() : undefined;
        if (box) {
          firstRow ??= node;
          rowCount++;
        }
        if (box?.height && box.bottom <= context.clip.top) {
          rowsAbove++;
        } else if (box?.height && box.top >= context.clip.bottom) {
          rowsBelow++;
        } else {
          flush();
          addCount(rowsAbove, 'above');
          rowsAbove = 0;
          this.#visit(node, context);
        }
      }
    }
    flush();
    addCount(rowsAbove, 'above');
    const total = firstRow && !this.#otherUnits ? totalAround(firstRow, rowCount) : 0;
    if (total > rowCount) {
      const below = rowsBelow ? `${rowsBelow} more rows below, ` : 'rows: ';
      this.#add(`(${below}${total} in total) ${this.listRef(element)}`, context);
    } else {
      addCount(rowsBelow, 'below');
    }
  }

  #addControl(element: Element, role: string, context: Context): void {
    if (context.covered) {
      this.#leftOutCovered = true;
      return;
    }
    const secret = isSecret(element);
    // A field's name comes from its label. Other names come from the content, which may be secret.
    const isField =
      valueRoles.has(role) || (element instanceof HTMLInputElement && checkedRoles.has(role));
    let name = secret && !isField ? '' : selectLabel(element) || nameOf(element);
    if (!name && role === 'clickable' && !secret) name = shorten(clean(textOf(element)));
    const parts = [role];
    if (name) parts.push(quote(name));
    if (valueRoles.has(role)) parts.push(...describeValue(element, secret));
    parts.push(...describeState(element, role));
    parts.push(this.#refTo(element, `${role} ${name}`));
    const isTheirs = context.untrusted || element.querySelector(untrusted) !== null;
    this.#add(`${isTheirs ? 'untrusted ' : ''}${parts.join(' ')}`, context);
  }

  #refTo(element: Element, identity: string): string {
    const ref = refFor(element, identity, this.#contexts);
    this.elements.set(ref, element);
    return `[${ref}]`;
  }

  #add(text: string, context: Context): void {
    if (context.covered) this.#leftOutCovered = true;
    else if (context.row) context.row.push(text);
    else this.lines.push({ text: `${indent(context.depth)}- ${text}` });
  }
}

function describeValue(element: Element, secret: boolean): string[] {
  let value = '';
  if (element instanceof HTMLSelectElement) {
    value = [...element.selectedOptions].map((option) => option.label).join(', ');
  } else if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    value = element.value;
  } else {
    value = element.getAttribute('aria-valuetext') ?? element.getAttribute('aria-valuenow') ?? '';
    // Library selects are often a button that shows the choice, or a prompt to make one, as its text.
    const showsValue =
      element.getAttribute('role') === 'combobox' ||
      element.tagName === 'BUTTON' ||
      (element instanceof HTMLElement && element.isContentEditable);
    if (!value && showsValue && !secret) value = textOf(element);
  }
  if (!value) return [];
  return [secret ? '= [secret]' : `= ${quote(shorten(clean(value)))}`];
}

function describeState(element: Element, role: string): string[] {
  const states: string[] = [];
  if (checkedRoles.has(role)) {
    const checked = getAriaChecked(element);
    if (checked) states.push(checked === 'mixed' ? '[mixed]' : '[checked]');
  }
  if (role === 'button' && getAriaPressed(element)) states.push('[pressed]');
  if ((role === 'tab' || role === 'option') && getAriaSelected(element)) states.push('[selected]');
  if (element.hasAttribute('aria-current') && element.getAttribute('aria-current') !== 'false') {
    states.push('[current]');
  }
  if (getAriaExpanded(element)) states.push('[expanded]');
  if (getAriaDisabled(element)) states.push('[disabled]');
  return states;
}

/** Finds plain elements used as buttons. A pointer cursor counts only where it starts. */
function isClickable(element: Element, startsPointer: boolean): boolean {
  if (element === document.body || !(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLLabelElement || isLabelOfControl(element)) return false;
  if (element.onclick && !isReactRoot(element)) return true;
  if (startsPointer || element.isContentEditable) return true;
  // A focusable box that holds controls is a scroll area or a widget, not a button.
  return element.tabIndex >= 0 && !element.querySelector(controlSelector);
}

/** Some labels are plain elements that pass clicks on to their control, which is listed itself. */
function isLabelOfControl(element: Element): boolean {
  if (!element.id) return false;
  const root = element.getRootNode() as Document | ShadowRoot;
  const labelled = root.querySelectorAll(`[aria-labelledby~="${CSS.escape(element.id)}"]`);
  return [...labelled].some((other) => other !== element && other.matches(controlSelector));
}

/**
 * The label of a select made from a plain button, or nothing if it isn't one. Its full name runs the
 * choice and the label together, like "Pending Status", which hides what is what.
 */
function selectLabel(element: Element): string {
  if (element.tagName !== 'BUTTON' || element.getAttribute('aria-haspopup') !== 'listbox')
    return '';
  const root = element.getRootNode() as Document | ShadowRoot;
  const labels = (element.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((id) => root.getElementById(id))
    .filter((label) => label && !element.contains(label) && !isSecret(label));
  return shorten(clean(labels.map((label) => textOf(label as Element)).join(' ')));
}

function isFixed(element: Element): boolean {
  return getComputedStyle(element).position === 'fixed';
}

/** Whether the page has turned this part off, as libraries do behind a dialog, or keeps it hidden. */
export function isOff(element: Element): boolean {
  return (
    element.getAttribute('aria-hidden') === 'true' ||
    element.hasAttribute('inert') ||
    element.matches(hidden)
  );
}

/**
 * Whether something clickable only passes clicks on to the controls in it, like the box a library
 * draws around a field, or closes the dialog in it.
 */
function isWrapper(element: Element): boolean {
  return element.querySelector(dialogs) !== null || !hasOwnContent(element);
}

function hasOwnContent(element: Element): boolean {
  for (const node of childrenOf(element)) {
    if (node instanceof Text && node.data.trim()) return true;
    if (!(node instanceof Element) || node.matches(`label, ${controlTags}`)) continue;
    if (node.getAttribute('aria-hidden') === 'true' || !node.checkVisibility()) continue;
    if (node instanceof HTMLImageElement && node.alt) return true;
    if (!controlRoles.has(node.getAttribute('role') ?? '') && hasOwnContent(node)) return true;
  }
  return false;
}

/** React puts an empty click handler on the element it draws an app into, which is not a button. */
function isReactRoot(element: Element): boolean {
  return Object.keys(element).some((key) => /^(__reactContainer|_reactListening)/.test(key));
}

/** The app's own total for the list a row is in. Zero if unknown, or if the row is only a header. */
function totalAround(row: Element, siblings: number): number {
  if (!isHeader(row)) {
    const header = row
      .closest('[aria-rowcount]')
      ?.querySelector('thead tr, [role="row"]:has([role="columnheader"])');
    return appTotal(row, row, header ?? undefined) ?? 0;
  }
  return siblings > 1 ? (appTotal(row, row, row) ?? 0) : 0;
}

/** A quick check by tag and role attribute, for skipping or listing many rows at once. */
export function isRow(element: Element): boolean {
  if (element.tagName === 'LI' || element.tagName === 'TR') return true;
  const role = element.getAttribute('role');
  return role !== null && rowRoles.has(role);
}

function scrollsDown(element: Element, style: CSSStyleDeclaration): boolean {
  if (element === document.body || element.scrollHeight <= element.clientHeight + 1) return false;
  return style.overflowY === 'auto' || style.overflowY === 'scroll';
}

function isShown(element: Element): boolean {
  return element.checkVisibility({ visibilityProperty: true });
}

function* childrenOf(element: Element): Generator<Node> {
  if (element.shadowRoot) {
    yield* element.shadowRoot.childNodes;
  } else if (element instanceof HTMLSlotElement && element.assignedNodes().length > 0) {
    yield* element.assignedNodes();
  } else {
    yield* element.childNodes;
  }
}

/** The modal dialog in front, if any. Nothing behind it can be used. */
export function topModal(): Element | undefined {
  return [...document.querySelectorAll('dialog:modal')].at(-1);
}

/** Text that a person would see, without decoration such as arrows, or anything secret. */
export function textOf(element: Element): string {
  let text = '';
  for (const node of childrenOf(element)) {
    if (node instanceof Text) text += node.data;
    else if (node instanceof Element && !isOff(node) && node.checkVisibility() && !isSecret(node)) {
      text += ` ${textOf(node)} `;
    }
    if (text.length > maxNameLength * 4) break;
  }
  return text;
}

function nameOf(element: Element): string {
  return shorten(clean(getElementAccessibleNameText(element, false)));
}

/** Tidies text from the page, and stops it from writing refs of its own. */
export function clean(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\[(e\d+)\]/g, '($1)')
    .trim();
}

export function shorten(text: string): string {
  return text.length > maxNameLength ? `${text.slice(0, maxNameLength - 1)}…` : text;
}

function from(context: Context): string {
  return context.untrusted ? 'untrusted ' : '';
}

function quote(text: string): string {
  return JSON.stringify(text);
}

function indent(depth: number): string {
  return '  '.repeat(depth);
}

function overlaps(a: Box, b: Box): boolean {
  return a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left;
}

function intersect(a: Box, b: Box): Box {
  return {
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
    left: Math.max(a.left, b.left),
  };
}

/** Drops rows from the end until the outline fits, then cuts whatever is still too long. */
export function shrink(
  lines: Line[],
  maxTokens: number,
  listRef?: (row: Element) => string,
): string {
  const limit = maxTokens * charactersPerToken;
  let length = lines.reduce((sum, line) => sum + line.text.length + 1, 0);
  if (length <= limit) return lines.map((line) => line.text).join('\n');

  let notice = '(outline shortened: some rows or items are not shown)';
  length += notice.length + 1;
  const lists = new Set<string>();
  const kept = [...lines];
  for (let index = kept.length - 1; index >= 0 && length > limit; index--) {
    const line = kept[index] as Line;
    if (!line.row) continue;
    length -= line.text.length + 1;
    kept.splice(index, 1);
    const ref = listRef?.(line.row);
    if (!ref || lists.has(ref)) continue;
    lists.add(ref);
    const longer = `(outline shortened: rows are left out of ${[...lists].join(', ')})`;
    length += longer.length - notice.length;
    notice = longer;
  }
  while (kept.length > 0 && length > limit) length -= (kept.pop() as Line).text.length + 1;
  return [...kept.map((line) => line.text), notice].join('\n');
}
