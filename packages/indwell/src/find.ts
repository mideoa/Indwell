import { findCover } from './cover';
import { isOff, shrink, textOf, topModal, Walker } from './outline';
import { beginAriaCaches, endAriaCaches } from './playwright/role-utils';
import { hidden, isSecret } from './secret';

export interface FindOptions {
  /** The most matches to describe. Defaults to 20. */
  limit?: number;
  /** The most tokens to use, estimated from the text's length. Defaults to 2,000. */
  maxTokens?: number;
}

export interface Found {
  /** The matches, written like the outline, with refs on things that can be used. */
  text: string;
  /** The element behind each ref in the text. */
  elements: Map<string, Element>;
  /** How many matches there are, including those over the limit. */
  total: number;
}

/** Text in these belongs to whatever is around them. */
const inlineTags = new Set(
  'A ABBR B BDI BDO BR CITE CODE DATA DEL DFN EM FONT I INS KBD MARK OUTPUT Q S SAMP SLOT SMALL SPAN STRONG SUB SUP TIME U VAR WBR'.split(
    ' ',
  ),
);
const ignoredTags = new Set(['NOSCRIPT', 'SCRIPT', 'STYLE', 'TEMPLATE']);
/** Their value is an internal code, or is never shown. */
const valuelessInputs = new Set(['checkbox', 'file', 'hidden', 'image', 'radio']);
const controls = 'a, button, input, select, textarea, summary, [role="button"], [role="link"]';
const nameAttributes = ['aria-label', 'title', 'alt', 'placeholder', 'aria-valuetext'];

/**
 * Finds text, names and values anywhere on the page, including content scrolled out of view.
 * Every word must match, in any order.
 */
export function find(query: string, { limit = 20, maxTokens = 2000 }: FindOptions = {}): Found {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const walker = new Walker();
  if (words.length === 0) return { text: 'No matches.', elements: walker.elements, total: 0 };

  // Working out names is slow, so search the raw text first and name only the matches.
  const raw = collect(topModal() ?? document.body);
  const cover = findCover();
  const matches: Element[] = [];
  const wholeWordMatches: Element[] = [];
  for (const [unit, text] of raw) {
    const lower = text.toLowerCase();
    if (!words.every((word) => lower.includes(word)) || !isRendered(unit)) continue;
    if (cover?.hides(unit)) continue;
    // "Invoice 70" should come before "Invoice 700".
    if (words.every((word) => hasWholeWord(lower, word))) wholeWordMatches.push(unit);
    else matches.push(unit);
  }
  matches.unshift(...wholeWordMatches);

  const lines: string[] = [];
  let total = matches.length;
  beginAriaCaches();
  try {
    // Stops as soon as there are enough, so a search that matches everything stays fast.
    for (const unit of matches) {
      if (lines.length >= limit) break;
      const line = walker.describe(unit, raw);
      if (line) lines.push(line);
      else total--;
    }
  } finally {
    endAriaCaches();
  }

  if (total === 0) return { text: 'No matches.', elements: walker.elements, total };
  const count = total === 1 ? '1 match' : `${total} matches`;
  const heading =
    total > lines.length ? `${count}, showing the first ${lines.length}:` : `${count}:`;
  const text = shrink(
    [{ text: heading }, ...lines.map((line) => ({ text: `- ${line}`, row: document.body }))],
    maxTokens,
  );
  return { text, elements: walker.elements, total };
}

/**
 * Reads the raw text, names and values of each row, control or block of text.
 * Secrets are left out here, because even the number of matches could confirm a guess at one.
 */
function collect(root: Element): Map<Element, string> {
  const raw = new Map<Element, string>();
  if (isSecret(root) || root.closest(hidden)) return raw;
  const add = (unit: Element, text: string | null) => {
    if (text?.trim()) raw.set(unit, `${raw.get(unit) ?? ''} ${text}`);
  };

  const visit = (element: Element, parentUnit: Element, inside: 'block' | 'control' | 'row') => {
    if (ignoredTags.has(element.tagName)) return;
    const hasAttributes = element.hasAttributes();
    const role = hasAttributes ? element.getAttribute('role') : null;
    if (hasAttributes) {
      if (isOff(element)) return;
      if (element.hasAttribute('data-indwell-secret')) return;
    }

    let unit = parentUnit;
    let within = inside;
    const isListRow = element.tagName === 'LI' || role === 'listitem' || role === 'treeitem';
    if (element.tagName === 'TR' || role === 'row') {
      unit = element;
      within = 'row';
    } else if (isListRow && !parentUnit.matches('tr, [role="row"]')) {
      unit = element;
      within = 'row';
    } else if (within === 'block') {
      if (element instanceof HTMLLabelElement && element.control) {
        // The outline prints a label's text as its control's name.
        unit = element.control;
        within = 'control';
      } else if (element.matches(controls)) {
        unit = element;
        within = 'control';
      } else if (!inlineTags.has(element.tagName) && !(element instanceof SVGElement)) {
        unit = element;
      }
    }

    if (hasAttributes) {
      for (const name of nameAttributes) add(unit, element.getAttribute(name));
      const labelledBy = element.getAttribute('aria-labelledby');
      for (const id of labelledBy?.split(/\s+/) ?? []) {
        const label = document.getElementById(id);
        if (label && !isSecret(label)) add(unit, textOf(label));
      }
    }
    if (element instanceof HTMLSelectElement) {
      for (const option of element.selectedOptions) add(unit, option.label);
      return;
    }
    if (element instanceof HTMLInputElement) {
      if (!valuelessInputs.has(element.type) && !isSecret(element)) add(unit, element.value);
      return;
    }
    if (element instanceof HTMLTextAreaElement) {
      add(unit, element.value);
      return;
    }

    let children: Iterable<Node> = (element.shadowRoot ?? element).childNodes;
    if (element instanceof HTMLSlotElement && element.assignedNodes().length > 0) {
      children = element.assignedNodes();
    }
    for (const child of children) {
      if (child instanceof Text) add(unit, child.data);
      else if (child instanceof Element) visit(child, unit, within);
    }
  };
  visit(root, root, 'block');
  return raw;
}

export function isRendered(element: Element): boolean {
  return element.checkVisibility() || getComputedStyle(element).display === 'contents';
}

function hasWholeWord(text: string, word: string): boolean {
  const isWordCharacter = (character: string | undefined) => /[\p{L}\p{N}]/u.test(character ?? '');
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    if (!isWordCharacter(text[at - 1]) && !isWordCharacter(text[at + word.length])) return true;
  }
  return false;
}
