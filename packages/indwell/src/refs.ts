/** What a ref stood for when it was last given out, so it is never used for something else. */
export interface Known {
  ref: string;
  /** Its role and name. */
  identity: string;
  /** The words around it, which tell one row's "Edit" button from the next. */
  context: string;
  element: WeakRef<Element>;
}

let nextRef = 1;
const byElement = new WeakMap<Element, Known>();
const byRef = new Map<string, Known>();
let cleanAt = 1000;

const controls = 'a, button, input, select, textarea, [role="button"], [role="link"]';
const rows = 'li, tr, [role="listitem"], [role="row"], [role="treeitem"]';
const maxContext = 200;

/** Keeps an element's ref while it is still the same thing. */
export function refFor(
  element: Element,
  identity: string,
  contexts: Map<Element, string> = new Map(),
): string {
  const context = contextOf(element, contexts);
  const known = byElement.get(element);
  if (known?.identity === identity) {
    // Lists reuse elements for other rows. Changed words around it only matter if its name is shared.
    if (known.context === context || !isRepeated(element)) {
      known.context = context;
      return known.ref;
    }
  }
  const ref = `e${nextRef++}`;
  const entry = { ref, identity, context, element: new WeakRef(element) };
  byElement.set(element, entry);
  byRef.set(ref, entry);
  if (byRef.size > cleanAt) {
    for (const [old, { element: gone }] of byRef) if (!gone.deref()) byRef.delete(old);
    cleanAt = byRef.size + 1000;
  }
  return ref;
}

export function knownRef(ref: string): Known | undefined {
  return byRef.get(ref);
}

export function knownElement(element: Element): Known | undefined {
  return byElement.get(element);
}

function contextOf(element: Element, contexts: Map<Element, string>): string {
  const start = element.parentElement?.closest(rows) ?? element.parentElement;
  for (let around = start; around; around = around.parentElement) {
    let text = contexts.get(around);
    if (text === undefined) {
      text = wordsIn(around);
      contexts.set(around, text);
    }
    if (text) return text;
  }
  return '';
}

/** The first words in an element, leaving out its controls. */
function wordsIn(element: Element): string {
  let text = '';
  let left = 200;
  const visit = (parent: Element) => {
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (left-- <= 0 || text.length > maxContext) return;
      if (node instanceof Text) text += ` ${node.data.trim()}`;
      else if (node instanceof Element && !node.matches(controls)) visit(node);
    }
  };
  visit(element);
  return text.replace(/\s+/g, ' ').trim();
}

function isRepeated(element: Element): boolean {
  const name = (other: Element) => other.getAttribute('aria-label') ?? other.textContent?.trim();
  const own = name(element);
  const root = element.getRootNode() as Document | ShadowRoot;
  for (const other of root.querySelectorAll(element.tagName)) {
    if (other !== element && name(other) === own) return true;
  }
  return false;
}
