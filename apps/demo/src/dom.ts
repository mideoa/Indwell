/** Finds an element the page must have, with its type checked. */
export function get<T extends Element>(root: ParentNode, selector: string, type: new () => T): T {
  const element = root.querySelector(selector);
  if (!(element instanceof type)) throw new Error(`Missing element: ${selector}`);
  return element;
}

/** Copies the first element out of a <template>. */
export function fromTemplate(root: ParentNode, selector: string): HTMLElement {
  const element = get(root, selector, HTMLTemplateElement).content.firstElementChild;
  if (!element) throw new Error(`Empty template: ${selector}`);
  return document.importNode(element, true) as HTMLElement;
}

/** Updates a list in place, so rows that stay keep their element and their focus. */
export function syncList<T extends { id: string }>(
  parent: HTMLElement,
  items: T[],
  create: (item: T) => HTMLElement,
  update: (element: HTMLElement, item: T) => void,
): void {
  const ids = new Set(items.map((item) => item.id));
  const existing = new Map<string, HTMLElement>();
  for (const child of [...parent.children] as HTMLElement[]) {
    const id = child.dataset.id;
    if (id && ids.has(id)) existing.set(id, child);
    else child.remove();
  }
  items.forEach((item, index) => {
    let element = existing.get(item.id);
    if (!element) {
      element = create(item);
      element.dataset.id = item.id;
    }
    update(element, item);
    const current = parent.children[index];
    if (current !== element) parent.insertBefore(element, current ?? null);
  });
}
